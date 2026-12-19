// AI旅行プランナー：チャット画面の動き
import { marked } from "https://cdn.jsdelivr.net/npm/marked@18.4.2/lib/marked.esm.js";
import DOMPurify from "https://cdn.jsdelivr.net/npm/dompurify@3.5.1/dist/purify.es.mjs";
import { linkPlaces } from "./maplinks.js";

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
  sendHint: document.getElementById("send-hint"),
};

// 入力欄の下の案内：スマホは送信ボタン、Mac は ⌘、それ以外は Ctrl
if (matchMedia("(hover: none)").matches) els.sendHint.textContent = "送信ボタンで送信";
else if (!/Mac|iPhone|iPad/.test(navigator.platform)) els.sendHint.textContent = "Ctrl + Enter で送信";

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

function renderMarkdown(target, text, { streaming = false } = {}) {
  target.innerHTML = DOMPurify.sanitize(marked.parse(linkPlaces(text, { streaming })));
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
    if (a.href.startsWith("https://www.google.com/maps/search/")) {
      a.classList.add("map-link");
      a.title = "Google マップで見る";
    }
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
  if (role === "bot" && content) addPrintButton(bubble);
  updateWelcome();
  return bubble;
}

// ---------- しおりの印刷・PDF 保存 ----------

// 見出しか表がある返事を「しおり」とみなして、下に印刷ボタンを付ける
function addPrintButton(bubble) {
  if (!bubble.querySelector("h1, h2, table")) return;
  const msg = bubble.parentElement;
  if (msg.querySelector(".print-btn")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "print-btn";
  btn.textContent = "印刷・PDFで保存";
  btn.addEventListener("click", () => printBubble(bubble));
  msg.appendChild(btn);
}

// 押したしおりだけを印刷する。PDF のファイル名はしおりの見出しにする
function printBubble(bubble) {
  const msg = bubble.parentElement;
  const heading = bubble.querySelector("h1")?.textContent.trim();
  const originalTitle = document.title;
  if (heading) document.title = heading;
  document.body.classList.add("print-one");
  msg.classList.add("print-target");
  const restore = () => {
    document.title = originalTitle;
    document.body.classList.remove("print-one");
    msg.classList.remove("print-target");
    window.removeEventListener("afterprint", restore);
  };
  window.addEventListener("afterprint", restore);
  window.print();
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
let taskId = ""; // Dify が返事ごとに付ける ID。停止するときに使う
let abortReason = ""; // "stop"（停止ボタン）か "reset"（新しい会話）

// 返事を作っている間は、送信ボタンを停止ボタンに変える
function setBusy(value) {
  busy = value;
  els.send.textContent = value ? "停止" : "送信";
  els.send.setAttribute("aria-label", value ? "返事を止める" : "送信");
  els.send.classList.toggle("stop", value);
}

// 停止ボタン：画面の受け取りを止め、Dify にも返事作りをやめてもらう
function stopAnswer() {
  if (!busy || !controller) return;
  abortReason = "stop";
  if (taskId) {
    fetch("/api/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task_id: taskId, user: state.userId }),
    }).catch(() => {});
  }
  controller.abort();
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
  taskId = "";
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
    if (ev.task_id) taskId = ev.task_id;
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
  abortReason = "";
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
      renderMarkdown(bubble, latest, { streaming: true });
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
    addPrintButton(bubble);
    state.messages.push({ role: "bot", content: answer });
    saveState();
  } catch (err) {
    cancelAnimationFrame(frame);
    frame = 0;
    bubble.parentElement.remove();
    const aborted = err.name === "AbortError";
    if (aborted && abortReason === "reset") return; // 「新しい会話」で止めたとき
    if (!aborted) console.error(err);
    // 止めた・送れなかった文は吹き出しを消して入力欄に戻し、書き足して送り直せるようにする
    userBubble.parentElement.remove();
    if (!aborted) addBubble("error", errorMessage(err));
    updateWelcome(); // 最初の1通を止めたら、あいさつの画面に戻す
    state.messages.pop();
    saveState();
    const typed = els.input.value.trim();
    els.input.value = typed ? `${query}\n${typed}` : query;
    resizeInput();
  } finally {
    controller = null;
    taskId = "";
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

// Enter は改行。⌘ + Enter（Windows は Ctrl + Enter）で送信
els.input.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  if (!busy) send(els.input.value);
});

// 送信ボタン（返事を作っている間は停止ボタン）
els.form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (busy) stopAnswer();
  else send(els.input.value);
});

els.newChat.addEventListener("click", () => {
  abortReason = "reset";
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
