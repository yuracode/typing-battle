import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import TypingInput from '../src/components/TypingInput';
import { EngineState, processKey, tokenize } from '../src/utils/romajiEngine';

afterEach(cleanup);

function engine(kana: string, keys: string) {
  let s: EngineState = { tokens: tokenize(kana), tokenIdx: 0, buffer: '', mistakes: 0 };
  for (const k of keys) s = processKey(s, k).newState;
  return { mistakes: s.mistakes, done: s.tokenIdx >= s.tokens.length };
}

test.each([
  ['りんご', 'ringo'], ['りんご', 'rinngo'], ['おんがく', 'onngaku'],
  ['ほんをよみます', 'honnwoyomimasu'], ['こんにちは', 'konnnichiha'], ['ほん', 'honn'],
  ['さんぽ', 'saxnpo'], ['ヴァイオリン', 'vaiorinn'], ['サーヴ', 'sa-vu'], ['しんぶん', 'shinnbunn'],
])('%s を %s と打ってもミスにならない', (kana, keys) => {
  expect(engine(kana, keys)).toEqual({ mistakes: 0, done: true });
});

test('「ん」の余分な n は1打まで。xn の後の n はミス', () => {
  expect(engine('りんご', 'rinnngo')).toEqual({ mistakes: 1, done: true });
  expect(engine('りんご', 'rixnngo')).toEqual({ mistakes: 1, done: true });
  expect(engine('こんにちは', 'konichiha').done).toBe(false);
});

/** keys 中の < は Backspace、> は Tab。onComplete の [正確率, ミス, 打鍵数] を返す */
function typeAll(mode: 'direct' | 'romaji', target: string, keys: string, strict = false) {
  const onComplete = vi.fn();
  const el = <TypingInput mode={mode} target={target} startTime={Date.now() - 60_000} onProgress={() => {}} onComplete={onComplete} />;
  render(strict ? <StrictMode>{el}</StrictMode> : el);
  const special: Record<string, string> = { '<': 'Backspace', '>': 'Tab' };
  for (const k of keys) fireEvent.keyDown(screen.getByLabelText('タイピング入力'), { key: special[k] ?? k });
  return onComplete.mock.calls.map(([, accuracy, , mistakes, typed]) => [accuracy, mistakes, typed]);
}

test('Backspace で打ち直しても打鍵数は増えない', () => {
  expect(typeAll('direct', 'abc', 'a<a<a<abc')).toEqual([[100, 0, 3]]);
  cleanup();
  expect(typeAll('romaji', 'かい', 'ka<ka<k<kai')).toEqual([[100, 0, 3]]);
  cleanup();
  expect(typeAll('romaji', 'りんご', 'rinn<nn<nngo')).toEqual([[100, 0, 6]]);
});

test('ミスと Tab を数える', () => {
  expect(typeAll('direct', '    a', 'x>a')).toEqual([[67, 1, 2]]);
});

test('StrictMode でも完了は1回だけ通知する', () => {
  expect(typeAll('direct', 'abc', 'abc', true)).toEqual([[100, 0, 3]]);
});

test('IME で確定した複数文字を1文字ずつ判定する', () => {
  const onComplete = vi.fn();
  render(<TypingInput mode="direct" target="日本" startTime={Date.now() - 60_000} onProgress={() => {}} onComplete={onComplete} />);
  fireEvent.compositionEnd(screen.getByLabelText('タイピング入力'), { data: '日本' });
  expect(onComplete).toHaveBeenCalledTimes(1);
});

test('ミスは打つべきだったキーとして数え、打ち直しや IME の文字は二重に数えない', () => {
  const keys = (mode: 'direct' | 'romaji', target: string, input: string[]) => {
    const onKey = vi.fn();
    render(<TypingInput mode={mode} target={target} startTime={Date.now() - 60_000} onProgress={() => {}} onComplete={() => {}} onKey={onKey} />);
    for (const key of input) fireEvent.keyDown(screen.getByLabelText('タイピング入力'), { key });
    cleanup();
    return onKey.mock.calls;
  };
  expect(keys('romaji', 'しか', ['s', 'x', 'h', 'i', 'k', 'Backspace', 'k', 'z', 'a'])).toEqual([
    ['s', true], ['i', false], ['h', true], ['i', true], ['k', true], ['a', false], ['a', true],
  ]);
  expect(keys('direct', '    a\nB', ['Tab', 'a', 'x', 'Enter', 'b', 'B'])).toEqual([
    ['\t', true], ['a', true], ['\n', false], ['\n', true], ['B', false], ['B', true],
  ]);
});
