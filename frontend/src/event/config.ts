// ─────────────────────────────────────────────
// イベントモード設定
// 当日の調整はこのファイルだけ触ればOK
// ─────────────────────────────────────────────

export type EventRank = 'S' | 'A' | 'B' | 'C';

export interface EventStep {
  /** 画面表示名 */
  title: string;
  /** 一言説明 */
  description: string;
  /** direct: 英字そのまま / romaji: ひらがなをローマ字入力 / topic: DBの日本語お題 */
  mode: 'direct' | 'romaji' | 'topic';
  /** 制限時間（秒） */
  seconds: number;
  /** スコア係数（打鍵数 × weight） */
  weight: number;
  /** 出題リスト（topic モードでは未使用） */
  items: string[];
  /** お題ごとの補足（英単語の意味など）。表示のみで入力対象ではない */
  hints?: Record<string, string>;
}

/** 各ステップ 30秒 × 4 = 2分 */
export const STEP_SECONDS = 30;

/** ステップ間インターバル（秒） */
export const INTERVAL_SECONDS = 3;

export const EVENT_STEPS: EventStep[] = [
  {
    title: 'アルファベット',
    description: '表示された文字をそのまま打とう',
    mode: 'direct',
    seconds: STEP_SECONDS,
    weight: 1.0,
    items: [
      'abc', 'def', 'ghi', 'jkl', 'mno', 'pqr', 'stu', 'vwx', 'yz',
      'asdf', 'jkl', 'fj', 'dk', 'sl', 'qwer', 'uiop', 'zxcv', 'bnm',
      'aaa', 'sss', 'ddd', 'fff', 'jjj', 'kkk', 'lll',
      'ab cd', 'ef gh', 'ij kl', 'mn op',
    ],
  },
  {
    title: '英単語',
    description: 'かんたんな英単語',
    mode: 'direct',
    seconds: STEP_SECONDS,
    weight: 1.2,
    items: [
      'cat', 'dog', 'sun', 'egg', 'red', 'run', 'box', 'cup',
      'book', 'fish', 'game', 'hand', 'moon', 'star', 'tree', 'milk',
      'apple', 'hello', 'world', 'japan', 'happy', 'music', 'water', 'smile',
      'school', 'friend', 'python', 'typing', 'summer', 'orange',
      'computer', 'keyboard', 'internet',
    ],
    hints: {
      cat: 'ねこ', dog: 'いぬ', sun: 'たいよう', egg: 'たまご', red: 'あか', run: 'はしる', box: 'はこ', cup: 'コップ',
      book: 'ほん', fish: 'さかな', game: 'ゲーム', hand: 'て', moon: 'つき', star: 'ほし', tree: 'き', milk: 'ぎゅうにゅう',
      apple: 'りんご', hello: 'こんにちは', world: 'せかい', japan: 'にほん', happy: 'しあわせ', music: 'おんがく', water: 'みず', smile: 'えがお',
      school: 'がっこう', friend: 'ともだち', python: 'パイソン（プログラミング言語）', typing: 'タイピング', summer: 'なつ', orange: 'オレンジ',
      computer: 'コンピュータ', keyboard: 'キーボード', internet: 'インターネット',
    },
  },
  {
    title: 'ひらがな単語',
    description: 'ローマ字で入力（ねこ → neko）',
    mode: 'romaji',
    seconds: STEP_SECONDS,
    weight: 1.5,
    items: [
      'ねこ', 'いぬ', 'うみ', 'やま', 'そら', 'ほし', 'はな', 'みず',
      'さくら', 'りんご', 'ばなな', 'たまご', 'くるま', 'でんしゃ', 'ともだち', 'せんせい',
      'がっこう', 'きょうと', 'おんがく', 'たいよう', 'にっぽん', 'がくせい', 'ぱそこん',
      'こんにちは', 'ありがとう', 'おはよう', 'さようなら', 'たいぴんぐ', 'きーぼーど',
    ],
  },
  {
    title: 'みじかい文',
    description: 'ひらがなの短い文をローマ字で',
    mode: 'romaji',
    seconds: STEP_SECONDS,
    weight: 1.8,
    items: [
      'きょうはいいてんきです',
      'わたしはがくせいです',
      'ねこがすきです',
      'あしたはやすみです',
      'たいぴんぐはたのしい',
      'おはようございます',
      'いっしょにあそぼう',
      'ごはんをたべます',
      'ほんをよみます',
      'がっこうにいきます',
      'でんしゃにのります',
      'おんがくをききます',
      'ともだちとはなします',
      'あさはやくおきます',
      'ぱそこんをつかいます',
      'きょうもがんばろう',
    ],
  },
  // 日本語の文章（topic モード）は長い＆専門用語があるため外した。
  // 復活させる場合: { title: '日本語の文章', mode: 'topic', seconds: STEP_SECONDS, weight: 2.0, items: [] }
];

/** 合計時間（秒） */
export const TOTAL_SECONDS = EVENT_STEPS.reduce((s, x) => s + x.seconds, 0);

/** ミス1回あたりの減点 */
export const MISTAKE_PENALTY = 1;

export interface RankThreshold { rank: EventRank; min: number }

/**
 * ランクしきい値のデフォルト（スコア以上でそのランク。上から順に判定）
 * 実際の値はプロジェクト直下の event-settings.json から取得し、取れない場合はこれを使う
 */
export const RANK_THRESHOLDS: RankThreshold[] = [
  { rank: 'S', min: 660 },
  { rank: 'A', min: 440 },
  { rank: 'B', min: 260 },
  { rank: 'C', min: 0 },
];

/** event-settings.json のしきい値を取得（失敗時はデフォルト） */
export async function loadRankThresholds(): Promise<RankThreshold[]> {
  try {
    const res = await fetch('/api/event/settings', { cache: 'no-store' });
    if (!res.ok) return RANK_THRESHOLDS;
    const json = await res.json();
    const t = json?.rankThresholds ?? {};
    const pick = (r: EventRank, fallback: number) =>
      typeof t[r] === 'number' && Number.isFinite(t[r]) ? t[r] : fallback;
    return [
      { rank: 'S', min: pick('S', 660) },
      { rank: 'A', min: pick('A', 440) },
      { rank: 'B', min: pick('B', 260) },
      { rank: 'C', min: 0 },
    ];
  } catch {
    return RANK_THRESHOLDS;
  }
}

export const RANK_STYLE: Record<EventRank, { color: string; glow: string; label: string }> = {
  S: { color: 'text-yellow-400', glow: 'shadow-yellow-400/60', label: '最高ランク！すごい！' },
  A: { color: 'text-sky-400',    glow: 'shadow-sky-400/60',    label: 'かなり速い！' },
  B: { color: 'text-emerald-400', glow: 'shadow-emerald-400/60', label: 'いい感じ！' },
  C: { color: 'text-slate-400',  glow: 'shadow-slate-400/60',  label: 'これから伸びる！' },
};

export interface StepResult {
  title: string;
  typedChars: number;
  mistakes: number;
  completed: number;
  weight: number;
  score: number;
}

export function calcStepScore(typedChars: number, mistakes: number, weight: number): number {
  return Math.max(0, Math.round(typedChars * weight - mistakes * MISTAKE_PENALTY));
}

export function calcRank(totalScore: number, thresholds: RankThreshold[] = RANK_THRESHOLDS): EventRank {
  for (const t of thresholds) {
    if (totalScore >= t.min) return t.rank;
  }
  return 'C';
}
