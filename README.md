# Typing Battle

専門学校の授業で使用するリアルタイムタイピング対戦Webアプリです。
約30名の学生がブラウザから参加し、練習・対戦を行えます。

## 技術スタック

| レイヤー | 技術 |
|---|---|
| フロントエンド | React 18 + Vite + TypeScript + Tailwind CSS |
| バックエンド | Node.js + Express + Socket.IO + TypeScript |
| リアルタイム/キャッシュ | Redis |
| 永続化DB | PostgreSQL |
| ふりがなの自動入力 | kuromoji |
| ローマ字の判定 | 自作（`frontend/src/utils/romajiEngine.ts`） |
| コンテナ | Docker Compose |

## 機能

### 練習モード
- お題（日本語文章 or コードスニペット）をランダム表示
- 日本語は「IT・パソコン / プログラミング / テスト / 仕様書」の分類で絞り込める（対戦モードも同じ）
- 本文・ふりがな（カタカナ）・ローマ字を表示
- WPM・正確率をリアルタイム計測、DBに保存
- 成績画面で伸びと弱点を確認できる
  - **成長グラフ**：速さと正確率の1日ごとの平均（過去90日・テーマ別）
  - **苦手キー**：ミスした割合の高いキー（過去30日の練習と対戦。10打以上のキーが対象）

### 対戦モード
- 3・2・1カウントダウン後に全員同時スタート
- 画面左：自分のタイピングエリア
- 画面右：全参加者のリアルタイム順位（結果発表と同じく打鍵数の順）
- 全員完了 or 制限時間（1・3・5・10分）で終了 → ランキング発表
- **チーム戦**：先生が2〜4チームを選ぶと、参加者が自動で均等に分かれる。1人あたりの平均打鍵数で競うので、人数が違っても公平
- お題が出てから10秒たつとスキップ可能（打った分は合計に残り、完了数には数えない）

### 先生メニュー（`?host=1`）
- **お題の追加・管理**：日本語・コードのお題を追加。日本語のふりがなは自動入力できる（読み間違いがあるので要確認）
  - 追加したお題は編集できる。成績が残っていなければ削除もできる
  - 標準のお題は起動のたびに入れ直されるため、編集・削除はできない。「出題しない」に切り替えると出題されなくなる
- **成績のCSV保存**：学生ごとのまとめ / 1問ごとの記録を、今日・今週・全期間で保存

## 必要環境

- Docker / Docker Compose
- Node.js 22.12 以上（テストの実行に必要）
- npm

## セットアップ

```bash
# リポジトリをクローン後、セットアップスクリプトを実行
chmod +x setup.sh
./setup.sh
```

セットアップスクリプトは以下を自動実行します：

1. Docker コンテナ（PostgreSQL + Redis）の起動
2. バックエンド・フロントエンドの `npm install`

## 起動方法

### 開発環境（ターミナル2つ）

```bash
# ターミナル1：バックエンド
cd backend && npm run dev

# ターミナル2：フロントエンド
cd frontend && npm run dev
```

### 一括起動スクリプト（本番・授業用）

```bash
chmod +x start.sh
./start.sh
```

フロントエンドをビルドしてバックエンドのみ起動します。
学生は、このPCのIPアドレスのURLにアクセスします。

**WSL2 で動かす場合**：起動時に表示されるIPアドレスは WSL2 の中のもので、他のPCからはつながりません。
Windows の PowerShell を**管理者として**開いて `setup-portproxy.ps1` を実行し、最後に表示される「バックエンド」のURLを使ってください。
WSL2 のIPアドレスは再起動で変わるため、PCを再起動したら実行し直します。

## アクセス先

| 対象 | URL |
|---|---|
| 学生（フロントエンド開発時） | http://localhost:5173 |
| バックエンドAPI | http://localhost:3001/api/health |
| 先生用（対戦管理） | http://\<IPアドレス\>:3001/?host=1 |

## ポート一覧

| サービス | ポート |
|---|---|
| フロントエンド (Vite) | 5173 |
| バックエンド (Express) | 3001 |
| PostgreSQL | 5432 |
| Redis | 6379 |

