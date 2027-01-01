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
  await type('abc');
  expect(socket.emit).toHaveBeenCalledTimes(1);
  await type('abc');
  expect(socket.emit).toHaveBeenCalledTimes(2);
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
