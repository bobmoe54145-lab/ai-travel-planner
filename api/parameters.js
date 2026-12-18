// GET /api/parameters
// Dify の「会話の開始」に入れたあいさつと質問の例を返す。
// 画面の最初に表示するためだけに使うので、必要な2つだけ返す。
import { getConfig, jsonError } from "./_dify.js";

export async function GET() {
  const config = getConfig();
  if (!config) {
    return jsonError(500, "not_configured", "サーバーに DIFY_API_KEY が設定されていません。");
  }

  try {
    const res = await fetch(`${config.base}/parameters`, {
      headers: { Authorization: `Bearer ${config.apiKey}` },
    });
    if (!res.ok) {
      console.error("Dify のエラー", res.status, await res.text().catch(() => ""));
      return jsonError(502, "upstream_error", "AI の設定を読み込めませんでした。");
    }
    const data = await res.json();
    return Response.json(
      {
        opening_statement: typeof data.opening_statement === "string" ? data.opening_statement : "",
        suggested_questions: Array.isArray(data.suggested_questions)
          ? data.suggested_questions.filter((q) => typeof q === "string" && q.trim())
          : [],
      },
      // Dify 側を直したらすぐ反映されるよう、短くだけ保存する
      { headers: { "Cache-Control": "public, max-age=60" } },
    );
  } catch (err) {
    console.error("Dify に接続できませんでした", err);
    return jsonError(502, "upstream_unreachable", "AI に接続できませんでした。");
  }
}
