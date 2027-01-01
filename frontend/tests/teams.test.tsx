import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import ProgressBar from '../src/components/ProgressBar';
import Battle from '../src/pages/Battle';
import Result from '../src/pages/Result';
import { teamStandings } from '../src/utils/teams';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

const player = (nickname: string, team: number | null, typedChars: number, currentTypedChars = 0) => ({
  userId: nickname, nickname, team, typedChars, currentTypedChars,
  progress: 0, wpm: 0, accuracy: 100, finished: false, topicIndex: 0, completedCount: 0, rank: 1, kpm: 0,
});

test('人数が違っても1人あたりの平均で順位が決まり、同点は同じ順位になる', () => {
  expect(teamStandings([
    player('a', 0, 100), player('b', 0, 50, 10), // 平均80
    player('c', 1, 90),                         // 平均90
    player('d', 2, 80),                         // 平均80
  ])).toEqual([
    { team: 1, members: 1, average: 90, rank: 1 },
    { team: 0, members: 2, average: 80, rank: 2 },
    { team: 2, members: 1, average: 80, rank: 2 },
  ]);
  expect(teamStandings([player('a', null, 100)])).toEqual([]);
});

test('結果画面: チームの勝敗を表示し、個人戦では表示しない', () => {
  const show = (rankings: any[]) => render(<Result rankings={rankings} nickname="a" onReturnLobby={() => {}} />);
  show([player('a', 0, 100), player('b', 1, 50)]);
  expect(screen.getByText('🎉 赤チームの勝ち！')).toBeTruthy();
  cleanup();
  show([player('a', 0, 50), player('b', 1, 50)]);
  expect(screen.getByText('🤝 赤チーム・青チームが同点で1位！')).toBeTruthy();
  cleanup();
  show([player('a', null, 50), player('b', null, 50)]);
  expect(screen.queryByText(/チーム/)).toBeNull();
});

test('先生がチーム数を選べ、人数が足りないと開始できない', () => {
  window.history.replaceState(null, '', '/?host=1');
  const on: Record<string, (p?: any) => void> = {};
  const socket = {
    on: (e: string, f: any) => { on[e] = f; }, off: vi.fn(), emit: vi.fn(), io: { on: vi.fn(), off: vi.fn() },
  };
  render(<Battle socket={socket as any} nickname="先生" userId="t" onBack={() => {}} onFinish={() => {}} />);
  const start = () => screen.getByText('🚀 対戦スタート！') as HTMLButtonElement;
  act(() => on.players_update({ players: [player('a', null, 0)], teamCount: 0 }));
  expect(start().disabled).toBe(false);

  fireEvent.click(screen.getByText('2チーム'));
  expect(socket.emit).toHaveBeenLastCalledWith('set_teams', { teamCount: 2 });
  act(() => on.players_update({ players: [player('a', 0, 0)], teamCount: 2 }));
  expect(start().disabled).toBe(true);
  act(() => on.players_update({ players: [player('a', 0, 0), player('b', 1, 0)], teamCount: 2 }));
  expect(start().disabled).toBe(false);
  expect(screen.getByText('赤チーム')).toBeTruthy();
});

test('対戦中の順位は、結果発表と同じく打鍵数で決まる', () => {
  const { container } = render(<ProgressBar myNickname="" totalTopics={45} players={[
    { ...player('短い問題を2問', null, 20), completedCount: 2 }, { ...player('長い問題の途中', null, 0, 50), progress: 90 },
  ]} />);
  expect(container.textContent).toMatch(/1位 長い問題の途中.*50 打.*2位 短い問題を2問.*20 打/);
});
