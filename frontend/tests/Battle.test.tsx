import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import Battle from '../src/pages/Battle';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const topic = { id: 1, type: 'code', language: 'java', content: 'abc', difficulty: 1 };

test('10秒たつとスキップでき、同じ内容のお題が続いても最初から打てる', () => {
  vi.useFakeTimers();
  const on: Record<string, (p?: any) => void> = {};
  const socket = {
    on: (e: string, f: any) => { on[e] = f; }, off: vi.fn(), emit: vi.fn(), io: { on: vi.fn(), off: vi.fn() },
  };
  render(<Battle socket={socket as any} nickname="a" userId="u" onBack={() => {}} onFinish={() => {}} />);
  act(() => on.battle_start({ topic, totalTopics: 2, timeLimit: 60 }));
  const type = (s: string) => { for (const key of s) fireEvent.keyDown(screen.getByLabelText('タイピング入力'), { key }); };
  const button = () => screen.getByText(/スキップ/) as HTMLButtonElement;

  type('axb');
  act(() => { vi.advanceTimersByTime(9000); });
  expect(button().disabled).toBe(true);
  act(() => { vi.advanceTimersByTime(1000); });
  fireEvent.click(button());
  expect(socket.emit).toHaveBeenLastCalledWith('skip_topic', { typedChars: 2, mistakes: 1 });
  expect(button().disabled).toBe(true); // 二重送信しない

  // サーバーに断られたら続きを打てる
  act(() => on.skip_rejected());
  expect(button().disabled).toBe(false);
  fireEvent.click(button());

  act(() => on.next_topic({ topic: { ...topic, id: 2 }, topicIndex: 1, totalTopics: 2 }));
  expect(button().disabled).toBe(true); // 次のお題でも10秒待つ
  type('abc');
  expect(socket.emit).toHaveBeenLastCalledWith('typing_complete', expect.objectContaining({ typedChars: 3, mistakes: 0 }));
});
