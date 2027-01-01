/** 日本語のお題の分類（backend/src/topicInput.ts と合わせる） */
export const CATEGORIES = [
  ['it', 'IT・パソコン'], ['programming', 'プログラミング'], ['test', 'テスト'], ['spec', '仕様書'],
] as const;
type Category = (typeof CATEGORIES)[number][0];

export type TopicFilterValue = 'all' | 'japanese' | `japanese:${Category}` | 'java' | 'javascript' | 'python' | 'html' | 'css' | 'typescript' | 'sql';

interface Option {
  value: TopicFilterValue;
  label: string;
  color: string;
}

const OPTIONS: Option[] = [
  { value: 'all',        label: 'すべて',     color: 'bg-slate-600 hover:bg-slate-500 data-[active=true]:bg-slate-400' },
  { value: 'japanese',   label: '🇯🇵 日本語', color: 'bg-purple-700 hover:bg-purple-600 data-[active=true]:bg-purple-500' },
  { value: 'java',       label: 'Java',       color: 'bg-amber-700  hover:bg-amber-600  data-[active=true]:bg-amber-500'  },
  { value: 'javascript', label: 'JavaScript', color: 'bg-yellow-600 hover:bg-yellow-500 data-[active=true]:bg-yellow-400 data-[active=true]:text-black' },
  { value: 'python',     label: 'Python',     color: 'bg-sky-700    hover:bg-sky-600    data-[active=true]:bg-sky-500'    },
  { value: 'html',       label: 'HTML',       color: 'bg-orange-700 hover:bg-orange-600 data-[active=true]:bg-orange-500' },
  { value: 'css',        label: 'CSS',        color: 'bg-blue-700   hover:bg-blue-600   data-[active=true]:bg-blue-500'   },
  { value: 'typescript', label: 'TypeScript', color: 'bg-indigo-700 hover:bg-indigo-600 data-[active=true]:bg-indigo-500' },
  { value: 'sql',        label: 'SQL',        color: 'bg-teal-700   hover:bg-teal-600   data-[active=true]:bg-teal-500'   },
];

/** 'japanese:test' を種別と分類に分ける */
const split = (filter: string) => filter.split(':') as [string, string?];

const categoryLabel = (category?: string | null) => CATEGORIES.find(([key]) => key === category)?.[1];

export const themeLabel = (value: string) => {
  const [theme, category] = split(value);
  const label = OPTIONS.find((o) => o.value === theme)?.label ?? theme;
  return category ? `${label}・${categoryLabel(category)}` : label;
};

export const themeColor = (value: string) => OPTIONS.find((o) => o.value === split(value)[0])?.color ?? '';

/** お題に付ける表示（例：日本語・テスト / JAVA） */
export function topicLabel(topic: { type: string; language?: string | null; category?: string | null }): string {
  if (topic.type !== 'japanese') return topic.language?.toUpperCase() ?? '';
  const label = categoryLabel(topic.category);
  return label ? `日本語・${label}` : '日本語';
}

/** お題が絞り込みの条件に合うか */
export function matchesFilter(topic: { language?: string | null; category?: string | null }, filter: TopicFilterValue): boolean {
  const [theme, category] = split(filter);
  return theme === 'all' || ((topic.language ?? 'japanese') === theme && (!category || topic.category === category));
}

/** start_battle に渡すオブジェクトに変換 */
export function filterToTopicFilter(filter: TopicFilterValue): { type?: string; language?: string; category?: string } | undefined {
  const [theme, category] = split(filter);
  if (theme === 'all') return undefined;
  if (theme === 'japanese') return { type: 'japanese', ...(category && { category }) };
  return { type: 'code', language: theme };
}

/** APIクエリパラメータに変換 */
export const filterToParams = (filter: TopicFilterValue) => new URLSearchParams(filterToTopicFilter(filter));

interface Props {
  value: TopicFilterValue;
  onChange: (v: TopicFilterValue) => void;
  disabled?: boolean;
  /** 日本語を選んだときに、分類も選べるようにする */
  withCategories?: boolean;
}

export default function TopicFilterBar({ value, onChange, disabled, withCategories }: Props) {
  const button = (key: TopicFilterValue, label: string, color: string, active: boolean) => (
    <button
      key={key}
      type="button"
      data-active={active}
      aria-pressed={active}
      onClick={() => onChange(key)}
      disabled={disabled}
      className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-colors text-white disabled:opacity-50 disabled:cursor-not-allowed ${color}`}
    >
      {label}
    </button>
  );
  const theme = split(value)[0];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {OPTIONS.map((o) => button(o.value, o.label, o.color, o.value === theme))}
      </div>
      {withCategories && theme === 'japanese' && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-500 dark:text-slate-400">日本語の分類:</span>
          {button('japanese', '全部', themeColor('japanese'), value === 'japanese')}
          {CATEGORIES.map(([key, label]) => button(`japanese:${key}`, label, themeColor('japanese'), value === `japanese:${key}`))}
        </div>
      )}
    </div>
  );
}
