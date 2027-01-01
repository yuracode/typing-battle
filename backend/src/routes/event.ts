import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { pool } from '../db/client';
import { requireHost } from '../hostAuth';
import { isCount, isPlausibleSpeed } from '../scoring';

const router = Router();

// プロジェクト直下の event-settings.json（当日調整用。再起動なしで反映）
const SETTINGS_PATH = path.join(__dirname, '../../../event-settings.json');

router.get('/settings', (_req, res) => {
  try {
    const raw = fs.readFileSync(SETTINGS_PATH, 'utf-8');
    res.set('Cache-Control', 'no-store').json(JSON.parse(raw));
  } catch (err) {
    console.error('event-settings.json の読み込みに失敗', err);
    res.status(500).json({ error: 'settings unavailable' });
  }
});

// 既存DBボリュームにも追加できるよう、起動時に作成する
export async function ensureEventTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS event_results (
      id SERIAL PRIMARY KEY,
      nickname VARCHAR(30) NOT NULL,
      total_score INTEGER NOT NULL,
      rank VARCHAR(1) NOT NULL CHECK (rank IN ('S', 'A', 'B', 'C')),
      typed_chars INTEGER NOT NULL DEFAULT 0,
      mistakes INTEGER NOT NULL DEFAULT 0,
      steps JSONB NOT NULL DEFAULT '[]',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_event_results_score ON event_results(total_score DESC);
  `);
}

// 検証用の上限。frontend/src/event/config.ts の時間や係数を当日変えても弾かないよう余裕を持たせる
const MAX_EVENT_MS = 5 * 60 * 1000;
const MAX_WEIGHT = 3;

// 結果保存
router.post('/results', async (req, res) => {
  const { nickname, totalScore, rank, typedChars, mistakes, steps } = req.body;
  if (!nickname || typeof totalScore !== 'number' || !['S', 'A', 'B', 'C'].includes(rank)) {
    return res.status(400).json({ error: 'Invalid payload' });
  }
  if (
    !isCount(totalScore) || !isCount(typedChars) || !isCount(mistakes) ||
    !isPlausibleSpeed(typedChars, MAX_EVENT_MS) ||
    totalScore > typedChars * MAX_WEIGHT
  ) {
    return res.status(400).json({ error: 'Implausible score' });
  }
  try {
    const result = await pool.query(
      `INSERT INTO event_results (nickname, total_score, rank, typed_chars, mistakes, steps)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [String(nickname).slice(0, 30), totalScore, rank, typedChars, mistakes, JSON.stringify(steps ?? [])]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'DB error' });
  }
});

// ランキング（スコア順）
router.get('/results', async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, nickname, total_score, rank, typed_chars, mistakes, created_at
       FROM event_results ORDER BY total_score DESC, created_at ASC LIMIT 100`
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'DB error' });
  }
});

// 全削除（先生用）
router.delete('/results', requireHost, async (_req, res) => {
  try {
    const result = await pool.query('DELETE FROM event_results');
    res.json({ deleted: result.rowCount });
  } catch (err) {
    res.status(500).json({ error: 'DB error' });
  }
});

export default router;
