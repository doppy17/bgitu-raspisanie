// BGITU · Расписание ИСТ-201 — виджет для Scriptable (iOS)
// Данные: docs/schedule.json из репозитория bgitu-raspisanie.
// Параметр виджета (Widget Parameter) можно оставить пустым.

const SOURCES = [
  "https://cdn.jsdelivr.net/gh/doppy17/bgitu-raspisanie@main/docs/schedule.json",
  "https://raw.githubusercontent.com/doppy17/bgitu-raspisanie/main/docs/schedule.json",
];
const CACHE = "bgitu-schedule.json";

// Палитра (тёплая, не казённая)
const C = {
  bg: new Color("#1b1917"),
  bg2: new Color("#26221e"),
  cream: new Color("#f4ede1"),
  dim: new Color("#a89e8f"),
  faint: new Color("#6f675c"),
  accent: new Color("#d97757"),
};

const MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const WD_SHORT = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const WD_FULL = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];

// ---------- данные ----------
async function loadJSON() {
  const fm = FileManager.iCloud();
  const cachePath = fm.joinPath(fm.documentsDirectory(), CACHE);
  for (const url of SOURCES) {
    try {
      const req = new Request(url);
      req.timeoutInterval = 10;
      const data = await req.loadJSON();
      if (data && data.days) {
        fm.writeString(cachePath, JSON.stringify(data));
        return data;
      }
    } catch (e) { /* пробуем следующий источник */ }
  }
  if (fm.fileExists(cachePath)) return JSON.parse(fm.readString(cachePath));
  return null;
}

const toMin = (t) => {
  const [h, m] = (t || "0:0").split(":").map(Number);
  return h * 60 + m;
};

function parityOf(date, week1Monday) {
  const start = new Date(week1Monday + "T00:00:00");
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const weeks = Math.floor((day - start) / (7 * 86400000));
  return weeks % 2 === 0 ? "odd" : "even";
}

function lessonsFor(data, date) {
  const wd = date.getDay() === 0 ? 7 : date.getDay();
  const list = (data.days[String(wd)] || []).filter((l) => l.week === "all" || l.week === parityOf(date, data.week1_monday));
  // если в один слот две подгруппы — оставляем обе, но помечаем
  return list.sort((a, b) => a.pair - b.pair || toMin(a.start) - toMin(b.start));
}

function nextStudyDay(data, from) {
  for (let i = 1; i <= 7; i++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    const list = lessonsFor(data, d);
    if (list.length) return { date: d, lessons: list };
  }
  return null;
}

// ---------- отрисовка ----------
function label(stack, text, size, color, bold) {
  const t = stack.addText(text);
  t.font = bold ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = 2;
  return t;
}

function pairLine(stack, l, opts = {}) {
  const row = stack.addStack();
  row.layoutHorizontally();
  row.spacing = 8;
  row.centerAlignContent();

  const time = row.addText(`${l.start}`);
  time.font = Font.mediumMonospacedSystemFont(opts.timeSize || 12);
  time.textColor = opts.highlight ? C.accent : C.dim;

  const mid = row.addStack();
  mid.layoutVertically();
  mid.spacing = 1;
  label(mid, l.subject, opts.size || 12, opts.highlight ? C.cream : C.cream, opts.highlight);
  const meta = [l.room ? `ауд. ${l.room}` : "", l.building === "2" ? "2 корп." : "", l.subgroup ? `п/г ${l.subgroup}` : ""]
    .filter(Boolean).join(" · ");
  if (meta) label(mid, meta, opts.metaSize || 10, C.faint, false);
  return row;
}