## DBシード

お題データを投入・再投入するには：

```bash
cd backend && npm run db:seed
```

## 先生用PIN

`?host=1` の画面を開くとPINを求められます。対戦の開始・強制終了、お題の管理、CSV保存、履歴の削除は、PINを入力した先生だけが行えます。

- **固定する場合**：`backend/.env.example` を `backend/.env` にコピーし、`HOST_PIN` を設定して再起動
- **未設定の場合**：起動するたびに8桁のPINが自動発行され、バックエンドの起動ログに表示されます
- PINを1分間に10回間違えると、その接続元からは最大1分間ログインできなくなります（ログイン済みの先生には影響しません）

## テスト

Docker を起動していなくても実行できます。

```bash
cd backend && npm test
cd frontend && npm test
```

## ディレクトリ構成

```
typing-battle/
├── docker-compose.yml       # PostgreSQL + Redis
├── setup.sh                 # 初回セットアップ
├── start.sh / stop.sh       # 一括起動・停止（授業用）
├── setup-portproxy.ps1      # WSL2 に他のPCからつなぐためのWindows側の設定（削除は cleanup-portproxy.ps1）
├── event-settings.json      # イベントモードの設定
├── backend/
│   ├── src/
│   │   ├── index.ts         # サーバー起動・既存DBの更新
│   │   ├── hostAuth.ts      # 先生用PINの確認
│   │   ├── scoring.ts       # 速さ・正確率の計算、ありえない値の判定
│   │   ├── ranking.ts / growth.ts / exportCsv.ts  # ランキング / 成長グラフ・苦手キー / CSV
│   │   ├── teams.ts         # チーム分け
│   │   ├── topicInput.ts    # お題の検証・ふりがなの自動入力
│   │   ├── routes/          # REST API（topics, scores, users, host, event）
│   │   ├── socket/          # battleHandler（対戦）, practiceHandler（練習）
│   │   ├── db/              # schema.sql, seed.ts, testSpecTopics.ts
│   │   └── redis/
│   └── tests/
└── frontend/
    ├── src/
    │   ├── pages/           # Lobby, Practice, Battle, Result, Ranking, Stats, Topics, Event, EventBoard
    │   ├── components/      # TypingInput, ProgressBar, TeamBoard, TopicFilter, LineChart など
    │   ├── hooks/           # useKeyStats
    │   ├── utils/           # romajiEngine（ローマ字判定）, hostPin, teams
    │   ├── event/           # イベントモードの出題内容
    │   └── types/
    └── tests/
```

## Socket.IO イベント

### クライアント → サーバー

| イベント | ペイロード |
|---|---|
| `join_battle` | `{ nickname, userId, isHost?, hostPin? }` |
| `set_teams`（先生） | `{ teamCount }`（0 は個人戦、2〜4） |
| `start_battle`（先生） | `{ topicFilter?: { type?, language?, category? }, timeLimit }` |
| `force_end_battle`（先生） | なし |
| `typing_progress` | `{ progress, typedChars, mistakes }` |
| `typing_complete` | `{ typedChars, mistakes, durationMs }` |
| `skip_topic` | `{ typedChars, mistakes }` |
| `practice:complete` | `{ userId, topicId, accuracy, typedChars, durationMs }` |
| `key_stats` | `{ userId, keys: { a: [正解, ミス] } }` |

### サーバー → クライアント

| イベント | ペイロード |
|---|---|
| `battle_joined` | `{ sessionId }` |
| `players_update` | `{ players[], teamCount }` |
| `battle_countdown` | `{ count }` |
| `battle_start` | `{ topic, totalTopics, timeLimit, players[]?, elapsedMs? }` |
| `next_topic` | `{ topic, topicIndex, totalTopics }` |
| `skip_rejected` | なし |
| `progress_update` | `{ players[] }` |
| `battle_end` | `{ rankings[] }` |
| `battle_error` | `{ message }` |
| `practice:saved` | `{ score, newBest }` |
| `practice:error` | `{ message }` |
