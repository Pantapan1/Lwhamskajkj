# RenPocket Studio — Мобильный аналог Ren'Py

![RenPocket Studio Banner](splash_banner.png)

Редактор и движок визуальных новелл для Android с живым предпросмотром, локальным экспортом **APK / Web (PWA) / Windows / macOS .app** и облачной сборкой через GitHub Actions (**Windows .exe / macOS .dmg / iOS**).

**Архив полностью плоский (0 папок)** — все файлы загружаются прямо в корень репозитория с телефона.

## Быстрый старт на GitHub (с телефона, за 2 минуты)

1. Создай новый репозиторий на GitHub (можно публичный — на нём бесплатные минуты GitHub Actions).
2. Нажми **Add file → Upload files** и загрузи **все файлы из архива** прямо в корень.
3. GitHub автоматически видит workflows только в папке `.github/workflows/`.
   - **Способ А (с телефона в браузере):** нажми **Add file → Create new file**, введи путь `.github/workflows/build-apk.yml` (папки создадутся сами!) и вставь содержимое файла `build-apk.yml`. Повтори для `.github/workflows/cloud-export.yml`.
   - **Способ Б (в Codespaces или Termux):** выполни `bash setup_github.sh`, затем закоммить и запушь.
4. Открой вкладку **Actions → Build RenPocket Studio & Android Runtime → Run workflow**.
5. Через ~3–5 минут скачай артефакт **`RenPocket-APKs`**:
   - **`RenPocketStudio.apk`** — сама студия (шаблон Android Runtime уже встроен внутрь — собирать игры в APK можно сразу офлайн!)
   - **`runtime-android-template.apk`** — отдельный лёгкий плеер для обновлений.

## Как работает экспорт «один раз скачал и собираешь»

| Платформа | Где собирается | Как устроено |
|---|---|---|
| **Android (`.apk`)** | Локально в приложении (офлайн) | Берёт шаблон `runtime-android-template.apk`, вшивает скрипт и медиа, меняет имя/пакет/иконку (`AxmlPatcher.kt`), выравнивает `resources.arsc` и подписывает **v1 + v2 + v3** (`apksig`). |
| **Web / PWA (`.zip`)** | Локально (мгновенно) | HTML5 + Service Worker + `manifest.json`. Работает в любом браузере и ставится на **экран «Домой» iPhone** через Safari. |
| **Windows (`.zip`)** | Локально + облако `.exe` | Портативный пакет с `RenPocketPlayer.exe` (если скачан шаблон из `cloud-export.yml`) или `Play_Windows.bat` (запускает в окне Edge/Chrome). |
| **macOS (`.app` / `.dmg`)** | `.app` локально / `.dmg` в облаке | Локальный `.app` без подписи Apple; для `.dmg` запусти `cloud-export.yml` на `macos-latest`. |
| **iPhone (`.ipa`)** | Облако / PWA | Xcode и Apple-сертификаты не работают на Android — используй Web/PWA для мгновенного теста или `cloud-export.yml` для сборки пакета под Xcode. |

## Демо-проект из коробки

Включает готовую новеллу **`demo_script.rpy`** («Последний рейс до заката») с выборами, переменной доверия `trust`, двумя концовками, фонами и спрайтами. Чтобы заменить встроенные ассеты на финальные иллюстрации Nano Banana 3, просто загрузи их под теми же именами (`app_icon.png`, `splash_banner.png`, `demo_bg_room.png`, `demo_bg_rooftop.png`, `demo_char_rin_happy.png`, `demo_char_rin_think.png`) в корень репозитория.