function buildWidget(data) {
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.setPadding(14, 16, 14, 16);
  const grad = new LinearGradient();
  grad.colors = [C.bg2, C.bg];
  grad.locations = [0, 1];
  w.backgroundGradient = grad;
  w.refreshAfterDate = new Date(Date.now() + 20 * 60 * 1000);

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const par = parityOf(now, data.week1_monday);

  // шапка
  const head = w.addStack();
  head.layoutHorizontally();
  head.centerAlignContent();
  label(head, data.group, 13, C.cream, true);
  head.addSpacer();
  label(head, `${WD_SHORT[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()]}`, 11, C.dim, false);

  const sub = w.addStack();
  sub.layoutHorizontally();
  label(sub, par === "odd" ? "1-я неделя" : "2-я неделя", 10, C.faint, false);
  sub.addSpacer();
  label(sub, data.semester.replace(/^.*?,\s*/, ""), 10, C.faint, false);
  w.addSpacer(6);

  let lessons = lessonsFor(data, today);
  if (!lessons.length) {
    const nxt = nextStudyDay(data, today);
    if (!nxt) { label(w, "Расписание пустое", 13, C.dim, false); return w; }
    const diff = Math.round((nxt.date - today) / 86400000);
    const when = diff === 1 ? "завтра" : `${WD_SHORT[nxt.date.getDay()]}, ${nxt.date.getDate()} ${MONTHS[nxt.date.getMonth()]}`;
    label(w, `${when} · ${WD_FULL[nxt.date.getDay()]}`, 10, C.accent, true);
    w.addSpacer(4);
    const limit = w.widgetFamily === "large" ? 5 : 3;
    for (const l of nxt.lessons.slice(0, limit)) pairLine(w, l, { size: 12 });
  } else {
    const mins = now.getHours() * 60 + now.getMinutes();
    const current = lessons.find((l) => toMin(l.start) <= mins && mins < toMin(l.end));
    const upcoming = lessons.filter((l) => toMin(l.start) > mins);

    if (current) {
      label(w, `идёт · до ${current.end}`, 10, C.accent, true);
      w.addSpacer(2);
      pairLine(w, current, { highlight: true, size: 13, timeSize: 13 });
      w.addSpacer(8);
      for (const l of upcoming.slice(0, w.widgetFamily === "large" ? 3 : 1)) pairLine(w, l, { size: 12 });
    } else if (upcoming.length) {
      const first = upcoming[0];
      label(w, `дальше · ${first.start}`, 10, C.accent, true);
      w.addSpacer(2);
      pairLine(w, first, { highlight: true, size: 13, timeSize: 13 });
      w.addSpacer(8);
      for (const l of upcoming.slice(1, w.widgetFamily === "large" ? 4 : 2)) pairLine(w, l, { size: 12 });
    } else {
      label(w, "на сегодня всё", 13, C.cream, true);
      const nxt = nextStudyDay(data, today);
      if (nxt) {
        w.addSpacer(6);
        label(w, `дальше: ${WD_FULL[nxt.date.getDay()]}, ${nxt.lessons.length} ${nxt.lessons.length === 1 ? "пара" : "пары"}`, 11, C.dim, false);
        w.addSpacer(4);
        for (const l of nxt.lessons.slice(0, 3)) pairLine(w, l, { size: 11 });
      }
    }
  }

  w.addSpacer();
  const foot = w.addStack();
  foot.layoutHorizontally();
  const updated = data.generated_at ? new Date(data.generated_at) : null;
  label(foot, updated ? `данные ${updated.getDate()}.${String(updated.getMonth() + 1).padStart(2, "0")}` : "офлайн-копия", 9, C.faint, false);
  foot.addSpacer();
  label(foot, "БГИТУ", 9, C.faint, false);
  return w;
}

// ---------- запуск ----------
const data = await loadJSON();
if (!data) {
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  const t = w.addText("Нет данных расписания. Проверь интернет и открой виджет снова.");
  t.textColor = C.cream;
  t.font = Font.systemFont(12);
  if (config.runsInWidget) Script.setWidget(w); else await w.presentMedium();
} else if (config.runsInWidget) {
  Script.setWidget(buildWidget(data));
} else {
  const w = buildWidget(data);
  await w.presentLarge();
}
Script.complete();
