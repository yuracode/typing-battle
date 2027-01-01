import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import Practice from '../src/pages/Practice';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const topic = { id: 1, type: 'code', language: 'typescript', content: 'abc', difficulty: 1 };

async function startTimed() {
  // 毎回同じお題を返すサーバー
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
    json: async () => (url.startsWith('/api/topics') ? { ...topic } : []),
  })));
  const socket = { on: vi.fn(), off: vi.fn(), emit: vi.fn() };
  render(
    <Practice socket={socket as any} nickname="a" userId="u" onBack={() => {}} onViewStats={() => {}} onViewRanking={() => {}} />
  );
  fireEvent.click(screen.getByText('1分'));
  fireEvent.click(await screen.findByText('▶ スタート'));
  return socket;
}

async function type(text: string) {
  for (const key of text) fireEvent.keyDown(screen.getByLabelText('タイピング入力'), { key });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); // 次のお題の取得を待つ
}

test('時間制限モードで同じお題が続いても入力できる', async () => {
  const socket = await startTimed();
  const saves = () => socket.emit.mock.calls.filter(([e]) => e === 'practice:complete').length;
  await type('abc');
  expect(saves()).toBe(1);
  await type('abc');
  expect(saves()).toBe(2);
  expect(socket.emit).toHaveBeenLastCalledWith('practice:complete', expect.objectContaining({ typedChars: 3, accuracy: 100 }));
});

test('スキップで同じお題が出たら最初から打ち直せる', async () => {
  const socket = await startTimed();
  await type('ab');
  fireEvent.click(screen.getByText(/スキップ/));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await type('abc');
  expect(socket.emit).toHaveBeenCalledWith('practice:complete', expect.objectContaining({ typedChars: 3, accuracy: 100 }));
});

test('スキップしても合計に残り、次のお題の時間は計り直す', async () => {
  const now = vi.spyOn(Date, 'now');
  const t0 = 1_000_000;
  now.mockReturnValue(t0);
  const socket = await startTimed();
  now.mockReturnValue(t0 + 10_000);
  await type('ab');
  fireEvent.click(screen.getByText(/スキップ/));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  now.mockReturnValue(t0 + 12_000);
  await type('abc');
  expect(socket.emit).toHaveBeenLastCalledWith('practice:complete', expect.objectContaining({ typedChars: 3, durationMs: 2_000 }));

  now.mockReturnValue(t0 + 60_000); // 時間切れ
  await screen.findByText(/セッション終了/);
  expect(screen.getByText('総打鍵数').previousSibling!.textContent).toBe('5');
  // 終了後に届いた自己ベストも表示する
  const saved = socket.on.mock.calls.find(([e]) => e === 'practice:saved')![1];
  act(() => saved({ score: { id: 1 }, newBest: { kpm: 90, previous: 80 } }));
  expect(screen.getByText(/自己ベスト更新/).textContent).toContain('80 → 90');
  now.mockRestore();
});

test('キーごとの正誤を、完了・スキップ・画面を離れるときに1回ずつ送る', async () => {
  const socket = await startTimed();
  const sent = () => socket.emit.mock.calls.filter(([e]) => e === 'key_stats').map(([, p]) => p);
  await type('axbc');
  expect(sent()).toEqual([{ userId: 'u', keys: { a: [1, 0], b: [1, 1], c: [1, 0] } }]);
  await type('x');
  fireEvent.click(screen.getByText(/スキップ/));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  expect(sent()[1].keys).toEqual({ a: [0, 1] });
  await type('a');
  cleanup();
  expect(sent()[2].keys).toEqual({ a: [1, 0] });
  expect(sent()).toHaveLength(3);
});

test('記録を保存できなかったら知らせ、次のお題に進んでも消さない', async () => {
  const socket = await startTimed();
  const fail = socket.on.mock.calls.find(([e]) => e === 'practice:error')![1];
  act(() => { fail({ message: 'サーバーのエラー' }); fail({ message: 'サーバーのエラー' }); });
  expect(screen.getByRole('alert').textContent).toContain('2件の記録を保存できませんでした');
  await type('abc'); // 次のお題に進んでも消えない
  expect(screen.getByRole('alert')).toBeTruthy();
});
