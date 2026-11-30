# AviaClient — настройка клиента

Репозиторий с настройкой десктопного клиента **AviaClient** (форк Stoat Desktop),
через который мы сидим на своём сервере Stoat. Здесь лежит только то, что мы
меняем руками, — плагины, QuickCSS, темы, `config.json` и лаунчер. Сам билд
клиента (350 МБ, один `aviaclient-desktop.exe` — 215 МБ) в git не хранится.

Поводом завести репозиторий стал баг с карточкой «Присоединиться к голосовому
каналу»: её выезд на список участников оказался не ошибкой сервера, а сторонним
плагином **`ChunkyMembers`**, который раздувал список участников на всю ширину
и сжимал чат до ~16 px. Подробности — в `../stoat-mac/docs/client.md` (серверный
репозиторий) и в коммитах здесь.

## Что внутри

```
launcher/                 лаунчер, который запускает клиент на нашем сервере
launcher/update.ps1       автообновление клиента перед запуском
config/config.json        настройки AviaClient (трей, анимации, окно)
avia/plugins.json         список плагинов: id, имя, включён, файл, источники
avia/plugins/*.js         код локальных плагинов (avia_local_plugins)
avia/themes.json          список тем: id, имя, включена, файл
avia/themes/*.css         темы по одной на файл
avia/quickcss.css         QuickCSS
avia/panel-positions.json позиции плавающих панелей Avia
scripts/                  экспорт/восстановление через DevTools-порт
```

`config.json` в профиле клиента (`%APPDATA%\aviaclient-desktop`) содержит
`windowState` — положение окна на конкретном мониторе. Это нормально: файл
маленький и восстанавливает привычный вид.

## Требования

- Node.js 22+ (в скриптах используются `fetch` и `WebSocket`);
- клиент запущен с `--remote-debugging-port=9222` — это делает
  `scripts\launch-debug.cmd` (тот же лаунчер, но с портом).

## Сохранить текущее состояние клиента

1. Запустить клиент с портом:

   ```
   scripts\launch-debug.cmd
   ```

2. Снять настройки в репозиторий:

   ```
   powershell -ExecutionPolicy Bypass -File scripts\export.ps1
   ```

   Скрипт скопирует `config.json` и выгрузит QuickCSS, темы, плагины и позиции
   панелей. Повторный запуск перезаписывает только изменившиеся файлы.

3. Проверить и закоммитить:

   ```
   git status
   git add -A
   git commit -m "client: ..."
   git push
   ```

## Восстановить настройки

```
powershell -ExecutionPolicy Bypass -File scripts\apply.ps1
```

Скрипт:

- если клиент закрыт — скопирует `config.json` в профиль и запустит клиент с
  DevTools-портом;
- запишет QuickCSS, темы, плагины и позиции панелей в `localStorage` и
  перезагрузит окно.

Если клиент уже запущен, `config.json` не трогается: AviaClient перезаписывает
его при выходе. Чтобы восстановить и его, полностью закройте клиент через трей
и запустите скрипт снова.

## Автообновление клиента

`Запустить AviaClient.cmd` перед стартом вызывает `update.ps1`. Скрипт:

1. читает `client-version.txt` рядом с `aviaclient-desktop.exe` (его пишет
   сборка и каждое успешное обновление);
2. спрашивает последний релиз через GitHub API
   (`releases/latest` в этом репозитории) и сравнивает теги;
3. если релиз новее — скачивает `AviaClient-win32-x64.zip` и
   `AviaClient-win32-x64.zip.sha256`, сверяет SHA-256, распаковывает во
   временную папку и копирует файлы поверх установленного клиента (exe —
   последним);
4. записывает новый тег в `client-version.txt`.

Обновление никогда не блокирует запуск: без сети, при ошибке API, неверной
сумме или запущенном клиенте скрипт пишет `[update] warning: ...` и лаунчер
стартует то, что уже установлено. Совсем отключить проверку можно
переменной `AVIACLIENT_NO_UPDATE=1`. Проверить версии без скачивания:

```
powershell -ExecutionPolicy Bypass -File launcher\update.ps1 -ExePath "D:\AviaClient\aviaclient-desktop.exe" -Check
```

Клиент при этом должен быть закрыт (в том числе не висеть в трее): обновление
не может заменить запущенный `app.asar`, и при работающем процессе скрипт
пропускает шаг.

