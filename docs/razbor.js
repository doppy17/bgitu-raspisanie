// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: orange; icon-glyph: camera;
// Разбор задачи по фото — Scriptable + OpenCode Go API.
// Фото → модель читает условие и твой код → разбор без готового ответа.
// Ключ хранится в Keychain, в коде его нет.

const ENDPOINT = "https://opencode.ai/zen/go/v1/chat/completions";
// Порядок моделей: первая рабочая из списка. glm-5.3-flash на замерах читал даже наклонное
// фото с мелким шрифтом за ~5 с; дешёвые/бесплатные модели уходили в пустой ответ
// (весь лимит токенов съедал reasoning), поэтому они в конце как резерв.
const MODELS = ["glm-5.3-flash", "qwen3.8-flash", "subq-savant-1.4-free"];
const MAX_TOKENS = 900;
const MAX_SIDE = 1100; // длинная сторона фото перед отправкой (текст методички читается, токенов меньше)

const PROMPT = `Ты репетитор по программированию. Студент 2 курса прислал фото задания и своего решения.
Правила: 1) найди, в каком месте решение расходится с заданием и почему возникает ошибка — укажи конкретную строку; 2) назови тему, которую надо повторить (одна тема, без списков); 3) не давай исправленный код целиком и не пиши готовый ответ — вместо этого задай один наводящий вопрос, ответ на который сам приведёт студента к правке; 4) если в задании есть условие, которое студент не учёл, спроси про него отдельно. Отвечай коротко, по-русски, без похвалы.`;

// ---------- ключ и сессия в Keychain ----------
async function getKey(force) {
  if (!force && Keychain.contains("ocgo_key")) return Keychain.get("ocgo_key");
  const a = new Alert();
  a.title = "Ключ OpenCode Go";
  a.message = "Вставь API-ключ из opencode.ai/auth. Он сохранится в Keychain телефона и больше не спросится.";
  a.addSecureTextField("sk-...");
  a.addAction("Сохранить");
  a.addCancelAction("Отмена");
  const i = await a.presentAlert();
  if (i === -1) return null;
  const key = (a.textFieldValue(0) || "").trim();
  if (!key) return null;
  Keychain.set("ocgo_key", key);
  return key;
}

function sessionId() {
  if (!Keychain.contains("ocgo_session")) {
    const hex = Math.random().toString(16).slice(2);
    Keychain.set("ocgo_session", `study-${hex}`);
  }
  return Keychain.get("ocgo_session");
}

// ---------- фото ----------
function toJpeg(img) {
  // в Scriptable у Image нет resize — уменьшаем через DrawContext, иначе фото с камеры
  // уходит на 8-10 МБ base64 и запрос отваливается по таймауту
  const w = img.size.width, h = img.size.height;
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  let out = img;
  if (k < 1) {
    try {
      const ctx = new DrawContext();
      ctx.size = new Size(Math.round(w * k), Math.round(h * k));
      ctx.opaque = false;
      ctx.respectScreenScale = false;
      ctx.drawImageInRect(img, new Rect(0, 0, ctx.size.width, ctx.size.height));
      out = ctx.getImage();
    } catch (e) {
      out = img;
    }
  }
  try { return Data.fromJPEG(out); } catch (e) { return Data.fromPNG(out); }
}

async function pickImage() {
  // 1) пришло из «Поделиться» — берём как есть
  if (args && args.images && args.images.length) return args.images[0];
  if (args && args.fileURLs && args.fileURLs.length) {
    const fm = FileManager.iCloud();
    if (fm.fileExists(args.fileURLs[0])) return fm.readImage(args.fileURLs[0]);
  }
  // 2) запуск с иконки: сразу камера, иначе — библиотека
  try {
    const img = await Photos.fromCamera();
    if (img) return img;
  } catch (e) { /* камеру отменили — пробуем библиотеку */ }
  try {
    return await Photos.fromLibrary();
  } catch (e) {
    throw new Error("Фото не выбрано");
  }
}

// ---------- запрос ----------
async function analyze(image, key, model) {
  const b64 = toJpeg(image).toBase64String();
  const req = new Request(ENDPOINT);
  req.method = "POST";
  req.timeoutInterval = 150;
  req.headers = {
    "Authorization": `Bearer ${key}`,
    "Content-Type": "application/json",
    "x-opencode-session": sessionId(),
    "User-Agent": "bgitu-study/1.0",
  };
  req.body = JSON.stringify({
    model: model || MODELS[0],
    max_tokens: MAX_TOKENS,
    messages: [{
      role: "user",
      content: [
        { type: "text", text: PROMPT },
        { type: "image_url", image_url: { url: "data:image/jpeg;base64," + b64 } },
      ],
    }],
  });

  const raw = await req.loadString();
  const status = req.response ? req.response.statusCode : 0;
  if (status !== 200) {
    let msg = raw.slice(0, 300);
    try {
      const e = JSON.parse(raw).error;
      if (e && e.message) msg = e.message;
    } catch (x) { /* не json */ }
    if (status === 402 || status === 429) msg = "квота Go закончилась или лимит: " + msg;
    throw new Error(`HTTP ${status}: ${msg}`);
  }
  const js = JSON.parse(raw);
  const ch = (js.choices || [])[0] || {};
  const text = ((ch.message || {}).content || "").trim();
  if (!text) {
    const e = new Error(ch.finish_reason === "length" ? "токены ушли в reasoning" : "пустой ответ");
    e.empty = true;
    throw e;
  }
  return { text, usage: js.usage || {}, model: model || MODELS[0] };
}

