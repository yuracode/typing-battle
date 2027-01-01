// クライアントから届くスコアの検証。
// 打鍵はブラウザ側で数えるため完全な不正防止はできないが、ありえない値は受け付けない。

/** 持続的に打てる上限（打/秒）。世界記録級でも 25 打/秒程度 */
const MAX_KEYS_PER_SEC = 25;
/** 短時間の計測誤差や、IME でまとめて確定した分の余裕 */
const BURST_ALLOWANCE = 20;

export const isCount = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 1_000_000;

export function isPlausibleSpeed(typedChars: number, durationMs: number): boolean {
  return typedChars <= (durationMs / 1000) * MAX_KEYS_PER_SEC + BURST_ALLOWANCE;
}

/** そのお題で数えられる打鍵数の上限 */
export function maxTypedChars(topic: { type: string; content: string; furigana?: string | null }): number {
  // かな1文字はローマ字で最大4打（っ → xtsu など）
  return topic.type === 'japanese' ? (topic.furigana ?? topic.content).length * 4 : topic.content.length;
}

export function calcAccuracy(typedChars: number, mistakes: number): number {
  const total = typedChars + mistakes;
  return total > 0 ? Math.round((typedChars / total) * 100) : 0;
}

export function calcWpm(typedChars: number, durationMs: number): number {
  return durationMs > 0 ? Math.round(typedChars / 5 / (durationMs / 60000)) : 0;
}
