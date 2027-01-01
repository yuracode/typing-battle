import { Router } from 'express';
import { pool } from '../db/client';
import { requireHost } from '../hostAuth';
import { exportDetail, exportSummary } from '../exportCsv';
import { fetchGrowth, fetchWeakKeys } from '../growth';
import { deleteAllRecords, fetchBattleHistory, fetchRanking } from '../ranking';

const router = Router();

// 個人スコア履歴
router.get('/history/:userId', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT s.*, t.type, t.language, t.content
       FROM scores s
       JOIN topics t ON t.id = s.topic_id
       WHERE s.user_id = $1
       ORDER BY s.created_at DESC
       LIMIT 50`,
      [req.params.userId]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'DB error' });
  }
});

// 個人の対戦履歴
router.get('/battles/:userId', async (req, res) => {
  try {
    res.json(await fetchBattleHistory(req.params.userId));
  } catch (err) {
    res.status(500).json({ error: 'DB error' });
  }
});

// 成長グラフ（練習の1日ごとの速さと正確率）
router.get('/growth/:userId', async (req, res) => {
  try {
    res.json(await fetchGrowth(req.params.userId));
  } catch (err) {
    res.status(500).json({ error: 'DB error' });
  }
});

// 苦手キー
router.get('/keys/:userId', async (req, res) => {
  try {
    res.json(await fetchWeakKeys(req.params.userId));
  } catch (err) {
    res.status(500).json({ error: 'DB error' });
  }
});

// ランキング
// ?sort=chars|kpm|accuracy|wins &period=today|week|all &language=all|japanese|java|... &userId=自分
router.get('/ranking', async (req, res) => {
  try {
    res.json(await fetchRanking(req.query));
  } catch (err) {
    console.error('ランキングの取得に失敗', err);
    res.status(500).json({ error: 'DB error' });
  }
});

// 成績のCSV出力（先生用）?kind=summary|detail &period=today|week|all
router.get('/export', requireHost, async (req, res) => {
  try {
    const csv = await (req.query.kind === 'detail' ? exportDetail : exportSummary)(req.query.period);
    res.type('text/csv; charset=utf-8').set('Cache-Control', 'no-store').send(csv);
  } catch (err) {
    console.error('CSV出力に失敗', err);
    res.status(500).json({ error: 'DB error' });
  }
});

// 全履歴削除（先生用。スコア・対戦履歴・苦手キー）
router.delete('/all', requireHost, async (_req, res) => {
  try {
    res.json({ deleted: await deleteAllRecords() });
  } catch (err) {
    res.status(500).json({ error: 'DB error' });
  }
});

export default router;
