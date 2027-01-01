import { TEAMS, teamName, TeamPlayer, teamStandings } from '../utils/teams';

/** チーム色の印とチーム名。個人戦（team なし）では何も出さない */
export function TeamBadge({ team, className = '' }: { team?: number | null; className?: string }) {
  if (team == null) return null;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap ${className}`}>
      <span className={`w-2.5 h-2.5 rounded-full ${TEAMS[team]?.color}`} />
      {teamName(team)}
    </span>
  );
}

/** チームごとの順位（1人あたりの平均打鍵数） */
export default function TeamBoard({ players, myTeam }: { players: TeamPlayer[]; myTeam?: number | null }) {
  const standings = teamStandings(players);
  const max = standings[0]?.average ?? 0;

  return (
    <section className="space-y-3">
      <h3 className="font-bold text-slate-700 dark:text-slate-300">
        🏁 チームの順位 <span className="text-xs font-normal text-slate-500 dark:text-slate-400">1人あたりの平均打鍵数</span>
      </h3>
      {standings.map((t) => (
        <div key={t.team} className="space-y-1">
          <div className="flex justify-between items-baseline gap-2 text-sm">
            <span className="text-slate-700 dark:text-slate-300 font-bold whitespace-nowrap">
              {max > 0 && `${t.rank}位 `}
              {teamName(t.team)}
              {t.team === myTeam && <span className="ml-1 text-xs text-sky-600 dark:text-sky-400">あなたのチーム</span>}
            </span>
            <span className="text-slate-900 dark:text-white font-bold whitespace-nowrap">
              {t.average.toFixed(1)} 打
              <span className="ml-1 text-xs font-normal text-slate-500 dark:text-slate-400">{t.members}名</span>
            </span>
          </div>
          <div className="w-full bg-slate-200 dark:bg-slate-700 rounded h-3">
            <div
              className={`h-3 rounded transition-all duration-200 ${TEAMS[t.team]?.color}`}
              style={{ width: `${max > 0 ? (t.average / max) * 100 : 0}%` }}
            />
          </div>
        </div>
      ))}
    </section>
  );
}
