import { Router } from 'express';
import { hostToken, requireHost } from '../hostAuth';

const router = Router();

// PIN 確認（先生画面のログイン用）。以後の操作に使う合言葉を返す
router.post('/verify', requireHost, (_req, res) => {
  res.json({ token: hostToken });
});

export default router;
