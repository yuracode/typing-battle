import { Server, Socket } from 'socket.io';
import { redis } from '../redis/client';
import { pool } from '../db/client';
import { checkHost, LOCKED_MESSAGE } from '../hostAuth';
import { calcAccuracy, calcWpm, isCount, isPlausibleSpeed, maxTypedChars } from '../scoring';
import { saveBattle } from '../ranking';
import { balanceTeams, TEAM_COUNTS } from '../teams';
import { safeOn } from './safeOn';

interface Player {
  userId: string;
  nickname: string;
  progress: number;
  wpm: number;
  accuracy: number;
  finished: boolean;
  topicIndex: number;
  completedCount: number;
  typedChars: number;
  currentTypedChars: number;
  mistakes: number;        // 完了したお題のミス合計
  currentMistakes: number;
  topicStartedAt: number;  // 現在のお題を始めた時刻（サーバー計測）
  finishedAt: number | null;
  team: number | null;     // チーム戦でのチーム番号（0 始まり）
}

interface BattleSession {
  sessionId: string;
  status: 'waiting' | 'countdown' | 'active' | 'finished';
  topics: any[];   // シャッフル済みお題配列
  players: Record<string, Player>;
  startTime: number | null;
  timeLimit: number;
  teamCount: number;       // 0 は個人戦
}

const SESSION_KEY = 'battle:session';
const TIME_LIMIT = 180;
/** お題が出てからスキップできるようになるまでの時間（frontend/src/pages/Battle.tsx と合わせる） */
const SKIP_AFTER_MS = 10_000;

// 進行中の対戦の制限時間タイマー（対戦終了時に必ず解除する）
let battleTimer: NodeJS.Timeout | null = null;

/**
 * 対戦中の順位を全員に送る。1打ごとに全員へ送ると、30人では通信量が約300Mbpsになり遅れるため、
 * 全体で0.5秒に1回にまとめ、間の変化は次の回に最新の内容を送る。
 */
const PROGRESS_INTERVAL_MS = 500;
let progressTimer: NodeJS.Timeout | null = null; // 動いている間は次の配信を待つ
let pendingSession: BattleSession | null = null; // 待っている間に届いた最新の内容

function broadcastProgress(io: Server, session: BattleSession) {
  if (progressTimer) {
    pendingSession = session;
    return;
  }
  io.to('battle_room').emit('progress_update', { players: Object.values(session.players) });
  progressTimer = setTimeout(() => {
    const pending = pendingSession;
    stopProgress();
    if (pending) broadcastProgress(io, pending);
  }, PROGRESS_INTERVAL_MS);
}

function stopProgress() {
  if (progressTimer) clearTimeout(progressTimer);
  progressTimer = null;
  pendingSession = null;
}

/** 途中から画面に入る人に渡す、開始からの経過時間 */
function elapsedMs(session: BattleSession): number {
  return session.startTime ? Date.now() - session.startTime : 0;
}

/** 現在のお題の打鍵数として受け付けられる値か */
function isValidTyping(session: BattleSession, player: Player, typedChars: unknown, mistakes: unknown): boolean {
  return (
    isCount(typedChars) && isCount(mistakes) &&
    typedChars <= maxTypedChars(session.topics[player.topicIndex]) &&
    isPlausibleSpeed(player.typedChars + typedChars, elapsedMs(session))
  );
}

/** 全お題の合計から WPM と正確率を計算する */
function updateStats(session: BattleSession, player: Player) {
  const typed = player.typedChars + player.currentTypedChars;
  player.accuracy = calcAccuracy(typed, player.mistakes + player.currentMistakes);
  player.wpm = calcWpm(typed, elapsedMs(session));
}

// ── セッション操作の直列化ミューテックス ──
// Node.js は単一スレッドだが await で制御が戻るため、
// 複数ハンドラが同時に getSession→saveSession すると後勝ちで上書きされる。
// これを防ぐため Promise チェーンで排他制御する。
let _lockChain: Promise<void> = Promise.resolve();

function withSessionLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const prev = _lockChain;
  _lockChain = gate;
  return prev.then(fn).finally(release);
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 待機中の画面に表示する内容 */
function lobbyState(session: BattleSession) {
  return { players: Object.values(session.players), teamCount: session.teamCount };
}

async function getSession(): Promise<BattleSession | null> {
  const raw = await redis.get(SESSION_KEY);
  return raw ? JSON.parse(raw) : null;
}

async function saveSession(session: BattleSession): Promise<void> {
  await redis.set(SESSION_KEY, JSON.stringify(session));
}

