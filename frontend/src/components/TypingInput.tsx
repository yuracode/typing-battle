import { useEffect, useRef, useState } from 'react';
import {
  tokenize,
  processKey,
  getHint,
  getProgress,
  EngineState,
} from '../utils/romajiEngine';

interface Props {
  /** direct: コードなど完全一致 / romaji: かな→ローマ字エンジン */
  mode: 'direct' | 'romaji';
  /** direct モード: コード文字列 / romaji モード: ひらがな文字列 */
  target: string;
  onProgress: (progress: number, wpm: number, typedChars: number, mistakes: number) => void;
  onComplete: (wpm: number, accuracy: number, durationMs?: number, mistakes?: number, typedChars?: number) => void;
  /** 1打ごとの正誤。key は打つべきだったキー（苦手キーの分析用） */
  onKey?: (key: string, correct: boolean) => void;
  disabled?: boolean;
  startTime: number | null;
  /** large: イベント用の大画面表示（文字を大きく・次に打つキーを強調） */
  size?: 'normal' | 'large';
}

function calcWpm(charCount: number, elapsedMs: number): number {
  if (elapsedMs <= 0) return 0;
  return Math.round((charCount / 5) / (elapsedMs / 60000));
}

function calcAccuracy(typed: number, mistakes: number): number {
  const total = typed + mistakes;
  return total > 0 ? Math.round((typed / total) * 100) : 100;
}

// ─── direct モード用 state ───
interface DirectState {
  position: number;
  mistakes: number;
  flash: boolean; // 誤入力フラッシュ用
}

