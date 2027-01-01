import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

const dbQuery = vi.hoisted(() => {
  process.env.HOST_PIN = '先生pin';
  return vi.fn();
});
vi.mock('../src/db/client', () => ({ pool: { query: dbQuery } }));

import eventRouter from '../src/routes/event';
import hostRouter from '../src/routes/host';
import scoresRouter from '../src/routes/scores';

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/scores', scoresRouter);
  app.use('/api/event', eventRouter);
  app.use('/api/host', hostRouter);
  await new Promise<void>((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });
beforeEach(() => { dbQuery.mockReset().mockResolvedValue({ rows: [{}], rowCount: 2 }); });

const pin = (p: string) => ({ 'x-host-pin': encodeURIComponent(p) });

test.each(['/api/scores/all', '/api/event/results'])('DELETE %s は正しいPINが必要', async (path) => {
  const attempts: Record<string, string>[] = [{}, pin('wrong'), { 'x-host-pin': '%E0%A4%A' }];
  for (const headers of attempts) {
    expect((await fetch(base + path, { method: 'DELETE', headers })).status).toBe(401);
  }
  expect(dbQuery).not.toHaveBeenCalled();
  const ok = await fetch(base + path, { method: 'DELETE', headers: pin('先生pin') });
  expect(await ok.json()).toEqual({ deleted: 2 });
});

test('PINの総当たりを止める。ログイン済みの先生は締め出されない', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.advanceTimersByTime(60_000); // ほかのテストで間違えた分を流す
  const verify = (p: string) => fetch(base + '/api/host/verify', { method: 'POST', headers: pin(p) });
  const { token } = await (await verify('先生pin')).json();
  for (let i = 0; i < 10; i++) expect((await verify(`guess${i}`)).status).toBe(401);
  const locked = await verify('先生pin'); // 正しくても、当たったことを知らせない
  expect(locked.status).toBe(429);
  expect((await locked.json()).error).toContain('1分');
  expect((await fetch(base + '/api/scores/all', { method: 'DELETE', headers: pin(token) })).status).toBe(200);

  vi.advanceTimersByTime(60_000);
  expect((await verify('先生pin')).status).toBe(200);
  vi.useRealTimers();
});

test('PIN確認API', async () => {
  const verify = (p: string) => fetch(base + '/api/host/verify', { method: 'POST', headers: pin(p) });
  expect((await verify('wrong')).status).toBe(401);
  expect((await verify('先生pin')).status).toBe(200);
});

test('イベント: ありえないスコアは拒否し、通常のスコアは保存する', async () => {
  const post = (body: object) =>
    fetch(base + '/api/event/results', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: 'a', rank: 'S', mistakes: 0, ...body }),
    });
  expect((await post({ totalScore: 999_999 })).status).toBe(400);
  expect((await post({ totalScore: 999_999, typedChars: 10 })).status).toBe(400);
  expect((await post({ totalScore: 999_999, typedChars: 900_000 })).status).toBe(400);
  expect(dbQuery).not.toHaveBeenCalled();
  expect((await post({ totalScore: 700, typedChars: 500 })).status).toBe(200);
  expect((await post({ totalScore: 0, typedChars: 0, mistakes: 3 })).status).toBe(200);
});
