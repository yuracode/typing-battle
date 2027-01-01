import { useEffect, useRef } from 'react';
import { Socket } from 'socket.io-client';

/**
 * キーごとの正解・ミスを数え、お題が終わるたびにサーバーへ送る。
 * topicKey が変わるか画面を離れるときは自動で送るので、スキップや時間切れの分も残る。
 */
export function useKeyStats(socket: Socket, userId: string, topicKey: number) {
  const keysRef = useRef<Record<string, [number, number]>>({});

  const recordKey = (key: string, correct: boolean) => {
    if (!/^[\x20-\x7e\n\t]$/.test(key)) return; // IME で入力する文字はキーに対応しない
    const counts = (keysRef.current[key] ??= [0, 0]);
    counts[correct ? 0 : 1]++;
  };

  const flushKeys = () => {
    if (Object.keys(keysRef.current).length === 0) return;
    socket.emit('key_stats', { userId, keys: keysRef.current });
    keysRef.current = {};
  };

  useEffect(() => flushKeys, [topicKey]);

  return { recordKey, flushKeys };
}
