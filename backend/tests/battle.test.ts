import { createServer, Server as HttpServer } from 'http';
import { AddressInfo } from 'net';
import { Server } from 'socket.io';
import { io as connect, Socket } from 'socket.io-client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// Docker なしで動くよう、DB と Redis だけ差し替える（Socket.IO は本物を使う）
const mocks = vi.hoisted(() => {
  process.env.HOST_PIN = 'test-pin';
  return { store: new Map<string, string>(), dbQuery: vi.fn() };
});
vi.mock('../src/redis/client', () => ({
  redis: {
    get: async (k: string) => mocks.store.get(k) ?? null,
    set: async (k: string, v: string) => { mocks.store.set(k, v); },
  },
}));
vi.mock('../src/db/client', () => ({
  pool: { query: mocks.dbQuery },
  query: async (...args: unknown[]) => (await mocks.dbQuery(...args)).rows,
}));

import { registerBattleHandlers } from '../src/socket/battleHandler';
import { balanceTeams } from '../src/teams';
import { registerPracticeHandlers } from '../src/socket/practiceHandler';

const TOPICS = [1, 2, 3].map((id) => ({ id, type: 'code', language: 'java', content: `topic${id}` }));

let http: HttpServer;
let io: Server;
let clients: Socket[];

beforeEach(async () => {
  mocks.store.clear();
  mocks.dbQuery.mockReset().mockImplementation(async (sql: string) => ({
    rows: sql.startsWith('SELECT') ? TOPICS : [{}],
  }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // 時計だけ進められるようにする（通信は実時間のまま）
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  clients = [];
  http = createServer();
  io = new Server(http, { pingInterval: 1e8, pingTimeout: 1e8 });
  io.on('connection', (s) => {
    registerBattleHandlers(io, s);
    registerPracticeHandlers(io, s);
  });
  await new Promise<void>((r) => http.listen(0, r));
});

afterEach(async () => {
  clients.forEach((c) => c.disconnect());
  await io.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const next = <T = any>(s: Socket, event: string) => new Promise<T>((r) => s.once(event, r));

async function client(): Promise<Socket> {
  const { port } = http.address() as AddressInfo;
  const s = connect(`http://127.0.0.1:${port}`, { transports: ['websocket'], forceNew: true, reconnection: false });
  clients.push(s);
  await next(s, 'connect');
  return s;
}

async function join(name: string, isHost = false): Promise<Socket> {
  const s = await client();
  const joined = next(s, 'battle_joined');
  s.emit('join_battle', { nickname: name, userId: `id-${name}`, isHost, hostPin: isHost ? 'test-pin' : undefined });
  await joined;
  return s;
}

/** 3・2・1 を早送りして対戦を開始する */
async function start(host: Socket, timeLimit: number) {
  const started = next(host, 'battle_start');
  const counted = next(host, 'battle_countdown');
  host.emit('start_battle', { timeLimit });
  await counted;
  await vi.advanceTimersByTimeAsync(3000);
  return started;
}

test.each([
  'join_battle', 'typing_progress', 'typing_complete', 'skip_topic', 'set_teams', 'practice:start', 'practice:complete', 'key_stats',
])('%s に不正なデータが来てもサーバーは動き続ける', async (event) => {
  const bad = await client();
  bad.emit(event); // 引数なし
  bad.emit(event, null);
  // 未処理の例外があれば Vitest がテスト実行を失敗させる
  await expect(join('student')).resolves.toBeDefined();
});

test('スコア保存でDBエラーが起きても次の問題へ進める', async () => {
  const host = await join('host', true);
  const student = await join('student');
  await start(host, 60);
  mocks.dbQuery.mockRejectedValueOnce(new Error('DB down'));
  const nextTopic = next(student, 'next_topic');
  student.emit('typing_complete', { typedChars: 6, mistakes: 0, durationMs: 1000 });
  expect((await nextTopic).topicIndex).toBe(1);
});

test('強制終了した対戦のタイマーが次の対戦を終わらせない', async () => {
  const host = await join('host', true);
  await join('a');
  await start(host, 60);
  const firstEnd = next(host, 'battle_end');
  host.emit('force_end_battle');
  await firstEnd;

  const host2 = await join('host', true);
  await join('b');
  await start(host2, 180);
  const ended = vi.fn();
  host2.on('battle_end', ended);

  await vi.advanceTimersByTimeAsync(61_000); // 1戦目の制限時間を過ぎる
  await join('host', true); // サーバーとの往復でイベントの到着を待つ
  expect(ended).not.toHaveBeenCalled();

  const secondEnd = next(host2, 'battle_end');
  await vi.advanceTimersByTimeAsync(120_000); // 2戦目は自身の制限時間で終わる
  await secondEnd;
});

test('対戦中に先生が入り直すと観戦に戻り、強制終了できる', async () => {
  const host = await join('host', true);
  await join('student');
  await start(host, 60);
  host.disconnect();
  await vi.advanceTimersByTimeAsync(20_000);

  const again = await client();
  const started = next(again, 'battle_start');
  const progress = next(again, 'progress_update');
  again.emit('join_battle', { nickname: 'host', userId: 'id-host', isHost: true, hostPin: 'test-pin' });
  expect(await started).toMatchObject({ timeLimit: 60, elapsedMs: 20_000 });
  // 先生は参加者に含まれない
  expect((await progress).players.map((p: any) => p.nickname)).toEqual(['student']);

  const end = next(again, 'battle_end');
  again.emit('force_end_battle');
  expect((await end).rankings).toHaveLength(1);
});

test('学生の再接続時に経過時間が届く。途中参加は引き続き断る', async () => {
  const host = await join('host', true);
  const student = await join('student');
  await start(host, 60);
  student.disconnect();
  await vi.advanceTimersByTimeAsync(15_000);

  const again = await client();
  const started = next(again, 'battle_start');
  again.emit('join_battle', { nickname: 'student', userId: 'id-student' });
  expect((await started).elapsedMs).toBe(15_000);

  const late = await client();
  const error = next(late, 'battle_error');
  late.emit('join_battle', { nickname: 'late', userId: 'id-late' });
  expect((await error).message).toContain('既に開始');
});

test('学生は対戦を開始・強制終了できない', async () => {
  const host = await join('host', true);
  const student = await join('student');
  const countdown = vi.fn();
  host.on('battle_countdown', countdown);
  student.emit('start_battle', { timeLimit: 60 });
  await join('other'); // サーバーとの往復を待つ
  expect(countdown).not.toHaveBeenCalled();

  await start(host, 60);
  const ended = vi.fn();
  host.on('battle_end', ended);
  student.emit('force_end_battle');
  const progress = next(host, 'progress_update');
  student.emit('typing_progress', { progress: 50, typedChars: 3, mistakes: 0 });
  await progress;
  expect(ended).not.toHaveBeenCalled();
});

test('PINが違うと先生として参加できない', async () => {
  const s = await client();
  const error = next(s, 'battle_error');
  s.emit('join_battle', { nickname: 'x', userId: 'x', isHost: true, hostPin: 'wrong' });
  expect((await error).message).toContain('PIN');
});

test('正確率は全問の合計で計算し、ありえないスコアは無視する', async () => {
  const host = await join('host', true);
  const student = await join('student');
  await start(host, 60);
  await vi.advanceTimersByTimeAsync(10_000);

  student.emit('typing_progress', { progress: 50, typedChars: 99_999, mistakes: 0 });
  student.emit('typing_complete', { typedChars: 99_999, mistakes: 0, durationMs: 1 });

  let moved = next(student, 'next_topic');
  student.emit('typing_complete', { typedChars: 6, mistakes: 6, durationMs: 5000 }); // 50%
  expect((await moved).topicIndex).toBe(1);
  moved = next(student, 'next_topic');
  student.emit('typing_complete', { typedChars: 6, mistakes: 0, durationMs: 0 }); // 100%
  await moved;

  const end = next(host, 'battle_end');
  host.emit('force_end_battle');
  expect((await end).rankings[0]).toMatchObject({ typedChars: 12, accuracy: 67, completedCount: 2 });
});

test.each([
  ['打鍵数がお題より多い', { typedChars: 7, durationMs: 5000, accuracy: 100 }],
  ['正確率が100%を超える', { typedChars: 6, durationMs: 5000, accuracy: 999 }],
  ['打鍵数がない', { durationMs: 5000, accuracy: 100 }],
])('練習: %s スコアは保存しない', async (_name, score) => {
  const s = await client();
  const error = next(s, 'practice:error');
  s.emit('practice:complete', { userId: 'u', topicId: 1, ...score });
  await error;
  expect(mocks.dbQuery.mock.calls.some(([sql]) => sql.includes('INSERT'))).toBe(false);
});

test('練習: 正しいスコアは保存し、WPMはサーバーで計算する', async () => {
  const s = await client();
  const saved = next(s, 'practice:saved');
  s.emit('practice:complete', { userId: 'u', topicId: 1, typedChars: 6, durationMs: 6000, accuracy: 90, wpm: 9999 });
  await saved;
  expect(mocks.dbQuery.mock.lastCall![1]).toEqual(['u', 1, 12, 90, 6, 6000]);
});

test('練習: 自己ベストを更新したときだけ通知する', async () => {
  const s = await client();
  const send = async (best: number | null) => {
    mocks.dbQuery.mockImplementation(async (sql: string) => ({
      rows: sql.includes('AS best') ? [{ best }] : sql.startsWith('SELECT') ? [{ ...TOPICS[0], content: 'x'.repeat(50) }] : [{}],
    }));
    const saved = next(s, 'practice:saved');
    s.emit('practice:complete', { userId: 'u', topicId: 1, typedChars: 50, durationMs: 15_000, accuracy: 100 }); // 200打/分
    return (await saved).newBest;
  };
  expect(await send(180)).toEqual({ kpm: 200, previous: 180 });
  expect(await send(200)).toBeNull();
  expect(await send(null)).toBeNull(); // 初回
});

test('対戦結果を保存する。保存に失敗しても結果は届く', async () => {
  const host = await join('host', true);
  await join('a');
  await start(host, 60);
  mocks.dbQuery.mockRejectedValue(new Error('DB down'));
  const end = next(host, 'battle_end');
  host.emit('force_end_battle');
  expect((await end).rankings).toHaveLength(1);
  await join('b'); // サーバーは動き続けている
  expect(mocks.dbQuery.mock.lastCall![0]).toContain('INSERT INTO battle_sessions');
});

test('スキップ: 10秒後から使え、打った分は残るが完了数には入らない', async () => {
  const host = await join('host', true);
  const student = await join('student');
  await start(host, 60);
  await vi.advanceTimersByTimeAsync(5000);
  const rejected = next(student, 'skip_rejected');
  student.emit('skip_topic', { typedChars: 3, mistakes: 1 });
  await rejected;

  await vi.advanceTimersByTimeAsync(5000);
  let moved = next(student, 'next_topic');
  student.emit('skip_topic', { typedChars: 3, mistakes: 1 });
  expect((await moved).topicIndex).toBe(1);

  // 連続では使えない。次のお題でも10秒待つ
  const again = next(student, 'skip_rejected');
  student.emit('skip_topic', { typedChars: 0, mistakes: 0 });
  await again;

  // 送られた値がおかしくても、最後の途中経過を使って先へ進む
  await vi.advanceTimersByTimeAsync(10_000);
  const progress = next(host, 'progress_update');
  student.emit('typing_progress', { progress: 30, typedChars: 2, mistakes: 0 });
  await progress;
  moved = next(student, 'next_topic');
  student.emit('skip_topic', { typedChars: 99_999 });
  expect((await moved).topicIndex).toBe(2);

  // 最後のお題をスキップすると完了になり、全員終われば対戦も終わる
  await vi.advanceTimersByTimeAsync(10_000);
  const end = next(host, 'battle_end');
  student.emit('skip_topic', { typedChars: 1, mistakes: 0 });
  expect((await end).rankings[0]).toMatchObject({ typedChars: 6, accuracy: 86, completedCount: 0, finished: true });
  const scoreInserts = mocks.dbQuery.mock.calls.filter(([sql]) => sql.includes('INSERT INTO scores'));
  expect(scoreInserts).toHaveLength(0);
});

test('チーム分け: 人数の差は常に1人以内で、不要な移動をしない', () => {
  for (const count of [2, 3, 4]) {
    const players: { team?: number | null }[] = [];
    const sizes = () => Array.from({ length: count }, (_, t) => players.filter((p) => p.team === t).length);
    for (let i = 0; i < 30; i++) {
      const before = players.map((p) => p.team);
      players.push({});
      balanceTeams(players, count);
      expect(players.slice(0, -1).map((p) => p.team)).toEqual(before); // 参加では誰も動かない
      expect(Math.max(...sizes()) - Math.min(...sizes())).toBeLessThanOrEqual(1);
    }
    while (players.length) {
      players.splice(Math.floor(players.length / 2), 1);
      balanceTeams(players, count);
      expect(Math.max(...sizes()) - Math.min(...sizes())).toBeLessThanOrEqual(1);
      expect(players.every((p) => p.team! < count)).toBe(true);
    }
  }
});

test('チーム戦: 先生だけが設定でき、結果にチームと合計打鍵数が入る', async () => {
  const host = await join('host', true);
  const a = await join('a');
  a.emit('set_teams', { teamCount: 2 }); // 学生の操作は無視する

  // 2チームに1人では始められない
  let update = next(host, 'players_update');
  host.emit('set_teams', { teamCount: 2 });
  await update;
  const error = next(host, 'battle_error');
  host.emit('start_battle', { timeLimit: 60 });
  expect((await error).message).toContain('2人以上');

  // 後から来た人は少ないほうのチームに入る
  update = next(host, 'players_update');
  const b = await join('b');
  const lobby = await update;
  expect(lobby.teamCount).toBe(2);
  expect(lobby.players.map((p: any) => p.team).sort()).toEqual([0, 1]);

  const started: any = await start(host, 60);
  expect(started.players.map((p: any) => p.team)).toEqual(lobby.players.map((p: any) => p.team));
  await vi.advanceTimersByTimeAsync(10_000);

  // 対戦中に入り直してもチームは変わらない
  b.disconnect();
  const progress = next(host, 'progress_update');
  const b2 = await client();
  const back = next(b2, 'progress_update');
  b2.emit('join_battle', { nickname: 'b', userId: 'id-b' });
  const teamOf = (players: any[], n: string) => players.find((p) => p.nickname === n).team;
  expect(teamOf((await back).players, 'b')).toBe(teamOf(lobby.players, 'b'));
  await progress;

  const typed = next(a, 'progress_update');
  a.emit('typing_progress', { progress: 50, typedChars: 3, mistakes: 0 });
  await typed;
  const end = next(host, 'battle_end');
  host.emit('force_end_battle');
  // 途中の打鍵は typedChars に含まれるので、二重に足されないよう 0 になっている
  expect((await end).rankings[0]).toMatchObject({
    nickname: 'a', team: teamOf(lobby.players, 'a'), typedChars: 3, currentTypedChars: 0,
  });
});

test('チーム戦: 学生が全員抜けても先生が選んだチーム数は残り、次の対戦では個人戦に戻る', async () => {
  const host = await join('host', true);
  const a = await join('a');
  let update = next(host, 'players_update');
  host.emit('set_teams', { teamCount: 3 });
  await update;
  update = next(host, 'players_update');
  a.disconnect();
  await update;
  update = next(host, 'players_update');
  await join('b');
  expect(await update).toMatchObject({ teamCount: 3, players: [{ team: 0 }] });
  await join('c');
  await join('d');
  await start(host, 60);
  const end = next(host, 'battle_end');
  host.emit('force_end_battle');
  await end;
  const e = await client();
  const fresh = next(e, 'players_update');
  e.emit('join_battle', { nickname: 'e', userId: 'id-e' });
  expect(await fresh).toMatchObject({ teamCount: 0, players: [{ team: null }] });
});

test('対戦のお題を日本語の分類で絞り込める', async () => {
  const host = await join('host', true);
  await join('a');
  const counted = next(host, 'battle_countdown');
  host.emit('start_battle', { timeLimit: 60, topicFilter: { type: 'japanese', category: 'test' } });
  await counted;
  const [sql, params] = mocks.dbQuery.mock.calls.find(([q]) => q.startsWith('SELECT * FROM topics'))!;
  expect(sql).toContain('type = $1 AND category = $2');
  expect(params).toEqual(['japanese', 'test']);
  await vi.advanceTimersByTimeAsync(3000);
});

test('順位の配信は0.5秒に1回にまとめ、最後の内容は必ず届く', async () => {
  const host = await join('host', true);
  const a = await join('a');
  await start(host, 60);
  await vi.advanceTimersByTimeAsync(10_000);
  const got: number[] = [];
  host.on('progress_update', ({ players }) => got.push(players[0].currentTypedChars));
  for (let n = 1; n <= 5; n++) a.emit('typing_progress', { progress: n, typedChars: n, mistakes: 0 });
  await vi.waitFor(() => expect(JSON.parse(mocks.store.get('battle:session')!).players[a.id!].currentTypedChars).toBe(5));
  await join('host', true); // 往復でイベントの到着を待つ
  expect(got).toEqual([1]);
  const last = next(host, 'progress_update');
  await vi.advanceTimersByTimeAsync(500);
  await last;
  expect(got).toEqual([1, 5]);
});