## Сборка клиента на GitHub

`.github/workflows/build-aviaclient.yml` собирает Windows-клиент из исходников
[AvaLilac/for-desktop](https://github.com/AvaLilac/for-desktop) прямо на
`windows-latest` — на нашем ПК ничего устанавливать не нужно.

Запуск:

- вручную: **Actions → Build AviaClient → Run workflow**, можно указать `ref`
  (ветку/тег/коммит апстрима) и `tag` (имя релиза; пусто — только артефакты);
- тегом: `git tag v1.8.5 && git push origin v1.8.5` — соберёт и опубликует
  релиз с этим тегом.

Готовый релиз: [v1.8.5](https://github.com/fostris/TYraZpomduk8u3sJXPz9eDWg0OyCwft/releases/tag/v1.8.5)
— собран из `AvaLilac/for-desktop@796984a`.

Что делает job:

1. клонирует форк по указанному `ref` и подтягивает сабмодуль `assets` (иконки);
2. убирает Linux-only workspace `node-pipewire` — на Windows он не нужен (в
   Vite он `external`), а его сабмодуль объявлен по SSH;
3. ставит Node 26 + pnpm 11.17 и зависимости (`--no-frozen-lockfile`: лок-файл
   апстрима не совпадает с его `package.json`);
4. собирает `pnpm package` (Electron Forge), пишет в сборку
   `client-version.txt` с тегом релиза и пакует
   `AviaClient-win32-x64.zip` (7-Zip) + `aviaclient-config.zip` (`git archive`,
   только отслеживаемые файлы, без `.git`);
5. считает SHA-256 архива в `AviaClient-win32-x64.zip.sha256` и по тегу
   публикует GitHub Release с тремя файлами и ссылкой на исходники.

Мелочи, на которые не надо реагировать при следующей сборке:

- `register-scheme` не собирается: node-gyp на раннере не распознаёт Visual
  Studio 2026. Пакет — необязательная зависимость `discord-rpc`, pnpm это
  переживает, сборка и клиент работают.
- GitHub пишет, что Node 20 в `actions/*@v4` устарел: это внутренний раннер
  экшенов, к нашей сборке отношения не имеет.

Ограничения: сборка без подписи (Windows может показать SmartScreen), только
`win32-x64`; macOS/Linux-артефакты не собираются. Ветка `main` апстрима
меняется, поэтому для воспроизводимости указывайте в `ref` коммит — он
попадает в описание релиза. Исходники и наш репозиторий под AGPL-3.0 — при
раздаче билда ссылка на исходники обязательна, она уже есть в описании релиза.

## Плагины

Плагины берутся из набора [AviaPlugins](https://codeberg.org/0simp/AviaPlugins);
в `avia/plugins.json` у каждого локального плагина сохранён `id`, поэтому
включение/выключение и порядок не сбиваются. Код лежит рядом, чтобы видеть
правки и диффы.

**`ChunkyMembers` выключен намеренно.** Он делает
`memberlist.style.width = memberlist.clientWidth + chat.clientWidth`, из-за чего
чат схлопывается до нескольких пикселей, а карточка звонка выезжает на список
участников. Если он снова понадобится — включайте только вместе с правкой его
кода, иначе раскладка сломается.

## Чего здесь нет и почему

- **Билд клиента** (`aviaclient-desktop.exe`, `*.dll`, `locales/`,
  `resources/app.asar`) — 350 МБ; GitHub не принимает файлы больше 100 МБ.
  Скачивается из релизов [AvaLilac/for-desktop](https://github.com/AvaLilac/for-desktop/releases),
  лаунчер сам находит распакованный клиент.
- **Профиль** (`%APPDATA%\aviaclient-desktop`) — 87 МБ кеша и LevelDB, а главное,
  в нём лежит токен сессии. В репозиторий он не попадает никогда: экспортируются
  только перечисленные выше ключи `localStorage`.

## Связанные репозитории

- сервер и веб-патчи (саундборд, статусы, эмодзи) —
  [fostris/grABPz0QKY0tGNXekYeOvQGDq1E9gR3](https://github.com/fostris/grABPz0QKY0tGNXekYeOvQGDq1E9gR3);
- сам AviaClient — [AvaLilac/for-desktop](https://github.com/AvaLilac/for-desktop).
