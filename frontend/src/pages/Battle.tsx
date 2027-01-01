import { useEffect, useRef, useState } from 'react';
import { Socket } from 'socket.io-client';
import { Problem, PlayerProgress, BattleRanking } from '../types';
import TypingInput from '../components/TypingInput';
import ProgressBar from '../components/ProgressBar';
import TeamBoard, { TeamBadge } from '../components/TeamBoard';
import Countdown from '../components/Countdown';
import TopicFilterBar, { TopicFilterValue, filterToTopicFilter, topicLabel } from '../components/TopicFilter';
import { getHostPin, isHostUrl } from '../utils/hostPin';
import { useKeyStats } from '../hooks/useKeyStats';
import { toHiragana } from '../utils/romajiEngine';

interface Props {
  socket: Socket;
  nickname: string;
  userId: string;
  onBack: () => void;
  onFinish: (rankings: BattleRanking[]) => void;
}

/** お題が出てからスキップできるまでの秒数（backend/src/socket/battleHandler.ts と合わせる） */
const SKIP_AFTER_SEC = 10;

type Phase = 'lobby' | 'countdown' | 'battle' | 'done';

export default function Battle({ socket, nickname, userId, onBack, onFinish }: Props) {
  const isHost = isHostUrl();

  const [phase, setPhase] = useState<Phase>('lobby');
  const [lobbyPlayers, setLobbyPlayers] = useState<PlayerProgress[]>([]);
  const [teamCount, setTeamCount] = useState(0); // 0 は個人戦
  const [countdown, setCountdown] = useState(3);
  const [topicFilter, setTopicFilter] = useState<TopicFilterValue>('all');
  const [timeLimitSec, setTimeLimitSec] = useState(180);
  const [battleError, setBattleError] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [totalTopics, setTotalTopics] = useState(1);
  const [currentTopicIndex, setCurrentTopicIndex] = useState(0);
  const [timeLimit, setTimeLimit] = useState(180);
  const [players, setPlayers] = useState<PlayerProgress[]>([]);
  const [startTime, setStartTime] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const battleStartTimeRef = useRef<number | null>(null);
  const [myFinished, setMyFinished] = useState(false);
  // 現在のお題の打鍵状況（スキップ時に送る）
  const currentTypingRef = useRef({ typedChars: 0, mistakes: 0 });

  const { recordKey, flushKeys } = useKeyStats(socket, userId, currentTopicIndex);

  const doJoin = () =>
    socket.emit('join_battle', { nickname, userId, isHost, ...(isHost && { hostPin: getHostPin() }) });

  useEffect(() => {
    doJoin();
    socket.io.on('reconnect', doJoin);

    socket.on('battle_error', ({ message }: { message: string }) => {
      setBattleError(message);
    });

    socket.on('players_update', ({ players: pl, teamCount: tc }: { players: PlayerProgress[]; teamCount?: number }) => {
      setLobbyPlayers(pl);
      setTeamCount(tc ?? 0);
      setBattleError(null);
    });

    socket.on('battle_countdown', ({ count }: { count: number }) => {
      setPhase('countdown');
      setCountdown(count);
    });

    socket.on('battle_start', ({ topic, totalTopics: tt, timeLimit: tl, elapsedMs = 0, players: pl }: { topic: Problem; totalTopics: number; timeLimit: number; elapsedMs?: number; players?: PlayerProgress[] }) => {
      if (pl) setPlayers(pl);
      setProblem(topic);
      setTotalTopics(tt);
      setCurrentTopicIndex(0);
      setTimeLimit(tl);
      setPhase('battle');
      const now = Date.now();
      battleStartTimeRef.current = now - elapsedMs; // 途中から戻った場合も残り時間を合わせる
      setStartTime(now);
      setMyFinished(false);
      currentTypingRef.current = { typedChars: 0, mistakes: 0 };
    });

    // 次の問題
    socket.on('next_topic', ({ topic, topicIndex, totalTopics: tt }: { topic: Problem; topicIndex: number; totalTopics: number }) => {
      setProblem(topic);
      setCurrentTopicIndex(topicIndex);
      setTotalTopics(tt);
      setMyFinished(false);
      setStartTime(Date.now());
      currentTypingRef.current = { typedChars: 0, mistakes: 0 };
    });

    socket.on('skip_rejected', () => setMyFinished(false));

    socket.on('progress_update', ({ players: pl }: { players: PlayerProgress[] }) => {
      setPlayers(pl);
    });

    socket.on('battle_end', ({ rankings }: { rankings: BattleRanking[] }) => {
      setPhase('done');
      onFinish(rankings);
    });

    return () => {
      socket.io.off('reconnect', doJoin);
      socket.off('battle_error');
      socket.off('players_update');
      socket.off('battle_countdown');
      socket.off('battle_start');
      socket.off('next_topic');
      socket.off('skip_rejected');
      socket.off('progress_update');
      socket.off('battle_end');
    };
  }, []);

  // 経過時間タイマー（battle_start 時のみリセット、次の問題では継続）
  useEffect(() => {
    if (phase !== 'battle') return;
    const base = battleStartTimeRef.current ?? Date.now();
    setElapsed(Math.floor((Date.now() - base) / 1000));
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - base) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [phase]);

  const lastProgressRef = useRef<number>(0);
  const progressTimerRef = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(progressTimerRef.current), []);
  const handleProgress = (progress: number, _wpm: number, typedChars: number, mistakes: number) => {
    currentTypingRef.current = { typedChars, mistakes };
    // 送信は0.2秒に1回まで。間に打った分も後から送り、時間切れの直前の打鍵を取りこぼさない
    clearTimeout(progressTimerRef.current);
    const send = () => {
      lastProgressRef.current = Date.now();
      socket.emit('typing_progress', { progress, typedChars, mistakes });
    };
    const wait = lastProgressRef.current + 200 - Date.now();
    if (wait <= 0) send();
    else progressTimerRef.current = setTimeout(send, wait);
  };

  const handleComplete = (_wpm: number, _accuracy: number, durationMs?: number, mistakes?: number, typedChars?: number) => {
    if (myFinished) return;
    flushKeys();
    clearTimeout(progressTimerRef.current); // 終えたお題の途中経過を後から送らない
    setMyFinished(true); // 次の問題が届くまで一時的に無効化
    socket.emit('typing_complete', { typedChars: typedChars ?? 0, mistakes: mistakes ?? 0, durationMs: durationMs ?? 0 });
  };

  const handleSkip = () => {
    if (myFinished) return;
    flushKeys();
    clearTimeout(progressTimerRef.current);
    setMyFinished(true);
    socket.emit('skip_topic', currentTypingRef.current);
  };

  const handleStartBattle = () => {
    socket.emit('start_battle', { topicFilter: filterToTopicFilter(topicFilter), timeLimit: timeLimitSec });
  };

  const handleSetTeams = (count: number) => socket.emit('set_teams', { teamCount: count });

  const handleForceEnd = () => {
    socket.emit('force_end_battle');
  };

  const typingMode = problem?.type === 'japanese' ? 'romaji' : 'direct';
  const targetText = problem
    ? problem.type === 'japanese' && problem.furigana
      ? toHiragana(problem.furigana)
      : problem.content
    : '';

  const isTeamBattle = players.some((p) => p.team != null);
  const myTeam = (phase === 'battle' ? players : lobbyPlayers).find((p) => p.nickname === nickname)?.team;

  const lobbyCard = (p: PlayerProgress) => (
    <div key={p.userId} className={`rounded-lg px-3 py-2 text-sm text-center ${
      p.nickname === nickname ? 'bg-sky-600 text-white font-bold' : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
    }`}>
      {p.nickname === nickname ? '👤 ' : ''}{p.nickname}
    </div>
  );

  const remaining = Math.max(0, timeLimit - elapsed);

  // elapsed の更新（1秒ごと）に合わせて数え直される
  const skipWait = startTime ? Math.max(0, Math.ceil(SKIP_AFTER_SEC - (Date.now() - startTime) / 1000)) : SKIP_AFTER_SEC;

  // 問題番号バッジ
  const topicBadge = totalTopics > 1
    ? `問${currentTopicIndex + 1}/${totalTopics}`
    : null;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 p-6 max-w-5xl mx-auto">
      {phase === 'countdown' && <Countdown count={countdown} />}

      {/* ヘッダー */}
      <div className="flex items-center justify-between mb-6">
        {phase === 'lobby' && (
          <button onClick={onBack} className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors text-sm">
            ← ロビーへ戻る
          </button>
        )}
        <div className="ml-auto text-slate-700 dark:text-slate-300 text-sm">
          ⚔️ <span className="text-emerald-400 font-bold">{nickname}</span>
          {!isHost && <TeamBadge team={myTeam} className="ml-2" />}
          {isHost && <span className="ml-2 text-xs bg-yellow-600 text-yellow-100 px-2 py-0.5 rounded-full">先生</span>}
        </div>
      </div>

      {/* ロビー待機 */}
      {phase === 'lobby' && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-8 space-y-6">
          {battleError && (
            <div className="bg-red-100 dark:bg-red-900/50 border border-red-400 dark:border-red-500 rounded-xl px-4 py-3 text-red-600 dark:text-red-300 text-sm">
              ⚠️ {battleError}
              <button
                onClick={() => { setBattleError(null); doJoin(); }}
                className="ml-3 underline hover:no-underline"
              >
                再試行
              </button>
            </div>
          )}
          <h2 className="text-2xl font-bold text-center text-emerald-400">⚔️ 対戦ロビー</h2>

          <div className="space-y-2">
            <p className="text-slate-700 dark:text-slate-300 font-semibold">参加者 ({lobbyPlayers.length}名)</p>
            {teamCount > 0 ? (
              <div className="grid grid-cols-2 sm:grid-flow-col sm:auto-cols-fr sm:grid-cols-none gap-3">
                {Array.from({ length: teamCount }, (_, team) => {
                  const members = lobbyPlayers.filter((p) => p.team === team);
                  return (
                    <div key={team} className="space-y-2">
                      <p className="text-sm"><TeamBadge team={team} /> <span className="text-slate-500 dark:text-slate-400">{members.length}名</span></p>
                      {members.map(lobbyCard)}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{lobbyPlayers.map(lobbyCard)}</div>
            )}
          </div>

          {isHost ? (
            <div className="space-y-4">
              <div className="bg-slate-200/60 dark:bg-slate-700/50 rounded-xl p-4 space-y-2">
                <p className="text-slate-500 dark:text-slate-400 text-xs">テーマを選択（選択したテーマの全問題をシャッフルして出題）</p>
                <TopicFilterBar withCategories value={topicFilter} onChange={setTopicFilter} />
              </div>
              <div className="bg-slate-200/60 dark:bg-slate-700/50 rounded-xl p-4 space-y-2">
                <p className="text-slate-500 dark:text-slate-400 text-xs">制限時間を選択</p>
                <div className="flex gap-2">
                  {([60, 180, 300, 600] as const).map((sec) => (
                    <button
                      key={sec}
                      onClick={() => setTimeLimitSec(sec)}
                      className={`flex-1 text-sm font-bold px-3 py-2 rounded-lg transition-colors ${
                        timeLimitSec === sec
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-700 dark:text-white bg-slate-200 dark:bg-slate-600 hover:bg-slate-300 dark:hover:bg-slate-500'
                      }`}
                    >
                      {sec === 60 ? '1分' : sec === 180 ? '3分' : sec === 300 ? '5分' : '10分'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="bg-slate-200/60 dark:bg-slate-700/50 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-slate-500 dark:text-slate-400 text-xs">対戦の形式を選択（チーム戦は1人あたりの平均打鍵数で競います）</p>
                  {teamCount > 0 && (
                    <button onClick={() => handleSetTeams(teamCount)} className="text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap">
                      🔀 組み直す
                    </button>
                  )}
                </div>
                <div className="flex gap-2">
                  {[0, 2, 3, 4].map((count) => (
                    <button
                      key={count}
                      onClick={() => handleSetTeams(count)}
                      className={`flex-1 text-sm font-bold px-3 py-2 rounded-lg transition-colors ${
                        teamCount === count
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-700 dark:text-white bg-slate-200 dark:bg-slate-600 hover:bg-slate-300 dark:hover:bg-slate-500'
                      }`}
                    >
                      {count === 0 ? '個人戦' : `${count}チーム`}
                    </button>
                  ))}
                </div>
              </div>
              <button
                onClick={handleStartBattle}
                disabled={lobbyPlayers.length < Math.max(1, teamCount)}
                className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold py-4 rounded-xl transition-colors text-lg"
              >
                🚀 対戦スタート！
              </button>
              <p className="text-slate-400 dark:text-slate-500 text-xs text-center">
                {lobbyPlayers.length < teamCount
                  ? `${teamCount}チームに分けるには、参加者が${teamCount}人以上必要です`
                  : '全員揃ったら「対戦スタート」を押してください'}
              </p>
            </div>
          ) : (
            <div className="flex justify-center items-center gap-2 text-slate-400 dark:text-slate-500 py-4">
              <span className="animate-pulse w-2 h-2 bg-emerald-400 rounded-full inline-block" />
              先生がスタートするまでお待ちください…
            </div>
          )}
        </div>
      )}

      {/* 対戦中 */}
      {(phase === 'battle' || phase === 'countdown') && problem && (
        isHost ? (
          /* ── 先生: 観戦モード ── */
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  {topicBadge && (
                    <span className="text-xs px-2 py-1 rounded-full font-bold bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-200">
                      {topicBadge}
                    </span>
                  )}
                  <span className="text-slate-500 dark:text-slate-400 text-sm">観戦中</span>
                </div>
                <div className="flex items-center gap-3">
                  <div className={`font-mono font-bold text-xl ${remaining <= 10 ? 'text-red-400 animate-pulse' : 'text-sky-400'}`}>
                    ⏱ {remaining}s
                  </div>
                  <button
                    onClick={handleForceEnd}
                    className="bg-red-700 hover:bg-red-600 text-white text-sm font-bold px-4 py-2 rounded-lg transition-colors"
                  >
                    🛑 強制終了
                  </button>
                </div>
              </div>
            </div>
            <div className="bg-white dark:bg-slate-800 rounded-2xl p-6">
              {isTeamBattle && <div className="mb-6"><TeamBoard players={players} myTeam={myTeam} /></div>}
              <h3 className="font-bold text-slate-700 dark:text-slate-300 mb-4">{isTeamBattle ? '👤 個人の順位' : '🏆 リアルタイム順位'}</h3>
              <ProgressBar players={players} myNickname="" totalTopics={totalTopics} />
            </div>
          </div>
        ) : (
          /* ── 学生: タイピングモード ── */
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white dark:bg-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {topicBadge && (
                    <span className="text-xs px-2 py-1 rounded-full font-bold bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-200">
                      {topicBadge}
                    </span>
                  )}
                  <span className={`text-xs px-2 py-1 rounded-full font-bold ${
                    problem.type === 'japanese' ? 'bg-purple-800 text-purple-200' : 'bg-amber-800 text-amber-200'
                  }`}>
                    {topicLabel(problem)}
                  </span>
                </div>
                <div className={`font-mono font-bold text-xl ${remaining <= 10 ? 'text-red-400 animate-pulse' : 'text-sky-400'}`}>
                  ⏱ {remaining}s
                </div>
              </div>

              {problem.type === 'japanese' && problem.furigana && (
                <div className="bg-slate-200/60 dark:bg-slate-700/50 rounded-lg p-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">フリガナ</p>
                  <p className="text-slate-700 dark:text-slate-300 text-sm">{problem.furigana}</p>
                </div>
              )}
              {problem.type === 'japanese' && (
                <div className="bg-slate-200/60 dark:bg-slate-700/50 rounded-lg p-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">原文</p>
                  <p className="text-slate-900 dark:text-white text-base leading-relaxed">{problem.content}</p>
                </div>
              )}

              <TypingInput
                key={currentTopicIndex}
                mode={typingMode}
                target={targetText}
                onProgress={handleProgress}
                onComplete={handleComplete}
                onKey={recordKey}
                disabled={myFinished}
                startTime={startTime}
              />
              <div className="flex justify-end">
                <button
                  onClick={handleSkip}
                  disabled={myFinished || skipWait > 0}
                  className="text-sm font-bold px-4 py-2 rounded-lg transition-colors bg-slate-200 dark:bg-slate-600 hover:bg-slate-300 dark:hover:bg-slate-500 text-slate-700 dark:text-slate-200 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  ⏭ スキップ{!myFinished && skipWait > 0 && `（あと${skipWait}秒）`}
                </button>
              </div>
            </div>
            <div className="bg-white dark:bg-slate-800 rounded-2xl p-6">
              {isTeamBattle && <div className="mb-6"><TeamBoard players={players} myTeam={myTeam} /></div>}
              <h3 className="font-bold text-slate-700 dark:text-slate-300 mb-4">{isTeamBattle ? '👤 個人の順位' : '🏆 リアルタイム順位'}</h3>
              <ProgressBar players={players} myNickname={nickname} totalTopics={totalTopics} />
            </div>
          </div>
        )
      )}
    </div>
  );
}
