"""Расписание БГИТУ -> docs/schedule.json + docs/schedule.ics.

Источник — официальный xls с bgitu.ru (страница «Расписание, очное обучение»).
Скрипт сам находит актуальный файл нужного охвата и самую свежую его версию,
поэтому смена семестра/версии (v8 -> v9) ничего не ломает.

Запуск:  python build_feed.py            # группа из GROUP (по умолчанию ИСТ-201)
Переменные: GROUP, MATCH, SUBGROUP, OUT_DIR
"""
from __future__ import annotations

import datetime as dt
import email.utils
import hashlib
import json
import os
import pathlib
import re
import sys
import urllib.parse

import requests

from bgitu_parse import parse_schedule

BASE = "https://bgitu.ru"
INDEX = BASE + "/studentu/raspisanie/ochnoe-obuchenie/"
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"
)

GROUP = os.environ.get("GROUP", "ИСТ-201")
MATCH = os.environ.get("MATCH", "ИВТ ИСТ ПИ ПрИ")
SUBGROUP = os.environ.get("SUBGROUP", "").strip()
OUT_DIR = pathlib.Path(os.environ.get("OUT_DIR", pathlib.Path(__file__).parent / "docs"))

# Понедельник 1-й учебной недели. Чётность недели считается от него:
# неделя 0 = 1-я (нечётная). Если приложение показывает не тот вариант —
# сдвинуть на 7 дней (это единственная «магия» в файле).
WEEK1_MONDAY = dt.date(2026, 8, 31)

# Границы семестра для .ics (ключ — (год начала, номер семестра из URL)).
SEMESTER_RANGE = {
    ("2026", "1"): (dt.date(2026, 9, 1), dt.date(2026, 12, 31)),
    ("2026", "2"): (dt.date(2027, 2, 8), dt.date(2027, 6, 30)),
    ("2027", "1"): (dt.date(2027, 9, 1), dt.date(2027, 12, 31)),
}

WEEKDAY_NAMES = {1: "Понедельник", 2: "Вторник", 3: "Среда", 4: "Четверг", 5: "Пятница", 6: "Суббота"}


def discover() -> tuple[str, str, str, str]:
    """(url, ярлык семестра, номер семестра, год начала) самого свежего файла."""
    r = requests.get(INDEX, headers={"User-Agent": UA, "Accept-Language": "ru-RU,ru;q=0.9"}, timeout=40)
    r.raise_for_status()
    best = None
    for href in re.findall(r'href="([^"]+)"', r.text):
        plain = urllib.parse.unquote(href)
        if not plain.lower().endswith(".xls") or MATCH.lower() not in plain.lower():
            continue
        m = re.search(r"/(\d{4}-\d{2})/(\d)-semestr/(v\d+)/", plain)
        if not m:
            continue
        year, semester, version = m.groups()
        key = (int(version[1:]), int(semester))
        if best is None or key > best[0]:
            best = (key, href if href.startswith("http") else BASE + href, year, semester, version)
    if not best:
        raise SystemExit(f"На странице расписания не нашёл файл с «{MATCH}»")
    _key, url, year, semester, version = best
    label = f"{year}, {semester} семестр ({version})"
    return url, label, semester, year[:4]


def parity(date: dt.date) -> str:
    week = (date - WEEK1_MONDAY).days // 7
    return "odd" if week % 2 == 0 else "even"


def download(url: str, dest: pathlib.Path) -> tuple[pathlib.Path, dt.datetime]:
    # Кириллица в пути обязана быть percent-encoded, иначе Apache отдаёт 403.
    safe = re.sub(r"[^\x00-\x7f]", lambda m: urllib.parse.quote(m.group(0)), url)
    r = requests.get(
        safe,
        headers={"User-Agent": UA, "Accept-Language": "ru-RU,ru;q=0.9", "Referer": INDEX},
        timeout=60,
    )
    r.raise_for_status()
    if len(r.content) < 5000:
        raise SystemExit(f"Файл подозрительно маленький: {len(r.content)} байт")
    dest.write_bytes(r.content)
    lm = r.headers.get("Last-Modified")
    stamp = dt.datetime.now(dt.timezone.utc)
    if lm:
        try:
            stamp = email.utils.parsedate_to_datetime(lm).astimezone(dt.timezone.utc)
        except Exception:  # noqa: BLE001 - кривой заголовок не повод падать
            pass
    return dest, stamp


