import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import Topics from '../src/pages/Topics';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('ふりがなを自動入力してお題を追加できる。断られたら理由を出す', async () => {
  const list: any[] = [{ id: 1, type: 'code', language: 'java', content: 'standard', enabled: true, custom: false, used: true }];
  const calls: [string, string, any][] = [];
  let reject = true;
  const reply = (body: unknown, ok = true) => ({ ok, json: async () => body });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
    const body = init.body && JSON.parse(init.body);
    calls.push([init.method, url, body]);
    if (url.endsWith('/furigana')) return reply({ furigana: 'かんじ' });
    if (init.method === 'POST') {
      if (reject) return reply({ error: '同じ本文のお題がすでにあります' }, false);
      list.unshift({ id: 2, ...body, enabled: true, custom: true, used: false });
    }
    return reply([...list]);
  }));

  render(<Topics onBack={() => {}} />);
  await screen.findByText('standard');
  expect(screen.queryByText('編集')).toBeNull(); // 標準のお題は切り替えだけ
  expect(screen.queryByText('削除')).toBeNull();

  const content = screen.getByLabelText(/本文/) as HTMLTextAreaElement;
  fireEvent.change(content, { target: { value: '漢字' } });
  fireEvent.change(screen.getByLabelText('分類'), { target: { value: 'test' } });
  fireEvent.click(screen.getByText('ふりがなを自動入力'));
  await screen.findByDisplayValue('かんじ');

  fireEvent.click(screen.getByText('追加する'));
  await screen.findByText('同じ本文のお題がすでにあります');
  expect(content.value).toBe('漢字'); // 入力は消えない

  reject = false;
  fireEvent.click(screen.getByText('追加する'));
  await screen.findByText('お題を追加しました');
  expect(calls).toContainEqual(['POST', '/api/topics', { type: 'japanese', category: 'test', content: '漢字', furigana: 'かんじ' }]);
  expect(screen.getByText('日本語・テスト')).toBeTruthy();

  // 日本語を選ぶと分類でも絞り込める
  fireEvent.click(screen.getByText('🇯🇵 日本語'));
  expect(screen.getByText('1件中 1件を出題中')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '仕様書' }));
  expect(screen.getByText('0件中 0件を出題中')).toBeTruthy();
  fireEvent.click(screen.getByText('すべて'));
  expect(content.value).toBe('');
  expect(screen.getByText('編集')).toBeTruthy();
});
