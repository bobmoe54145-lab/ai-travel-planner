// Dify API を呼ぶための共通部分。
// ファイル名が _ で始まるので、Vercel はこれを公開の関数としては扱わない。

export const MAX_QUERY_LENGTH = 2000;

// 環境変数から設定を読む。キーがなければ null を返す
export function getConfig() {
  const apiKey = process.env.DIFY_API_KEY;
  if (!apiKey) return null;
  const base = (process.env.DIFY_API_BASE || "https://api.dify.ai/v1").replace(/\/+$/, "");
  return { apiKey, base };
}

// 画面に返すエラー（JSON）。code は画面側で動きを変えるために使う
export function jsonError(status, code, message) {
  return Response.json({ code, message }, { status });
}

// 利用者の ID は画面側で作ったランダムな文字列。おかしな値は受け取らない
export function isValidUserId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(value);
}
