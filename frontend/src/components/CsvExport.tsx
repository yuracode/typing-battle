import { useState } from 'react';
import { hostHeaders } from '../utils/hostPin';

const PERIODS = [['today', '今日'], ['week', '今週'], ['all', '全期間']] as const;
const KINDS = [['summary', '学生ごとのまとめ'], ['detail', '1問ごとの記録']] as const;

/** 先生用：成績のCSVダウンロード */
export default function CsvExport() {
  const [period, setPeriod] = useState<string>('all');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // PIN をヘッダで送る必要があるため、リンクではなく fetch で取得してから保存する
  const download = async (kind: string, label: string) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/scores/export?kind=${kind}&period=${period}`, { headers: hostHeaders() });
      if (!res.ok) throw new Error('export failed');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      const today = new Date().toLocaleDateString('sv-SE'); // 2027-01-31 の形式
      a.download = `タイピング成績_${label}_${PERIODS.find(([p]) => p === period)![1]}_${today}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setError('CSVを取得できませんでした');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-slate-100 dark:bg-slate-700 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between text-sm text-slate-700 dark:text-slate-300">
        <label htmlFor="csv-period">📊 成績をCSVで保存</label>
        <select
          id="csv-period"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          className="bg-white dark:bg-slate-800 rounded-lg px-2 py-1 border border-slate-300 dark:border-slate-600"
        >
          {PERIODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <div className="flex gap-2">
        {KINDS.map(([kind, label]) => (
          <button
            key={kind}
            onClick={() => download(kind, label)}
            disabled={busy}
            className="flex-1 bg-slate-200 dark:bg-slate-600 hover:bg-slate-300 dark:hover:bg-slate-500 disabled:opacity-50 text-slate-700 dark:text-slate-200 font-bold py-2 rounded-lg transition-colors text-sm"
          >
            {label}
          </button>
        ))}
      </div>
      {error && <p className="text-red-400 text-sm">{error}</p>}
    </div>
  );
}
