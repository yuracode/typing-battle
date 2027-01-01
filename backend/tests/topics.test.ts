import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { readFileSync } from 'fs';
import { Server } from 'http';
import { AddressInfo } from 'net';
import path from 'path';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

// お題の管理とCSV出力を、本物の PostgreSQL（PGlite）と HTTP で検証する
const db = vi.hoisted(() => {
  process.env.HOST_PIN = 'pin';
  return { query: null as any };
});
vi.mock('../src/db/client', () => ({ pool: { query: (...args: unknown[]) => db.query(...args) } }));

import scoresRouter from '../src/routes/scores';
import topicsRouter, { ensureTopicColumns } from '../src/routes/topics';
import { testSpecTopics } from '../src/db/testSpecTopics';
import { CATEGORIES, parseTopic, suggestFurigana } from '../src/topicInput';

let pg: PGlite;
let server: Server;
let base: string;

beforeAll(async () => {
  pg = new PGlite();
  // 列が追加される前からあるDBを再現し、起動時の更新で使えるようになることも確かめる
  const schema = readFileSync(path.join(__dirname, '../src/db/schema.sql'), 'utf8');
  await pg.exec(schema.replace(/^ {2}(category|enabled|custom) (VARCHAR|BOOLEAN).*\n/gm, ''));
  db.query = async (sql: string, params?: unknown[]) => {
    if (!params) {
      const r = (await pg.exec(sql)).at(-1)!;
      return { rows: r.rows, rowCount: r.affectedRows };
    }
    const r = await pg.query(sql, params as any[]);
    return { rows: r.rows, rowCount: r.affectedRows };
  };
  await pg.exec(`INSERT INTO topics (type, language, content) VALUES ('code', 'java', 'standard')`);
  await ensureTopicColumns();
  await ensureTopicColumns(); // 2回目の起動でも失敗しない

  const app = express();
  app.use(express.json());
  app.use('/api/topics', topicsRouter);
  app.use('/api/scores', scoresRouter);
  await new Promise<void>((r) => { server = app.listen(0, () => r()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
}, 30_000);
afterAll(() => { server.close(); });
beforeEach(async () => {
  await pg.exec(`DELETE FROM key_stats; DELETE FROM battle_participants; DELETE FROM battle_sessions; DELETE FROM scores; DELETE FROM users;
                 DELETE FROM topics WHERE custom; UPDATE topics SET enabled = TRUE`);
});

async function call(method: string, url: string, body?: object, pin = 'pin') {
  const res = await fetch(base + url, {
    method,
    headers: { 'x-host-pin': pin, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const java = (content: string) => ({ type: 'code', language: 'java', content });
const contents = async () => (await call('GET', '/topics')).body.map((t: any) => t.content);

test.each([
  ['GET', '/topics/manage'], ['POST', '/topics'], ['POST', '/topics/furigana'], ['PUT', '/topics/1'],
  ['PATCH', '/topics/1/enabled'], ['DELETE', '/topics/1'], ['GET', '/scores/export'],
])('%s %s は先生だけが使える', async (method, url) => {
  expect((await call(method, url, method === 'GET' ? undefined : {}, 'wrong')).status).toBe(401);
});

test('お題を追加・編集・削除できる', async () => {
  const added = await call('POST', '/topics', java('\r\nif (a) {\r\n\tb();  \r\n}\n\n'));
  expect(added.status).toBe(201);
  expect(added.body).toMatchObject({ content: 'if (a) {\n    b();\n}', custom: true, enabled: true });
  expect((await call('POST', '/topics', java('if (a) {\n    b();\n}'))).status).toBe(409); // 重複

  const url = `/topics/${added.body.id}`;
  expect((await call('PUT', url, java('standard'))).status).toBe(409);
  expect((await call('PUT', url, java('x = 1;'))).body.content).toBe('x = 1;');
  expect(await contents()).toEqual(['standard', 'x = 1;']);
  expect((await call('DELETE', url)).status).toBe(200);
  expect(await contents()).toEqual(['standard']);
});

test('標準のお題は編集・削除できないが、出題を止められる', async () => {
  const [{ id }] = (await call('GET', '/topics/manage')).body;
  expect((await call('PUT', `/topics/${id}`, java('changed'))).status).toBe(404);
  expect((await call('DELETE', `/topics/${id}`)).status).toBe(409);
  expect((await call('PATCH', `/topics/${id}/enabled`, { enabled: false })).status).toBe(200);
  expect(await contents()).toEqual([]);
  expect((await call('GET', '/topics/random')).body).toBeNull();
  expect((await call('GET', '/topics/manage')).body).toHaveLength(1); // 管理画面には残る
});

test('成績が残っているお題は削除できない', async () => {
  const { id } = (await call('POST', '/topics', java('used'))).body;
  await pg.exec(`INSERT INTO users (nickname) VALUES ('a');
    INSERT INTO scores (user_id, topic_id, mode, wpm, accuracy) SELECT id, ${id}, 'practice', 1, 100 FROM users`);
  expect((await call('DELETE', `/topics/${id}`)).status).toBe(409);
  expect((await call('GET', '/topics/manage')).body[0]).toMatchObject({ id, used: true });
});

test.each([
  ['本文なし', { type: 'japanese', content: ' ', furigana: 'あ' }, '本文'],
  ['ふりがななし', { type: 'japanese', content: '漢字' }, 'ふりがな'],
  ['ふりがなに漢字', { type: 'japanese', content: '漢字', furigana: 'かん字' }, '字'],
  ['言語が不明', { type: 'code', language: 'cobol', content: 'a' }, '言語'],
  ['分類が不明', { type: 'japanese', category: 'toString', content: 'a', furigana: 'あ' }, '分類'],
  ['長すぎる', { type: 'code', language: 'java', content: 'a'.repeat(1001) }, '1000'],
  ['不正なデータ', { type: 'code', language: 'java', content: { a: 1 } }, '本文'],
])('保存できないお題: %s', async (_name, body, reason) => {
  const res = await call('POST', '/topics', body);
  expect(res.status).toBe(400);
  expect(res.body.error).toContain(reason);
});

test('ふりがなの全角英数と半角カナをそろえる', async () => {
  const { body } = await call('POST', '/topics', { type: 'japanese', content: 'x', furigana: 'ＳＱＬを　ﾃﾞｰﾀへ！' });
  expect(body.furigana).toBe('SQLを データへ!');
});

test('ふりがなの自動入力は漢字だけを読みに直す', async () => {
  expect(await suggestFurigana('SQLを使うことで、データの検索が速くなる。'))
    .toBe('SQLをつかうことで、データのけんさくがはやくなる。');
}, 20_000);

test('CSV: 学生ごとのまとめと1問ごとの記録', async () => {
  const { id } = (await call('POST', '/topics', java('say("hi");\n  end'))).body;
  await pg.exec(`
    INSERT INTO users (nickname) VALUES ('=1+1'), ('bob'), ('見学');
    INSERT INTO scores (user_id, topic_id, mode, wpm, accuracy, typed_chars, duration_ms, created_at)
      SELECT u.id, ${id}, v.mode, 1, v.acc, v.chars, v.ms, v.at::timestamptz
      FROM users u JOIN (VALUES
        ('=1+1', 'practice', 90, 100, 30000, '2026-04-01 15:30+00'),
        ('=1+1', 'practice', 100, 300, 120000, '2026-04-01 15:00+00'),
        ('bob', 'battle', 80, 10, 0, '2026-03-01 00:00+00')
      ) v(name, mode, acc, chars, ms, at) ON v.name = u.nickname;
    WITH s AS (INSERT INTO battle_sessions (status, ended_at) VALUES ('finished', NOW()) RETURNING id)
      INSERT INTO battle_participants (session_id, user_id, typed_chars, rank)
      SELECT s.id, u.id, 10, CASE u.nickname WHEN 'bob' THEN 1 ELSE 2 END FROM s, users u WHERE nickname <> '見学';`);
  const csv = async (q: string) => {
    const res = await fetch(`${base}/scores/export?${q}`, { headers: { 'x-host-pin': 'pin' } });
    expect(res.headers.get('content-type')).toContain('text/csv');
    return Buffer.from(await res.arrayBuffer()).toString('utf8');
  };
  expect(await csv('kind=summary')).toBe([
    '\uFEFFニックネーム,練習回数,練習の総打鍵数,正確率(%),最高打鍵/分,最後の練習,対戦回数,対戦の勝利数',
    "'=1+1,2,400,97.5,200,2026-04-02 00:30,1,0",
    'bob,0,0,,,,1,1', '',
  ].join('\r\n'));
  expect(await csv('kind=detail')).toBe([
    '\uFEFF日時,ニックネーム,モード,テーマ,お題,打鍵数,正確率(%),打鍵/分,時間(秒)',
    `2026-04-02 00:30,'=1+1,練習,java,"say(""hi""); end",100,90,200,30`,
    `2026-04-02 00:00,'=1+1,練習,java,"say(""hi""); end",300,100,150,120`,
    '2026-03-01 09:00,bob,対戦,java,"say(""hi""); end",10,80,,0', '',
  ].join('\r\n'));
  expect((await csv('kind=detail&period=today')).split('\r\n')).toHaveLength(2); // 見出しだけ
});

test('日本語のお題は分類で絞り込め、分類は後から変えられる', async () => {
  const ja = (content: string, category: string | null) => ({ type: 'japanese', category, content, furigana: 'あ' });
  const a = (await call('POST', '/topics', ja('テストの話', 'test'))).body;
  await call('POST', '/topics', ja('分類なし', null));
  expect((await call('GET', '/topics/random?type=japanese&category=test')).body).toMatchObject({ id: a.id, category: 'test' });
  expect((await call('GET', '/topics/random?type=japanese&category=spec')).body).toBeNull();
  expect((await call('PUT', `/topics/${a.id}`, ja('テストの話', 'spec'))).body.category).toBe('spec');
  expect((await call('GET', '/topics/random?category=spec')).body.id).toBe(a.id);

  await pg.exec(`INSERT INTO users (nickname) VALUES ('a');
    INSERT INTO scores (user_id, topic_id, mode, wpm, accuracy) SELECT u.id, t.id, 'practice', 1, 100 FROM users u, topics t WHERE t.custom`);
  const res = await fetch(`${base}/scores/export?kind=detail`, { headers: { 'x-host-pin': 'pin' } });
  const csv = await res.text();
  expect(csv).toContain('練習,日本語（仕様書）,テストの話');
  expect(csv).toContain('練習,日本語,分類なし');
});

test('テスト・仕様書の標準のお題は、すべて打てる文字だけで書かれている', () => {
  expect(new Set(testSpecTopics.map((t) => t.content)).size).toBe(testSpecTopics.length);
  for (const t of testSpecTopics) {
    expect(CATEGORIES[t.category]).toBeDefined();
    expect(parseTopic({ type: 'japanese', ...t })).toMatchObject({ content: t.content, furigana: t.furigana });
  }
});
