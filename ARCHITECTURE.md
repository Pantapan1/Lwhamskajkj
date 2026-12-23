# RenPocket Studio — Архитектура и отчёт 4 агентов

## 1. Директор (`renpocket-director`)
- Утверждён **плоский нулевой формат репозитория**: все файлы лежат строго в корне без вложенных папок.
- Исключены ложные заглушки: локальный экспорт работает через лёгкий **шаблон рантайма + упаковщик (`ApkPacker.kt` + `AxmlPatcher.kt` + `apksig`)**, а облачные платформы (`iOS .ipa`, подписанный `macOS .dmg`, нативный `Windows .exe`) вынесены в `cloud-export.yml`.
- Во время CI сначала собирается `runtime-android-template.apk`, затем он **сразу встраивается** в `RenPocketStudio.apk` (офлайн-экспорт APK работает прямо с первого запуска без обязательной докачки!).

## 2. Кодер (`renpocket-coder`)
- Стек: Java 17, Gradle 8.7, AGP 8.5.0, Kotlin 1.9.24, compileSdk 34, minSdk 24, AppCompat + WebView.
- Изолированные виртуальные домены (`https://appassets.renpocket.local/`, `https://project.renpocket.local/`, `https://game.renpocket.local/`) вместо `file://` — аудио, изображения и canvas работают без CORS-блокировок.
- `parser.js`: собственный безопасный AST-парсер мини-Ren'Py с рекурсивным вычислителем выражений (**без `eval()`**).
- `AxmlPatcher.kt`: полноценный пересборщик StringPool бинарного `AndroidManifest.xml` с поддержкой кириллицы (UTF-16LE) и UTF-8.
- `PlayerManifest.xml`: используется полное имя класса `com.renpocket.player.PlayerMainActivity`, поэтому после подмены `packageId` приложение не падает с `ClassNotFoundException`.
- `ApkPacker.kt`: `resources.arsc` и медиа хранятся без сжатия (`STORED`) с выравниванием по 4 байта (`.so` — по 4096 байт); подпись выполняется **v1 + v2 + v3** через `com.android.tools.build:apksig:8.5.0`.

## 3. UX-тестер (`renpocket-ux-user`)
- Портретная мобильная эргономика (360–412px): 5 вкладок внизу под большой палец (`Проекты`, `Код`, `Ассеты`, `Игра`, `Экспорт`), кнопки ≥44px.
- Панель сниппетов прямо над клавиатурой (`Tab`, `:`, `""`, `label`, `scene`, `show`, `hide`, `menu`, `jump`, `if`, `$`, `play`, `{color}`).
- Быстрый цикл: правка → кнопка `Играть` или запуск прямо с текущего `label` в 1 тап.
- Автосохранение, Undo/Redo, кликабельная диагностика ошибок с переходом на нужную строку, подтверждение перед удалением проектов и файлов.
- Честное разделение офлайн-экспорта и облачной сборки GitHub Actions.

## 4. UI-художник (`renpocket-ui-artist`)
- Обсидианово-графитовая тема (`#0B0D14` / `#121622` / `#1A2033`), акценты индиго-фиолетовый (`#7C5CFC`) и циан (`#22D3EE`).
- Минималистичные монолинейные SVG-иконки (`24x24` viewBox) встроены прямо в `index.html`.
- В архиве лежат реальные локальные PNG без внешних ссылок: `app_icon.png`, `splash_banner.png`, `demo_bg_room.png`, `demo_bg_rooftop.png`, `demo_char_rin_happy.png`, `demo_char_rin_think.png`.
