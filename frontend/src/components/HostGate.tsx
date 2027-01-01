import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { getHostPin, verifyHostPin } from '../utils/hostPin';

/** 先生用PINが確認できるまで中身を表示しない */
export default function HostGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'checking' | 'input' | 'ok'>(getHostPin() ? 'checking' : 'input');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const check = async (value: string) => {
    setError('');
    try {
      const reason = await verifyHostPin(value);
      if (reason === null) { setStatus('ok'); return; }
      setError(reason);
    } catch {
      setError('サーバーに接続できません');
    }
    setStatus('input');
  };

  // リロード時は保存済みの PIN を確認し直す
  useEffect(() => {
    const saved = getHostPin();
    if (saved) void check(saved);
  }, []);

  if (status === 'ok') return <>{children}</>;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (pin.trim()) void check(pin.trim());
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 flex items-center justify-center p-6">
      {status === 'checking' ? (
        <p className="text-slate-500 dark:text-slate-400">確認中...</p>
      ) : (
        <form onSubmit={handleSubmit} className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl p-10 w-full max-w-sm space-y-4">
          <h1 className="text-2xl font-bold text-center text-sky-400">🔑 先生用ログイン</h1>
          <label htmlFor="host-pin" className="block text-sm text-slate-700 dark:text-slate-300">
            先生用PIN（サーバーの起動画面、または backend/.env で確認）
          </label>
          <input
            id="host-pin"
            type="password"
            value={pin}
            onChange={(e) => { setPin(e.target.value); setError(''); }}
            autoComplete="off"
            autoFocus
            className="w-full bg-slate-100 dark:bg-slate-700 text-slate-900 dark:text-white px-4 py-3 rounded-lg border border-slate-300 dark:border-slate-600 focus:border-sky-400 focus:outline-none text-lg"
          />
          {error && <p className="text-red-400 text-sm">{error}</p>}
          <button type="submit" className="w-full bg-sky-600 hover:bg-sky-500 text-white font-bold py-3 rounded-xl transition-colors">
            ログイン
          </button>
        </form>
      )}
    </div>
  );
}
