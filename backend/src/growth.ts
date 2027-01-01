import { pool } from './db/client';
import { isCount } from './scoring';
import { MIN_CHARS_FOR_KPM, TZ } from './ranking';

// 成績画面の「成長グラフ」と「苦手キー」

/** 苦手キーの集計期間。古い記録を除き、克服したキーが一覧から消えるようにする */
export const KEY_STATS_DAYS = 30;
/** 少ない打鍵で苦手と決めつけないための、キーごとの最低打鍵数 */
export const MIN_PRESSES = 10;
const GROWTH_DAYS = 90;
const TOP_WEAK_KEYS = 8;
/** 1回に受け付ける打鍵数の上限（お題は最長でも8000打） */
const MAX_PRESSES = 10_000;

const today = `(NOW() AT TIME ZONE '${TZ}')::date`;

/** キーごとの正解・ミスの回数（1日1行に足し込む） */
export async function ensureKeyStatsTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS key_stats (
      user_id UUID NOT NULL REFERENCES users(id),
      key VARCHAR(1) NOT NULL,
      day DATE NOT NULL,
      hits INTEGER NOT NULL DEFAULT 0,
      misses INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, key, day)
    )
  `);
}

/** { a: [正解, ミス], ... } を検証する。おかしな値があれば null */
export function parseKeys(keys: unknown): [string, number, number][] | null {
  if (typeof keys !== 'object' || keys === null) return null;
  const rows: [string, number, number][] = [];
  let total = 0;
  for (const [key, counts] of Object.entries(keys)) {
    if (!/^[\x20-\x7e\n\t]$/.test(key) || !Array.isArray(counts) || counts.length !== 2) return null;
    const [hits, misses] = counts;
    if (!isCount(hits) || !isCount(misses)) return null;
    total += hits + misses;
    rows.push([key, hits, misses]);
  }
  return rows.length > 0 && total <= MAX_PRESSES ? rows.sort(([a], [b]) => (a < b ? -1 : 1)) : null;
}

export async function saveKeyStats(userId: string, keys: unknown): Promise<void> {
  const rows = parseKeys(keys);
  if (!rows) return;
  await pool.query(
    `INSERT INTO key_stats (user_id, key, day, hits, misses)
     SELECT $1::uuid, k.key, ${today}, k.hits, k.misses
     FROM unnest($2::text[], $3::int[], $4::int[]) AS k(key, hits, misses)
     ON CONFLICT (user_id, key, day) DO UPDATE
       SET hits = key_stats.hits + EXCLUDED.hits, misses = key_stats.misses + EXCLUDED.misses`,
    [userId, rows.map((r) => r[0]), rows.map((r) => r[1]), rows.map((r) => r[2])]
  );
}

/** ミスの割合が高いキー。enough が false なら、まだ判断できるだけの打鍵がない */
export async function fetchWeakKeys(userId: string) {
  const { rows } = await pool.query(
    `SELECT key, SUM(hits)::int AS hits, SUM(misses)::int AS misses
     FROM key_stats WHERE user_id = $1 AND day > ${today} - ${KEY_STATS_DAYS}
     GROUP BY key HAVING SUM(hits + misses) >= ${MIN_PRESSES}
     ORDER BY SUM(misses)::float8 / SUM(hits + misses) DESC, SUM(misses) DESC, key`,
    [userId]
  );
  return {
    days: KEY_STATS_DAYS,
    enough: rows.length > 0,
    keys: rows.filter((r) => r.misses > 0).slice(0, TOP_WEAK_KEYS),
  };
}

/** 練習の1日ごとの速さと正確率。日本語とコードでは速さが違うため、テーマ別に分ける */
export async function fetchGrowth(userId: string) {
  const { rows } = await pool.query(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, theme, chars::int,
            ROUND(chars * 60000.0 / ms)::int AS kpm, accuracy::float8
     FROM (
       SELECT (s.created_at AT TIME ZONE '${TZ}')::date AS day, COALESCE(t.language, 'japanese') AS theme,
              SUM(s.typed_chars) AS chars, SUM(s.duration_ms) AS ms,
              ROUND(SUM(s.accuracy * s.typed_chars) / SUM(s.typed_chars), 1) AS accuracy
       FROM scores s JOIN topics t ON t.id = s.topic_id
       WHERE s.user_id = $1 AND s.mode = 'practice' AND s.typed_chars > 0 AND s.duration_ms > 0
       GROUP BY 1, 2
     ) d
     WHERE chars >= ${MIN_CHARS_FOR_KPM} AND day > ${today} - ${GROWTH_DAYS}
     ORDER BY day`,
    [userId]
  );
  return rows;
}
