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
| ローマ字変換 | kuroshiro + kuromoji |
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
- 画面右：全参加者のリアルタイム進捗バー + WPM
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
IPアドレスが自動表示されるので、学生はそのURLにアクセスします。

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

## テスト

Docker を起動していなくても実行できます。

```bash
cd backend && npm test
cd frontend && npm test
```

## ディレクトリ構成

```
typing-battle/
├── docker-compose.yml
├── setup.sh              # 初回セットアップ
├── start.sh              # 一括起動（授業用）
├── backend/
│   └── src/
│       ├── index.ts
│       ├── routes/       # REST API
│       ├── socket/       # Socket.IO ハンドラ
│       ├── db/           # DBクライアント・スキーマ・シード
│       └── redis/        # Redisクライアント
└── frontend/
    └── src/
        ├── pages/        # LobbyPage / PracticePage / BattlePage
        ├── components/   # TypingArea, ScoreBoard, PlayerList, Countdown
        ├── hooks/        # useSocket, useTyping
        └── types/
```

## Socket.IO イベント

### クライアント → サーバー

| イベント | ペイロード |
|---|---|
| `join_lobby` | `{ nickname }` |
| `join_battle` | `{ nickname }` |
| `typing_progress` | `{ sessionId, progress, wpm }` |
| `typing_complete` | `{ sessionId, wpm, accuracy }` |

### サーバー → クライアント

| イベント | ペイロード |
|---|---|
| `lobby_joined` | `{ userId, players[] }` |
| `player_joined` | `{ players[] }` |
| `battle_countdown` | `{ count }` |
| `battle_start` | `{ topic, timeLimit }` |
| `progress_update` | `{ players[] }` |
| `battle_end` | `{ rankings[] }` |
