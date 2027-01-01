import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import Stats from '../src/pages/Stats';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(data: { growth?: unknown; keys?: unknown }) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
    ok: true,
    json: async () => (url.includes('/growth/') ? data.growth ?? [] : url.includes('/keys/') ? data.keys : []),
  })));
  render(<Stats userId="u" nickname="a" onBack={() => {}} />);
}

test('成長グラフは最も練習したテーマから表示し、左右キーで日ごとの値を読める', async () => {
  const row = (day: string, theme: string, chars: number, kpm: number) => ({ day, theme, chars, kpm, accuracy: 95 });
  open({
    growth: [row('2027-01-01', 'java', 100, 80), row('2027-01-01', 'japanese', 300, 120), row('2027-01-05', 'japanese', 300, 180)],
    keys: { days: 30, enough: true, keys: [{ key: ' ', hits: 15, misses: 5 }, { key: 'k', hits: 45, misses: 5 }] },
  });
  const chart = await screen.findByLabelText('速さ。1/5は180打/分');
  fireEvent.keyDown(chart, { key: 'ArrowLeft' });
  expect(screen.getByText('120打/分')).toBeTruthy();
  fireEvent.click(screen.getByText('Java'));
  await screen.findByLabelText('速さ。1/1は80打/分');
  screen.getByText(/別の日にも練習すると/);

  expect(screen.getByText('スペース').closest('tr')!.textContent).toBe('スペース25%5 / 20');
});

test('記録が足りないとき・ミスがないときは説明を出す', async () => {
  open({ keys: { days: 30, enough: false, keys: [] } });
  await screen.findByText(/もう少し打つと/);
  expect(screen.queryByText(/成長グラフ/)).toBeNull();
  cleanup();
  open({ keys: { days: 30, enough: true, keys: [] } });
  await screen.findByText(/この調子/);
});
