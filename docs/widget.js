// BGITU · расписание ИСТ-201 для Scriptable (iOS)
// Данные: docs/schedule.json из репозитория bgitu-raspisanie.
// v2: без названия группы, мельче шрифты, отдельная раскладка под small/medium/large.

const SOURCES = [
  "https://cdn.jsdelivr.net/gh/doppy17/bgitu-raspisanie@main/docs/schedule.json",
  "https://raw.githubusercontent.com/doppy17/bgitu-raspisanie/main/docs/schedule.json",
];
const CACHE = "bgitu-schedule.json";

const C = {
  bg: new Color("#1b1917"),
  bg2: new Color("#26221e"),
  cream: new Color("#f2ece1"),
  dim: new Color("#a1978a"),
  faint: new Color("#6d655b"),
  accent: new Color("#d97757"),
};

const MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const WD_SHORT = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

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
  return (data.days[String(wd)] || [])
    .filter((l) => l.week === "all" || l.week === parityOf(date, data.week1_monday))
    .sort((a, b) => a.pair - b.pair || toMin(a.start) - toMin(b.start));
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
function text(stack, str, size, color, weight) {
  const t = stack.addText(str);
  t.font = {
    regular: () => Font.systemFont(size),
    medium: () => Font.mediumSystemFont(size),
    semibold: () => Font.semiboldSystemFont(size),
    mono: () => Font.mediumMonospacedSystemFont(size),
  }[weight || "regular"]();
  t.textColor = color;
  t.lineLimit = 1;
  return t;
}

// время одной ширины (5 знаков моноширинным) — колонка не «пляшет» между 8:20 и 10:05
const padTime = (t) => ("     " + t).slice(-5);

function pairRow(stack, l, o) {
  const row = stack.addStack();
  row.layoutHorizontally();
  row.spacing = 6;
  row.centerAlignContent();

  text(row, padTime(l.start), o.timeSize, o.active ? C.accent : C.dim, "mono");

  const col = row.addStack();
  col.layoutVertically();
  col.spacing = 0;

  const subj = text(col, l.subject, o.size, C.cream, o.active ? "semibold" : "regular");
  subj.lineLimit = 2;

  const meta = [
    l.room ? `ауд. ${l.room}` : "",
    l.building === "2" ? "2к" : "",
    l.subgroup ? `п/г ${l.subgroup}` : "",
  ].filter(Boolean).join(" · ");
  if (meta) text(col, meta, o.metaSize, C.faint, "regular");
  return row;
}

function buildWidget(data) {
  const fam = config.widgetFamily || "medium";
  const small = fam === "small";
  const large = fam === "large";
  const s = small
    ? { head: 8.5, subj: 10, meta: 8, time: 9, pad: [10, 12, 10, 12], gap: 4, rows: 3 }
    : large
      ? { head: 10, subj: 12, meta: 9.5, time: 10, pad: [16, 16, 14, 16], gap: 7, rows: 6 }
      : { head: 9.5, subj: 11, meta: 9, time: 9.5, pad: [12, 14, 12, 14], gap: 6, rows: 3 };

  const w = new ListWidget();
  const grad = new LinearGradient();
  grad.colors = [C.bg2, C.bg];
  grad.locations = [0, 1];
  w.backgroundGradient = grad;
  w.setPadding(...s.pad);
  w.refreshAfterDate = new Date(Date.now() + 20 * 60 * 1000);

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const par = parityOf(now, data.week1_monday);

  let lessons = lessonsFor(data, today);
  let shifted = false;
  let whenLabel = par === "odd" ? "1 нед" : "2 нед";
  const mins = now.getHours() * 60 + now.getMinutes();

  const labelFor = (nxt) => {
    const diff = Math.round((nxt.date - today) / 86400000);
    return diff === 1 ? "завтра" : `${WD_SHORT[nxt.date.getDay()]} ${nxt.date.getDate()}`;
  };

  // сегодня пар нет вообще — показываем ближайший учебный день
  if (!lessons.length) {
    const nxt = nextStudyDay(data, today);
    if (!nxt) {
      w.addSpacer();
      text(w, "нет данных", 11, C.dim, "regular");
      w.addSpacer();
      return w;
    }
    shifted = true;
    lessons = nxt.lessons;
    whenLabel = labelFor(nxt);
  }

  let current = shifted ? null : lessons.find((l) => toMin(l.start) <= mins && mins < toMin(l.end));
  let upcoming = shifted ? lessons : lessons.filter((l) => toMin(l.start) > mins);

  // все пары прошли — тоже логичнее показать завтрашний день
  if (!shifted && !current && !upcoming.length) {
    const nxt = nextStudyDay(data, today);
    if (nxt) {
      shifted = true;
      lessons = nxt.lessons;
      upcoming = lessons;
      whenLabel = labelFor(nxt);
    }
  }

  // шапка: только дата (названия группы нет)
  const head = w.addStack();
  head.layoutHorizontally();
  head.centerAlignContent();
  text(head, `${WD_SHORT[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`, s.head, C.dim, "medium");
  head.addSpacer();
  text(head, whenLabel, s.head - 0.5, shifted ? C.accent : C.faint, "regular");

  w.addSpacer(small ? 4 : 6);

  const shown = current ? [current, ...upcoming].slice(0, s.rows) : upcoming.slice(0, s.rows);

  shown.forEach((l, i) => {
    if (i) w.addSpacer(s.gap);
    pairRow(w, l, {
      size: s.subj,
      metaSize: s.meta,
      timeSize: s.time,
      active: current && l === current,
    });
  });

  if (large) {
    w.addSpacer();
    const foot = w.addStack();
    foot.layoutHorizontally();
    const left = current
      ? `идёт до ${current.end}`
      : !shifted && !upcoming.length
        ? "пар больше нет"
        : `всего ${lessons.length}`;
    text(foot, left, 8.5, current ? C.accent : C.faint, "regular");
    foot.addSpacer();
    if (data.generated_at) {
      const upd = new Date(data.generated_at);
      text(foot, `данные ${upd.getDate()}.${String(upd.getMonth() + 1).padStart(2, "0")}`, 8.5, C.faint, "regular");
    }
  }
  return w;
}

// ---------- запуск ----------
const data = await loadJSON();
if (!data) {
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  const t = w.addText("нет данных, проверь интернет");
  t.textColor = C.cream;
  t.font = Font.systemFont(11);
  if (config.runsInWidget) Script.setWidget(w); else await w.presentSmall();
} else if (config.runsInWidget) {
  Script.setWidget(buildWidget(data));
} else {
  const w = buildWidget(data);
  if (config.widgetFamily === "small") await w.presentSmall();
  else if (config.widgetFamily === "large") await w.presentLarge();
  else await w.presentMedium();
}
Script.complete();
