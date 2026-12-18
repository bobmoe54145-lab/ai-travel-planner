// POST /api/chat
// 画面から { query, conversation_id, user } を受け取り、Dify にストリーミングで送る。
// Dify の返事（Server-Sent Events）は、届いた分からそのまま画面へ流す。
import { getConfig, jsonError, isValidUserId, MAX_QUERY_LENGTH } from "./_dify.js";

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

  const query = typeof body.query === "string" ? body.query.trim() : "";
  const conversationId = typeof body.conversation_id === "string" ? body.conversation_id : "";
  if (!query) return jsonError(400, "bad_request", "メッセージが空です。");
  if (query.length > MAX_QUERY_LENGTH) {
    return jsonError(400, "too_long", `メッセージは${MAX_QUERY_LENGTH}文字までにしてください。`);
  }
  if (!isValidUserId(body.user)) return jsonError(400, "bad_request", "利用者の情報が正しくありません。");

  let difyRes;
  try {
    difyRes = await fetch(`${config.base}/chat-messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        inputs: {},
        query,
        response_mode: "streaming",
        conversation_id: conversationId,
        user: body.user,
      }),
    });
  } catch (err) {
    console.error("Dify に接続できませんでした", err);
    return jsonError(502, "upstream_unreachable", "AI に接続できませんでした。");
  }

  if (!difyRes.ok || !difyRes.body) {
    // Dify のエラーは JSON（{ code, message, status }）で返ってくる
    const detail = await difyRes.json().catch(() => ({}));
    console.error("Dify のエラー", difyRes.status, detail);
    // 会話が Dify 側で消えていたら、画面に会話をやり直してもらう
    if (difyRes.status === 404 && conversationId) {
      return jsonError(404, "conversation_not_found", "前の会話が見つかりませんでした。");
    }
    if (difyRes.status === 401) {
      return jsonError(502, "upstream_auth", "AI の設定（API キー）が正しくありません。");
    }
    return jsonError(502, "upstream_error", "AI から返事をもらえませんでした。");
  }

  return new Response(difyRes.body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      // 途中でまとめて送られないようにする（少しずつ表示するため）
      "X-Accel-Buffering": "no",
    },
  });
}
