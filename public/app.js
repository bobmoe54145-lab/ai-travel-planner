// AI旅行プランナー：チャット画面の動き
import { marked } from "https://cdn.jsdelivr.net/npm/marked@18.4.2/lib/marked.esm.js";
import DOMPurify from "https://cdn.jsdelivr.net/npm/dompurify@3.5.1/dist/purify.es.mjs";

const STORAGE_KEY = "ai-travel-planner:v1";

const els = {
  chat: document.getElementById("chat"),
  welcome: document.getElementById("welcome"),
  opening: document.getElementById("opening"),
  suggestions: document.getElementById("suggestions"),
  messages: document.getElementById("messages"),
  form: document.getElementById("composer"),
  input: document.getElementById("input"),
  send: document.getElementById("send"),
  newChat: document.getElementById("new-chat"),
};

// ---------- 保存（ブラウザの localStorage） ----------
// { userId, conversationId, messages: [{ role: "user" | "bot", content }] }

function randomId() {
  return crypto.randomUUID().replaceAll("-", "");
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && typeof saved.userId === "string" && Array.isArray(saved.messages)) return saved;
  } catch {
    // 壊れていたら作り直す
  }
  return { userId: randomId(), conversationId: "", messages: [] };
}

const state = loadState();

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 保存できなくても会話はできるので、何もしない
  }
}

// ---------- 表示 ----------

marked.setOptions({ gfm: true, breaks: true });

function renderMarkdown(target, text) {
  target.innerHTML = DOMPurify.sanitize(marked.parse(text));
  // 表はスマホで横にスクロールできるように包む
  for (const table of target.querySelectorAll("table")) {
    const wrap = document.createElement("div");
    wrap.className = "table-wrap";
    table.replaceWith(wrap);
    wrap.appendChild(table);
  }
  for (const a of target.querySelectorAll("a")) {
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
}

function isNearBottom() {
  const el = document.scrollingElement;
  return el.scrollHeight - el.scrollTop - el.clientHeight < 120;
}

function scrollToBottom() {
  window.scrollTo({ top: document.scrollingElement.scrollHeight });
}

// 吹き出しを1つ作って、中身を入れる場所を返す
function addBubble(role, content = "") {
  const msg = document.createElement("div");
  msg.className = `msg ${role}`;
  const bubble = document.createElement("div");
  bubble.className = role === "user" ? "bubble" : "bubble md";
  if (role === "user" || role === "error") bubble.textContent = content;
  else if (content) renderMarkdown(bubble, content);
  msg.appendChild(bubble);
  els.messages.appendChild(msg);
  updateWelcome();
  return bubble;
}

function showTyping(bubble) {
  bubble.innerHTML = '<span class="typing" aria-label="返事を作成中"><span></span><span></span><span></span></span>';
}

function updateWelcome() {
  els.welcome.hidden = els.messages.children.length > 0;
}

function renderAll() {
  els.messages.replaceChildren();
  for (const m of state.messages) addBubble(m.role, m.content);
  updateWelcome();
}

// ---------- 最初の画面のあいさつ・質問の例（Dify の「会話の開始」） ----------

const FALLBACK_SUGGESTIONS = [
  "東京発、家族3人、予算10万円、生後6ヶ月の赤ちゃんと2泊3日の旅行がしたい",
];

async function loadParameters() {
  let opening = "";
  let questions = FALLBACK_SUGGESTIONS;
  try {
    const res = await fetch("/api/parameters");
    if (res.ok) {
      const data = await res.json();
      opening = data.opening_statement || "";
      if (data.suggested_questions?.length) questions = data.suggested_questions;
    }
  } catch {
    // 読めなくても、例の文だけで始められる
  }
  els.opening.textContent = opening;
  els.opening.hidden = !opening;
  els.suggestions.replaceChildren(
    ...questions.map((q) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "suggestion";
      btn.textContent = q;
      btn.addEventListener("click", () => send(q));
      return btn;
    }),
  );
}

// ---------- 送信と、少しずつ届く返事の読み取り ----------

let busy = false;
let controller = null;

function setBusy(value) {
  busy = value;
  els.send.disabled = value;
}

