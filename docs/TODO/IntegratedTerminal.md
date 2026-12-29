# Integrated Terminal — открытое

Статус: `[~]` — терминал интегрирован (панель TERMINAL, несколько терминалов, терминал вкладкой
редактора, терминалы расширений и задач, тема-реактивная палитра, SEA-упаковка node-pty); устройство —
[arch/workbench/Terminal.md](../arch/workbench/Terminal.md). Ниже — только открытое.

## Кросс-платформенность

Интеграция и упаковка проверены **только на linux-x64**; сборка на всех трёх ОС проходит, но живой шелл
на macOS/Windows не проверялся (e2e-сценарий там пропускается).

- [ ] **CI-матрица `ubuntu/macos/windows`**: сборка SEA + прогон headless-харнесса (PTY-харнесс на
  `AnsiScreen` переносится один-в-один на `macos-latest`/`windows-latest`); на macOS — распакованный
  `pty.node` под Gatekeeper; на Windows — resize-путь ConPTY (инъекции очищающих последовательностей,
  `onExit` может не срабатывать, иной kill — `e2e/helpers/runDiode.ts`), Backspace `\x7f` vs `\b` на cmd.
- [ ] Дефолтный шелл Windows: обнаружение PowerShell, как у upstream (сейчас `%COMSPEC%` → `cmd.exe`,
  `base/node/shell.ts`).
- [ ] **Неудавшийся спавн шелла прилетает наружу необработанной ошибкой.** На Windows клик по вкладке
  TERMINAL валит спавн PTY, и `File not found: ` уходит наружу через RPC инспектора, а не гасится в
  `TerminalService`: пользователь неподдерживаемой платформы увидит падение действия, а не «терминал
  недоступен». Нашлось в #197 (тест перевели на вкладку PROBLEMS, `e2e/outputPanel.test.ts`).

## Shell integration

Волна эпика #1215: #1216 окружение → #1218 инъекция bash/zsh → #1219 fish/pwsh → #1220 разбор OSC 633 →
#1221 API → #1222 `executeCommand` → #1223 `applyAtShellIntegration` → #1224 ручная приёмка.

- [x] Инъекция скриптов эталона в bash и zsh, упаковка в бинарь (#1218,
  [Terminal.md](../arch/workbench/Terminal.md#shell-integration-инъекция)).
- [x] Инъекция в fish и pwsh (#1219).
- [ ] Разбор OSC 633 и модель команд (#1220), API расширений (#1221–#1223).

## UX

- [ ] Скролбэк колесом в e2e: инспектор-протокол пока не инъецирует колесо (enabler `TUIDom.sendMouse`),
  сценарий `terminalScrollback` крутит вьюпорт клавиатурой. Bracketed-paste.
- [x] Выделение мышью и копирование: протяжка, `Ctrl+C` с выделением копирует, `Escape`, Select All, цвета
  `terminal.selectionBackground`/`inactiveSelectionBackground`/`selectionForeground` (#1087,
  [Terminal.md](../arch/workbench/Terminal.md#выделение-и-копирование)).
- [x] Двойной и тройной клик, Shift+клик, `terminal.integrated.wordSeparators`, `copyOnSelection` (#1088,
  [Terminal.md](../arch/workbench/Terminal.md#выделение-и-копирование)).
- [x] Ссылки на файлы: Ctrl+наведение подчёркивает, Ctrl+клик открывает (#816,
  [Terminal.md](../arch/workbench/Terminal.md#ссылки-на-файлы)); с клавиатуры — quick pick «Open Detected
  Link…» (`Ctrl+Shift+O`) и «Open Last Local File Link» (#817). Дальше — URL и word-ссылки.
- [ ] **Сплиты терминалов** (`split`/`splitActiveTab`/`unsplit`, группы), с ними — `hideCondition:
  singleGroup` по группам и префиксы `┌ ├ └` в списке.
- [ ] **Rename терминала** (`rename`, `renameActiveTab` — F2 в списке) и `tabs.title`/`description`/
  `separator` с `${process}`, `${cwdFolder}` (нужен трекинг cwd; имя уже следует за процессом, #1525).
- [ ] Иконки и цвета вкладок для терминалов человека (у терминалов расширений есть, #1518: `tabs.defaultIcon`, `tabs.defaultColor`, Change Icon/Color), статусы
  вкладок (`tabs.enableAnimation`).
- [x] Ширина списка вкладок — sash: протяжка, двойной клик по ширине вкладок, ширина в состоянии профиля
  (#1100, [Terminal.md](../arch/workbench/Terminal.md#ширина-списка-вкладок)).
- [ ] Узкий режим списка вкладок (только иконки, прилипание к 46 px, `terminalTabsNarrow`,
  `singleTerminalOrNarrow`), `tabs.showActions`.
- [ ] Мышь в списке вкладок: средний клик — kill, мультивыделение, drag-and-drop.
- [ ] Остальная цветовая механика xterm.js: `terminal.integrated.minimumContrastRatio` (дефолт 4.5),
  `drawBoldTextInBrightColors`, `terminalCursor.*`.
- [x] Проброс клавиш à la `terminal.integrated.commandsToSkipShell`: список команд, которые перехватывает
  редактор, плюс `sendKeybindingsToShell`, `allowChords`, `allowMnemonics` (#820).
- [ ] Не покрыто автоматизацией: живой Ctrl+`` ` `` на tier kitty/csi-u.
