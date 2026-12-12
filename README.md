# ow-youtube-coaching-research

Overwatch 2 のコーチング／学習向け YouTube（および関連ハブ）を、**無料枠だけ**で定期検索し、候補 Markdown を溜めるリポジトリです。

- **KITSUNEGUIDE（owkitsune.com）とは分離**しています。本番・プレビュー・既存 Pages／Worker／API には触れません。
- 成果物は `candidates/` の追記バッチだけです。サイト特集への自動掲載・Kitsune への自動 PR はしません。
- この PC での常駐は不要です。実行は **GitHub Actions（公開リポ）** です。

## できること

1. `queries/search-terms.json` の検索語をローテーションして YouTube Data API で検索
2. `data/known-ids.json` / `data/known-urls.json` と突合して重複を避ける
3. 既存カタログと同じ項目の候補表を `candidates/追記-YYYYMMDD.md` に出力
4. 完了・枠枯渇・失敗を Discord Webhook に通知
5. 日次クォータが足りなければ **検索せず安全停止**（リトライループなし）

## 無料枠の前提（2026）

| 資源 | 既定の守り方 |
| --- | --- |
| YouTube `search.list` | 無料はおおよそ **1日100回**。このパイプラインは日次予算 **90**、1実行あたり既定 **10** 語 |
| YouTube その他読み取り | 日次ソフト上限を監視。`quotaExceeded` で即停止 |
| GitHub Actions | **公開リポ**なら標準ランナー分は無料。`concurrency` で同時実行は1本 |

有料プランや有料 LLM は使いません。分類はタイトル／概要のルールベースです（`confidence` はだいたい `medium` / `low`）。

## セットアップ（初回・ユーザー作業）

### 1. Google Cloud（無料）

1. [Google Cloud Console](https://console.cloud.google.com/) で新規プロジェクトを作成
2. **APIs & Services → Library** で **YouTube Data API v3** を有効化
3. **Credentials** で API キーを作成
4. キー文字列を控える（Git に載せない）

### 2. Discord Webhook（任意・推奨）

1. Discord サーバー設定 → 連携サービス → ウェブフック
2. 通知用チャンネルに Incoming Webhook を作成し URL を控える

### 3. このリポの Secrets

GitHub → **Settings → Secrets and variables → Actions** に登録:

| Name | 必須 | 内容 |
| --- | --- | --- |
| `YOUTUBE_API_KEY` | はい（本番検索） | 上記 API キー |
| `DISCORD_WEBHOOK_URL` | 推奨 | Discord Webhook URL |

### 4. 手動で1回確認

1. **Actions → Catalog discovery cron → Run workflow**
2. 最初は `dry_run = true` でカーソルだけ動くことを確認してもよい
3. 次に `dry_run = false` で実検索（Secrets 設定後）
4. `candidates/` と Discord 通知、Actions ログを見る  
   - 候補 0 件でもステータスが出れば成功扱いです
5. 問題なければ日次 cron（UTC 12:00）に任せます

**注意:** Secrets 未設定のまま `dry_run=false` だと失敗します。

## ローカル（任意・常駐しない）

Sibling に `ow-kitsune-guide` がある場合のシード:

```bash
node scripts/seed-from-catalog.mjs
# または
node scripts/seed-from-catalog.mjs /path/to/ow-youtube-coaching-catalog.md
```

乾いた実行:

```bash
# Windows PowerShell
$env:DRY_RUN=1; node scripts/run-pipeline.mjs
```

実検索（キーは環境変数または `.env` は自前で渡す）:

```bash
$env:YOUTUBE_API_KEY="your-key"
node scripts/run-pipeline.mjs
```

## Kitsune との境界

| やってよい | やらない |
| --- | --- |
| このリポに候補 MD をコミット | `ow-kitsune-guide` への自動 push／特集公開 |
| 人手で research カタログへ取り込む | 本番・`*.pages.dev` への負荷試験・全ページ煙テスト |
| 検索語の追加 | Kitsune 本番 Worker への機能混入 |

取り込みが必要になったら、次のどちらか（**ユーザー依頼時だけ**）:

1. Kitsune 側の `research/ow-youtube-coaching-catalog.md` へ人手で追記する
2. 管理画面 **https://owkitsune.com/admin/coaching** に `candidates/*.md` を貼って取り込む（状態・Gemini採点用。公開特集には自動では出ない）

## 主なファイル

```
queries/search-terms.json   # 検索語と cursor
data/known-ids.json         # 既知 id
data/known-urls.json        # 正規化 URL
data/quota-state.json       # 当日消費・停止理由
candidates/                 # 追記バッチ
scripts/run-pipeline.mjs    # 本体
scripts/seed-from-catalog.mjs
.github/workflows/catalog-cron.yml
```

## 除外・分類の方針

- キル集・ハイライト・パッチ読み上げのみなどはキーワードで除外寄り
- プレイリストも検索対象（`intent: playlist` の語では playlist 優先）
- 全視聴はしない。`sources_checked` に API 由来と明記