// Dify の返事（Server-Sent Events）を1件ずつ取り出す
async function* readEvents(response) {
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value.replaceAll("\r\n", "\n");
    let index;
    while ((index = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      const data = block
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (!data) continue; // ping など
      try {
        yield JSON.parse(data);
      } catch {
        // 読めない行は飛ばす
      }
    }
  }
}

class ChatError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

async function requestAnswer(query, onText) {
  controller = new AbortController();
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, conversation_id: state.conversationId, user: state.userId }),
    signal: controller.signal,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ChatError(data.code || "http_error", data.message || "");
  }

  let answer = "";
  for await (const ev of readEvents(res)) {
    if (ev.conversation_id) state.conversationId = ev.conversation_id;
    switch (ev.event) {
      case "message":
      case "agent_message":
        answer += ev.answer || "";
        onText(answer);
        break;
      case "message_replace":
        answer = ev.answer || "";
        onText(answer);
        break;
      case "error":
        throw new ChatError("stream_error", ev.message || "");
      default:
        // workflow_started や message_end などは表示に使わない
        break;
    }
  }
  return answer;
}

async function send(text) {
  const query = text.trim();
  if (!query || busy) return;
  setBusy(true);
  // 前のエラーの表示は、送り直したら消す
  for (const el of els.messages.querySelectorAll(".msg.error")) el.remove();

  state.messages.push({ role: "user", content: query });
  saveState();
  const userBubble = addBubble("user", query);
  els.input.value = "";
  resizeInput();

  const bubble = addBubble("bot");
  showTyping(bubble);
  scrollToBottom();

  let frame = 0;
  let latest = "";
  const onText = (t) => {
    latest = t;
    if (frame) return;
    // 届くたびに描き直すと重いので、画面の更新1回ごとにまとめる
    frame = requestAnimationFrame(() => {
      frame = 0;
      const stick = isNearBottom();
      renderMarkdown(bubble, latest);
      if (stick) scrollToBottom();
    });
  };

  try {
    let answer;
    try {
      answer = await requestAnswer(query, onText);
    } catch (err) {
      // Dify 側で会話が消えていたら、新しい会話として1回だけ送り直す
      if (err.code !== "conversation_not_found") throw err;
      state.conversationId = "";
      answer = await requestAnswer(query, onText);
    }
    cancelAnimationFrame(frame);
    frame = 0;
    if (!answer.trim()) throw new ChatError("empty", "");
    renderMarkdown(bubble, answer);
    state.messages.push({ role: "bot", content: answer });
    saveState();
  } catch (err) {
    cancelAnimationFrame(frame);
    frame = 0;
    bubble.parentElement.remove();
    if (err.name === "AbortError") return; // 「新しい会話」で止めたとき
    console.error(err);
    // 送れなかった文は吹き出しを消して入力欄に戻し、すぐ送り直せるようにする
    userBubble.parentElement.remove();
    addBubble("error", errorMessage(err));
    state.messages.pop();
    saveState();
    els.input.value = query;
    resizeInput();
  } finally {
    controller = null;
    setBusy(false);
    scrollToBottom();
    if (matchMedia("(hover: hover)").matches) els.input.focus();
  }
}

function errorMessage(err) {
  if (err.code === "not_configured" || err.code === "upstream_auth") {
    return `AI の設定がまだ終わっていません。（${err.message}）`;
  }
  if (err.code === "too_long") return err.message;
  return "うまく返事ができませんでした。少し時間をおいて、もう一度送ってください。";
}

// ---------- 入力欄 ----------

function resizeInput() {
  els.input.style.height = "auto";
  els.input.style.height = `${els.input.scrollHeight + 2}px`;
}

els.input.addEventListener("input", resizeInput);

els.input.addEventListener("keydown", (e) => {
  // 日本語の変換を確定する Enter では送らない
  if (e.key !== "Enter" || e.shiftKey || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  send(els.input.value);
});

els.form.addEventListener("submit", (e) => {
  e.preventDefault();
  send(els.input.value);
});

els.newChat.addEventListener("click", () => {
  controller?.abort();
  state.conversationId = "";
  state.messages = [];
  saveState();
  renderAll();
  els.input.value = "";
  resizeInput();
  window.scrollTo({ top: 0 });
});

// ---------- はじめに ----------

renderAll();
loadParameters();
if (state.messages.length) scrollToBottom();
