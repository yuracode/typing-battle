import { FormEvent, useEffect, useRef, useState } from 'react';
import { Topic } from '../types';
import TopicFilterBar, { CATEGORIES, matchesFilter, TopicFilterValue, topicLabel } from '../components/TopicFilter';
import { hostHeaders } from '../utils/hostPin';

interface ManagedTopic extends Topic {
  enabled: boolean;
  custom: boolean; // 先生が追加したお題
  used: boolean;   // 成績が残っている（削除できない）
}

interface Props {
  onBack: () => void;
}

const LANGUAGES = [
  ['java', 'Java'], ['javascript', 'JavaScript'], ['python', 'Python'], ['html', 'HTML'],
  ['css', 'CSS'], ['typescript', 'TypeScript'], ['sql', 'SQL'],
] as const;

const EMPTY = { theme: 'japanese', category: '', content: '', furigana: '' };

/** 先生用API。失敗したときはサーバーの説明を例外にして返す */
async function api<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const res = await fetch(`/api/topics${path}`, {
    method,
    headers: { ...hostHeaders(), ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? '通信に失敗しました');
  return data;
}

const fieldClass =
  'w-full bg-slate-100 dark:bg-slate-700 text-slate-900 dark:text-white px-4 py-3 rounded-lg border border-slate-300 dark:border-slate-600 focus:border-sky-400 focus:outline-none';
const smallButton = 'text-xs font-bold px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50';
const grayButton = `${smallButton} bg-slate-200 dark:bg-slate-600 hover:bg-slate-300 dark:hover:bg-slate-500 text-slate-700 dark:text-slate-200`;

/** 先生用：お題の追加・編集・出題の切り替え */
export default function Topics({ onBack }: Props) {
  const [topics, setTopics] = useState<ManagedTopic[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [filter, setFilter] = useState<TopicFilterValue>('all');
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const isJapanese = form.theme === 'japanese';

  /** 操作を1つずつ実行し、結果を画面に出す */
  const run = async (action: () => Promise<string | void>) => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await action();
      if (text) setMessage({ ok: true, text });
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const reload = async () => setTopics(await api<ManagedTopic[]>('/manage'));

  useEffect(() => { void run(reload); }, []);

  const resetForm = () => { setForm({ ...EMPTY, theme: form.theme, category: form.category }); setEditingId(null); };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const body = isJapanese
        ? { type: 'japanese', category: form.category || null, content: form.content, furigana: form.furigana }
        : { type: 'code', language: form.theme, content: form.content };
      await (editingId === null ? api('', 'POST', body) : api(`/${editingId}`, 'PUT', body));
      const text = editingId === null ? 'お題を追加しました' : 'お題を保存しました';
      resetForm();
      await reload();
      return text;
    });
  };

  const handleFurigana = () => run(async () => {
    const { furigana } = await api<{ furigana: string }>('/furigana', 'POST', { content: form.content });
    setForm((f) => ({ ...f, furigana }));
    return 'ふりがなを入れました。読み間違いがないか確認してください';
  });

  const handleEdit = (t: ManagedTopic) => {
    setEditingId(t.id);
    setForm({ theme: t.language ?? 'japanese', category: t.category ?? '', content: t.content, furigana: t.furigana ?? '' });
    setMessage(null);
    formRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  };

  const handleToggle = (t: ManagedTopic) => run(async () => {
    await api(`/${t.id}/enabled`, 'PATCH', { enabled: !t.enabled });
    await reload();
  });

  const handleDelete = (t: ManagedTopic) => run(async () => {
    setConfirmId(null);
    await api(`/${t.id}`, 'DELETE');
    if (editingId === t.id) resetForm();
    await reload();
    return 'お題を削除しました';
  });

  const shown = (topics ?? []).filter((t) => matchesFilter(t, filter));
  const enabledCount = shown.filter((t) => t.enabled).length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <button onClick={onBack} className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors text-sm">
          ← ロビーへ戻る
        </button>
        <h1 className="text-2xl font-bold text-sky-400">📝 お題の管理</h1>

        <form ref={formRef} onSubmit={handleSubmit} className="bg-white dark:bg-slate-800 rounded-2xl p-6 space-y-4">
          <h2 className="font-bold text-slate-700 dark:text-slate-300">{editingId === null ? 'お題を追加' : 'お題を編集'}</h2>
          <div className="space-y-1">
            <label htmlFor="topic-theme" className="block text-sm text-slate-700 dark:text-slate-300">テーマ</label>
            <select
              id="topic-theme"
              value={form.theme}
              onChange={(e) => setForm({ ...form, theme: e.target.value })}
              className={fieldClass}
            >
              <option value="japanese">日本語</option>
              {LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          {isJapanese && (
            <div className="space-y-1">
              <label htmlFor="topic-category" className="block text-sm text-slate-700 dark:text-slate-300">分類</label>
              <select
                id="topic-category"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className={fieldClass}
              >
                <option value="">分類なし</option>
                {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          )}
          <div className="space-y-1">
            <label htmlFor="topic-content" className="block text-sm text-slate-700 dark:text-slate-300">
              本文（1000文字まで）
            </label>
            <textarea
              id="topic-content"
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              rows={isJapanese ? 3 : 8}
              maxLength={1000}
              spellCheck={false}
              className={`${fieldClass} ${isJapanese ? '' : 'font-mono text-sm'}`}
            />
            {!isJapanese && (
              <p className="text-xs text-slate-500 dark:text-slate-400">字下げのタブは半角スペース4つに変換されます</p>
            )}
          </div>
          {isJapanese && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label htmlFor="topic-furigana" className="text-sm text-slate-700 dark:text-slate-300">
                  ふりがな（学生はこれをローマ字で打ちます）
                </label>
                <button type="button" onClick={handleFurigana} disabled={busy || !form.content.trim()} className={grayButton}>
                  ふりがなを自動入力
                </button>
              </div>
              <textarea
                id="topic-furigana"
                value={form.furigana}
                onChange={(e) => setForm({ ...form, furigana: e.target.value })}
                rows={3}
                className={fieldClass}
              />
            </div>
          )}
          {message && (
            <p role="status" className={`text-sm ${message.ok ? 'text-emerald-500' : 'text-red-400'}`}>{message.text}</p>
          )}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy || !form.content.trim() || (isJapanese && !form.furigana.trim())}
              className="flex-1 bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-bold py-3 rounded-xl transition-colors"
            >
              {editingId === null ? '追加する' : '保存する'}
            </button>
            {editingId !== null && (
              <button type="button" onClick={resetForm} className={`${grayButton} px-6`}>やめる</button>
            )}
          </div>
        </form>

        <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 space-y-4">
          <TopicFilterBar withCategories value={filter} onChange={setFilter} />
          {topics && (
            <p className="text-sm text-slate-500 dark:text-slate-400">{shown.length}件中 {enabledCount}件を出題中</p>
          )}
          <ul className="space-y-2">
            {shown.map((t) => (
              <li key={t.id} className={`bg-slate-100 dark:bg-slate-700 rounded-lg p-3 space-y-2 ${t.enabled ? '' : 'opacity-60'}`}>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-bold">{topicLabel(t)}</span>
                  {t.custom && <span className="text-sky-500 font-bold">追加したお題</span>}
                  {!t.enabled && <span className="text-red-400 font-bold">出題しない</span>}
                  <span className="ml-auto flex gap-2">
                    {confirmId === t.id ? (
                      <>
                        <button onClick={() => handleDelete(t)} disabled={busy} className={`${smallButton} bg-red-700 hover:bg-red-600 text-white`}>
                          本当に削除
                        </button>
                        <button onClick={() => setConfirmId(null)} className={grayButton}>やめる</button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => handleToggle(t)} disabled={busy} className={grayButton}>
                          {t.enabled ? '出題しない' : '出題する'}
                        </button>
                        {t.custom && <button onClick={() => handleEdit(t)} disabled={busy} className={grayButton}>編集</button>}
                        {t.custom && !t.used && (
                          <button onClick={() => setConfirmId(t.id)} disabled={busy} className={grayButton}>削除</button>
                        )}
                      </>
                    )}
                  </span>
                </div>
                <p className={`text-sm text-slate-900 dark:text-white whitespace-pre-wrap break-words line-clamp-3 ${t.language ? 'font-mono' : ''}`}>
                  {t.content}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