// перебираем модели по порядку: пустой ответ / 5xx не должны ломать разбор
async function analyzeAny(image, key) {
  let lastErr = null;
  for (const m of MODELS) {
    try {
      return await analyze(image, key, m);
    } catch (e) {
      lastErr = e;
      if (!e.empty && !/^HTTP 5/.test(String(e.message))) throw e;
    }
  }
  throw lastErr || new Error("все модели отказали");
}

// ---------- экран ----------
function inlineMd(s) {
  return s
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/^\s*[-•]\s+/gm, "· ");
}

function html(text, usage, model) {
  const body = text.split(/\n{2,}/).map((p) => {
    const t = inlineMd(p.trim());
    if (!t) return "";
    if (/^(#{1,3}\s|\*\*?\d[.)]\s)/.test(p.trim())) return `<h2>${inlineMd(p.trim().replace(/^#{1,3}\s/, ""))}</h2>`;
    return `<p>${t.replace(/\n/g, "<br>")}</p>`;
  }).join("");
  const tokens = (usage.completion_tokens || 0) + (usage.prompt_tokens || 0);
  return `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  :root{color-scheme:dark}
  body{margin:0;padding:22px 20px 40px;background:#1b1917;color:#f2ece1;
       font:16px/1.5 -apple-system,"SF Pro Text",system-ui,-apple-system,sans-serif;-webkit-text-size-adjust:100%}
  h1{font-size:15px;font-weight:600;letter-spacing:.02em;color:#d97757;margin:0 0 18px;text-transform:lowercase}
  h2{font-size:15px;font-weight:600;color:#d97757;margin:22px 0 6px}
  p{margin:0 0 12px;color:#f2ece1}
  code{background:#26221e;border-radius:6px;padding:2px 6px;font:14px ui-monospace,SFMono-Regular,Menlo,monospace;color:#e9c7a6}
  b{color:#fff8ee}
  footer{margin-top:26px;padding-top:14px;border-top:1px solid #302b26;color:#6d655b;font-size:12px}
</style>
<h1>разбор</h1>
${body}
<footer>${model || MODELS[0]} · ${tokens} токенов · Go</footer>`;
}

// ---------- запуск ----------
// ---------- режим виджета ----------
// В виджете Scriptable нельзя открыть камеру, окно или WebView. Поэтому виджет
// рисует плитку-кнопку, а тап по ней открывает скрипт в приложении (там уже камера).
function widgetTile() {
  const w = new ListWidget();
  w.backgroundColor = new Color("#1b1917");
  w.url = "scriptable:///run?scriptName=razbor";
  w.setPadding(14, 14, 14, 14);
  w.refreshAfterDate = new Date(Date.now() + 1000 * 60 * 60 * 12);

  const head = w.addText("разбор");
  head.font = Font.mediumSystemFont(12);
  head.textColor = new Color("#d97757");

  w.addSpacer(4);
  const icon = w.addText("СФОТОГРАФИРУЙ  ЗАДАЧУ");
  icon.font = Font.semiboldSystemFont(13);
  icon.textColor = new Color("#f2ece1");
  icon.lineLimit = 2;
  icon.minimumScaleFactor = 0.8;

  w.addSpacer();
  const hint = w.addText("условие + твой код");
  hint.font = Font.systemFont(10);
  hint.textColor = new Color("#6d655b");
  return w;
}

if (config.runsInWidget) {
  Script.setWidget(widgetTile());
  Script.complete();
} else {
  await main();
}

// в Scriptable верхнеуровневый await нельзя держать внутри блока — выносим в функцию
async function main() {
let key = await getKey(false);
if (!key) { Script.complete(); } else {
  let image = null;
  try {
    image = await pickImage();
  } catch (e) {
    const a = new Alert();
    a.title = "Нет фото";
    a.message = "Открой скрипт кнопкой на домашнем экране и выбери фото, либо поделись фото из «Фото» → Scriptable → Разбор.";
    a.addAction("Ок");
    await a.presentAlert();
  }
  if (image) {
    let result = null;
    try {
      result = await analyzeAny(image, key);
    } catch (e) {
      if (String(e.message).indexOf("HTTP 401") === 0) {
        Keychain.remove("ocgo_key");
        const nk = await getKey(true);
        if (nk) { try { result = await analyzeAny(image, nk); } catch (e2) { result = null; var err2 = e2; } }
      }
      if (!result) {
        const a = new Alert();
        a.title = "Не получилось";
        a.message = String((typeof err2 !== "undefined" ? err2 : e).message || e);
        a.addAction("Ок");
        await a.presentAlert();
      }
    }
    if (result) {
      const wv = new WebView();
      await wv.loadHTML(html(result.text, result.usage, result.model));
      await wv.present(true);
      Pasteboard.copy(result.text);
    }
  }
}
Script.complete();
}
