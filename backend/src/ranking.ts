import { pool } from './db/client';

/** 正確率ランキングに載るための最低打鍵数（期間・言語で絞った合計） */
export const MIN_CHARS_FOR_ACCURACY = 200;
/** 打鍵/分の記録として認める1お題あたりの最低打鍵数 */
export const MIN_CHARS_FOR_KPM = 20;

const TOP = 30;
export const TZ = 'Asia/Tokyo'; // DB は UTC なので、日付の区切りは日本時間で計算する

const SORTS = ['chars', 'kpm', 'accuracy', 'wins'] as const;
const PERIODS = ['today', 'week', 'all'] as const;
const LANGUAGES = ['all', 'japanese', 'java', 'javascript', 'python', 'html', 'css', 'typescript', 'sql'] as const;
type Sort = (typeof SORTS)[number];
type Period = (typeof PERIODS)[number];

export interface RankingRow {
  rank: number;
  nickname: string;
  value: number;
  games: number;
  accuracy: number | null;
  isMe: boolean;
}

const pick = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

export const parsePeriod = (value: unknown): Period => pick(PERIODS, value, 'all');

/** 集計期間の条件（週は月曜始まり） */
export function since(column: string, period: Period): string {
  if (period === 'all') return 'TRUE';
  const unit = period === 'today' ? 'day' : 'week';
  return `${column} >= date_trunc('${unit}', NOW() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}'`;
}

/** 練習スコアの集計。value が NULL の人は対象外 */
function practiceSql(sort: Exclude<Sort, 'wins'>, period: Period): string {
  const value = {
    chars: 'NULLIF(SUM(s.typed_chars), 0)',
    kpm: `MAX(ROUND(s.typed_chars * 60000.0 / s.duration_ms))
            FILTER (WHERE s.typed_chars >= ${MIN_CHARS_FOR_KPM} AND s.duration_ms > 0)`,
    accuracy: `CASE WHEN SUM(s.typed_chars) >= ${MIN_CHARS_FOR_ACCURACY}
                 THEN ROUND(SUM(s.accuracy * s.typed_chars) / SUM(s.typed_chars), 1) END`,
  }[sort];
  return `
    SELECT s.user_id, ${value} AS value, COUNT(*) AS games,
           ROUND(SUM(s.accuracy * s.typed_chars) / NULLIF(SUM(s.typed_chars), 0), 1) AS accuracy
    FROM scores s JOIN topics t ON t.id = s.topic_id
    WHERE s.mode = 'practice' AND ${since('s.created_at', period)}
      AND ($2 = 'all' OR t.language = $2 OR t.type = $2)
    GROUP BY s.user_id`;
}

/** 対戦の勝利数。1人だけの対戦や、1打も打っていない1位は数えない */
function winsSql(period: Period): string {
  return `
    SELECT p.user_id,
           NULLIF(COUNT(*) FILTER (WHERE p.rank = 1 AND p.typed_chars > 0), 0) AS value,
           COUNT(*) AS games, NULL::numeric AS accuracy
    FROM battle_participants p JOIN battle_sessions b ON b.id = p.session_id
    WHERE ${since('b.ended_at', period)} AND $2::text IS NOT NULL
      AND (SELECT COUNT(*) FROM battle_participants o WHERE o.session_id = p.session_id) >= 2
    GROUP BY p.user_id`;
}

/** 上位30位までと、圏外でも自分の行を返す */
export async function fetchRanking(params: { sort?: unknown; period?: unknown; language?: unknown; userId?: unknown }) {
  const sort = pick(SORTS, params.sort, 'chars');
  const period = parsePeriod(params.period);
  const language = pick(LANGUAGES, params.language, 'all');
  const userId = typeof params.userId === 'string' ? params.userId : '';

  const { rows } = await pool.query(
    `WITH agg AS (${sort === 'wins' ? winsSql(period) : practiceSql(sort, period)}),
     ranked AS (
       SELECT agg.*, RANK() OVER (ORDER BY value DESC) AS rank, COUNT(*) OVER () AS total
       FROM agg WHERE value IS NOT NULL
     )
     SELECT r.rank::int, u.nickname, r.value::float8, r.games::int, r.accuracy::float8,
            r.total::int, (u.id::text = $1) AS "isMe"
     FROM ranked r JOIN users u ON u.id = r.user_id
     WHERE r.rank <= ${TOP} OR u.id::text = $1
     ORDER BY r.rank, u.nickname`,
    [userId, language]
  );
  const entries: RankingRow[] = rows.map(({ total: _total, ...row }) => row);
  return {
    entries: entries.filter((r) => r.rank <= TOP),
    me: entries.find((r) => r.isMe) ?? null,
    total: (rows[0]?.total as number | undefined) ?? 0,
    minChars: sort === 'accuracy' ? MIN_CHARS_FOR_ACCURACY : sort === 'kpm' ? MIN_CHARS_FOR_KPM : 0,
  };
}

