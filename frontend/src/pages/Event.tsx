import { useEffect, useRef, useState } from 'react';
import TypingInput from '../components/TypingInput';
import Countdown from '../components/Countdown';
import { Topic } from '../types';
import { toHiragana } from '../utils/romajiEngine';
import {
  EVENT_STEPS,
  INTERVAL_SECONDS,
  TOTAL_SECONDS,
  RANK_STYLE,
  RANK_THRESHOLDS,
  RankThreshold,
  loadRankThresholds,
  StepResult,
  EventRank,
  calcStepScore,
  calcRank,
} from '../event/config';

interface Props {
  onViewBoard: () => void;
}

type Phase = 'entry' | 'countdown' | 'step' | 'interval' | 'reveal' | 'result';

const NICK_KEY = 'typing_battle_event_nickname';

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export default function Event({ onViewBoard }: Props) {
  const [phase, setPhase] = useState<Phase>('entry');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');
  const [countdown, setCountdown] = useState(3);

  // 出題
  const [stepIdx, setStepIdx] = useState(0);
  const [itemIdx, setItemIdx] = useState(0);
  const [queues, setQueues] = useState<string[][]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);

  // 時間
  const [stepStart, setStepStart] = useState<number | null>(null);
  const [remainingMs, setRemainingMs] = useState(0);
  const [intervalLeft, setIntervalLeft] = useState(INTERVAL_SECONDS);

  // 集計
  const stepAccRef = useRef({ typed: 0, mistakes: 0, completed: 0 });
  const currentRef = useRef({ typed: 0, mistakes: 0 });
  const completedKeyRef = useRef<string | null>(null);
  const stepFinishedRef = useRef(false);
  const [results, setResults] = useState<StepResult[]>([]);
  const [totalScore, setTotalScore] = useState(0);
  const [rank, setRank] = useState<EventRank>('C');
  const thresholdsRef = useRef<RankThreshold[]>(RANK_THRESHOLDS);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const step = EVENT_STEPS[stepIdx];
  const queue = queues[stepIdx] ?? [];
  const target = queue.length > 0 ? queue[itemIdx % queue.length] : '';

  // 日本語お題を1回だけ取得（topic モードのステップ用。現状は未使用）
  useEffect(() => {
    fetch('/api/topics')
      .then((r) => r.json())
      .then((rows: Topic[]) => setTopics(Array.isArray(rows) ? rows.filter((t) => t.type === 'japanese' && t.furigana) : []))
      .catch(() => setTopics([]));
  }, []);

  // ── 開始 ──
  const handleStart = () => {
    const nick = nickname.trim();
    if (!nick) { setError('名前を入力してください'); return; }
    if (nick.length > 10) { setError('10文字以内で入力してください'); return; }
    localStorage.setItem(NICK_KEY, nick);

    // しきい値は開始ごとに読み直す（event-settings.json の当日変更を反映）
    loadRankThresholds().then((t) => { thresholdsRef.current = t; });

    const built = EVENT_STEPS.map((s) =>
      s.mode === 'topic'
        ? shuffle(topics.map((t) => toHiragana(t.furigana!)))
        : shuffle(s.items)
    );
    setQueues(built);
    setResults([]);
    setStepIdx(0);
    setItemIdx(0);
    setShowBreakdown(false);
    setSaveStatus('idle');
    setPhase('countdown');
    setCountdown(3);
  };

  // ── カウントダウン 3,2,1 → Step1 ──
  useEffect(() => {
    if (phase !== 'countdown') return;
    if (countdown === 0) { beginStep(0); return; }
    const t = setTimeout(() => setCountdown((c) => c - 1), 800);
    return () => clearTimeout(t);
  }, [phase, countdown]);

  const beginStep = (idx: number) => {
    stepAccRef.current = { typed: 0, mistakes: 0, completed: 0 };
    currentRef.current = { typed: 0, mistakes: 0 };
    completedKeyRef.current = null;
    stepFinishedRef.current = false;
    setStepIdx(idx);
    setItemIdx(0);
    const now = Date.now();
    setStepStart(now);
    setRemainingMs(EVENT_STEPS[idx].seconds * 1000);
    setPhase('step');
  };

  // ── ステップタイマー ──
  useEffect(() => {
    if (phase !== 'step' || stepStart === null) return;
    const limit = step.seconds * 1000;
    const tick = () => {
      const left = limit - (Date.now() - stepStart);
      if (left <= 0) {
        setRemainingMs(0);
        finishStep();
      } else {
        setRemainingMs(left);
      }
    };
    tick();
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, [phase, stepStart]);

  const finishStep = () => {
    if (stepFinishedRef.current) return;
    stepFinishedRef.current = true;
    const acc = stepAccRef.current;
    const cur = currentRef.current;
    const typed = acc.typed + cur.typed;
    const mistakes = acc.mistakes + cur.mistakes;
    const r: StepResult = {
      title: step.title,
      typedChars: typed,
      mistakes,
      completed: acc.completed,
      weight: step.weight,
      score: calcStepScore(typed, mistakes, step.weight),
    };
    const next = [...results, r];
    setResults(next);
    setStepStart(null);

    if (stepIdx + 1 < EVENT_STEPS.length) {
      setIntervalLeft(INTERVAL_SECONDS);
      setPhase('interval');
    } else {
      const total = next.reduce((s, x) => s + x.score, 0);
      const rk = calcRank(total, thresholdsRef.current);
      setTotalScore(total);
      setRank(rk);
      setPhase('reveal');
      saveResult(next, total, rk);
    }
  };

  // ── ステップ間インターバル ──
  useEffect(() => {
    if (phase !== 'interval') return;
    if (intervalLeft <= 0) { beginStep(stepIdx + 1); return; }
    const t = setTimeout(() => setIntervalLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [phase, intervalLeft]);

  // ── 結果発表演出 ──
  useEffect(() => {
    if (phase !== 'reveal') return;
    const t = setTimeout(() => setPhase('result'), 2500);
    return () => clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'result') return;
    const t = setTimeout(() => setShowBreakdown(true), 1200);
    return () => clearTimeout(t);
  }, [phase]);

  const saveResult = async (steps: StepResult[], total: number, rk: EventRank) => {
    setSaveStatus('saving');
    try {
      const res = await fetch('/api/event/results', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nickname: nickname.trim(),
          totalScore: total,
          rank: rk,
          typedChars: steps.reduce((s, x) => s + x.typedChars, 0),
          mistakes: steps.reduce((s, x) => s + x.mistakes, 0),
          steps,
        }),
      });
      setSaveStatus(res.ok ? 'saved' : 'error');
    } catch {
      setSaveStatus('error');
    }
  };

  // ── タイピングコールバック ──
  const handleProgress = (_p: number, _wpm: number, typedChars: number, mistakes: number) => {
    currentRef.current = { typed: typedChars, mistakes };
  };

  const handleComplete = (_wpm: number, _acc: number, _dur?: number, mistakes?: number, typedChars?: number) => {
    const key = `${stepIdx}-${itemIdx}`;
    if (completedKeyRef.current === key) return; // StrictMode 二重呼び出し防止
    completedKeyRef.current = key;
    stepAccRef.current = {
      typed: stepAccRef.current.typed + (typedChars ?? 0),
      mistakes: stepAccRef.current.mistakes + (mistakes ?? 0),
      completed: stepAccRef.current.completed + 1,
    };
    currentRef.current = { typed: 0, mistakes: 0 };
    setItemIdx((i) => i + 1);
  };

  const handleReset = () => {
    setPhase('entry');
    setNickname('');
    setError('');
  };

  const remainingSec = Math.ceil(remainingMs / 1000);
  const typingMode = step?.mode === 'direct' ? 'direct' : 'romaji';
  const hint = step?.hints?.[target];

  // ─────────────────────────────────────────────
  // 画面
  // ─────────────────────────────────────────────

  if (phase === 'entry') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900 flex items-center justify-center p-6">
        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl p-10 w-full max-w-lg space-y-8">
          <div className="text-center">
            <h1 className="text-4xl font-bold text-sky-400">⌨️ タイピングチャレンジ</h1>
            <p className="text-slate-500 dark:text-slate-400 mt-2">
              {EVENT_STEPS.length}ステップ × 30秒 = {Math.floor(TOTAL_SECONDS / 60)}分{TOTAL_SECONDS % 60 ? `${TOTAL_SECONDS % 60}秒` : ''}で実力判定！
            </p>
          </div>

          <ol className="space-y-1.5 text-sm">
            {EVENT_STEPS.map((s, i) => (
              <li key={i} className="flex items-center gap-3 text-slate-700 dark:text-slate-300">
                <span className="w-7 h-7 rounded-full bg-sky-600 text-white font-bold flex items-center justify-center text-xs">{i + 1}</span>
                <span className="font-semibold">{s.title}</span>
                <span className="text-slate-400 dark:text-slate-500 text-xs">{s.description}</span>
              </li>
            ))}
          </ol>

          <div className="space-y-2">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">おなまえ（1〜10文字）</label>
            <input
              type="text"
              value={nickname}
              onChange={(e) => { setNickname(e.target.value); setError(''); }}
              onKeyDown={(e) => e.key === 'Enter' && handleStart()}
              maxLength={10}
              placeholder="ニックネームでOK"
              autoFocus
              className="w-full bg-slate-100 dark:bg-slate-700 text-slate-900 dark:text-white px-4 py-3 rounded-lg border border-slate-300 dark:border-slate-600 focus:border-sky-400 focus:outline-none text-lg"
            />
            {error && <p className="text-red-400 text-sm">{error}</p>}
          </div>

          <button
            onClick={handleStart}
            className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-4 rounded-xl text-xl transition-colors"
          >
            🚀 スタート！
          </button>

          <button onClick={onViewBoard} className="w-full text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 text-sm">
            🏆 ランキングを見る
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'countdown') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900">
        <Countdown count={countdown} message={`${nickname} さん、準備はいい？`} />
      </div>
    );
  }

  if (phase === 'interval') {
    const nextStep = EVENT_STEPS[stepIdx + 1];
    const last = results[results.length - 1];
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900 flex items-center justify-center p-6">
        <div className="text-center space-y-6">
          <p className="text-slate-500 dark:text-slate-400">
            Step {stepIdx + 1} 終了：<span className="text-sky-400 font-bold">{last?.typedChars ?? 0} 打</span>
            {last && last.mistakes > 0 && <span className="text-red-400 ml-2">ミス {last.mistakes}</span>}
          </p>
          <p className="text-2xl text-slate-700 dark:text-slate-300">次は…</p>
          <h2 className="text-5xl font-bold text-emerald-400">
            Step {stepIdx + 2}　{nextStep.title}
          </h2>
          <p className="text-slate-500 dark:text-slate-400">{nextStep.description}</p>
          <div className="text-8xl font-bold text-sky-400">{intervalLeft}</div>
        </div>
      </div>
    );
  }

  if (phase === 'step') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900 p-6 max-w-4xl mx-auto space-y-6">
        {/* ヘッダー */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="px-3 py-1 rounded-full bg-sky-600 text-white font-bold text-sm">
              Step {stepIdx + 1}/{EVENT_STEPS.length}
            </span>
            <span className="text-xl font-bold text-slate-800 dark:text-slate-100">{step.title}</span>
            <span className="text-slate-400 dark:text-slate-500 text-sm hidden sm:inline">{step.description}</span>
          </div>
          <div className={`font-mono font-bold text-4xl ${remainingSec <= 5 ? 'text-red-400 animate-pulse' : 'text-sky-400'}`}>
            {remainingSec}
          </div>
        </div>

        {/* ステップ進行バー */}
        <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-2">
          <div
            className="bg-emerald-500 h-2 rounded-full"
            style={{ width: `${(remainingMs / (step.seconds * 1000)) * 100}%`, transition: 'width 100ms linear' }}
          />
        </div>

        {/* タイピング */}
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 shadow">
          {target ? (
            <TypingInput
              key={`${stepIdx}-${itemIdx}`}
              mode={typingMode}
              size="large"
              target={target}
              onProgress={handleProgress}
              onComplete={handleComplete}
              startTime={stepStart}
            />
          ) : (
            <p className="text-center text-slate-400 py-8">お題がありません</p>
          )}

          {/* 意味（表示のみ・入力対象外） */}
          {hint && (
            <div className="mt-4 flex items-center gap-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900/40 px-4 py-2.5 select-none">
              <span className="shrink-0 text-[11px] font-semibold tracking-wide text-slate-400 dark:text-slate-500 bg-slate-200 dark:bg-slate-700 rounded px-2 py-0.5">
                意味
              </span>
              <span className="text-2xl text-slate-500 dark:text-slate-400">{hint}</span>
              <span className="ml-auto shrink-0 text-xs text-slate-400 dark:text-slate-500">※ 意味は入力しなくてOK</span>
            </div>
          )}
        </div>

        <div className="flex justify-between text-sm text-slate-500 dark:text-slate-400">
          <span>👤 {nickname}</span>
          <span>
            このステップ：<span className="text-sky-400 font-bold">{stepAccRef.current.typed + currentRef.current.typed} 打</span>
            <span className="ml-3">完了 {stepAccRef.current.completed}</span>
          </span>
        </div>
      </div>
    );
  }

  if (phase === 'reveal') {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="text-center space-y-6">
          <p className="text-3xl text-slate-300">{nickname} さんの結果は…</p>
          <div className="flex justify-center gap-3">
            {[0, 1, 2].map((i) => (
              <span key={i} className="w-5 h-5 rounded-full bg-sky-400 animate-bounce" style={{ animationDelay: `${i * 150}ms` }} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  // result
  const style = RANK_STYLE[rank];
  const totalTyped = results.reduce((s, x) => s + x.typedChars, 0);
  const totalMistakes = results.reduce((s, x) => s + x.mistakes, 0);
  const accuracy = totalTyped + totalMistakes > 0 ? Math.round((totalTyped / (totalTyped + totalMistakes)) * 100) : 100;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 flex items-center justify-center p-6">
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl p-10 w-full max-w-2xl space-y-8">
        <div className="text-center space-y-2">
          <p className="text-slate-500 dark:text-slate-400 text-lg">{nickname} さんのランク</p>
          <div className={`text-[10rem] leading-none font-black ${style.color} rank-pop drop-shadow-2xl`}>
            {rank}
          </div>
          <p className="text-2xl font-bold text-slate-700 dark:text-slate-200">{style.label}</p>
          <p className="text-slate-500 dark:text-slate-400">
            スコア <span className="text-sky-400 font-bold text-2xl">{totalScore}</span>
            <span className="mx-3">·</span>
            {totalTyped} 打
            <span className="mx-3">·</span>
            正確率 {accuracy}%
          </p>
        </div>

        {showBreakdown && (
          <div className="space-y-2 fade-in">
            {results.map((r, i) => (
              <div key={i} className="flex items-center justify-between bg-slate-100 dark:bg-slate-700 rounded-lg px-4 py-2.5 text-sm">
                <div className="flex items-center gap-3">
                  <span className="w-6 h-6 rounded-full bg-sky-600 text-white font-bold flex items-center justify-center text-xs">{i + 1}</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{r.title}</span>
                </div>
                <div className="flex items-center gap-4 text-slate-600 dark:text-slate-300">
                  <span>{r.typedChars} 打</span>
                  <span className={r.mistakes === 0 ? 'text-yellow-400' : 'text-red-400'}>ミス {r.mistakes}</span>
                  <span className="text-slate-400 text-xs">×{r.weight}</span>
                  <span className="font-bold text-sky-400 w-14 text-right">{r.score}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex gap-3">
          <button
            onClick={handleReset}
            className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-4 rounded-xl text-lg transition-colors"
          >
            👉 次の参加者へ
          </button>
          <button
            onClick={onViewBoard}
            className="bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 font-bold py-4 px-6 rounded-xl transition-colors"
          >
            🏆 ランキング
          </button>
        </div>
        {saveStatus === 'error' && (
          <p className="text-red-400 text-xs text-center">⚠️ 結果の保存に失敗しました（サーバーを確認してください）</p>
        )}
      </div>
    </div>
  );
}