export function registerBattleHandlers(io: Server, socket: Socket) {
  // ロビー参加
  safeOn(socket, 'join_battle', async ({ nickname, userId, isHost = false, hostPin }: { nickname: string; userId: string; isHost?: boolean; hostPin?: string }) => {
    const host = isHost ? checkHost(hostPin, socket.handshake.address) : 'ok';
    if (host !== 'ok') {
      socket.emit('battle_error', {
        message: host === 'locked' ? LOCKED_MESSAGE : '先生用PINが違います。ページを再読み込みしてPINを入力してください',
      });
      return;
    }
    socket.data.isHost = isHost;
    await withSessionLock(async () => {
      let session = await getSession();
      const roomSize = (await io.in('battle_room').fetchSockets()).length;

      if (!session || session.status === 'finished' || roomSize === 0) {
        // 待機中に学生が全員抜けただけなら、先生が選んだチーム数を引き継ぐ
        const teamCount = session && roomSize > 0 && !session.startTime ? session.teamCount : 0;
        session = {
          sessionId: crypto.randomUUID(),
          status: 'waiting',
          topics: [],
          players: {},
          startTime: null,
          timeLimit: TIME_LIMIT,
          teamCount,
        };
      }

      if (session.status === 'active') {
        // 先生は対戦中でも観戦に戻れる（リロード後も強制終了できるように）
        if (isHost) {
          await socket.join('battle_room');
          socket.emit('battle_joined', { sessionId: session.sessionId });
          socket.emit('battle_start', {
            topic: session.topics[0],
            totalTopics: session.topics.length,
            timeLimit: session.timeLimit,
            elapsedMs: elapsedMs(session),
          });
          socket.emit('progress_update', { players: Object.values(session.players) });
          return;
        }

        // 同じ userId のプレイヤーなら再接続を許可
        const existingEntry = Object.entries(session.players).find(([, p]) => p.userId === userId);
        if (existingEntry) {
          // 旧 socket.id のデータを新 socket.id へ移行
          const [oldSocketId, playerData] = existingEntry;
          if (oldSocketId !== socket.id) {
            delete session.players[oldSocketId];
            session.players[socket.id] = playerData;
            await saveSession(session);
          }
          await socket.join('battle_room');
          const currentTopic = session.topics[playerData.topicIndex];
          socket.emit('battle_joined', { sessionId: session.sessionId });
          socket.emit('battle_start', {
            topic: currentTopic,
            totalTopics: session.topics.length,
            timeLimit: session.timeLimit,
            elapsedMs: elapsedMs(session),
          });
          if (playerData.topicIndex > 0) {
            socket.emit('next_topic', {
              topic: currentTopic,
              topicIndex: playerData.topicIndex,
              totalTopics: session.topics.length,
            });
          }
          socket.emit('progress_update', { players: Object.values(session.players) });
          broadcastProgress(io, session);
          return;
        }
        socket.emit('battle_error', { message: '対戦が既に開始されています' });
        return;
      }

      if (!isHost) {
        session.players[socket.id] = {
          userId, nickname, progress: 0, wpm: 0, accuracy: 0,
          finished: false, topicIndex: 0, completedCount: 0, typedChars: 0, currentTypedChars: 0,
          mistakes: 0, currentMistakes: 0, topicStartedAt: 0, finishedAt: null, team: null,
        };
        balanceTeams(Object.values(session.players), session.teamCount);
      }

      await saveSession(session);
      await socket.join('battle_room');

      socket.emit('players_update', lobbyState(session));
      if (!isHost) {
        socket.to('battle_room').emit('players_update', lobbyState(session));
      }
      socket.emit('battle_joined', { sessionId: session.sessionId });
    });
  });

  // チーム数の変更・組み直し（0 で個人戦に戻す）
  safeOn(socket, 'set_teams', async ({ teamCount }: { teamCount: number }) => {
    if (!socket.data.isHost || !TEAM_COUNTS.includes(teamCount)) return;
    await withSessionLock(async () => {
      const session = await getSession();
      if (!session || session.status !== 'waiting') return;
      session.teamCount = teamCount;
      const players = shuffle(Object.values(session.players));
      for (const p of players) p.team = null;
      balanceTeams(players, teamCount);
      await saveSession(session);
      io.to('battle_room').emit('players_update', lobbyState(session));
    });
  });

  // 対戦開始
  safeOn(socket, 'start_battle', async ({ topicFilter, timeLimit: requestedTimeLimit }: { topicFilter?: { type?: string; language?: string; category?: string }; timeLimit?: number }) => {
    if (!socket.data.isHost) return;
    // カウントダウン前のセットアップのみロック内で行う
    const sessionSnapshot = await withSessionLock(async () => {
      const session = await getSession();
      if (!session || session.status !== 'waiting') return null;

      if (Object.keys(session.players).length < session.teamCount) {
        socket.emit('battle_error', { message: `${session.teamCount}チームに分けるには、参加者が${session.teamCount}人以上必要です` });
        return null;
      }

      // 有効な時間制限（60/180/300/600 秒）のみ受け付ける
      const VALID_LIMITS = [60, 180, 300, 600];
      const chosenLimit = VALID_LIMITS.includes(requestedTimeLimit ?? 0) ? requestedTimeLimit! : TIME_LIMIT;
      session.timeLimit = chosenLimit;

      const conditions: string[] = ['enabled'];
      const params: string[] = [];
      if (topicFilter?.type)     { conditions.push(`type = $${params.length + 1}`);     params.push(topicFilter.type); }
      if (topicFilter?.language) { conditions.push(`language = $${params.length + 1}`); params.push(topicFilter.language); }
      if (topicFilter?.category) { conditions.push(`category = $${params.length + 1}`); params.push(topicFilter.category); }
      const result = await pool.query(`SELECT * FROM topics WHERE ${conditions.join(' AND ')}`, params);

      if (result.rows.length === 0) {
        socket.emit('battle_error', { message: '該当するお題がありません' });
        return null;
      }

      session.topics = shuffle(result.rows);
      session.status = 'countdown';
      await saveSession(session);
      return session;
    });

    if (!sessionSnapshot) return;

    // カウントダウンはロック外（3秒間ロックを握り続けない）
    for (let count = 3; count >= 1; count--) {
      io.to('battle_room').emit('battle_countdown', { count });
      await new Promise((r) => setTimeout(r, 1000));
    }

    await withSessionLock(async () => {
      const session = await getSession();
      if (!session || session.status !== 'countdown') return;

      stopProgress();
      session.status = 'active';
      session.startTime = Date.now();
      for (const p of Object.values(session.players)) p.topicStartedAt = session.startTime;
      await saveSession(session);

      io.to('battle_room').emit('battle_start', {
        topic: session.topics[0],
        totalTopics: session.topics.length,
        timeLimit: session.timeLimit,
        players: Object.values(session.players),
      });

      // 制限時間で強制終了
      if (battleTimer) clearTimeout(battleTimer);
      battleTimer = setTimeout(() => {
        withSessionLock(async () => {
          const current = await getSession();
          // 別の対戦が始まっていたら何もしない
          if (current && current.status === 'active' && current.sessionId === session.sessionId) {
            await endBattle(io, current);
          }
        }).catch((err) => console.error('制限時間での終了処理に失敗', err));
      }, session.timeLimit * 1000);
    });
  });

  // ホストによる強制終了
  safeOn(socket, 'force_end_battle', async () => {
    if (!socket.data.isHost) return;
    await withSessionLock(async () => {
      const session = await getSession();
      if (!session || session.status !== 'active') return;
      await endBattle(io, session);
    });
  });

  // タイピング進捗更新
  safeOn(socket, 'typing_progress', async ({ progress, typedChars, mistakes }: { progress: number; typedChars: number; mistakes: number }) => {
    await withSessionLock(async () => {
      const session = await getSession();
      if (!session || session.status !== 'active') return;
      const player = session.players[socket.id];
      if (!player || player.finished) return;
      if (!isValidTyping(session, player, typedChars, mistakes)) return;
      if (!isCount(progress) || progress > 100) return;

      player.progress = progress;
      player.currentTypedChars = typedChars;
      player.currentMistakes = mistakes;
      updateStats(session, player);
      await saveSession(session);

      broadcastProgress(io, session);
    });
  });

  // 1問完了
  safeOn(socket, 'typing_complete', async ({ typedChars, mistakes, durationMs }: { typedChars: number; mistakes: number; durationMs?: number }) => {
    await withSessionLock(async () => {
      const session = await getSession();
      if (!session || session.status !== 'active') return;
      if (!session.players[socket.id]) return;

      const player = session.players[socket.id];
      if (player.finished) return; // 既に全問完了済み

      if (typedChars === 0 || !isValidTyping(session, player, typedChars, mistakes)) return;

      // 所要時間は打鍵開始に近いクライアント計測を使い、ありえない値ならサーバー計測にする
      const now = Date.now();
      const measuredMs = now - player.topicStartedAt;
      const duration =
        isCount(durationMs) && durationMs <= measuredMs && isPlausibleSpeed(typedChars, durationMs)
          ? durationMs
          : measuredMs;

      player.completedCount++;
      player.typedChars += typedChars;
      player.mistakes += mistakes;
      player.currentTypedChars = 0;
      player.currentMistakes = 0;
      player.topicStartedAt = now;
      updateStats(session, player);

      // DB に保存（失敗しても対戦は続行する。ここで止まると次の問題が届かず入力できなくなる）
      const currentTopic = session.topics[player.topicIndex];
      try {
        await pool.query(
          `INSERT INTO scores (user_id, topic_id, mode, wpm, accuracy, typed_chars, duration_ms) VALUES ($1, $2, 'battle', $3, $4, $5, $6)`,
          [player.userId, currentTopic.id, calcWpm(typedChars, duration), calcAccuracy(typedChars, mistakes), typedChars, duration]
        );
      } catch (err) {
        console.error('対戦スコアの保存に失敗', err);
      }

      await advanceTopic(io, socket, session, player);
    });
  });

  // スキップ：打った分は合計に残すが、完了数には数えず成績にも保存しない
  safeOn(socket, 'skip_topic', async ({ typedChars, mistakes }: { typedChars: number; mistakes: number }) => {
    await withSessionLock(async () => {
      const session = await getSession();
      if (!session || session.status !== 'active') return;
      const player = session.players[socket.id];
      if (!player || player.finished) return;

      // 簡単な書き出しだけ打って次々に飛ばすのを防ぐ
      if (Date.now() - player.topicStartedAt < SKIP_AFTER_MS) {
        socket.emit('skip_rejected');
        return;
      }

      // 値がおかしければ、最後に受け付けた途中経過を使う（スキップ自体は通して学生を止めない）
      const valid = isValidTyping(session, player, typedChars, mistakes);
      player.typedChars += valid ? typedChars : player.currentTypedChars;
      player.mistakes += valid ? mistakes : player.currentMistakes;
      player.currentTypedChars = 0;
      player.currentMistakes = 0;
      player.topicStartedAt = Date.now();
      updateStats(session, player);
      await advanceTopic(io, socket, session, player);
    });
  });

  // 切断処理
  safeOn(socket, 'disconnect', async () => {
    await withSessionLock(async () => {
      const session = await getSession();
      if (!session) return;

      // 対戦中は即座に削除せず、再接続の猶予を与える
      if (session.status === 'active' && session.players[socket.id]) {
        // プレイヤーデータは保持したまま（join_battle で再接続時に socket.id を差し替える）
        return;
      }

      const wasPlayer = socket.id in session.players;
      delete session.players[socket.id];
      if (Object.keys(session.players).length === 0) {
        session.status = 'finished';
      }
      if (session.status === 'waiting') balanceTeams(Object.values(session.players), session.teamCount);
      await saveSession(session);
      if (wasPlayer) {
        socket.to('battle_room').emit('players_update', lobbyState(session));
      }
    });
  });
}