/**
 * 同じ種別（日本語 / 各言語）での、これまでの最高 打鍵/分。記録がなければ null。
 * 日本語とコードでは速さが違うため、種別ごとに比べる。
 */
export async function fetchBestKpm(userId: string, topic: { type: string; language: string | null }): Promise<number | null> {
  const { rows } = await pool.query(
    `SELECT MAX(ROUND(s.typed_chars * 60000.0 / s.duration_ms))::int AS best
     FROM scores s JOIN topics t ON t.id = s.topic_id
     WHERE s.user_id = $1 AND s.mode = 'practice' AND t.type = $2 AND t.language IS NOT DISTINCT FROM $3
       AND s.typed_chars >= ${MIN_CHARS_FOR_KPM} AND s.duration_ms > 0`,
    [userId, topic.type, topic.language]
  );
  return rows[0]?.best ?? null;
}

export interface BattleRecord {
  sessionId: string;
  topicId: number;
  timeLimit: number;
  startedAt: number;
  endedAt: number;
  rankings: { userId: string; wpm: number; accuracy: number; typedChars: number; rank: number; finishedAt: number | null }[];
}

/** 対戦結果を履歴に保存する（1文で実行し、途中まで保存された状態を作らない） */
export async function saveBattle(b: BattleRecord): Promise<void> {
  const date = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
  const col = <K extends keyof BattleRecord['rankings'][number]>(k: K) => b.rankings.map((r) => r[k]);
  await pool.query(
    `WITH session AS (
       INSERT INTO battle_sessions (id, status, topic_id, time_limit, started_at, ended_at)
       VALUES ($1, 'finished', $2, $3, $4, $5) RETURNING id
     )
     INSERT INTO battle_participants (session_id, user_id, wpm, accuracy, typed_chars, rank, finished_at)
     SELECT session.id, p.*
     FROM session, unnest($6::uuid[], $7::int[], $8::numeric[], $9::int[], $10::int[], $11::timestamptz[]) AS p
     ON CONFLICT DO NOTHING -- 同じニックネームで2タブ参加した場合は1件だけ残す`,
    [
      b.sessionId, b.topicId, b.timeLimit, date(b.startedAt), date(b.endedAt),
      col('userId'), col('wpm'), col('accuracy'), col('typedChars'), col('rank'),
      col('finishedAt').map(date),
    ]
  );
}

/** 個人の対戦履歴（新しい順に20件） */
export async function fetchBattleHistory(userId: string) {
  const { rows } = await pool.query(
    `SELECT b.id, b.ended_at, p.rank, p.typed_chars, p.accuracy::float8,
            (SELECT COUNT(*) FROM battle_participants o WHERE o.session_id = b.id)::int AS players
     FROM battle_participants p JOIN battle_sessions b ON b.id = p.session_id
     WHERE p.user_id = $1 ORDER BY b.ended_at DESC LIMIT 20`,
    [userId]
  );
  return rows;
}

/** 練習・対戦のスコア、対戦履歴、苦手キーの記録をすべて消し、消したスコアの件数を返す */
export async function deleteAllRecords(): Promise<number | null> {
  const { rowCount } = await pool.query(
    `WITH k AS (DELETE FROM key_stats), p AS (DELETE FROM battle_participants), b AS (DELETE FROM battle_sessions) DELETE FROM scores`
  );
  return rowCount;
}