export default function TypingInput({
  mode,
  target,
  onProgress,
  onComplete,
  onKey,
  disabled,
  startTime,
  size = 'normal',
}: Props) {
  const large = size === 'large';
  const inputRef = useRef<HTMLInputElement>(null);

  // romaji モード
  const [engine, setEngine] = useState<EngineState | null>(null);
  // direct モード
  const [direct, setDirectState] = useState<DirectState>({ position: 0, mistakes: 0, flash: false });
  // IME 確定時は1イベントで複数文字を処理するため、最新値を ref でも持つ
  const directRef = useRef(direct);
  const setDirect = (next: DirectState) => {
    directRef.current = next;
    setDirectState(next);
  };
  // 打鍵数カウンター
  const typedCharsRef = useRef(0);
  // これまでに到達した最も先の位置。戻って打ち直した分を二重に数えないために使う
  const furthestRef = useRef(0);
  const countKey = (position: number, key: string) => {
    if (position <= furthestRef.current) return;
    furthestRef.current = position;
    typedCharsRef.current++;
    onKey?.(key, true);
  };
  // IME 変換中フラグ
  const [isComposing, setIsComposing] = useState(false);

  // target / mode 変更時にリセット
  useEffect(() => {
    typedCharsRef.current = 0;
    furthestRef.current = 0;
    if (mode === 'romaji') {
      setEngine({ tokens: tokenize(target), tokenIdx: 0, buffer: '', mistakes: 0 });
    } else {
      setDirect({ position: 0, mistakes: 0, flash: false });
    }
    if (inputRef.current) inputRef.current.value = '';
    if (!disabled) inputRef.current?.focus();
  }, [target, mode]);

  useEffect(() => {
    if (!disabled) inputRef.current?.focus();
  }, [disabled]);

  // 頻繁な再レンダリングでフォーカスが外れるのを防止
  useEffect(() => {
    if (disabled) return;
    const interval = setInterval(() => {
      if (!isComposing && document.activeElement !== inputRef.current) {
        inputRef.current?.focus();
      }
    }, 500);
    return () => clearInterval(interval);
  }, [disabled, isComposing]);

  // ─── direct モード: 正しい入力で newPos まで進める ───
  const advanceDirect = (newPos: number, elapsed: number, key: string) => {
    const { mistakes } = directRef.current;
    countKey(newPos, key);
    setDirect({ ...directRef.current, position: newPos });
    const typed = typedCharsRef.current;
    const wpm = calcWpm(typed, elapsed);
    onProgress(Math.round((newPos / target.length) * 100), wpm, typed, mistakes);
    if (newPos === target.length) {
      onComplete(wpm, calcAccuracy(typed, mistakes), elapsed, mistakes, typed);
    }
  };

  // ─── direct モード: ミス ───
  const missDirect = (elapsed: number) => {
    const { position } = directRef.current;
    const mistakes = directRef.current.mistakes + 1;
    onKey?.(target[position], false);
    setDirect({ position, mistakes, flash: true });
    setTimeout(() => setDirect({ ...directRef.current, flash: false }), 150);
    const typed = typedCharsRef.current;
    onProgress(Math.round((position / target.length) * 100), calcWpm(typed, elapsed), typed, mistakes);
  };

  // ─── direct モード: 1文字を判定 ───
  const processDirectChar = (ch: string) => {
    if (!startTime) return;
    const { position } = directRef.current;
    if (position >= target.length) return; // 既に完了済みなら無視
    const elapsed = Date.now() - startTime;
    if (ch === target[position]) advanceDirect(position + 1, elapsed, ch);
    else missDirect(elapsed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled || !startTime) return;

    // IME 変換中はネイティブの IME に委ねる
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;

    const key = e.key;

    // ブラウザのデフォルト動作を抑制（input への文字挿入・フォーム送信など）
    if (key.length === 1 || key === 'Backspace' || key === 'Enter' || key === 'Tab') e.preventDefault();

    if (key.length > 1 && key !== 'Backspace' && key !== 'Enter' && key !== 'Tab') return;

    // コードスニペットの改行は Enter → '\n' に変換
    const actualKey = key === 'Enter' ? '\n' : key;

    const elapsed = Date.now() - startTime;

    // ─── romaji モード ───
    if (mode === 'romaji' && engine) {
      // 日本語モードでは Tab は無視
      if (key === 'Tab') return;
      if (actualKey === 'Backspace') {
        if (engine.buffer.length > 0) {
          setEngine({ ...engine, buffer: engine.buffer.slice(0, -1) });
        } else if (engine.tokenIdx > 0) {
          setEngine({ ...engine, tokenIdx: engine.tokenIdx - 1, buffer: '', afterSingleN: false });
        }
        return;
      }

      const result = processKey(engine, actualKey);
      setEngine(result.newState);

      if (result.accepted) {
        const s = result.newState;
        // 「nn」の2打目はトークンも buffer も進まないので 0.5 だけ先とみなす
        const extraN = engine.afterSingleN && actualKey === 'n' ? 0.5 : 0;
        countKey(s.tokenIdx * 100 + s.buffer.length + extraN, actualKey);
      } else if (result.newState.mistakes > engine.mistakes) {
        onKey?.(getHint(engine.tokens[engine.tokenIdx], engine.buffer).remaining[0], false);
      }

      const progress = getProgress(result.newState);
      const wpm = calcWpm(typedCharsRef.current, elapsed);
      onProgress(progress, wpm, typedCharsRef.current, result.newState.mistakes);

      if (result.accepted && result.allCompleted) {
        const accuracy = calcAccuracy(typedCharsRef.current, result.newState.mistakes);
        onComplete(wpm, accuracy, elapsed, result.newState.mistakes, typedCharsRef.current);
      }
      return;
    }

    // ─── direct モード ───
    if (mode === 'direct') {
      if (actualKey === 'Backspace') {
        const { position } = directRef.current;
        if (position > 0) setDirect({ ...directRef.current, position: position - 1 });
        return;
      }

      // Tab: 次の4文字がすべてスペースなら +4進める（1打鍵としてカウント）、それ以外はミス
      if (key === 'Tab') {
        const { position } = directRef.current;
        if (target.slice(position, position + 4) === '    ') advanceDirect(position + 4, elapsed, '\t');
        else missDirect(elapsed);
        return;
      }

      processDirectChar(actualKey);
    }
  };

  // IME 変換確定時：確定文字を1文字ずつ direct マッチャに通す
  const handleCompositionEnd = (e: React.CompositionEvent<HTMLInputElement>) => {
    setIsComposing(false);
    // 入力欄に残った確定文字をクリア
    if (inputRef.current) inputRef.current.value = '';
    if (disabled || !startTime) return;
    // romaji モードでは IME 入力は使わない（ASCII 入力のみ）
    if (mode !== 'direct') return;
    const text = e.data || '';
    for (const ch of text) {
      processDirectChar(ch);
    }
  };

  // ─── 表示 ───

  const progress =
    mode === 'romaji' && engine
      ? getProgress(engine)
      : target.length > 0
      ? Math.round((direct.position / target.length) * 100)
      : 0;

  return (
    <div className="space-y-3" onClick={() => inputRef.current?.focus()}>
      {/* テキスト表示 */}
      {mode === 'romaji' && engine ? (
        <RomajiDisplay engine={engine} flash={false} large={large} />
      ) : (
        <DirectDisplay target={target} position={direct.position} flash={direct.flash} large={large} />
      )}

      {/* キー入力 / IME 取り込み用 input */}
      <input
        ref={inputRef}
        type="text"
        defaultValue=""
        onKeyDown={handleKeyDown}
        onCompositionStart={() => setIsComposing(true)}
        onCompositionEnd={handleCompositionEnd}
        onPaste={(e) => e.preventDefault()}
        disabled={disabled}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        aria-label="タイピング入力"
        className={
          mode === 'direct' && !large
            ? `w-full px-3 py-2 rounded-lg font-mono text-base outline-none transition-colors bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 border ${
                isComposing
                  ? 'border-sky-400 dark:border-sky-500 ring-2 ring-sky-200 dark:ring-sky-900'
                  : 'border-slate-300 dark:border-slate-600'
              } focus:border-sky-400 dark:focus:border-sky-500`
            : 'sr-only'
        }
        placeholder={mode === 'direct' ? '日本語(IME)入力中はここに変換中の文字が出ます' : ''}
      />

      {/* 進捗バー */}
      <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-2">
        <div
          className="bg-sky-400 h-2 rounded-full transition-all duration-100"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* フォーカス案内 */}
      {!disabled && (
        <p className="text-slate-400 dark:text-slate-500 text-xs text-center">
          {large
            ? '黄色の枠の文字を打とう'
            : mode === 'direct'
            ? '英数字は直接判定／日本語は IME で変換確定すると自動判定されます'
            : 'クリックまたはフォーカスしてから入力してください'}
        </p>
      )}
    </div>
  );
}

