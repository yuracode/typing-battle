import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import HostGate from '../src/components/HostGate';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

test('正しいPINを入れるまで表示せず、リロード後は入力不要', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
    const secret = decodeURIComponent(init.headers['x-host-pin']);
    if (secret === 'locked') return { ok: false, status: 429, json: async () => ({ error: '1分ほど待って' }) };
    const ok = secret === '正解pin' || secret === 'token';
    return { ok, status: ok ? 200 : 401, json: async () => ({ token: 'token' }) };
  }));
  const gate = <HostGate><p>先生画面</p></HostGate>;
  render(gate);
  const submit = (pin: string) => {
    fireEvent.change(screen.getByLabelText(/先生用PIN/), { target: { value: pin } });
    fireEvent.click(screen.getByText('ログイン'));
  };
  submit('wrong');
  await screen.findByText('PINが違います');
  expect(screen.queryByText('先生画面')).toBeNull();
  submit('locked');
  await screen.findByText('1分ほど待って');
  submit('正解pin');
  await screen.findByText('先生画面');
  expect(Object.values({ ...sessionStorage })).toEqual(['token']); // PINそのものは残さない

  cleanup(); // リロード相当
  render(gate);
  await screen.findByText('先生画面');
});
