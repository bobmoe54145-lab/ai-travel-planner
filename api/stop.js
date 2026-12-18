// POST /api/stop
// 画面の停止ボタンから { task_id, user } を受け取り、Dify に返事作りをやめてもらう。
import { getConfig, jsonError, isValidUserId } from "./_dify.js";

export async function POST(request) {
  const config = getConfig();
  if (!config) {
    return jsonError(500, "not_configured", "サーバーに DIFY_API_KEY が設定されていません。");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "bad_request", "送られてきたデータを読めませんでした。");
  }
  // task_id は Dify が付ける ID（UUID）。URL に入れるので、決まった文字だけ受け付ける
  if (typeof body.task_id !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(body.task_id)) {
    return jsonError(400, "bad_request", "止める返事の ID が正しくありません。");
  }
  if (!isValidUserId(body.user)) return jsonError(400, "bad_request", "利用者の情報が正しくありません。");

  try {
    const res = await fetch(`${config.base}/chat-messages/${body.task_id}/stop`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ user: body.user }),
    });
    if (!res.ok) {
      console.error("Dify のエラー（停止）", res.status, await res.text().catch(() => ""));
      return jsonError(502, "upstream_error", "返事を止められませんでした。");
    }
    return Response.json({ result: "success" });
  } catch (err) {
    console.error("Dify に接続できませんでした", err);
    return jsonError(502, "upstream_unreachable", "AI に接続できませんでした。");
  }
}
