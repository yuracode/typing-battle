import { useEffect, useState } from 'react';

interface WeakKeyData {
  days: number;
  enough: boolean;
  keys: { key: string; hits: number; misses: number }[];
}

const KEY_NAMES: Record<string, string> = { ' ': 'スペース', '\n': 'Enter', '\t': 'Tab' };

/** 苦手キー：打つべきだったキーごとに、ミスした割合の高い順 */
export default function WeakKeys({ userId }: { userId: string }) {
  const [data, setData] = useState<WeakKeyData | null>(null);

  useEffect(() => {
    fetch(`/api/scores/keys/${userId}`)
      .then((r) => { if (!r.ok) throw new Error('keys failed'); return r.json(); })
      .then(setData)
      .catch(() => {});
  }, [userId]);

  if (!data) return null;
  const rows = data.keys.map((k) => ({ ...k, rate: (k.misses / (k.hits + k.misses)) * 100 }));
  const max = Math.max(...rows.map((r) => r.rate));

  return (
    <section className="bg-white dark:bg-slate-800 rounded-2xl p-6 mb-6 space-y-3">
      <div>
        <h3 className="font-bold text-slate-700 dark:text-slate-300">🎯 苦手キー</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          そのキーを打つ場面でミスした割合（過去{data.days}日の練習と対戦）
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {data.enough ? 'ミスの多いキーはありません。この調子！' : 'もう少し打つと、苦手なキーがここに表示されます。'}
        </p>
      ) : (
        <table className="w-full text-sm text-slate-700 dark:text-slate-300">
          <thead className="text-xs text-slate-500 dark:text-slate-400">
            <tr>
              <th className="text-left font-normal w-24">キー</th>
              <th className="text-left font-normal">ミスの割合</th>
              <th className="text-right font-normal w-28">ミス / 打った回数</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="py-1">
                  <kbd className="inline-block min-w-[2rem] text-center font-mono font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-900 dark:text-white">
                    {KEY_NAMES[r.key] ?? r.key}
                  </kbd>
                </td>
                <td className="py-1">
                  <div className="flex items-center gap-2 pr-12">
                    <div
                      className="h-3 rounded-r bg-[#257de0] dark:bg-[#338ced]"
                      style={{ width: `${(r.rate / max) * 100}%`, minWidth: 2 }}
                    />
                    <span className="tabular-nums -mr-12 font-bold text-slate-900 dark:text-white">{Math.round(r.rate)}%</span>
                  </div>
                </td>
                <td className="py-1 text-right tabular-nums">{r.misses} / {r.hits + r.misses}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
