// Проверка того же запроса, который делает docs/razbor.js, но из Node (без iPhone).
// Использование: OCKEY=... node tools/api-test.mjs путь_к_фото.jpg
import { readFileSync } from "node:fs";

const key = process.env.OCKEY;
if (!key) throw new Error("нужен OCKEY в окружении");

const ENDPOINT = "https://opencode.ai/zen/go/v1/chat/completions";
const MODEL = process.env.MODEL || "glm-5.3-flash";
const MAX_TOKENS = 900;
const PROMPT = `Ты репетитор по программированию. Студент 2 курса прислал фото задания и своего решения.
Правила: 1) найди, в каком месте решение расходится с заданием и почему возникает ошибка — укажи конкретную строку; 2) назови тему, которую надо повторить (одна тема, без списков); 3) не давай исправленный код целиком и не пиши готовый ответ — вместо этого задай один наводящий вопрос, ответ на который сам приведёт студента к правке; 4) если в задании есть условие, которое студент не учёл, спроси про него отдельно. Отвечай коротко, по-русски, без похвалы.`;

const file = process.argv[2];
const b64 = readFileSync(file).toString("base64");
const t0 = Date.now();

const res = await fetch(ENDPOINT, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    "x-opencode-session": "study-local-test",
    "User-Agent": "bgitu-study/1.0",
  },
  body: JSON.stringify({
    model: MODEL,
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
console.log("HTTP", res.status, "|", ((Date.now() - t0) / 1000).toFixed(1), "s | payload КБ", Math.round(b64.length / 1024));
if (res.status !== 200) {
  console.log(raw.slice(0, 400));
  process.exit(1);
}
const js = JSON.parse(raw);
const ch = js.choices[0];
console.log("finish:", ch.finish_reason, "| tokens:", js.usage.total_tokens, "| billing:", js.usage.opencode?.billing_source);
console.log("--- ответ ---");
console.log((ch.message.content || "(пусто)").trim());