// ─── ローマ字モード表示 ───
function RomajiDisplay({ engine, large }: { engine: EngineState; flash: boolean; large?: boolean }) {
  const { tokens, tokenIdx, buffer } = engine;

  if (large) return <RomajiDisplayLarge engine={engine} />;

  return (
    <div className="bg-white dark:bg-slate-800 rounded-lg p-4 space-y-3">
      {/* かな文字列（進捗） */}
      <div className="flex flex-wrap gap-0.5 text-2xl leading-relaxed font-sans">
        {tokens.map((token, i) => {
          if (i < tokenIdx) {
            return (
              <span key={i} className="text-green-400">
                {token.kana}
              </span>
            );
          }
          if (i === tokenIdx) {
            return (
              <span key={i} className="text-yellow-300 border-b-2 border-yellow-400">
                {token.kana}
              </span>
            );
          }
          return (
            <span key={i} className="text-slate-400 dark:text-slate-500">
              {token.kana}
            </span>
          );
        })}
      </div>

      {/* 現在のローマ字入力ヒント */}
      {tokenIdx < tokens.length && (
        <div className="font-mono text-lg">
          {(() => {
            const { typed, remaining } = getHint(tokens[tokenIdx], buffer);
            return (
              <>
                <span className="text-sky-400">{typed}</span>
                <span className="text-slate-500 dark:text-slate-400">{remaining}</span>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
}

/** 最短のローマ字パターン（未入力トークンの表示用） */
function shortestPattern(token: EngineState['tokens'][number]): string {
  return [...token.patterns].sort((a, b) => a.length - b.length)[0] ?? '';
}

// ─── ローマ字モード大画面表示（イベント用）───
function RomajiDisplayLarge({ engine }: { engine: EngineState }) {
  const { tokens, tokenIdx, buffer } = engine;
  const current = tokenIdx < tokens.length ? tokens[tokenIdx] : null;
  const hint = current ? getHint(current, buffer) : { typed: '', remaining: '' };
  const nextKey = hint.remaining.charAt(0);
  const afterNext = hint.remaining.slice(1);

  return (
    <div className="bg-white dark:bg-slate-800 rounded-lg px-4 py-6 space-y-5 select-none">
      {/* かな（大） */}
      <div className="flex flex-wrap justify-center gap-1 text-5xl sm:text-6xl leading-snug font-sans font-bold">
        {tokens.map((token, i) => {
          if (i < tokenIdx) {
            return <span key={i} className="text-green-400">{token.kana}</span>;
          }
          if (i === tokenIdx) {
            return (
              <span key={i} className="text-slate-900 dark:text-white bg-yellow-300/70 dark:bg-yellow-400/40 rounded-md px-1 border-b-4 border-yellow-400">
                {token.kana}
              </span>
            );
          }
          return <span key={i} className="text-slate-400 dark:text-slate-500">{token.kana}</span>;
        })}
      </div>

      {/* ローマ字（大）: 打った分 / 次に打つキー / 残り */}
      <div className="flex flex-wrap justify-center items-baseline gap-x-2 gap-y-2 font-mono text-4xl sm:text-5xl tracking-wider">
        {tokens.map((token, i) => {
          if (i < tokenIdx) {
            return <span key={i} className="text-green-400">{shortestPattern(token)}</span>;
          }
          if (i === tokenIdx) {
            return (
              <span key={i} className="inline-flex items-baseline">
                <span className="text-green-400">{hint.typed}</span>
                {nextKey && (
                  <span className="mx-0.5 inline-flex items-center justify-center min-w-[1.4em] rounded-lg bg-yellow-400 text-slate-900 font-bold shadow-lg shadow-yellow-400/40 animate-pulse">
                    {nextKey}
                  </span>
                )}
                <span className="text-slate-500 dark:text-slate-300">{afterNext}</span>
              </span>
            );
          }
          return <span key={i} className="text-slate-400 dark:text-slate-500">{shortestPattern(token)}</span>;
        })}
      </div>
    </div>
  );
}

// ─── ダイレクトモード表示（コードなど）───
function DirectDisplay({
  target,
  position,
  flash,
  large,
}: {
  target: string;
  position: number;
  flash: boolean;
  large?: boolean;
}) {
  if (large) {
    return (
      <div
        className={`font-mono text-6xl sm:text-7xl font-bold tracking-widest text-center leading-snug bg-white dark:bg-slate-800 rounded-lg px-4 py-8 select-none whitespace-pre-wrap transition-colors duration-75 ${
          flash ? 'bg-red-100/80 dark:bg-red-900/40' : ''
        }`}
        style={{ fontVariantLigatures: 'none' }}
      >
        {target.split('').map((char, i) => {
          let cls = 'text-slate-400 dark:text-slate-500';
          if (i < position) cls = 'text-green-400';
          else if (i === position)
            cls = 'text-slate-900 bg-yellow-400 rounded-lg px-1 shadow-lg shadow-yellow-400/40 animate-pulse';
          return (
            <span key={i} className={`inline-block ${cls}`}>
              {char === ' ' ? '\u00A0' : char}
            </span>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className={`font-mono text-xl leading-relaxed bg-white dark:bg-slate-800 rounded-lg p-4 select-none whitespace-pre-wrap transition-colors duration-75 ${
        flash ? 'bg-red-100/80 dark:bg-red-900/40' : ''
      }`}
      style={{ fontVariantLigatures: 'none' }}
    >
      {target.split('').map((char, i) => {
        let cls = 'char-pending';
        if (i < position) cls = 'char-correct';
        else if (i === position) cls = 'char-current';

        if (char === '\n') {
          return (
            <span key={i} className={cls}>
              ↵<br />
            </span>
          );
        }
        return (
          <span key={i} className={cls}>
            {char}
          </span>
        );
      })}
    </div>
  );
}
