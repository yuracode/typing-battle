/** チーム戦で選べるチーム数（0 は個人戦） */
export const TEAM_COUNTS = [0, 2, 3, 4];

export interface TeamMember {
  team?: number | null; // 0 始まり。個人戦では null
}

/**
 * 人数の差が1人以内になるようにチームを割り当てる。
 * 決まっているチームはなるべく変えず、差が開いたときだけ後から参加した人を移す。
 */
export function balanceTeams(players: TeamMember[], teamCount: number) {
  if (!teamCount) {
    for (const p of players) p.team = null;
    return;
  }
  const teams: TeamMember[][] = Array.from({ length: teamCount }, () => []);
  const smallest = () => teams.reduce((a, b) => (b.length < a.length ? b : a));
  const largest = () => teams.reduce((a, b) => (b.length > a.length ? b : a));

  const unassigned = players.filter((p) => {
    const team = teams[p.team ?? -1];
    team?.push(p);
    return !team;
  });
  for (const p of unassigned) smallest().push(p);
  while (largest().length - smallest().length > 1) smallest().push(largest().pop()!);
  teams.forEach((members, i) => members.forEach((p) => { p.team = i; }));
}
