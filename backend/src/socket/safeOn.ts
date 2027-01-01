import { Socket } from 'socket.io';

/**
 * 例外をログに残して握りつぶす socket.on。
 * 非同期ハンドラの未処理例外は Node.js のプロセスごと落とし、全員が切断されてしまうため、
 * Socket.IO のハンドラは必ずこれで登録する。
 */
export function safeOn(socket: Socket, event: string, handler: (payload: any) => Promise<void>) {
  socket.on(event, async (payload: unknown) => {
    try {
      // 引数なし・null で届いても分割代入で落ちないようにする
      await handler(payload ?? {});
    } catch (err) {
      console.error(`${event} の処理に失敗`, err);
    }
  });
}
