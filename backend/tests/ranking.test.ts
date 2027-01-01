import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'fs';
import { randomUUID } from 'crypto';
import path from 'path';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';

// 集計 SQL を本物の PostgreSQL（プロセス内で動く PGlite）で検証する。Docker は不要
const db = vi.hoisted(() => ({ query: null as any }));
vi.mock('../src/db/client', () => ({ pool: { query: (...args: unknown[]) => db.query(...args) } }));

import { deleteAllRecords, fetchBattleHistory, fetchBestKpm, fetchRanking, saveBattle } from '../src/ranking';

let pg: PGlite;
const JAPANESE = 1;
const JAVA = 2;

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(readFileSync(path.join(__dirname, '../src/db/schema.sql'), 'utf8'));
  await pg.exec(`INSERT INTO topics (type, language, content) VALUES ('japanese', NULL, 'a'), ('code', 'java', 'b')`);
  db.query = async (sql: string, params?: unknown[]) => {
    const r = await pg.query(sql, params as any[]);
    return { rows: r.rows, rowCount: r.affectedRows };
  };
}, 30_000);

beforeEach(async () => {
  await pg.exec('DELETE FROM battle_participants; DELETE FROM battle_sessions; DELETE FROM scores; DELETE FROM users');
});

async function user(nickname: string): Promise<string> {
  const { rows } = await pg.query<{ id: string }>('INSERT INTO users (nickname) VALUES ($1) RETURNING id', [nickname]);
  return rows[0].id;
}

async function score(userId: string, o: { chars: number; ms?: number; acc?: number; topic?: number; mode?: string; at?: string }) {
  await pg.query(
    `INSERT INTO scores (user_id, topic_id, mode, wpm, accuracy, typed_chars, duration_ms, created_at)
     VALUES ($1, $2, $3, 0, $4, $5, $6, ${o.at ?? 'NOW()'})`,
    [userId, o.topic ?? JAPANESE, o.mode ?? 'practice', o.acc ?? 100, o.chars, o.ms ?? 60_000]
  );
}

const names = async (q: object) => (await fetchRanking(q)).entries.map((e) => [e.rank, e.nickname, e.value]);

test('総打鍵数は練習の合計。対戦は含めず、同点は同順位', async () => {
  const [a, b, c] = [await user('a'), await user('b'), await user('c')];
  await score(a, { chars: 50 });
  await score(a, { chars: 50 });
  await score(b, { chars: 100 });
  await score(c, { chars: 10 });
  await score(c, { chars: 999, mode: 'battle' });
  expect(await names({ sort: 'chars' })).toEqual([[1, 'a', 100], [1, 'b', 100], [3, 'c', 10]]);
});

test('少ない打鍵では正確率・打鍵/分の上位に入れない', async () => {
  const [lucky, steady] = [await user('lucky'), await user('steady')];
  await score(lucky, { chars: 5, ms: 100 }); // 3000打/分・100%
  await score(steady, { chars: 150, acc: 90 });
  await score(steady, { chars: 50, acc: 98 });
  expect(await names({ sort: 'kpm' })).toEqual([[1, 'steady', 150]]);
  expect(await names({ sort: 'accuracy' })).toEqual([[1, 'steady', 92]]); // 打鍵数で重み付け
});

test('今日・今週は日本時間で区切る', async () => {
  const start = (unit: string) => `date_trunc('${unit}', NOW() AT TIME ZONE 'Asia/Tokyo') AT TIME ZONE 'Asia/Tokyo'`;
  await score(await user('now'), { chars: 40, at: start('day') });
  await score(await user('yesterday'), { chars: 30, at: `${start('day')} - INTERVAL '1 second'` });
  await score(await user('weekStart'), { chars: 20, at: start('week') });
  await score(await user('lastWeek'), { chars: 10, at: `${start('week')} - INTERVAL '1 second'` });
  const who = async (period: string) => (await names({ period })).map(([, n]) => n);
  expect(await who('today')).toContain('now');
  expect(await who('today')).not.toContain('yesterday');
  expect(await who('week')).toEqual(expect.arrayContaining(['now', 'weekStart']));
  expect(await who('week')).not.toContain('lastWeek');
  expect(await who('all')).toHaveLength(4);
});

