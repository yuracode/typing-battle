import { createHash, randomInt, timingSafeEqual } from 'crypto';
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

export function isHostPin(pin: unknown): boolean {
  return typeof pin === 'string' && timingSafeEqual(digest(pin), digest(hostPin));
}

/** 先生専用 API 用ミドルウェア（x-host-pin ヘッダで確認） */
export function requireHost(req: Request, res: Response, next: NextFunction) {
  // ヘッダには日本語を直接入れられないため、URL エンコードされて届く
  let pin = '';
  try { pin = decodeURIComponent(req.get('x-host-pin') ?? ''); } catch { /* 不正な形式は不一致扱い */ }
  if (!isHostPin(pin)) {
    return res.status(401).json({ error: '先生用PINが違います' });
  }
  next();
}
