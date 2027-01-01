// 先生であることを示す合言葉（PINでログインすると届く）。共用PCに残らないよう、タブを閉じると消える sessionStorage に置く
const KEY = 'typing_battle_host_pin';

/** URL に ?host=1 が付いているか（画面の出し分け用。権限はサーバーが PIN で確認する） */
export const isHostUrl = () => new URLSearchParams(window.location.search).get('host') === '1';

export const getHostPin = () => sessionStorage.getItem(KEY) ?? '';

export const hostHeaders = () => ({ 'x-host-pin': encodeURIComponent(getHostPin()) });

/**
 * PIN（または保存済みの合言葉）をサーバーに確認し、正しければ合言葉を保存する。
 * 断られたら理由を返し、通信できないときは例外を投げる。
 */
export async function verifyHostPin(pin: string): Promise<string | null> {
  const res = await fetch('/api/host/verify', {
    method: 'POST',
    headers: { 'x-host-pin': encodeURIComponent(pin) },
  });
  if (res.status === 401) {
    sessionStorage.removeItem(KEY);
    return 'PINが違います';
  }
  if (res.status === 429) return (await res.json()).error;
  if (!res.ok) throw new Error('verify failed');
  sessionStorage.setItem(KEY, (await res.json()).token);
  return null;
}
