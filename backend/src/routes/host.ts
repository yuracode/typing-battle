import { Router } from 'express';
import { requireHost } from '../hostAuth';

const router = Router();

// PIN 確認（先生画面のログイン用）
router.post('/verify', requireHost, (_req, res) => {
  res.json({ ok: true });
});

export default router;
