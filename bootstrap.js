// Скрипт-установщик для app Scriptable (iOS).
// Создай новый скрипт, вставь эти строки, запусти один раз — появится bgitu.js.
const SRC = "https://raw.githubusercontent.com/doppy17/bgitu-raspisanie/main/docs/widget.js";
const fm = FileManager.iCloud();
const code = await new Request(SRC).loadString();
const dest = fm.joinPath(fm.documentsDirectory(), "bgitu.js");
fm.writeString(dest, code);
if (!config.runsInWidget) {
  const a = new Alert();
  a.title = "bgitu.js готов";
  a.message = "Теперь: долгое нажатие на домашнем экране → + → Scriptable → виджет → в его настройках выбери bgitu.";
  a.addAction("OK");
  await a.present();
}
Script.complete();
