# AI旅行プランナー ✈️

公開 URL：https://ai-travel-planner-iota-beige.vercel.app

希望の条件（出発地・人数・予算・日程など）を伝えると、旅行のしおりを作ってくれるチャットボットの Web アプリです。
AI の部分は [Dify](https://dify.ai) で作り、この Web アプリから API でつないでいます。

## できること

- 予算に合わせた旅行先の提案／時間ごとのスケジュール／子連れ旅行のプラン／ご当地グルメ／持ち物リスト
- 返事は少しずつ表示され、表やチェックリストも見やすく表示する
- 会話は続けられる（ページを開き直しても続きから）。「新しい会話」でリセット
- Enter は改行、⌘ + Enter（Windows は Ctrl + Enter）か送信ボタンで送信
- 返事の途中で「停止」を押すと止まり、送った文が入力欄に戻る
- ホテル・観光地・お店の名前は 📍 付きのリンクになり、押すと Google マップが開く
- しおりの下の「印刷・PDFで保存」で、そのしおりだけを印刷・PDF 保存できる（ファイル名はしおりの見出し）

## しくみ

```
ブラウザ（public/） → Vercel の関数（api/） → Dify API（/v1/chat-messages）
```

- Dify の API キーはサーバー側（環境変数 `DIFY_API_KEY`）だけで持ち、ブラウザには出さない
- `api/chat.js`：Dify にストリーミング（`response_mode: "streaming"`）で送り、返事をそのまま画面に流す
- `api/stop.js`：停止ボタンから Dify の停止 API（`/v1/chat-messages/{task_id}/stop`）を呼ぶ
- `api/parameters.js`：Dify の「会話の開始」に入れたあいさつと質問の例を返す
- `public/maplinks.js`：AI が `[[施設名]]` と囲んだ名前を Google マップの検索リンクに変える（URL は AI に書かせないのでリンク切れしない）
- 会話の ID（`conversation_id`）と履歴はブラウザの localStorage に保存
- Dify に入れるプロンプトは `docs/dify-prompt.md`

## 手元で動かす

```sh
cp .env.example .env   # .env の DIFY_API_KEY に Dify の API キーを入れる
npm run dev            # http://localhost:3000
npm test               # api/ のテスト
```

`.env` に API キーがないときは、試しの返事（モック）で動きます。

## 公開（Vercel）

```sh
npx vercel@latest --prod
```

Vercel の Settings → Environment Variables に `DIFY_API_KEY` を入れてから公開する。
