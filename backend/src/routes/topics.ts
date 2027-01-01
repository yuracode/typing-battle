import { Router } from 'express';
import { pool } from '../db/client';
import { requireHost } from '../hostAuth';
import { MAX_CONTENT, parseTopic, suggestFurigana } from '../topicInput';

const router = Router();

/**
 * 既存DBにも列を追加する（起動時に実行）。
 * category: 日本語の分類 / enabled: 出題するか / custom: 先生が追加したお題か。
 * 標準のお題は起動のたびに seed が入れ直すため、編集・削除はできず非表示だけできる。
 */
export async function ensureTopicColumns() {
  await pool.query(`
    ALTER TABLE topics ADD COLUMN IF NOT EXISTS category VARCHAR(20);
    ALTER TABLE topics ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE topics ADD COLUMN IF NOT EXISTS custom BOOLEAN NOT NULL DEFAULT FALSE;
  `);
}

// ランダム1件取得（?type=japanese|code  &language=java|javascript|python  &category=it|programming|test|spec）
router.get('/random', async (req, res) => {
  try {
    const { type, language, category } = req.query;
    const conditions: string[] = ['enabled'];
    const params: string[] = [];
    if (type) { conditions.push(`type = $${params.length + 1}`); params.push(type as string); }
    if (language) { conditions.push(`language = $${params.length + 1}`); params.push(language as string); }
    if (category) { conditions.push(`category = $${params.length + 1}`); params.push(category as string); }
    const result = await pool.query(
      `SELECT * FROM topics WHERE ${conditions.join(' AND ')} ORDER BY RANDOM() LIMIT 1`,
      params
    );
    res.json(result.rows[0] || null);
  } catch (err) {
    res.status(500).json({ error: 'DB error' });
  }
});

// 出題中のお題を全件取得
router.get('/', async (_req, res) => {
  try {
    const result = await pool.query('SELECT * FROM topics WHERE enabled ORDER BY id');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'DB error' });
  }
});

// ── ここから先生用 ──

const USED = `(EXISTS (SELECT 1 FROM scores s WHERE s.topic_id = t.id)
            OR EXISTS (SELECT 1 FROM battle_sessions b WHERE b.topic_id = t.id))`;
const DUPLICATE = '同じ本文のお題がすでにあります';

const parseId = (raw: string) => (/^\d{1,9}$/.test(raw) ? Number(raw) : -1);

// 非表示も含む一覧（used: 成績が残っていて削除できない）
router.get('/manage', requireHost, async (_req, res) => {
  try {
    const { rows } = await pool.query(`SELECT t.*, ${USED} AS used FROM topics t ORDER BY t.custom DESC, t.id DESC`);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'DB error' });
  }
});

// ふりがなの下書きを作る
router.post('/furigana', requireHost, async (req, res) => {
  const { content } = req.body;
  if (typeof content !== 'string' || !content.trim() || content.length > MAX_CONTENT) {
    return res.status(400).json({ error: `本文を${MAX_CONTENT}文字以内で入力してください` });
  }
  try {
    res.json({ furigana: await suggestFurigana(content) });
  } catch (err) {
    console.error('ふりがなの自動入力に失敗', err);
    res.status(500).json({ error: 'ふりがなを自動入力できませんでした' });
  }
});

// 追加
router.post('/', requireHost, async (req, res) => {
  const topic = parseTopic(req.body);
  if ('error' in topic) return res.status(400).json(topic);
  try {
    const { rows } = await pool.query(
      `INSERT INTO topics (type, language, category, content, furigana, custom)
       SELECT $1::varchar, $2::varchar, $3::varchar, $4::text, $5::text, TRUE
       WHERE NOT EXISTS (SELECT 1 FROM topics WHERE content = $4) RETURNING *`,
      [topic.type, topic.language, topic.category, topic.content, topic.furigana]
    );
    if (rows.length === 0) return res.status(409).json({ error: DUPLICATE });
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error('お題の追加に失敗', err);
    res.status(500).json({ error: 'DB error' });
  }
});

// 編集（先生が追加したお題のみ）
router.put('/:id', requireHost, async (req, res) => {
  const topic = parseTopic(req.body);
  if ('error' in topic) return res.status(400).json(topic);
  const id = parseId(req.params.id);
  try {
    const dup = await pool.query('SELECT 1 FROM topics WHERE content = $1 AND id <> $2', [topic.content, id]);
    if (dup.rows.length > 0) return res.status(409).json({ error: DUPLICATE });
    const { rows } = await pool.query(
      `UPDATE topics SET type = $2, language = $3, category = $4, content = $5, furigana = $6
       WHERE id = $1 AND custom RETURNING *`,
      [id, topic.type, topic.language, topic.category, topic.content, topic.furigana]
    );
    if (rows.length === 0) return res.status(404).json({ error: '編集できるお題が見つかりません' });
    res.json(rows[0]);
  } catch (err) {
    console.error('お題の編集に失敗', err);
    res.status(500).json({ error: 'DB error' });
  }
});

// 出題する / しない の切り替え（標準のお題も可）
router.patch('/:id/enabled', requireHost, async (req, res) => {
  if (typeof req.body.enabled !== 'boolean') return res.status(400).json({ error: 'Invalid payload' });
  try {
    const { rows } = await pool.query('UPDATE topics SET enabled = $2 WHERE id = $1 RETURNING *', [
      parseId(req.params.id), req.body.enabled,
    ]);
    if (rows.length === 0) return res.status(404).json({ error: 'お題が見つかりません' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'DB error' });
  }
});

// 削除（先生が追加し、まだ成績が残っていないお題のみ）
router.delete('/:id', requireHost, async (req, res) => {
  const message = { error: '成績が残っているお題と標準のお題は削除できません。「出題しない」に切り替えてください' };
  try {
    const { rowCount } = await pool.query(`DELETE FROM topics t WHERE t.id = $1 AND t.custom AND NOT ${USED}`, [
      parseId(req.params.id),
    ]);
    if (!rowCount) return res.status(409).json(message);
    res.json({ deleted: rowCount });
  } catch (err: any) {
    if (err?.code === '23503') return res.status(409).json(message); // 削除と同時に成績が付いた
    res.status(500).json({ error: 'DB error' });
  }
});

export default router;
