import { useEffect, useMemo, useState } from 'react';
import { themeLabel } from './TopicFilter';
import LineChart from './LineChart';

interface GrowthRow {
  day: string;
  theme: string;
  chars: number;
  kpm: number;
  accuracy: number;
}

/** 0 から始まり、最大値を含むきりのよい目盛り */
function kpmTicks(max: number): number[] {
  const step = [10, 20, 50, 100, 200, 500, 1000].find((s) => s * 4 >= max) ?? 2000;
  const count = Math.max(1, Math.ceil(max / step));
  return Array.from({ length: count + 1 }, (_, i) => i * step);
}

/** 正確率は100%付近に集まるので、下端を記録に合わせて切り上げる */
function accuracyTicks(min: number): number[] {
  const bottom = Math.min(90, Math.floor(min / 10) * 10);
  return [bottom, (bottom + 100) / 2, 100];
}

/** 成長グラフ：練習の速さと正確率を1日ごとに表示 */
export default function Growth({ userId }: { userId: string }) {
  const [rows, setRows] = useState<GrowthRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/scores/growth/${userId}`)
      .then((r) => r.json())
      .then((data) => setRows(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, [userId]);

  // 記録のあるテーマを、よく練習している順に並べる
  const themes = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const r of rows) totals[r.theme] = (totals[r.theme] ?? 0) + r.chars;
    return Object.keys(totals).sort((a, b) => totals[b] - totals[a]);
  }, [rows]);
  const theme = selected ?? themes[0];
  const shown = useMemo(() => rows.filter((r) => r.theme === theme), [rows, theme]);
  const kpm = useMemo(() => shown.map((r) => ({ day: r.day, value: r.kpm })), [shown]);
  const accuracy = useMemo(() => shown.map((r) => ({ day: r.day, value: r.accuracy })), [shown]);

  if (shown.length === 0) return null;

  return (
    <section className="bg-white dark:bg-slate-800 rounded-2xl p-6 mb-6 space-y-4">
      <div>
        <h3 className="font-bold text-slate-700 dark:text-slate-300">📈 成長グラフ</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">練習モードの1日ごとの平均（過去90日）</p>
      </div>
      {themes.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {themes.map((t) => (
            <button
              key={t}
              onClick={() => setSelected(t)}
              aria-pressed={t === theme}
              className={`text-xs px-3 py-1.5 rounded-lg font-bold transition-colors ${
                t === theme ? 'bg-sky-600 text-white' : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-600'
              }`}
            >
              {themeLabel(t)}
            </button>
          ))}
        </div>
      )}
      <div className="grid md:grid-cols-2 gap-6">
        <LineChart title="速さ" unit="打/分" points={kpm} ticks={kpmTicks(Math.max(...kpm.map((p) => p.value)))} />
        <LineChart title="正確率" unit="%" points={accuracy} ticks={accuracyTicks(Math.min(...accuracy.map((p) => p.value)))} />
      </div>
      {shown.length === 1 && (
        <p className="text-sm text-slate-500 dark:text-slate-400">別の日にも練習すると、線でつながって伸びが見えるようになります。</p>
      )}
      <details className="text-sm text-slate-700 dark:text-slate-300">
        <summary className="cursor-pointer text-xs text-slate-500 dark:text-slate-400">数字で見る</summary>
        <table className="mt-2 w-full text-right tabular-nums">
          <thead className="text-xs text-slate-500 dark:text-slate-400">
            <tr><th className="text-left font-normal">日付</th><th className="font-normal">打鍵数</th><th className="font-normal">打/分</th><th className="font-normal">正確率</th></tr>
          </thead>
          <tbody>
            {[...shown].reverse().map((r) => (
              <tr key={r.day}><td className="text-left">{r.day}</td><td>{r.chars}</td><td>{r.kpm}</td><td>{r.accuracy}%</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
