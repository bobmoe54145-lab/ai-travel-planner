# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 作業ルール

共通ルールは `~/dev-knowledge/standards/` にある。ここにはこのプロジェクト固有のことだけ書く。

## Project Status

スクールの課題：Dify で作ったチャットボット（AI旅行プランナー）と API 連携したチャットボット Web アプリ。

作る順番：
1. 画面・中継の関数・モックでの確認（完了 2026-12-18）
2. Dify でアプリを作り、本物の API キーで確認（完了 2026-12-18：チャットボット型。返事・会話の継続・しおりの表とチェックリストを確認）
3. Vercel で公開（完了 2026-12-18）

公開先：https://ai-travel-planner-iota-beige.vercel.app（Vercel プロジェクト ai-travel-planner。環境変数 DIFY_API_KEY は sensitive、DIFY_API_BASE）
GitHub：https://github.com/bobmoe54145-lab/ai-travel-planner（公開）

## Commands

- `DIFY_API_KEY= PORT=3001 node dev-server.js` — `.env` があってもモックで動かす（クレジットを使わない確認用）
- `npm run dev` — http://localhost:3000。`.env` に `DIFY_API_KEY` がなければモック（`test/mock-dify.js`）で動く
- `npm test` — `node --test test/*.test.js`（fetch を差し替えて api/ を試す）

## 動作確認のルール

- Dify の無料プラン（Sandbox）はクレジットが少ない（2026-12 時点で残り 130）。確認はまずモックで行い、本物の Dify への送信は最小限にする。
- 本物の Dify で確かめるとき、しおりの返事は約50秒かかる。Claude in Chrome の javascript_tool は45秒で切れるので、送信と結果の確認を別々の呼び出しに分ける。
- 確認で使ったブラウザの localStorage（キー `ai-travel-planner:v1`）は終わったら消す。

## Architecture

- ビルドなし。`public/`（HTML/CSS/JS、ES モジュール）を Vercel がそのまま配り、`api/*.js` が Vercel の関数（Web 標準の `export async function POST(request)`）。`api/_dify.js` は `_` 始まりなので関数にならない共通部分。
- Markdown 表示は jsDelivr の `marked@18.4.2` と `dompurify@3.5.1`（版を固定）。返事は DOMPurify を通してから innerHTML に入れる。
- Dify のストリームは SSE。`message` / `agent_message` の `answer` をつなげ、`message_replace` で置き換え、`error` でエラー。`conversation_id` は各イベントに入っている。
- 停止：ストリームの `task_id` を覚えておき、停止ボタンで `fetch` を abort ＋ `/api/stop`。止めた文は吹き出しを消して入力欄に戻す（Dify の会話記録には残る）。`abortReason` で「停止」と「新しい会話」を区別している。
- 施設リンク：Dify のプロンプト（`docs/dify-prompt.md`）で施設名を `[[名前]]` で囲ませ、`public/maplinks.js` が Google マップ検索の URL（`/maps/search/?api=1&query=`）を作る。プロンプトとこのファイルは対で直す。プロンプトを変える前にアプリを公開する（逆だと古いアプリに `[[ ]]` がそのまま出る）。
- 印刷：見出しか表のある返事に「印刷・PDFで保存」ボタン。押すと body に `print-one`、その吹き出しに `print-target` を付け、`document.title` を h1 にして `window.print()`、`afterprint` で戻す。見た目は style.css の `@media print`。確認は headless Chrome の `--print-to-pdf`（ブラウザの道具で `window.print()` を呼ぶとダイアログで止まるので、ページ内で差し替える）。
- 入力欄：Enter は改行、⌘/Ctrl + Enter で送信（あいさつで項目を改行して書いてもらうため）。
- Dify で会話が消えていると 404 → `conversation_not_found` を返し、画面側は conversation_id を空にして1回だけ送り直す。
- `dev-server.js` は手元専用（`.vercelignore` で除外）。api/ にルートを足したら `dev-server.js` の `routes` にも足す。

## ハマりどころ

- textarea の自動の高さは、空のとき placeholder の折り返しも高さに入る（Chrome）。placeholder はスマホ幅（入力欄 約278px）で1行に収まる長さにする。