/** 次のお題へ進める。最後のお題なら完了にし、全員終わっていれば対戦を終える */
async function advanceTopic(io: Server, socket: Socket, session: BattleSession, player: Player) {
  const nextIndex = player.topicIndex + 1;
  const isLast = nextIndex >= session.topics.length;
  if (isLast) {
    player.finished = true;
    player.progress = 100;
    player.finishedAt = Date.now();
  } else {
    player.topicIndex = nextIndex;
    player.progress = 0;
  }
  await saveSession(session);
  if (!isLast) {
    socket.emit('next_topic', {
      topic: session.topics[nextIndex],
      topicIndex: nextIndex,
      totalTopics: session.topics.length,
    });
  }
  broadcastProgress(io, session);
  if (isLast && Object.values(session.players).every((p) => p.finished)) await endBattle(io, session);
}

async function endBattle(io: Server, session: BattleSession) {
  if (battleTimer) {
    clearTimeout(battleTimer);
    battleTimer = null;
  }
  stopProgress(); // 結果発表の後に途中経過を送らない
  session.status = 'finished';
  await saveSession(session);

  const now = Date.now();
  const rankings = Object.values(session.players)
    .map((p) => {
      const totalChars = p.typedChars + p.currentTypedChars;
      const elapsedMs = session.startTime
        ? (p.finishedAt ?? now) - session.startTime
        : 0;
      const kpm = elapsedMs > 0 ? Math.round(totalChars * 60000 / elapsedMs) : 0;
      return { ...p, typedChars: totalChars, currentTypedChars: 0, kpm };
    })
    .sort((a, b) => {
      if (b.typedChars !== a.typedChars) return b.typedChars - a.typedChars;
      if (b.completedCount !== a.completedCount) return b.completedCount - a.completedCount;
      return b.wpm - a.wpm;
    })
    .map((p, i) => ({ ...p, rank: i + 1 }));

  io.to('battle_room').emit('battle_end', { rankings });

  // 履歴の保存に失敗しても、結果発表は済んでいるので対戦には影響させない
  try {
    await saveBattle({
      sessionId: session.sessionId,
      topicId: session.topics[0].id,
      timeLimit: session.timeLimit,
      startedAt: session.startTime ?? now,
      endedAt: now,
      rankings,
    });
  } catch (err) {
    console.error('対戦履歴の保存に失敗', err);
  }
}
