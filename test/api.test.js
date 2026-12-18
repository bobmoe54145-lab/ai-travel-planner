// api/ の関数のテスト（Dify への通信は fetch を差し替えて試す）
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { POST } from "../api/chat.js";
import { GET } from "../api/parameters.js";

const realFetch = globalThis.fetch;
let calls;

function mockFetch(handler) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  };
}

function chatRequest(body) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const USER = "abcdef0123456789";

beforeEach(() => {
  calls = [];
  process.env.DIFY_API_KEY = "app-test";
  process.env.DIFY_API_BASE = "https://api.dify.ai/v1";
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("キーがなければ not_configured", async () => {
  delete process.env.DIFY_API_KEY;
  const res = await POST(chatRequest({ query: "こんにちは", user: USER }));
  assert.equal(res.status, 500);
  assert.equal((await res.json()).code, "not_configured");
});

test("Dify にストリーミングで送り、返事をそのまま流す", async () => {
  mockFetch(() => new Response('data: {"event":"message","answer":"やあ"}\n\n', {
    headers: { "Content-Type": "text/event-stream" },
  }));
  const res = await POST(chatRequest({ query: " 箱根に行きたい ", conversation_id: "c1", user: USER }));
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type"), /text\/event-stream/);
  assert.equal(await res.text(), 'data: {"event":"message","answer":"やあ"}\n\n');

  assert.equal(calls[0].url, "https://api.dify.ai/v1/chat-messages");
  assert.equal(calls[0].init.headers.Authorization, "Bearer app-test");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    inputs: {}, query: "箱根に行きたい", response_mode: "streaming", conversation_id: "c1", user: USER,
  });
});

test("空・長すぎ・おかしな利用者 ID は Dify に送らない", async () => {
  mockFetch(() => assert.fail("呼ばれてはいけない"));
  assert.equal((await POST(chatRequest({ query: "  ", user: USER }))).status, 400);
  const long = await POST(chatRequest({ query: "あ".repeat(2001), user: USER }));
  assert.equal((await long.json()).code, "too_long");
  assert.equal((await POST(chatRequest({ query: "a", user: "x" }))).status, 400);
  assert.equal((await POST(chatRequest("{壊れたJSON"))).status, 400);
});

test("会話が消えていたら conversation_not_found", async () => {
  mockFetch(() => Response.json({ code: "not_found", message: "Conversation Not Exists." }, { status: 404 }));
  const res = await POST(chatRequest({ query: "続き", conversation_id: "old", user: USER }));
  assert.equal(res.status, 404);
  assert.equal((await res.json()).code, "conversation_not_found");
});

test("キーが違うと upstream_auth、その他のエラーは upstream_error、つながらないと upstream_unreachable", async () => {
  mockFetch(() => Response.json({ code: "unauthorized" }, { status: 401 }));
  assert.equal((await (await POST(chatRequest({ query: "a", user: USER }))).json()).code, "upstream_auth");
  mockFetch(() => Response.json({ code: "quota" }, { status: 400 }));
  assert.equal((await (await POST(chatRequest({ query: "a", user: USER }))).json()).code, "upstream_error");
  mockFetch(() => { throw new TypeError("fetch failed"); });
  assert.equal((await (await POST(chatRequest({ query: "a", user: USER }))).json()).code, "upstream_unreachable");
});

test("parameters はあいさつと質問の例だけを返す", async () => {
  mockFetch(() => Response.json({
    opening_statement: "こんにちは",
    suggested_questions: ["例1", "", 3, "例2"],
    file_upload: { enabled: false },
  }));
  const res = await GET(new Request("http://localhost/api/parameters"));
  assert.equal(calls[0].url, "https://api.dify.ai/v1/parameters");
  assert.deepEqual(await res.json(), { opening_statement: "こんにちは", suggested_questions: ["例1", "例2"] });
});

test("stop は Dify の停止 API に user を付けて送る", async () => {
  const { POST: STOP } = await import("../api/stop.js");
  mockFetch(() => Response.json({ result: "success" }));
  const req = (body) => new Request("http://localhost/api/stop", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const res = await STOP(req({ task_id: "c3800678-a077-43df-a102-53f23ed20b88", user: USER }));
  assert.equal(res.status, 200);
  assert.equal(calls[0].url, "https://api.dify.ai/v1/chat-messages/c3800678-a077-43df-a102-53f23ed20b88/stop");
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].init.body), { user: USER });

  // URL に入る task_id は決まった文字だけ
  calls = [];
  assert.equal((await STOP(req({ task_id: "../parameters", user: USER }))).status, 400);
  assert.equal((await STOP(req({ task_id: "abc", user: "x" }))).status, 400);
  assert.equal(calls.length, 0);
});
