import { createHash, createHmac, randomInt, timingSafeEqual } from 'crypto';
import { NextFunction, Request, Response } from 'express';
import dotenv from 'dotenv';
dotenv.config();

const configuredPin = process.env.HOST_PIN?.trim();
// 未設定のまま誰でも先生になれる状態を避けるため、起動ごとに自動発行する
const hostPin = configuredPin || String(randomInt(10_000_000, 100_000_000));

/** 起動時に先生へ PIN を案内する */
export function announceHostPin() {
  if (configuredPin) {
    console.log('🔑 先生用PIN: backend/.env の HOST_PIN を使用します');
  } else {
    console.log(`🔑 先生用PIN: ${hostPin}（自動発行。固定するには backend/.env に HOST_PIN を設定）`);
  }
}

const digest = (s: string) => createHash('sha256').update(s).digest();

const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/**
 * ログイン後に PIN の代わりに使う合言葉。PIN から作るので、PIN が同じなら再起動後も使える。
 * 推測できない長さなので回数制限の対象にせず、誰かが PIN を連打してもログイン済みの先生は操作を続けられる。
 */
export const hostToken = createHmac('sha256', hostPin).update('typing-battle-host').digest('hex');

/** PIN の総当たりを防ぐため、1つの接続元から間違えられるのは1分間に10回まで */
const MAX_FAILURES = 10;
const WINDOW_MS = 60_000;
const failures = new Map<string, { count: number; until: number }>();

export const LOCKED_MESSAGE = 'PINを続けて間違えたため、受け付けを止めています。1分ほど待ってからやり直してください';

/** 先生かどうかを、合言葉または PIN で確かめる */
export function checkHost(secret: unknown, ip: string): 'ok' | 'wrong' | 'locked' {
  if (typeof secret !== 'string' || !secret) return 'wrong';
  if (same(secret, hostToken)) return 'ok';

  const now = Date.now();
  for (const [key, f] of failures) if (f.until <= now) failures.delete(key);
  const failed = failures.get(ip) ?? { count: 0, until: now + WINDOW_MS };
  if (failed.count >= MAX_FAILURES) return 'locked'; // 正しい PIN でも断る（当たったことを知らせない）
  if (same(secret, hostPin)) return 'ok';
  failures.set(ip, { ...failed, count: failed.count + 1 });
  return 'wrong';
}

/** 先生専用 API 用ミドルウェア（x-host-pin ヘッダで確認） */
export function requireHost(req: Request, res: Response, next: NextFunction) {
  // ヘッダには日本語を直接入れられないため、URL エンコードされて届く
  let secret = '';
  try { secret = decodeURIComponent(req.get('x-host-pin') ?? ''); } catch { /* 不正な形式は不一致扱い */ }
  const result = checkHost(secret, req.ip ?? '');
  if (result === 'locked') return res.status(429).json({ error: LOCKED_MESSAGE });
  if (result === 'wrong') return res.status(401).json({ error: '先生用PINが違います' });
  next();
}
