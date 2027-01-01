// 色は明暗それぞれの背景で、色覚の違いがあっても見分けやすいものを選んでいる（必ずチーム名も添えること）
export const TEAMS = [
  { name: '赤チーム', color: 'bg-[#ec4647] dark:bg-[#f0506a]' },
  { name: '青チーム', color: 'bg-[#257de0] dark:bg-[#338ced]' },
  { name: '緑チーム', color: 'bg-[#008a17] dark:bg-[#058a36]' },
  { name: '黄チーム', color: 'bg-[#f2a600] dark:bg-[#c79500]' },
];

export const teamName = (team: number) => TEAMS[team]?.name ?? `チーム${team + 1}`;

export interface TeamPlayer {
  team?: number | null;
  typedChars: number;
  currentTypedChars?: number;
}

export interface TeamStanding {
  team: number;
  members: number;
  average: number; // 1人あたりの打鍵数（小数第1位まで）
  rank: number;    // 同点は同じ順位
}

export function teamStandings(players: TeamPlayer[]): TeamStanding[] {
  const totals = new Map<number, { members: number; chars: number }>();
  for (const p of players) {
    if (p.team == null) continue;
    const t = totals.get(p.team) ?? { members: 0, chars: 0 };
    t.members++;
    t.chars += p.typedChars + (p.currentTypedChars ?? 0);
    totals.set(p.team, t);
  }
  const teams = [...totals]
    .map(([team, t]) => ({ team, members: t.members, average: Math.round((t.chars / t.members) * 10) / 10 }))
    .sort((a, b) => b.average - a.average || a.team - b.team);
  return teams.map((t) => ({ ...t, rank: teams.findIndex((o) => o.average === t.average) + 1 }));
}
