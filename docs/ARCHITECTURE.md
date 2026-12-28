# Diode — Архитектура

Этот файл — **концептуальная карта**: обзор осей раскладки `src/vs/*`, короткие
описания каталогов со ссылками на детальные документы и правила зависимостей.
Детальный per-layer справочник живёт в [arch/](arch/) — по одному файлу на слой
(какой слой в каких каталогах `src/vs/*` — в таблице ниже).

## Раскладка: две оси, как у vscode

С переезда на vscode-раскладку код организован по **двум осям одновременно**
(аналог upstream-правил `code-layering`/`code-import-patterns`; у нас их
проверяет `npm run valid-layers-check` — `scripts/check-layers.mjs`):

1. **Вертикальные слои** (импортировать можно только свой и нижние):

   ```
   base/common → base/node → platform → editor → workbench → diode
   ```

   «Браузер» целиком — набор внешних npm-пакетов **`@tuidom/*`**
   ([github.com/tuidom/tuidom](https://github.com/tuidom/tuidom)): DOM-ядро
   (дерево элементов, события), виджеты (`ui/*` — «HTML-элементы»),
   rendering, input, backend и Inspector (devtools). У vscode эту роль играет
   Chromium — поэтому tuidom не часть vscode-структуры и вынесен в отдельный
   репозиторий; для diode-кода он — «браузерное API» (сам пакет физически не
   может импортировать `src/vs`). Импорты в него размечены осью окружений по
   подпути (ниже).

2. **Окружения** внутри слоя: `common` → [common], `browser` → [common,
   browser], `node` → [common, node]. «browser» — буквально, как у upstream,
   хотя рендерим в терминал: `base/browser` — это TUIDom (наш аналог DOM).
   `vs/diode` (сборка приложения) склеивает оба мира, env-ось к нему не
   применяется.

   Подпути движка стоят на той же оси (`TUIDOM_ENVS` в
   `scripts/check-layers.mjs`; как у upstream, считаются только значения, не
   `import type`):

   | Подпуть | Окружение |
   |---|---|
   | `@tuidom/core/common/*`, `@tuidom/core/input/*` (геометрия, цвет, Unicode-ширины, разбор ввода) | `common` |
   | `@tuidom/core/{dom,rendering,backend}/*`, `@tuidom/elements/*`, `@tuidom/inspector/*` | `browser` |
   | `@tuidom/terminal-backend/*`, `@tuidom/headless-backend/*` | `node` |
   | `@tuidom/testing/*` | только тесты (и тестовый профиль в `vs/diode`) |
   | `@tuidom/core/common/disposable` | запрещён во всём `src/` — примитив жизненного цикла наш, `vs/base/common/lifecycle.ts` |

   `base/common` значений из движка не берёт вовсе (исключение — `fileIcons.ts`,
   см. `EXCEPTIONS`).

   Модули ОС — тоже на этой оси: `common`/`browser` не импортируют `node:*` и
   голые имена встроенных модулей (кроме `node:path` — чистые строковые
   функции), а также node-only npm-пакеты (`chokidar`, `node-pty`, `yauzl`);
   здесь считается и `import type`. Сложившийся долг — храповик
   `NODE_IMPORT_DEBT` (запись на файл и модуль, с тем, кто её снимает): новый
   импорт вне списка и запись, которой больше нет в коде, — оба нарушение.
   Доступ к диску из UI-слоёв идёт через файловый сервис (ниже, «Файловый сервис»). Гейт —
   в `scripts/check-layers.mjs`, а не ESLint-правилом: там уже есть окружение по пути и
   исключения с причинами; `NODE_IMPORT_DEBT` — пофайловый, с тем, кто запись снимает.

Имена файлов — camelCase по vscode-конвенции (`tuiElement.ts`,
`menuRegistry.ts`); тесты — колокацией рядом с кодом (наше отличие от
upstream, где они в `test/`-деревьях; оси на тесты не проверяются).

Профит раскладки — **парность путей с vscode**: наш
`src/vs/platform/configuration/common/configurationService.ts` диффается с
таким же путём upstream, будущие фичи (scm, outline, notifications…) имеют
готовые места, а знающие vscode ориентируются без обучения.

### Пути повторяем, механизм — нет

Узаконенные отличия механики от upstream (ревизия — по мере надобности):

- Явные массивы регистраций (`WORKBENCH_CONTRIBUTIONS`, `MENU_CONTRIBUTIONS`,
  `QUICK_ACCESS_PROVIDERS`, `CONFIGURATION_CONTRIBUTIONS`,
  `COLOR_CONTRIBUTIONS`) вместо `Registry.as(...)` + import-side-effect
  `*.contribution.ts`.
- DI на токенах со `static dependencies` вместо `createDecorator`-декораторов
  (erasable syntax / SEA).
- Тесты колокацией рядом с кодом, а не в `test/`-деревьях (оси на тесты не
  проверяются).
- Dev-тулинг (`Inspector`, `TestUtils`, `StoryRunner`, `demos`) — в `src/` вне
  `vs/`.
- Пара Service ↔ Component — три узаконенные формы (Part над сервисом, сервис —
  владелец виджета, сервис — владелец layout-контрола), правила «сервис не знает
  view» нет, как и в upstream — см. [arch/Workbench.md](arch/Workbench.md#модель-service--component).
  Известные отклонения (сервис конструирует панели редактора и диалоги, `?:`-хуки
  `EditorService`, `attachHost` от корня) перечислены там же с адресами задач.
- Состав фичи — путь upstream (всё, что фича регистрирует, лежит в
  `contrib/<f>/`, центр знает фичу одной строкой в агрегаторе
  `workbench.common.main.ts`), механизм наш: явный экспорт фичи вместо
  `<f>.contribution.ts` с побочным эффектом импорта. Канон —
  [arch/Workbench.md](arch/Workbench.md#состав-фичи), таблица оставшегося долга
  с адресами задач — [TODO/VscodeStructureFollowUps.md](TODO/VscodeStructureFollowUps.md#где-канон-состав-фичи-ещё-не-выполнен).
  Необязательные хвосты H6 (узлы конфигурации фич в `contrib/<f>/common/`,
  revision-команды из `diff/compareActions.ts` в scm, DI-дескриптор фичи вместо
  блоков `workbenchModule.ts`) записаны там же. Разнос
  `workbenchModule.ts` на модули фич отдельно от этого дескриптора не делаем
  (исследование C5): без него число правок на фичу не уменьшается — те же
  строки переезжают из одного центрального места в другое.
- Жизненный цикл (`LifecycleService`, C6) — узкий срез upstream: четыре фазы
  `LifecyclePhase` с `when()`/`onDidChangePhase` и прощание
  `onWillShutdown`+`join`/`onShutdownSync`. Не переносим: `WorkbenchPhase` ×4 с
  lazy/onEditor-инстанцированием (фаза contribution'а — это фаза жизненного
  цикла, `ready`/`eventually`), veto-события поверх confirm-save,
  `ShutdownReason.CLOSE/LOAD` и `StartupKind`. `eventually` — сразу после
  первого кадра, а не таймер 2.5 с: это бенч-критично. Общего bootstrap'а
  prod/test нет, как и в upstream: `startWorkbench` гоняют юниты на тестовом
  контейнере, харнесс его не повторяет.

## Карта каталогов (и соответствие прежним слоям)

| Каталог | Прежний слой | Что там | Детали |
|---|---|---|---|
| `@tuidom/*` (npm: core, elements, terminal-backend, headless-backend, inspector, testing) | TUIDom (+Widgets) + Rendering + Input + Backend + Inspector | «браузер»: DOM-ядро (`dom/`: дерево элементов, события, фокус, стили), **виджеты `ui/<widget>/`** (кнопка = «HTMLElement»; vscode-имена: scrollbar, list, tree, inputbox, menu, contextview, selectbox, editorpart (полоса групп редакторов: веса + саши)…; критерий: виджет живёт там ⇔ его публичный API не упоминает понятий Diode, иначе — компонент в `vs/workbench/browser/parts/*`), `rendering/`, `input/`, `backend/`, `inspector/` (devtools), `common/` (геометрия, `DisplayLine`/Unicode, packed-цвета, `iTerminalSurface`), `testing/` (тест-харнесс). **Вынесен в [github.com/tuidom/tuidom](https://github.com/tuidom/tuidom)**, ставится из npm | [доки tuidom](https://github.com/tuidom/tuidom/tree/main/docs): LAYOUT.md, STYLES.md, arch/ |
| `vs/base/common/` | Common | примитивы diode: `Uri` (адаптер `vscode-uri`), fuzzy, `fileIcons`, ассеты (`assets/`), жизненный цикл `lifecycle` (`IDisposable`/`Disposable`/`DisposableStore`), события `event` (`Emitter`/`Event`), вехи старта `performance` (`mark` поверх `performance.mark`, no-op без трассы), контракт ленивых кусков бандла `lazyModule` (`importLazyModule`, [распил](arch/Common.md#ленивые-куски-бандла)) и ленивый `semver`; плюс узкие **шимы** upstream-утилит под перенесённый код эталона (`arrays`, `arraysFind`, `assert`, `errors`, `map`, `strings`, `equals`, `platform`; дословно перенесены `charCode`, `stopwatch`) | [arch/Common.md](arch/Common.md) |
| `vs/base/node/` | Common (node-часть) | SEA/`isSea`, fs-доступ к ассетам, загрузчик ленивых кусков бандла (`lazyModule`, [распил](arch/Common.md#ленивые-куски-бандла)), перезапуск процесса (`restartProcess`) и аргументы форка самого себя (`selfSpawnArgs`) | [arch/Common.md](arch/Common.md) |
| `vs/platform/` | размазан (Common/Configuration/Theme/Editor/Workbench) | сервисы ниже editor: `instantiation` (наш DI), `log`, `configuration` (+`ConfigurationRegistry`), `state`, `markers`, `undoRedo`, `commands`, `contextkey`, `keybinding`, `actions` (`MenuRegistry`/`MenuId`), `progress` (`ProgressService` — модель прогресса и общий такт спиннеров), `clock` (`IClock` — часы для таймеров на часы, а не на кадры: сервис, а не модульное состояние; `AdjustableClock` двигает только инспектор, `Diode.advanceClock` в e2e), `layout`/`terminal` (DI-токены к типам `@tuidom/core`: `TuiApplicationDIToken`, `TerminalBackendDIToken`; `terminal/common/terminalStrings` — сообщения редактора в терминал, перенос эталона; `terminal/common/xterm/shellIntegrationAddon` + `terminal/common/capabilities/` — разбор shell integration и модель команд, перенос эталона), `contextview` (`ContextMenuService` — делегаты контекстных меню поверх tuidom-механики), `theme` (определения цветов + мост `defaultStyles`), `hover` (рамка ховера `HoverElement` со ссылками в тексте и markdown в плоский текст `stripMarkdown`/`splitMarkdownSections` — общие для ховера редактора, подсказок параметров и тултипов статус-бара; перенос текста со ссылками `linkedLines` — ещё и для тостов и welcome-видов), `clipboard`, `files`, `label` (`ILabelService` — имя ресурса по `resourceLabelFormatters` расширений), `memory` (`IMemoryProbe` — сколько памяти процесс ещё может взять; спрашивает потоковая загрузка большого файла в память, node — `process.availableMemory()`), `environment` (`IEnvironmentService` — пути user data активного профиля и флаги CLI одним объектом; node-адаптер над резолвером путей), `userDataProfile` (`IUserDataProfilesService` — реестр профилей и их привязки к воркспейсам поверх application-состояния; активный профиль процесса резолвится в `main.ts`, см. [arch/Configuration.md](arch/Configuration.md#профили-user-data-profiles)), `extensions`, `extensionManagement`, `workspace` (`IWorkspaceContextService` — единственный источник правды о папках воркспейса и его идентичности `WorkspaceId`) | [arch/Theme.md](arch/Theme.md), [arch/Configuration.md](arch/Configuration.md), [arch/State.md](arch/State.md), [TODO/MultiRoot.md](TODO/MultiRoot.md) |
| `vs/editor/` | Editor | `common/{core,model,viewModel,languages,tokens}` — текстовая модель, view-state, токенизация; `common/languageSelector`+`languageFeatureRegistry` и `common/services/languageFeatures` — реестры языковых провайдеров по селектору документа (аналог upstream `ILanguageFeaturesService`, устройство и рецепт новой фичи — [arch/Extensions.md](arch/Extensions.md)); `common/diff` — **дословно перенесённый** из upstream алгоритм построчного диффа (см. ниже); `browser/` — `editorElement` (виджет-мост; view zones + внешние декорации рисуют и дифф v2); `common/diff/diffV2Layout` — раскладка живого диффа (зоны/фолды/декорации сторон); `contrib/{find,folding}` — модельные части фич | [arch/Editor.md](arch/Editor.md), [arch/workbench/EditorPart.md](arch/workbench/EditorPart.md#дифф-вкладка) |
| `vs/workbench/` | Workbench (+куски Editor/Extensions/Theme) | `browser/` (Component, `workbenchComponent`, `parts/*`: editor/statusbar/panel/auxiliarybar/sidebar/views/dialogs/quickinput, `actions/`; `workbenchLayoutElement` — сетка частей), `services/*` (themes, configurationResolver, textMate, textfile, language, search, extensions, editor, history, layout, lifecycle, keybinding, dialogs, statusbar, output, terminalEnvironment, focus, decorations — файловые декорации провайдеров по запросу, аналог `IDecorationsService`, label — `LabelService` эталона), `contrib/<фича>/` (bulkEdit, codeAction, comment, debug (модель отладки эталона и `debugProtocol.d.ts` дословно; сессия DAP, `DebugService`, менеджер адаптеров, `launch.json` (менеджер конфигураций, compounds), задачи отладки (`preLaunchTask`/`postDebugTask`) и команды сессии и запуска — без видов, [заметки](TODO/Debugger.md)), diff, extensions, files, find, folding, format, gotoDefinition, hover, inlineCompletions, linesOperations, markers, multicursor, output, parameterHints, preferences, quickaccess, references, rename, scm, search, smartSelect, suggest, tasks, terminal, testing (тесты расширений: `TestService`, профили, команды refresh, Test Explorer — `testingExplorerView.ts`, фильтр `common/testExplorerFilter.ts`), `terminalContrib/links` (ссылки на файлы в терминале, путь эталона), themes, userDataProfile; что фича держит в своей папке — [канон «Состав фичи»](arch/Workbench.md#состав-фичи)), `api/` (extension host: extHost-неймспейсы, адаптеры, RPC), `common/` (contributions-реестр, configuration-узлы, `editor/` — модели буферов без view: `BaseTextEditorModel` и синтетика `SyntheticTextModel`) | [arch/Workbench.md](arch/Workbench.md), [arch/Extensions.md](arch/Extensions.md) |
| `vs/diode/` | App | точка входа `main.ts` (bootstrap: CLI → user data → configuration → assets → extensions → DI), стартовая последовательность окна с фазами жизненного цикла (`workbenchStartup.ts`), DI-модули и профили (`modules/`), методы инспектора уровня редактора `Diode.*` (`diodeInspectorMethods.ts`, только по `--inspect-tui`), входы служебных ролей процесса — ленивых кусков (`roles/`, см. «Роли процессов») | [DI.md](DI.md) |
| `src/vscode-dts/` | Extensions/Api | `vscode.d.ts` (pinned, поверхность API) | [arch/Extensions.md](arch/Extensions.md) |
| `extensions/` | src/Extensions/builtin | builtin-расширения (языковые паки verbatim + git, diode-settings) — как у upstream | [arch/Extensions.md](arch/Extensions.md) |
| `src/{TestUtils,StoryRunner,demos}/` | как были | dev-тулинг вне `vs/` (аналогов в upstream `src/vs` нет); в `src/demos` — app-демо, DOM/движковые демо — в `demos/` репозитория tuidom | [arch/DevTooling.md](arch/DevTooling.md) |
| `tools/` | — | инструменты разработчика/агента вне продукта: `drive/` — живой прогон редактора (`npm run drive`). В бандл не попадает; typecheck, lint и `npm test` — на общих основаниях, в храповик покрытия не входит. Импортирует `e2e/helpers` (изоляция запуска, локаторы) — не наоборот | [arch/DevTooling.md](arch/DevTooling.md#toolsdrive) |

## Правила зависимостей

Формальную проверку обеих осей делает `npm run valid-layers-check`; признанные
отступления перечислены в `EXCEPTIONS` внутри `scripts/check-layers.mjs` (у нас
один процесс рисует и держит модель: «browser»-сторона зовёт node-сервисы
напрямую, без RPC-мостов vscode — субпроцессы есть, но в них уезжает работа, а
не UI, см. «Роли процессов»). Тесты (`*.test.ts`, `*testUtils.ts`) проверка пропускает: тест рядом с `api/browser` вправе импортировать `services/extensions/node`. Смысловые правила поверх осей:

- **Ядро workbench не знает фич** (как `code-layering` у upstream): нетестовые value-импорты из `workbench/{browser,common,services,api}/` в `workbench/contrib/` запрещены — фича регистрирует себя сама, знать её всю разрешено только агрегатору и сборке приложения (`vs/diode`). Правило проверяет `valid-layers-check`; оставшиеся нарушители — храповик `DIRECTION_EXCEPTIONS` в `scripts/check-layers.mjs` (новые не добавляются, ставшая ненужной запись — тоже нарушение; цель — пустой список, план — E4/F2/F3 в [TODO/VscodeStructureFollowUps.md](TODO/VscodeStructureFollowUps.md)).
- **`base/common` не импортирует ничего из проекта** (внешние leaf-зависимости — по политике из [GOAL.md](../GOAL.md); так здесь живёт `uri` на `vscode-uri`).
- **Адресация ресурсов** — любой ресурс, который пользователь открывает как буфер или дифф, адресуется `vs/base/common/uri.ts`; путь — производное (`uri.fsPath` при `scheme === "file"`). Подъём строки в `Uri` — в одной точке на слой, с `path.resolve` вплотную перед `Uri.file`. Детали → [arch/Common.md](arch/Common.md#uri).
- **Папки воркспейса** — единственный источник правды `IWorkspaceContextService` (`platform/workspace/common`): `IWorkspace { id, folders }`, `WorkbenchState` (`empty`/`folder`), `getWorkspaceFolder(uri)`, событие смены набора папок. Форма множественная, семантика пока **0-или-1 папка** — мульти-рута нет, и потребители сужаются видимым `folders.at(0)`. **Писатель ровно один** — `WorkbenchComponent.setWorkspaceFolder` (бутстрап `main.ts` и команда Open Folder); ему отдан отдельный DI-токен на класс, читатели получают интерфейс без писателя. Идентичность проекта — `WorkspaceId` (`computeWorkspaceId` = `sha256` абсолютного пути папки): ею, а не путём, адресуются per-workspace сторы (`workspaceStorage/<id>/state.json`, `storageUri` расширений). `ExplorerService` источником корня НЕ является — у него только корень собственного дерева. Цена и план мульти-рута → [TODO/MultiRoot.md](TODO/MultiRoot.md).
- **Файловый сервис** — `IFileService` (`platform/files/common/files.ts`, аналог одноимённого у vscode): асинхронный роутер по схеме ресурса поверх провайдеров (`IFileSystemProvider`). Отдаёт stat вместе с содержимым, держит гард грязной записи по etag (`mtime`+`size`), очередь записи на ресурс, отказы по возможностям провайдера (`FileSystemProviderCapabilities`) и события `onDidRunOperation` («это сделали мы») / `onDidFilesChange` («изменилось снаружи»); операция над схемой без провайдера сначала ждёт активацию `onFileSystem:<scheme>` (`activateProvider`, как `withProvider` эталона). Схему `file` обслуживает `DiskFileSystemProvider` (`platform/files/node`, атомарная запись через временного соседа), регистрирует его `diode/modules/filesModule.ts`; схемы расширений (`workspace.registerFileSystemProvider`; встроенный git — `git:` с версией файла из ревизии) — только чтение, их связывает с сервисом `api/browser/fileSystemProviderAdapter.ts`. Для тестов — `InMemoryFileSystemProvider`. Explorer целиком на сервисе: дерево (`resolve` + `ITreeFileWatcher`), файловые операции и исполнитель правок `WorkspaceEditService` (`contrib/bulkEdit/browser`; undo удаления — через `ITrashService`, `platform/files/common`). Модель (`TextFileModel`) пишет через сервис — `save`/`saveAs` атомарны (права файла сохраняются; симлинк, жёсткие ссылки и чужой владелец пишутся на месте), гард по etag срабатывает и в момент записи; `writeFile` принимает байты или поток (`FileWriteContent`, как `VSBufferReadableStream` эталона): диск пишет поток по кускам, провайдеры «байтами разом» (память, расширения через RPC) склеивают его (`joinFileWriteContent`). Читает модель диск напрямую: маленький файл — синхронно (миллисекунды), большой — позиционным чтением `IRandomAccessFile` (документ на диске и потоковая загрузка в память, [arch/Editor.md](arch/Editor.md#документ-на-диске)); асинхронная загрузка модели через сервис ради производительности не нужна (решение 4.5, [TODO/FileService.md](TODO/FileService.md)). Форма сервиса урезана до потребителей: из возможностей провайдера — 4 (`Readonly` отличает провайдер расширения от диска и отвечает `isWritableFileSystem`; `Trash` — корзина есть только у диска; `FileAtomicWrite`; `FileReadStream` — зарезервированный слот под стриминг, без реализации); `Uint8Array` вместо `VSBuffer` (один процесс, `Buffer` отдаётся без копии); **синхронных методов нет** (синхронный фасад отвергнут — он консервирует блокировку кадра; документу на диске кадр нужен сразу, поэтому у него свой узкий seam позиционного чтения `IRandomAccessFile` в `platform/files/common`, node-реализация в `platform/files/node`, см. [arch/Editor.md](arch/Editor.md#документ-на-диске)); `can*`-пар, clone, realpath, блокировок нет; ошибки — `FileOperationError` + `FileOperationResult` (`NOT_FOUND`, `IS_DIRECTORY`, `MODIFIED_SINCE`, `PERMISSION_DENIED`, `EXISTS`, `TOO_LARGE`), общий словарь с `workspace.fs` extension host'а. Undo удаления в корзину — шире эталона (у vscode не отменяется), отсюда `restore` у `ITrashService`. **Не переезжают** state, configuration/keybindings (node), extensionManagement, поиск, логгер: они в node-окружении законно, за интерфейсами в common, кадр не держат; у эталона конфигурация идёт через `IFileService` ради remote и web — у нас такой нужды нет.
- **Слежение за файлами** — два примитива в `platform/files/common`: `IFileWatcher` (один файл — открытые буферы, `settings.json`) и `ITreeFileWatcher` (дерево каталогов — `workspace.createFileSystemWatcher` расширений и встроенный git). Обход и бюджет inotify — забота ядра: excludes берутся из `files.watcherExclude`, а расширению через границу процесса уезжают только события, подошедшие его glob-шаблону (матчит host, см. `services/extensions/node/customers/fileSystemCustomer.ts`). **`ITreeFileWatcher` — граница процесса** (третья роль процесса рядом с extension host'ом и node-режимом, см. «Роли процессов» ниже): в процессе редактора живёт прокси `SubprocessTreeWatcher` (`platform/files/node`), обход и подписка — в форке самого себя (`treeWatcherMain.ts`, роль `DIODE_FILE_WATCHER=1`, ленивый кусок `roles/file-watcher`: в процессе редактора `SharedTreeWatcher` не грузится, общая с ним `passesThroughSymlink` — отдельным модулем). За границей — `SharedTreeWatcher` поверх `ChokidarTreeWatcher`: декоратор, подписывающий запрос на уже живой рекурсивный обход вместо нового (запросы git'а и LSP-клиентов на пересекающиеся поддеревья иначе множат обход и бюджет inotify на своё число). Подписать запрос с **вложенной** базой на обход-предок можно не всегда: excludes матчатся против пути относительно корня обхода, поэтому равенства списков мало — нужно, чтобы каждый шаблон был вида `**/<один сегмент>` (`**/.git/objects/**` от корня и от `.git` исключает разное) и чтобы ни один каталог по пути к базе не был исключён (`reanchorsCleanly` в `sharedTreeWatcher.ts`; правило не упрощать) и не был симлинком (см. ниже). **По симлинкам обход не ходит** — как parcel-watcher эталона: `ChokidarTreeWatcher` ставит chokidar `followSymlinks: false` (дефолт chokidar — `true`, и `bazel-out` тащил в слежение кэш Bazel вне воркспейса), ссылка видна только как вход. Корень запроса при этом разрешается (`realpath`), а пути событий переписываются обратно на исходный — как `normalizePath` эталона; за каталогом-ссылкой следит явный запрос на него, у расширений — настройка `files.watcherInclude` (`api/node/watcherIncludes.ts`). Коалесинг тоже за границей — через IPC едут пачки, а не отдельные события. `IFileWatcher` (пофайловый) остаётся в процессе редактора: это один inotify-watch на открытый буфер, обхода за ним нет.
- **Editor не зависит от темизации и расширений** — связь через интерфейсы `ITokenStyleResolver`/`ILanguageService` (`vs/editor/common/languages/`); их реализуют `workbench/services/themes` и `workbench/services/extensions`.
- **Extension host** (`vs/workbench/api/`) — единственное место, где расширения поднимаются к workbench-сервисам: адаптеры (`*Adapter` ≈ `mainThread*`) типизированы минимальными портами и связываются в DI.
- **Editor-фичи** могут жить в `editor/contrib` с собственными токенами и `static dependencies` на platform-сервисы (пилот — `editor/contrib/contextmenu`). В `workbench/contrib` остаётся то, что реально зависит от workbench-сервисов: find/suggest/hover/parameterHints сидят на `EditorService` (группы/вкладки; языковые провайдеры уже в реестре ядра `ILanguageFeaturesService`) — их переезд требует развязки, см. [TODO/VscodeStructureFollowUps.md](TODO/VscodeStructureFollowUps.md).
- **Inspector** (`@tuidom/inspector/*`) зависит только от tuidom; транспорт — рукописный WebSocket на `node:http`; write/capture-порт `InspectorDriver` — интерфейс, адаптер даёт `diode`-слой.

### Роли процессов: форк самого себя

Редактор однопоточный и рисует из главного event loop'а, поэтому всё, что
способно занять этот loop надолго, живёт в **своём процессе**. Процессов у нас
не несколько разных программ, а один бинарь в разных ролях: роль выбирается
env-флагом, который выставляет спавнящая сторона, а развилку по флагам держит
`vs/diode/main.ts` — до любых TUI/CLI инициализаций.

| Роль | Флаг | Entry | Где код | Что там |
|---|---|---|---|---|
| редактор | — | `runEditor()` | `main.cjs` | TUI, модель, сервисы |
| node | `DIODE_RUN_AS_NODE=1` | `runAsNode.ts` | `main.cjs` | нас запустили как `node` (language-серверы, резолверы расширений) |
| extension host | `DIODE_EXTENSION_HOST=1` | `vs/diode/roles/extensionHostRole.ts` → `extensionHostSubprocess.ts` | кусок `lazy/roles/extension-host.cjs` | код расширений |
| watcher | `DIODE_FILE_WATCHER=1` | `vs/diode/roles/fileWatcherRole.ts` → `platform/files/node/treeWatcherMain.ts` | кусок `lazy/roles/file-watcher.cjs` | обход дерева и подписка на файловые события |

Правила, общие для всех ролей (нарушение каждого — уже пойманный баг):

- **Код служебной роли — ленивый кусок бандла.** `main.cjs` один на все роли и
  исполняет свои статические импорты до развилки, поэтому код, нужный только
  роли, в него не входит: `main.ts` грузит кусок роли `loadLazyModule`, войдя в
  её ветку, а редактор реализацию vscode API не парсит. Общие с редактором модули
  кусок несёт своей копией — и со своим состоянием уровня модуля: что `main.ts`
  ставит процессу до развилки (загрузчик кусков), вход роли ставит заново в свою
  копию. Размер копии держит гейт `lazy-chunks-check` → [arch/Common.md](arch/Common.md#ленивые-куски-бандла).
  Node-режим в `main.cjs` остаётся. SEA-бинарь стартует из V8-снапшота ядра
  (один на бинарь): развилка ролей идёт в функции десериализации, и каждый
  процесс любой роли не парсит `main.cjs`, а восстанавливает кучу редактора
  (≈45 мс CPU и +40 МБ RSS поверх пустого SEA; без снапшота было ≈170 мс CPU).
  **Решение человека (2026-10-15): тонкий диспетчер ролей не делаем.** Диспетчер в
  снапшоте с редактором отдельным куском дал бы спавну run-as-node цену пустого SEA
  (на TS-сессию с тремя run-as-node −0.14 с CPU и −120 МБ), но редактор потерял бы
  снапшот (кэш кода — 69 наших против 45, ≈+25 мс к каждому старту) плюс два входа ядра
  и распил `main.ts`. Вернуться, если память LSP-сессий станет жалобой.
  Верхний уровень модулей под снапшот — [arch/Common.md](arch/Common.md#верхний-уровень-модулей-и-v8-снапшот).

- **Node-режим проверяется первым.** Флаг роли наследуется через `spawn`, а
  запущенный нашим бинарём language-сервер IPC-канала не имеет и в чужой ветке
  умер бы с `exit 2`.
- **Роль не протекает дальше.** Войдя в свою ветку, процесс снимает свой флаг и
  ставит `DIODE_RUN_AS_NODE=1`: любой его потомок работает как node.
- **Аргументы запуска — одни на всех.** Развилка dev (`node <execArgv> <главный
  скрипт>`) против SEA (сам `execPath`) живёт в `base/node/selfSpawnArgs.ts`;
  та же арифметика с пользовательскими аргументами на хвосте — `restartArgs`
  в `restartProcess.ts`.
- **Никаких сирот.** Ребёнок уходит по закрытию IPC-канала (смерть редактора —
  в том числе аварийная), а перезагрузка окна снимает его синхронно:
  `restartProcess` превращает текущий процесс в супервизор, блокирующийся в
  `spawnSync`, — канал остался бы открытым, и ребёнок пережил бы своё окно.
- **stdout ребёнку закрыт.** Терминал общий с редактором; диагностика едет
  своим протоколом (или stderr → лог-канал), а не печатью в кадр.
- **`error` на `ChildProcess` слушать обязательно.** У EventEmitter'а
  необработанное `error` — это не запись в лог, а исключение, то есть смерть
  **редактора** из-за отказа субпроцесса. Путей два, и `try/catch` не закрывает
  ни один: `send()` в закрытый канал возвращает `false` синхронно, а
  `ERR_IPC_CHANNEL_CLOSED` эмитит событием позже; неудачный спавн
  (`EMFILE`/`EAGAIN` под нагрузкой, `ENOENT` у битой установки) эмитит `error`,
  причём `exit` после него может не прийти вовсе — значит и состояние ребёнка
  нельзя вести по одному `exit`. То же и для его stdio-потоков.

Два последних правила, а также «stdout ребёнку закрыт», исполняет код, а не
комментарии: самофорк поднимается только через `spawnSelfAsRole`
(`base/node/selfSpawnArgs.ts` — флаг роли, IPC-канал, stdio без `inherit`
типом), а его жизненный цикл ведёт `GuardedChildProcess`
(`base/node/childProcessGuard.ts`: `error` через `on`, `error` без `exit` — тоже
конец, слушатели на stdio, stderr построчно в лог, `onDidEnd` ровно один раз,
`dispose` — синхронный SIGKILL). Так же устроен и разовый спавн rg. Новый
самофорк — только через них. Не под guard'ом намеренно: «запустил и забыл»
(`externalOpenerService`, процесс обязан пережить редактор), `execFile` с
таймаутом (`tmuxClientProbe`) и PTY (у node-pty нет `error`).

### Дословный перенос upstream: `editor/common/diff`

Алгоритм построчного диффа (`DefaultLinesDiffComputer`) и нужные ему примитивы
`editor/common/core` — **дословная копия** `microsoft/vscode` запинненного тега, а не наш
исходник. Ровно ради такого переиспользования и держится парность путей с vscode: upstream
там — чистые функции без DOM, DI и реактивщины, и ложатся они по тем же путям. Тем же
механизмом перенесена токенизация модели (`editor/common/model/textModelTokens.ts`: фон,
эвристика вьюпорта, хранилище состояний) и хранение текста — PieceTree
(`editor/common/model/pieceTreeTextBuffer/`, на нём стоит `TextDocument`) с поиском по буферу
(`model/textModelSearch.ts`), а также фильтр автодополнения `base/common/filters.ts` (`fuzzyScore`, на нём
стоит `editor/contrib/suggest/browser/completionModel.ts`) и авто-отступ на Enter и при наборе с электрическими скобками (`editor/common/languages/{autoIndent,enterAction,supports}.ts`,
`languages/supports/`); план дальнейших переносов (бинарные токены и др.) — в [TODO/VscodeModel.md](TODO/VscodeModel.md). Перенесённый код живёт в координатах
эталона (строки и колонки с 1), ядро — 0-based; ±1 — только в адаптере
([arch/Editor.md](arch/Editor.md#координаты-ядро-0-based-вендор-1-based)).

- **Управляется скриптом.** `scripts/import-vscode-editor.mjs` (`npm run import:vscode-editor`);
  режим `--check` заново выводит содержимое из upstream и сравнивает побайтно — сторож
  дрейфа. Правки руками запрещены, см. `AGENTS.md`.
- **Границу задают шимы.** Зависимости из `base/common` не переносятся: полные upstream-файлы
  тянут `cancellation → event → lifecycle → observableInternal` (~30 файлов). Вместо них —
  узкие рукописные модули по тем же путям; парность раскладки делает подмену прозрачной,
  ни один import в перенесённом коде не правится. Шимы — наш код: покрыты тестами и участвуют
  в храповике покрытия, в отличие от перенесённого. Шимы `editor/common/{languages,model}.ts`
  — узкие извлечения контракта токенизатора и буфера из тысяч строк upstream; бинарный формат
  токенов (`encodedTokenAttributes.ts`, `tokens/lineTokens.ts`, `tokens/contiguous*.ts`,
  `languages/nullTokenize.ts`) перенесён дословно (B2).
- **Upstream-тесты — по upstream-путям.** Тесты эталона переносятся тем же скриптом и лежат
  там же, где у эталона (`editor/test/common/model/pieceTreeTextBuffer/`), а не колокацией:
  так их относительные импорты остаются дословными. Mocha-глобалы `suite`/`test` скрипт
  импортирует из `src/TestUtils/mochaCompat.ts`; хелперы эталона, на которые смотрят импорты
  тестов (`base/test/common/utils.ts`, `editor/test/common/testTextModel.ts`), — шимы.
- **Встроенные расширения эталона — тем же скриптом.** Код `vscode.merge-conflict` лежит в
  `extensions/merge-conflict/src/` дословной копией (upstream-путь = наш), манифест и
  `package.nls.json` скрипт тоже выводит из upstream (`builtinManifest`: `main` → собранный
  `out/extension.cjs`, поля сборки эталона и ключ телеметрии убраны). Импорты без расширения
  получают `.ts`, npm-зависимость `@vscode/extension-telemetry` подменяется рукописным
  null-объектом (`IMPORT_SUBSTITUTES`). Рукописная точка входа — `extensions/merge-conflict/main.ts`.
- **Виджет не переносим.** `editor/browser/widget/diffEditor/` (24 файла) построен на двух
  monaco-`ICodeEditor`, DOM-оверлеях и `observable` — оттуда берём решения, а не строки.
- **Ловушка: два `IRange`.** В `editor/common/core/` сосуществуют наш `iRange.ts`
  (`{ start: IPosition; end: IPosition }`, используется во всём проекте) и upstream-овский из
  `range.ts` (`startLineNumber`/`startColumn`, 1-based). Потребителя у перенесённого пока нет;
  первый потребитель (`quickDiffDecorations.ts`) решён адаптером на границе, миграция ядра — долг в
  [TODO/Diff.md](TODO/Diff.md#долг).

### DI-контейнер: границы использования

Примитивы DI (`Token`, `Container`, `token()`) живут в
`vs/platform/instantiation/common/diContainer.ts` (путь vscode-овский, модель
наша — токены + `static dependencies`, без декораторов). **Токен объявляется
рядом со своим типом; слой токена = слой типа** — platform-сервисы держат
токены в platform (сейчас их там 29), editor-фичи — в editor, workbench-сервисы
— в workbench. Отдельного списка «слоёв с DI» нет: импорт токена проверяет та
же ось зависимостей, что и любой импорт (`valid-layers-check`, включая правило
«файл с `token<T>()` берёт `T` из своего слоя или ниже»). Нижняя граница:
пакеты `@tuidom/*` токенов не объявляет и `diContainer` не импортирует
(обеспечено физически — он собирается в своём репозитории). Сборника токенов
без владельца нет: токены к типам `@tuidom/*` живут в `vs/platform/{layout,terminal}/`;
биндинги собираются в модулях `vs/diode/modules/`.

Все DI-токены именуются по конвенции `*DIToken` (например
`EditorServiceDIToken`, `TuiApplicationDIToken`). Подробности — [DI.md](DI.md).
