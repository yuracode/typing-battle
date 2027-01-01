import { useEffect, useState } from 'react';
import TopicFilterBar, { TopicFilterValue } from '../components/TopicFilter';

interface RankingEntry {
  rank: number;
  nickname: string;
  value: number;
  games: number;
  accuracy: number | null;
  isMe: boolean;
}

interface RankingData {
  entries: RankingEntry[];
  me: RankingEntry | null;
  total: number;
  minChars: number;
}

interface Props {
  userId?: string;
  onBack: () => void;
}

const medalEmoji = ['🥇', '🥈', '🥉'];

type RankSort = 'chars' | 'kpm' | 'accuracy' | 'wins';
type Period = 'today' | 'week' | 'all';

const SORTS: Record<RankSort, { label: string; unit: string; tab: string; text: string }> = {
  chars:    { label: '総打鍵数', unit: ' 打',    tab: 'bg-sky-600',     text: 'text-sky-400' },
  kpm:      { label: '打鍵/分',  unit: ' 打/分', tab: 'bg-amber-600',   text: 'text-amber-400' },
  accuracy: { label: '正確率',   unit: '%',      tab: 'bg-emerald-600', text: 'text-emerald-400' },
  wins:     { label: '対戦勝利', unit: ' 勝',    tab: 'bg-purple-600',  text: 'text-purple-400' },
};

const PERIODS: { key: Period; label: string }[] = [
  { key: 'today', label: '今日' },
  { key: 'week', label: '今週' },
  { key: 'all', label: '全期間' },
];

const tabClass = (active: boolean, color: string) =>
  `text-xs px-3 py-1.5 rounded-lg font-bold transition-colors ${
    active ? `${color} text-white` : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-600'
  }`;

export default function Ranking({ userId, onBack }: Props) {
  const [data, setData] = useState<RankingData | null>(null);
  const [failed, setFailed] = useState(false);
  const [sortBy, setSortBy] = useState<RankSort>('chars');
  const [period, setPeriod] = useState<Period>('all');
  const [language, setLanguage] = useState<TopicFilterValue>('all');

  useEffect(() => {
    let stale = false; // 素早く切り替えたとき、古い応答で上書きしない
    setData(null);
    setFailed(false);
    const params = new URLSearchParams({ sort: sortBy, period, language });
    if (userId) params.set('userId', userId);
    fetch(`/api/scores/ranking?${params}`)
      .then((r) => { if (!r.ok) throw new Error('ranking failed'); return r.json(); })
      .then((d: RankingData) => { if (!stale) setData(d); })
      .catch(() => { if (!stale) setFailed(true); });
    return () => { stale = true; };
  }, [sortBy, period, language, userId]);

  const { unit, text } = SORTS[sortBy];
  const rankLabel = (rank: number) => medalEmoji[rank - 1] ?? `${rank}位`;
  const games = (n: number) => (sortBy === 'wins' ? `${n}戦` : `${n}回プレイ`);

  const note =
    sortBy === 'accuracy' ? `合計${data?.minChars ?? 200}打以上の人が対象です` :
    sortBy === 'kpm' ? `1お題${data?.minChars ?? 20}打以上の記録が対象です` :
    sortBy === 'wins' ? '2人以上の対戦が対象です（テーマでの絞り込みはできません）' :
    '練習モードの合計です';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 p-6 max-w-2xl mx-auto">
      {/* ヘッダー */}
      <div className="flex items-center justify-between mb-6">
        <button
          onClick={onBack}
          className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors text-sm"
        >
          ← 戻る
        </button>
        <h2 className="text-2xl font-bold text-yellow-400">🏆 ランキング</h2>
      </div>

      {/* 自分の順位（ログイン済みの場合。30位より下でも表示） */}
      {userId && data && (
        <div className="bg-sky-100/80 dark:bg-sky-600/20 border border-sky-400 dark:border-sky-500 rounded-2xl p-4 mb-6 flex items-center justify-between">
          {data.me ? (
            <>
              <div className="flex items-center gap-3">
                <span className="text-2xl">{rankLabel(data.me.rank)}</span>
                <div>
                  <p className="text-slate-500 dark:text-slate-400 text-xs">あなたの順位（{data.total}人中）</p>
                  <p className="text-sky-600 dark:text-sky-300 font-bold">{data.me.nickname}</p>
                </div>
              </div>
              <div className="text-right">
                <p className={`${text} font-bold text-xl`}>{data.me.value}{unit}</p>
                <p className="text-slate-500 dark:text-slate-400 text-xs">{games(data.me.games)}</p>
              </div>
            </>
          ) : (
            <p className="text-slate-600 dark:text-slate-300 text-sm">この条件では、あなたの記録はまだランキングに入っていません</p>
          )}
        </div>
      )}

      <div className="bg-white dark:bg-slate-800 rounded-2xl p-6">
        {/* 切り替え */}
        <div className="space-y-3 mb-4">
          <div className="flex flex-wrap gap-1">
            {(Object.keys(SORTS) as RankSort[]).map((key) => (
              <button key={key} onClick={() => setSortBy(key)} className={tabClass(sortBy === key, SORTS[key].tab)}>
                {SORTS[key].label}順
              </button>
            ))}
          </div>
          <div className="flex gap-1">
            {PERIODS.map(({ key, label }) => (
              <button key={key} onClick={() => setPeriod(key)} className={tabClass(period === key, 'bg-slate-500')}>
                {label}
              </button>
            ))}
          </div>
          {sortBy !== 'wins' && <TopicFilterBar value={language} onChange={setLanguage} />}
          <p className="text-slate-400 dark:text-slate-500 text-xs">{note}</p>
        </div>

        {failed ? (
          <p className="text-red-400 text-center py-8">ランキングを取得できませんでした</p>
        ) : !data ? (
          <p className="text-slate-400 dark:text-slate-500 text-center py-8">読み込み中...</p>
        ) : data.entries.length === 0 ? (
          <p className="text-slate-400 dark:text-slate-500 text-center py-8">まだ記録がありません</p>
        ) : (
          <div className="space-y-2">
            {data.entries.map((r) => (
              <div
                key={r.nickname}
                className={`flex items-center justify-between rounded-lg px-4 py-3 ${
                  r.isMe
                    ? 'bg-sky-100/80 dark:bg-sky-600/30 border border-sky-400 dark:border-sky-500'
                    : 'bg-slate-100 dark:bg-slate-700'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="text-xl w-8 text-center">
                    {medalEmoji[r.rank - 1] ?? <span className="text-slate-500 dark:text-slate-400 text-base">{r.rank}</span>}
                  </span>
                  <span className={`font-semibold ${r.isMe ? 'text-sky-600 dark:text-sky-300' : 'text-slate-900 dark:text-white'}`}>
                    {r.nickname}{r.isMe && ' 👤'}
                  </span>
                </div>
                <div className="text-right">
                  <p className={`font-bold ${text}`}>{r.value}{unit}</p>
                  <p className="text-slate-500 dark:text-slate-400 text-xs">
                    {sortBy !== 'accuracy' && r.accuracy !== null && `正確率 ${r.accuracy}% · `}{games(r.games)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
