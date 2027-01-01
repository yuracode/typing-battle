// 先生用PIN。共用PCに残らないよう、タブを閉じると消える sessionStorage に置く
const KEY = 'typing_battle_host_pin';

/** URL に ?host=1 が付いているか（画面の出し分け用。権限はサーバーが PIN で確認する） */
export const isHostUrl = () => new URLSearchParams(window.location.search).get('host') === '1';

export const getHostPin = () => sessionStorage.getItem(KEY) ?? '';

export const hostHeaders = () => ({ 'x-host-pin': encodeURIComponent(getHostPin()) });

/** PIN をサーバーに確認し、正しければ保存する。通信できないときは例外を投げる */
export async function verifyHostPin(pin: string): Promise<boolean> {
  const res = await fetch('/api/host/verify', {
    method: 'POST',
    headers: { 'x-host-pin': encodeURIComponent(pin) },
  });
  if (res.status === 401) {
    sessionStorage.removeItem(KEY);
    return false;
  }
  if (!res.ok) throw new Error('verify failed');
  sessionStorage.setItem(KEY, pin);
  return true;
}