test('言語で絞り込める。不正な条件は既定値として扱う', async () => {
  const a = await user('a');
  await score(a, { chars: 30 });
  await score(a, { chars: 70, topic: JAVA });
  expect(await names({ language: 'japanese' })).toEqual([[1, 'a', 30]]);
  expect(await names({ language: 'java' })).toEqual([[1, 'a', 70]]);
  expect(await names({ language: 'python' })).toEqual([]);
  expect(await names({ language: "'; DROP TABLE scores", sort: 'x', period: ['y'] })).toEqual([[1, 'a', 100]]);
});

test('30位より下でも自分の順位が分かる', async () => {
  let last = '';
  for (let i = 1; i <= 35; i++) {
    last = await user(`u${i}`);
    await score(last, { chars: 1000 - i });
  }
  const r = await fetchRanking({ userId: last });
  expect(r.entries).toHaveLength(30);
  expect(r.total).toBe(35);
  expect(r.me).toMatchObject({ rank: 35, nickname: 'u35', isMe: true });
  expect((await fetchRanking({ userId: 'not-a-uuid' })).me).toBeNull();
});

test('自己ベストは種別ごとに比べる', async () => {
  const a = await user('a');
  const java = { type: 'code', language: 'java' };
  const japanese = { type: 'japanese', language: null };
  await score(a, { chars: 300 });
  await score(a, { chars: 10, ms: 100 }); // 短すぎる記録は対象外
  expect(await fetchBestKpm(a, japanese)).toBe(300);
  expect(await fetchBestKpm(a, java)).toBeNull();
});

const battle = (players: [string, number][]) =>
  saveBattle({
    sessionId: randomUUID(), topicId: JAVA, timeLimit: 60, startedAt: Date.now() - 60_000, endedAt: Date.now(),
    rankings: players.map(([userId, typedChars], i) => ({ userId, typedChars, wpm: 10, accuracy: 95, rank: i + 1, finishedAt: null })),
  });

test('勝利数は2人以上の対戦だけ数え、履歴に順位と人数が残る', async () => {
  const [a, b] = [await user('a'), await user('b')];
  await battle([[a, 50], [b, 40]]);
  await battle([[a, 60], [b, 0]]);
  await battle([[b, 70], [a, 10]]);
  await battle([[b, 99]]); // 1人だけ
  await battle([[b, 0], [a, 0]]); // 誰も打っていない
  const wins = await fetchRanking({ sort: 'wins', userId: b });
  expect(wins.entries).toMatchObject([
    { rank: 1, nickname: 'a', value: 2, games: 4 },
    { rank: 2, nickname: 'b', value: 1, games: 4, isMe: true },
  ]);
  expect(await names({ sort: 'wins', period: 'today' })).toHaveLength(2);

  const history = await fetchBattleHistory(b);
  expect(history).toHaveLength(5);
  expect(history.map((h: any) => h.players).sort()).toEqual([1, 2, 2, 2, 2]);
});

test('同じ人が2タブで参加しても対戦を保存できる', async () => {
  const [a, b] = [await user('a'), await user('b')];
  await battle([[a, 50], [b, 40], [a, 30]]);
  expect(await fetchBattleHistory(a)).toMatchObject([{ rank: 1, players: 2 }]);
});

test('全削除でスコアと対戦履歴が消える', async () => {
  const [a, b] = [await user('a'), await user('b')];
  await score(a, { chars: 10 });
  await battle([[a, 50], [b, 40]]);
  expect(await deleteAllRecords()).toBe(1);
  expect(await names({})).toEqual([]);
  expect(await fetchBattleHistory(a)).toEqual([]);
});
