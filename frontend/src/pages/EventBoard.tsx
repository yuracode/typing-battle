import { useEffect, useState } from 'react';
import { hostHeaders, isHostUrl } from '../utils/hostPin';
import { EventRank, RANK_STYLE, RANK_THRESHOLDS } from '../event/config';

interface Row {
  id: number;
  nickname: string;
  total_score: number;
  rank: EventRank;
  typed_chars: number;
  mistakes: number;
  created_at: string;
}

interface Props {
  onBack?: () => void;
}

const medal = ['🥇', '🥈', '🥉'];
const POLL_MS = 5000;

/** 投影用ランキング（?event=board）。5秒ごとに自動更新 */
export default function EventBoard({ onBack }: Props) {
  const isHost = isHostUrl();
  const [rows, setRows] = useState<Row[]>([]);
  const [confirm, setConfirm] = useState(false);

  const load = async () => {
    try {
      const res = await fetch('/api/event/results');
      const data = await res.json();
      setRows(Array.isArray(data) ? data : []);
    } catch {}
  };

  useEffect(() => {
    load();
    const id = setInterval(load, POLL_MS);
    return () => clearInterval(id);
  }, []);

  const handleDeleteAll = async () => {
    setConfirm(false);
    try {
      const res = await fetch('/api/event/results', { method: 'DELETE', headers: hostHeaders() });
      if (!res.ok) throw new Error('delete failed');
      const data = await res.json();
      alert(`✅ ${data.deleted} 件を削除しました`);
      load();
    } catch {
      alert('❌ 削除に失敗しました');
    }
  };

  const counts = RANK_THRESHOLDS.map((t) => ({
    rank: t.rank,
    n: rows.filter((r) => r.rank === t.rank).length,
  }));

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 p-8 max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-4xl font-bold text-yellow-400">🏆 タイピングチャレンジ ランキング</h1>
        {onBack && (
          <button onClick={onBack} className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-sm">
            ← 戻る
          </button>
        )}
      </div>

      {/* ランク分布 */}
      <div className="grid grid-cols-4 gap-3">
        {counts.map(({ rank, n }) => (
          <div key={rank} className="bg-white dark:bg-slate-800 rounded-xl p-4 text-center shadow">
            <div className={`text-5xl font-black ${RANK_STYLE[rank].color}`}>{rank}</div>
            <div className="text-slate-500 dark:text-slate-400 text-sm mt-1">{n} 人</div>
          </div>
        ))}
      </div>

      {/* ランキング */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 shadow space-y-2">
        <p className="text-slate-500 dark:text-slate-400 text-sm">参加者 {rows.length} 名（5秒ごとに更新）</p>
        {rows.length === 0 && (
          <p className="text-center text-slate-400 py-10">まだ記録がありません</p>
        )}
        {rows.map((r, i) => (
          <div
            key={r.id}
            className={`flex items-center justify-between rounded-lg px-4 py-3 ${
              i < 3 ? 'bg-yellow-50 dark:bg-yellow-900/20' : 'bg-slate-100 dark:bg-slate-700'
            }`}
          >
            <div className="flex items-center gap-4">
              <span className="text-2xl w-10 text-center">{medal[i] ?? <span className="text-base text-slate-400">{i + 1}</span>}</span>
              <span className={`text-3xl font-black w-10 ${RANK_STYLE[r.rank].color}`}>{r.rank}</span>
              <span className="text-xl font-semibold text-slate-900 dark:text-white">{r.nickname}</span>
            </div>
            <div className="text-right">
              <span className="text-2xl font-bold text-sky-400">{r.total_score}</span>
              <span className="text-slate-500 dark:text-slate-400 text-sm ml-3">{r.typed_chars} 打 · ミス {r.mistakes}</span>
            </div>
          </div>
        ))}
      </div>

      {/* 先生用 */}
      {isHost && (
        <div className="border-t border-slate-200 dark:border-slate-700 pt-4">
          {!confirm ? (
            <button
              onClick={() => setConfirm(true)}
              className="text-red-500 dark:text-red-400 text-sm underline hover:no-underline"
            >
              🗑 イベント記録を全削除
            </button>
          ) : (
            <div className="flex items-center gap-3 text-sm">
              <span className="text-red-500 dark:text-red-300 font-bold">本当に全削除しますか？（元に戻せません）</span>
              <button onClick={handleDeleteAll} className="bg-red-700 hover:bg-red-600 text-white font-bold px-4 py-1.5 rounded-lg">削除する</button>
              <button onClick={() => setConfirm(false)} className="bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-200 px-4 py-1.5 rounded-lg">キャンセル</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
