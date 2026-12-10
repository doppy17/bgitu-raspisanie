// Скрипт-установщик «Разбора» для Scriptable (iOS).
// Scriptable → + → вставь эти 4 строки → запусти один раз → появится razbor.js.
const SRC = "https://raw.githubusercontent.com/doppy17/bgitu-raspisanie/main/docs/razbor.js";
const fm = FileManager.iCloud();
const dest = fm.joinPath(fm.documentsDirectory(), "razbor.js");
fm.writeString(dest, await new Request(SRC).loadString());
const a = new Alert();
a.title = "razbor.js готов";
a.message = "Открой razbor.js и запусти: спросит API-ключ OpenCode Go (один раз, хранится в Keychain). Потом добавь скрипт на домашний экран: ⋯ → «Добавить на экран Домой».";
a.addAction("OK");
await a.present();
Script.complete();
