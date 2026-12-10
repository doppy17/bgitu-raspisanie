// Тестовый стенд: заглушки API Scriptable, чтобы прогнать widget.js в Node
// и увидеть реальное дерево текста виджета. Не часть поставки.
const SCRATCH = "C:/Users/Daniil/AppData/Local/hermes/cache/scratch";

class Color { constructor(hex) { this.hex = hex; } }
const Font = {
  systemFont: (s) => ({ s, w: "regular" }),
  mediumSystemFont: (s) => ({ s, w: "medium" }),
  semiboldSystemFont: (s) => ({ s, w: "semibold" }),
  boldSystemFont: (s) => ({ s, w: "bold" }),
  mediumMonospacedSystemFont: (s) => ({ s, w: "mono" }),
};

class Node {
  constructor(kind = "stack") { this.kind = kind; this.children = []; this._text = null; this.lineLimit = null; this.font = null; this.textColor = null; }
  addText(t) { const n = new Node("text"); n._text = t; this.children.push(n); return n; }
  addStack() { const n = new Node("stack"); this.children.push(n); return n; }
  addSpacer(n) { this.children.push({ kind: "spacer", n }); }
  layoutHorizontally() {} layoutVertically() {} centerAlignContent() {} setPadding() {}
}

class ListWidget extends Node {
  constructor() { super("widget"); this.backgroundColor = null; this.backgroundGradient = null; this.refreshAfterDate = null; this.widgetFamily = process.env.FAMILY || "large"; }
  async presentLarge() {} async presentMedium() {}
}

globalThis.Color = Color;
globalThis.Font = Font;
globalThis.ListWidget = ListWidget;
globalThis.LinearGradient = class { constructor() { this.colors = []; this.locations = []; } };
globalThis.FileManager = {
  iCloud: () => ({
    documentsDirectory: () => SCRATCH,
    joinPath: (a, b) => a + "/" + b,
    writeString: () => {},
    fileExists: () => false,
    readString: () => "",
  }),
};
globalThis.Request = class {
  constructor(url) { this.url = url; this.timeoutInterval = 10; }
  async loadJSON() {
    const fs = await import("node:fs");
    return JSON.parse(fs.readFileSync(SCRATCH + "/schedule.json", "utf8"));
  }
};
globalThis.config = { runsInWidget: true, widgetFamily: process.env.FAMILY || "medium" };
globalThis.Script = { setWidget: (w) => { globalThis.__widget = w; }, complete: () => {} };
globalThis.__now = process.env.NOW || "";
if (process.env.NOW) {
  const RealDate = Date;
  const fixed = new RealDate(process.env.NOW).getTime();
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(fixed); else super(...a); }
    static now() { return fixed; }
  }
  globalThis.Date = FakeDate;
}

await import("file:///D:/bgitu-raspisanie/docs/razbor.js");

function dump(node, depth = 0) {
  const pad = "  ".repeat(depth);
  for (const ch of node.children || []) {
    if (ch.kind === "text") {
      const f = ch.font ? ` [${ch.font.s}${ch.font.w === "semibold" ? ",b" : ""}#${ch.textColor?.hex}]` : "";
      console.log(`${pad}«${ch._text}»${f}`);
    } else if (ch.kind === "spacer") {
      console.log(`${pad}·`);
    } else {
      console.log(`${pad}[stack]`);
      dump(ch, depth + 1);
    }
  }
}
console.log("url:", globalThis.__widget.url);
console.log("family:", globalThis.__widget.widgetFamily, "| refresh:", globalThis.__widget.refreshAfterDate);
dump(globalThis.__widget);
