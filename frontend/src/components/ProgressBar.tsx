import { PlayerProgress } from '../types';
import { TeamBadge } from './TeamBoard';

interface Props {
  players: PlayerProgress[];
  myNickname: string;
  totalTopics?: number;
}

export default function ProgressBar({ players, myNickname, totalTopics = 1 }: Props) {
  // 結果発表と同じ決め方で並べる（打鍵数 → 完了数 → 速さ。backend の endBattle と合わせる）
  const chars = (p: PlayerProgress) => (p.typedChars ?? 0) + (p.currentTypedChars ?? 0);
  const sorted = [...players].sort(
    (a, b) => chars(b) - chars(a) || (b.completedCount ?? 0) - (a.completedCount ?? 0) || b.wpm - a.wpm
  );
  const max = sorted.length > 0 ? chars(sorted[0]) : 0;

  return (
    <div className="space-y-3">
      {sorted.map((p, i) => {
        const completed = p.completedCount ?? 0;

        return (
          <div key={p.nickname} className="space-y-1">
            <div className="flex justify-between text-sm">
              <span className={`font-semibold ${p.nickname === myNickname ? 'text-sky-400' : 'text-slate-700 dark:text-slate-300'}`}>
                {i + 1}位 {p.nickname}
                {p.nickname === myNickname && ' 👤'}
                {p.finished && ' ✅'}
                <TeamBadge team={p.team} className="ml-2" />
              </span>
              <span className="text-slate-500 dark:text-slate-400 text-xs">
                {totalTopics > 1 && (
                  <span className="mr-2 text-emerald-400 font-bold">{completed}/{totalTopics}問</span>
                )}
                {chars(p)} 打
              </span>
            </div>
            <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-3">
              <div
                className={`h-3 rounded-full transition-all duration-200 ${
                  p.nickname === myNickname ? 'bg-sky-400' : 'bg-emerald-500'
                } ${p.finished ? 'opacity-60' : ''}`}
                style={{ width: `${max > 0 ? (chars(p) / max) * 100 : 0}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
