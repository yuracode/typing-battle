import { pool } from './db/client';
import { CATEGORIES } from './topicInput';
import { MIN_CHARS_FOR_KPM, parsePeriod, since, TZ } from './ranking';

/** 1マス分。ニックネームは学生が自由に付けられるので、Excel に数式として実行されないようにする */
function cell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const s = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Excel で文字化けしないよう BOM 付き・CRLF にする */
export function toCsv(rows: Record<string, unknown>[], headers: string[]): string {
  const lines = [headers, ...rows.map((r) => headers.map((h) => r[h]))];
  return '\uFEFF' + lines.map((l) => l.map(cell).join(',') + '\r\n').join('');
}

const jst = (column: string) => `to_char(${column} AT TIME ZONE '${TZ}', 'YYYY-MM-DD HH24:MI')`;

const SUMMARY_HEADERS = [
  'ニックネーム', '練習回数', '練習の総打鍵数', '正確率(%)', '最高打鍵/分', '最後の練習', '対戦回数', '対戦の勝利数',
];

/** 学生ごとのまとめ。数え方はランキングに合わせる（対戦は2人以上のものだけ） */
export async function exportSummary(period: unknown): Promise<string> {
  const p = parsePeriod(period);
  const { rows } = await pool.query(
    `WITH practice AS (
       SELECT user_id, COUNT(*)::int AS games, SUM(typed_chars)::int AS chars,
              ROUND(SUM(accuracy * typed_chars) / NULLIF(SUM(typed_chars), 0), 1)::float8 AS accuracy,
              (MAX(ROUND(typed_chars * 60000.0 / NULLIF(duration_ms, 0)))
                FILTER (WHERE typed_chars >= ${MIN_CHARS_FOR_KPM}))::int AS kpm,
              MAX(created_at) AS last_at
       FROM scores WHERE mode = 'practice' AND ${since('created_at', p)} GROUP BY user_id
     ), battle AS (
       SELECT bp.user_id, COUNT(*)::int AS games,
              (COUNT(*) FILTER (WHERE bp.rank = 1 AND bp.typed_chars > 0))::int AS wins
       FROM battle_participants bp JOIN battle_sessions b ON b.id = bp.session_id
       WHERE ${since('b.ended_at', p)}
         AND (SELECT COUNT(*) FROM battle_participants o WHERE o.session_id = bp.session_id) >= 2
       GROUP BY bp.user_id
     )
     SELECT u.nickname AS "ニックネーム", COALESCE(practice.games, 0) AS "練習回数",
            COALESCE(practice.chars, 0) AS "練習の総打鍵数", practice.accuracy AS "正確率(%)",
            practice.kpm AS "最高打鍵/分", ${jst('practice.last_at')} AS "最後の練習",
            COALESCE(battle.games, 0) AS "対戦回数", COALESCE(battle.wins, 0) AS "対戦の勝利数"
     FROM users u LEFT JOIN practice ON practice.user_id = u.id LEFT JOIN battle ON battle.user_id = u.id
     WHERE practice.user_id IS NOT NULL OR battle.user_id IS NOT NULL
     ORDER BY u.nickname`
  );
  return toCsv(rows, SUMMARY_HEADERS);
}

const DETAIL_HEADERS = ['日時', 'ニックネーム', 'モード', 'テーマ', 'お題', '打鍵数', '正確率(%)', '打鍵/分', '時間(秒)'];

const CATEGORY_LABELS = Object.entries(CATEGORIES).map(([key, label]) => `WHEN '${key}' THEN '${label}'`).join(' ');

/** お題1問ごとの記録（新しい順） */
export async function exportDetail(period: unknown): Promise<string> {
  const { rows } = await pool.query(
    `SELECT ${jst('s.created_at')} AS "日時", u.nickname AS "ニックネーム",
            CASE s.mode WHEN 'practice' THEN '練習' ELSE '対戦' END AS "モード",
            COALESCE(t.language, '日本語' || COALESCE('（' || CASE t.category ${CATEGORY_LABELS} END || '）', '')) AS "テーマ",
            LEFT(REGEXP_REPLACE(t.content, '\\s+', ' ', 'g'), 40) AS "お題",
            s.typed_chars AS "打鍵数", s.accuracy::float8 AS "正確率(%)",
            ROUND(s.typed_chars * 60000.0 / NULLIF(s.duration_ms, 0))::int AS "打鍵/分",
            ROUND(s.duration_ms / 1000.0, 1)::float8 AS "時間(秒)"
     FROM scores s JOIN users u ON u.id = s.user_id JOIN topics t ON t.id = s.topic_id
     WHERE ${since('s.created_at', parsePeriod(period))}
     ORDER BY s.created_at DESC, s.id DESC`
  );
  return toCsv(rows, DETAIL_HEADERS);
}