def ics_escape(text: str) -> str:
    return (text or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def ics_fold(line: str) -> str:
    """Строки .ics — не длиннее 75 октетов, продолжение начинается с пробела."""
    raw = line.encode("utf-8")
    if len(raw) <= 73:
        return line
    out, chunk, size = [], "", 0
    for ch in line:
        b = len(ch.encode("utf-8"))
        if size + b > 73:
            out.append(chunk)
            chunk, size = "", 0
        chunk += ch
        size += b
    out.append(chunk)
    return "\r\n ".join(out)


def build_ics(lessons, bells, group, label, start, end, source_stamp) -> str:
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//bgitu-raspisanie//RU",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "X-WR-CALNAME:" + ics_escape(f"БГИТУ {group}"),
        "X-WR-TIMEZONE:Europe/Moscow",
        "BEGIN:VTIMEZONE",
        "TZID:Europe/Moscow",
        "BEGIN:STANDARD",
        "DTSTART:19700101T000000",
        "TZOFFSETFROM:+0300",
        "TZOFFSETTO:+0300",
        "TZNAME:MSK",
        "END:STANDARD",
        "END:VTIMEZONE",
    ]
    stamp = source_stamp.strftime("%Y%m%dT%H%M%SZ")
    day = start
    while day <= end:
        if day.weekday() < 6:
            par = parity(day)
            for les in lessons:
                if les["weekday"] != day.weekday() + 1:
                    continue
                if les["week"] not in ("all", par):
                    continue
                bell = bells.get((les["building"] or "1", les["pair"]))
                if not bell:
                    continue
                h1, m1 = (int(x) for x in bell[0].split(":"))
                h2, m2 = (int(x) for x in bell[1].split(":"))
                begin = dt.datetime.combine(day, dt.time(h1, m1))
                finish = dt.datetime.combine(day, dt.time(h2, m2))
                summary = les["subject"] + (f" ({les['kind']})" if les["kind"] else "")
                if les.get("subgroup"):
                    summary += f" · п/г {les['subgroup']}"
                location = f"ауд. {les['room']}" if les["room"] else ""
                if les["building"] == "2":
                    location += ", 2 корпус" if location else "2 корпус"
                uid_src = f"{group}|{les['subject']}|{les['weekday']}|{les['pair']}|{les['week']}|{les['subgroup']}|{day}"
                uid = hashlib.sha1(uid_src.encode()).hexdigest()[:20]
                lines += [
                    "BEGIN:VEVENT",
                    f"UID:{uid}@bgitu-raspisanie",
                    f"DTSTAMP:{stamp}",
                    "DTSTART;TZID=Europe/Moscow:" + begin.strftime("%Y%m%dT%H%M%S"),
                    "DTEND;TZID=Europe/Moscow:" + finish.strftime("%Y%m%dT%H%M%S"),
                    "SUMMARY:" + ics_escape(summary),
                ]
                if location:
                    lines.append("LOCATION:" + ics_escape(location))
                desc = []
                if les["teacher_name"]:
                    desc.append(les["teacher_name"])
                if les["week"] != "all":
                    desc.append("1-я неделя" if les["week"] == "odd" else "2-я неделя")
                if desc:
                    lines.append("DESCRIPTION:" + ics_escape(" · ".join(desc)))
                lines += [
                    "BEGIN:VALARM",
                    "TRIGGER:-PT20M",
                    "ACTION:DISPLAY",
                    "DESCRIPTION:" + ics_escape(les["subject"]),
                    "END:VALARM",
                    "END:VEVENT",
                ]
        day += dt.timedelta(days=1)
    lines.append("END:VCALENDAR")
    body = "\r\n".join(ics_fold(ln) for ln in lines) + "\r\n"
    return body


def main() -> int:
    url, label, semester, year = discover()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    local, src_stamp = download(url, OUT_DIR / "source.xls")
    lessons, bells = parse_schedule(str(local))

    own = [les for les in lessons if les["group"].strip().upper() == GROUP.strip().upper()]
    if SUBGROUP:
        own = [les for les in own if les["subgroup"] in ("", SUBGROUP)]
    if not own:
        groups = sorted({les["group"] for les in lessons})
        raise SystemExit(f"В файле нет группы {GROUP}. Есть: {', '.join(groups)}")

    bell_map = {b: dict(sorted(v.items())) for b, v in
                ((b, {p: [t[0], t[1]] for (bb, p), t in bells.items() if bb == b}) for b in {k[0] for k in bells})}

    days: dict[str, list] = {}
    for wd in range(1, 7):
        items = sorted(
            [les for les in own if les["weekday"] == wd],
            key=lambda x: (x["pair"], x["subgroup"]),
        )
        rows = []
        for les in items:
            bell = bells.get((les["building"] or "1", les["pair"])) or bells.get(("1", les["pair"]))
            rows.append({
                "pair": les["pair"],
                "start": bell[0] if bell else "",
                "end": bell[1] if bell else "",
                "subject": les["subject"],
                "kind": les["kind"],
                "room": les["room"],
                "building": les["building"] or "1",
                "teacher": les["teacher_name"],
                "subgroup": les["subgroup"],
                "week": les["week"],
            })
        days[str(wd)] = rows

    today = dt.date.today()
    data = {
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "group": GROUP,
        "semester": label,
        "source_url": url,
        "week1_monday": WEEK1_MONDAY.isoformat(),
        "current": {"date": today.isoformat(), "weekday": today.isoweekday(), "parity": parity(today)},
        "weekday_names": {str(k): v for k, v in WEEKDAY_NAMES.items()},
        "bells": bell_map,
        "days": days,
    }
    (OUT_DIR / "schedule.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")

    start, end = SEMESTER_RANGE.get((year, semester), (dt.date(2026, 9, 1), dt.date(2026, 12, 31)))
    with open(OUT_DIR / "schedule.ics", "w", encoding="utf-8", newline="") as fh:
        fh.write(build_ics(own, bells, GROUP, label, start, end, src_stamp))

    total = sum(len(v) for v in days.values())
    print(f"OK {GROUP} · {label} · {total} занятий в неделю-шаблоне · мир {parity(today)} неделя")
    print(f"   json: {OUT_DIR / 'schedule.json'}")
    print(f"   ics : {OUT_DIR / 'schedule.ics'} ({start}..{end})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
