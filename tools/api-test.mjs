// Проверка того же запроса, который делает docs/razbor.js, но из Node (без iPhone).
// Использование: OCKEY=... node tools/api-test.mjs путь_к_фото.jpg
import { readFileSync } from "node:fs";

const key = process.env.OCKEY;
if (!key) throw new Error("нужен OCKEY в окружении");

const ENDPOINT = "https://opencode.ai/zen/go/v1/chat/completions";
const MODELS = (process.env.MODELS || process.env.MODEL || "glm-5.3-flash, qwen3.8-flash").split(",").map((s) => s.trim()).filter(Boolean);
const MAX_TOKENS = 900;
const PROMPT = `Ты репетитор по программированию. Студент 2 курса прислал фото задания и своего решения.
Правила: 1) найди, в каком месте решение расходится с заданием и почему возникает ошибка — укажи конкретную строку; 2) назови тему, которую надо повторить (одна тема, без списков); 3) не давай исправленный код целиком и не пиши готовый ответ — вместо этого задай один наводящий вопрос, ответ на который сам приведёт студента к правке; 4) если в задании есть условие, которое студент не учёл, спроси про него отдельно. Отвечай коротко, по-русски, без похвалы.`;

const file = process.argv[2];
const b64 = readFileSync(file).toString("base64");
const t0 = Date.now();

async function ask(model) {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "x-opencode-session": "study-local-test",
      "User-Agent": "bgitu-study/1.0",
    },
    body: JSON.stringify({
      model,
      max_tokens: MAX_TOKENS,
      messages: [{
        role: "user",
        content: [
          { type: "text", text: PROMPT },
          { type: "image_url", image_url: { url: "data:image/jpeg;base64," + b64 } },
        ],
      }],
    }),
  });
  const raw = await res.text();
  const tag = `[${model}] HTTP ${res.status} | ${((Date.now() - t0) / 1000).toFixed(1)} s | payload ${Math.round(b64.length / 1024)} КБ`;
  if (res.status !== 200) return { ok: false, tag, body: raw.slice(0, 300) };
  const js = JSON.parse(raw);
  const ch = js.choices[0];
  const text = (ch.message.content || "").trim();
  return { ok: Boolean(text), tag, body: text, finish: ch.finish_reason, tokens: js.usage.total_tokens, billing: js.usage.opencode?.billing_source };
}

// тот же перебор, что в docs/razbor.js: пустой ответ → следующая модель
for (const m of MODELS) {
  const r = await ask(m);
  console.log(r.tag, "| finish:", r.finish ?? "-", "| ok:", r.ok);
  if (r.ok) {
    console.log("--- ответ ---");
    console.log(r.body);
    process.exit(0);
  }
  console.log("   пропуск:", r.body);
}
console.log("все модели отказали");
process.exit(1);
