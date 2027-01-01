import { Router } from 'express';
import { pool } from '../db/client';
import { requireHost } from '../hostAuth';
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

// 全履歴削除（先生用。スコアと対戦履歴）
router.delete('/all', requireHost, async (_req, res) => {
  try {
    res.json({ deleted: await deleteAllRecords() });
  } catch (err) {
    res.status(500).json({ error: 'DB error' });
  }
});

export default router;
