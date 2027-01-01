import path from 'path';
import kuromoji from 'kuromoji';

// 先生が追加するお題の検証と、ふりがなの自動入力。
// 打てない文字が混ざると学生がその問題で止まってしまうため、保存前に必ず確認する。

export const CODE_LANGUAGES = ['java', 'javascript', 'python', 'html', 'css', 'typescript', 'sql'];
/** 日本語のお題の分類（表示名は CSV に使う。frontend/src/components/TopicFilter.tsx と合わせる） */
export const CATEGORIES: Record<string, string> = {
  it: 'IT・パソコン', programming: 'プログラミング', test: 'テスト', spec: '仕様書',
};
export const MAX_CONTENT = 1000;

export interface TopicInput {
  type: 'japanese' | 'code';
  language: string | null;
  category: string | null;
  content: string;
  furigana: string | null;
}

/** フロントの romajiEngine が受け付ける文字（かな・基本の記号・半角英数字） */
const isTypable = (ch: string) => /[ぁ-んァ-ヴー。、・「」\x20-\x7e]/.test(ch) && !/[ゎゐゑヮヰヱ]/.test(ch);

/** 全角英数・半角カナなどの表記ゆれをそろえる */
const normalizeKana = (s: string) => s.normalize('NFKC').replace(/\s*\n\s*/g, '').trim();

const toHiragana = (s: string) =>
  s.replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));

/** 入力を検証して保存できる形に整える。問題があれば理由を返す */
export function parseTopic(body: any): TopicInput | { error: string } {
  const { type, language, category, content, furigana } = body ?? {};
  if (type !== 'japanese' && type !== 'code') return { error: '種別を選んでください' };
  if (typeof content !== 'string' || !content.trim()) return { error: '本文を入力してください' };
  if (content.length > MAX_CONTENT) return { error: `本文は${MAX_CONTENT}文字以内にしてください` };

  if (type === 'code') {
    if (!CODE_LANGUAGES.includes(language)) return { error: '言語を選んでください' };
    return {
      type,
      language,
      category: null,
      furigana: null,
      // Tab キーは半角スペース4つとして判定する。行末の空白は見えないので取り除く
      content: content
        .replace(/\r\n?/g, '\n')
        .replace(/\t/g, '    ')
        .replace(/[ \u3000]+$/gm, '')
        .replace(/^\n+|\n+$/g, ''),
    };
  }

  if (category && !Object.keys(CATEGORIES).includes(category)) return { error: '分類を選び直してください' };
  if (typeof furigana !== 'string' || !furigana.trim()) return { error: 'ふりがなを入力してください' };
  const kana = normalizeKana(furigana.replace(/\r\n?/g, '\n'));
  if (kana.length > MAX_CONTENT * 2) return { error: 'ふりがなが長すぎます' };
  const bad = [...new Set([...kana].filter((ch) => !isTypable(ch)))];
  if (bad.length > 0) return { error: `ふりがなに打てない文字があります：${bad.slice(0, 10).join(' ')}` };
  return { type, language: null, category: category || null, content: content.replace(/\s*\n\s*/g, '').trim(), furigana: kana };
}

type Tokenizer = kuromoji.Tokenizer<kuromoji.IpadicFeatures>;
let tokenizer: Promise<Tokenizer> | null = null;

/** 辞書は読み込みに時間がかかりメモリも使うので、最初に使うときに1回だけ読み込む */
function getTokenizer(): Promise<Tokenizer> {
  tokenizer ??= new Promise<Tokenizer>((resolve, reject) => {
    const dicPath = path.join(path.dirname(require.resolve('kuromoji/package.json')), 'dict');
    kuromoji.builder({ dicPath }).build((err, t) => (err ? reject(err) : resolve(t)));
  }).catch((err) => {
    tokenizer = null; // 次の呼び出しでやり直せるように
    throw err;
  });
  return tokenizer;
}

/** 漢字を読みに直した下書きを作る。読み間違いがあるので、先生に確認してもらう前提 */
export async function suggestFurigana(content: string): Promise<string> {
  const tokens = (await getTokenizer()).tokenize(normalizeKana(content));
  return tokens
    .map(({ surface_form: s, reading }) => ([...s].every(isTypable) ? s : toHiragana(reading ?? s)))
    .join('');
}

