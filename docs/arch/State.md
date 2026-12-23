# State — машинное состояние UI/сессии

Часть архитектуры Diode — обзорная карта в [../ARCHITECTURE.md](../ARCHITECTURE.md).

Персистентное машинное состояние рабочего места (аналог `IStorageService` /
`Memento` из VS Code): открытые файлы + активная вкладка, ширина/видимость
сайдбара, видимость/высота нижней панели, видимость/ширина и активная вкладка
вторичной боковой панели.

## Назначение и non-goals

- **Это НЕ настройки.** `settings.json` (`IConfigurationService`,
  [Configuration.md](Configuration.md)) — человекочитаемый JSONC, который правят
  руками (комментарии, форматирование). **State** — машинный: его пишет само
  приложение, никто не редактирует руками. Поэтому это **отдельная система** от
  ConfigurationService, как `IStorageService` vs `IConfigurationService` в VS Code.
- Формат — **plain JSON** (`JSON.parse`/`JSON.stringify`), а не jsonc `modify`:
  комментарии сохранять не нужно.
- Хранилище — **JSON-файлы**, не SQLite: GOAL запрещает тяжёлые зависимости.
  Плата — cross-process last-writer-wins (см. «Ограничения»).

## Scopes и раскладка

Область видимости (`StateScope`):

- **`application`** — один на установку, вне профиля:
  `<userDataDir>/User/globalStorage/storage.json` (тот же файл, что у эталона).
  Здесь живёт то, что должно быть видно из любого профиля: реестр профилей
  (`userDataProfiles`) и их привязки к воркспейсам (`profileAssociations`) —
  [Configuration.md](Configuration.md#профили-user-data-profiles), — и
  идентификатор машины для `vscode.env.machineId` (`telemetry.machineId`, тот же
  ключ, что у эталона; `services/extensions/node/machineIdState.ts`) и дата
  первого запуска для `vscode.env.isNewAppInstall` (`telemetry.firstSessionDate`,
  пишется один раз при старте; `firstSessionDateState.ts` там же).
- **`global`** — per active profile: `<profileDir>/globalState.json`. Fallback,
  когда воркспейс не открыт (запуск без папки).
- **`workspace`** — per-project: `<profileDir>/workspaceStorage/<workspaceId>/state.json`.
  Ключ каталога — **идентичность воркспейса** `WorkspaceId`
  (`platform/workspace/common/workspaceId.ts`), её считает `computeWorkspaceId`:
  `sha256` абсолютного пути единственной папки — или пути ФАЙЛА, если окно
  открыто файлом `.code-workspace` (два файла над одним каталогом — два проекта
  со своими сторами, оба отличны от самой папки; [Configuration.md](Configuration.md#файл-воркспейса-code-workspace)).
  `IStateService.openWorkspace` принимает именно **id**, а не путь: когда «один
  проект» станет набором папок, поменяется одна функция, а не все адресующие
  места (см. [TODO/MultiRoot.md](../TODO/MultiRoot.md)).
  `enterWorkspace(id)` — окно продолжает жить под новой идентичностью (вход в воркспейс-файл из папки, пустого
  окна или безымянного): содержимое открытого стора целиком становится содержимым нового, что бы там ни лежало,
  и `onDidOpenWorkspace` молчит — перечитывать нечего (`switch` с `preserveData` эталона).
  `discardWorkspace()` — воркспейс удаляют: до следующего `openWorkspace` стор живёт только в памяти, на диск не пишет.
  Путь файла из id резолвит `resolveWorkspaceStatePath`
  (`platform/environment/node/userDataPaths.ts`, pure).

```
~/.diode/user-data/User/            # profileDir (именованный профиль → profiles/<id>/)
  settings.json                    # человекочитаемые настройки (отдельно)
  globalState.json                 # global-scope
  globalStorage/storage.json       # application-scope: реестр профилей и привязки (вне профиля — всегда User/)
  globalStorage/<extId>/           # приватное хранилище расширения (не наше состояние)
  workspaceStorage/<workspaceId>/state.json
  workspaceStorage/<workspaceId>/<extId>/ # приватное хранилище расширения по проекту
```

Каталог `<workspaceId>` общий: рядом с нашим `state.json` лежат приватные каталоги
расширений (`ExtensionContext.storageUri`) — ровно как в VS Code, где соседом
`state.vscdb` стоят те же `<extId>`. Общий кусок пути резолвит
`resolveWorkspaceStorageDir`, `resolveWorkspaceStatePath` — надстройка над ним.

По решению проекта состояние UI/сессии — `workspace` scope. Если проект не
открыт, `workspace`-дескрипторы обслуживает **стор пустого окна**
`workspaceStorage/empty-window/state.json` (`EMPTY_WINDOW_WORKSPACE_ID`, зеркало
`UNKNOWN_EMPTY_WINDOW_WORKSPACE` у vscode): раскладка пустого окна переживает
перезапуск, а с глобальными ключами не смешивается. Это id стора, а не
воркспейса — у пустого окна `IWorkspace.id` по-прежнему `null`. `openWorkspace`
сбрасывает стор пустого окна на диск и переключается на стор проекта; Close Workspace
тем же `openWorkspace` возвращает стор пустого окна.

Исключение — настройки, которые описывают вкус пользователя, а не проект: у них
`global`. Сегодня такая одна — `STATUS_BAR_HIDDEN_STATE` (какие сегменты
статус-бара скрыты); в VS Code она тоже application-scope.

## Дескрипторы (свойства состояния)

Каждое сохраняемое значение объявляется дескриптором `IStateDescriptor<T>`
(`platform/state/common/iStateService.ts`) — это «инструкция», какие у него свойства:

| Поле | Смысл |
| --- | --- |
| `key` | Ключ в сторе, namespaced в стиле VS Code (`"workbench.sideBar.width"`). |
| `scope` | `application` \| `global` \| `workspace`. |
| `default` | Значение при первом запуске / битом файле. |
| `version?` | Версия формы значения (вместе с `migrate`). |
| `migrate?` | `(raw, from) => T` — миграция старой формы к текущей. |

Типобезопасный доступ: `state.get(descriptor): T`, `state.store(descriptor, value)`.
Значения копируются на входе и выходе (`structuredClone`) — стор изолирован от
мутаций вызывающего.

**Правило co-location.** Дескриптор объявляется рядом с **сервисом**-владельцем,
а НЕ с элементом: элемент (напр. `WorkbenchLayoutElement`,
`workbench/browser/workbenchLayoutElement.ts`) — view без DI, состояние ему
пишет сервис сеттерами. Реестр дескрипторов — `workbench/common/stateKeys.ts`
(параллель `ContextKeys.ts`).

## Движок (`platform/state/node/stateService.ts`)

- **Слои:** движок key/value поверх plain-JSON файлов, зависит только от Common +
  fs. Живёт в `platform/state/` (сосед `platform/configuration/`);
  `StateServiceDIToken` объявлен рядом с типом в `platform/state/common/iStateService.ts`
  (потребители-сервисы — в Workbench), биндинг — модуль `src/vs/diode/modules/stateModule.ts`.
- **Один файл — один `StateFileStore`:** класс одного plain-JSON файла (чтение,
  версии ключей, собственный debounce и `flushSync`); `StateService` — роутер по
  scope над тремя такими сторами плюс переключение стора воркспейса.
  Application-стор читается раньше сервиса (`loadApplicationState` в
  `main.ts`: реестр профилей нужен до того, как известен каталог активного
  профиля) и затем усыновляется `loadState(paths, logger, application)` — тот
  же экземпляр, писатель у `storage.json` один. Сервисам, которым нужна ровно
  одна область, стор отдаётся узким `IStateStore` (`get`/`store`/`remove`).
- **Write-through + debounce + flushSync:** `store` обновляет in-memory стор
  синхронно, запись на диск — debounced (async). Durability гарантирует
  `flushSync()` на выходе процесса. Так `get` всегда видит последнее значение.
- **Unknown-key preservation:** весь распарсенный объект держится в памяти целиком;
  правятся только известные ключи, сериализуется объект целиком → ключи от
  других/будущих версий не затираются (old/new билды и частичный рефакторинг
  сосуществуют).
- **Tolerant-load:** отсутствующий файл → пустой стор; битый JSON / нечитаемый
  файл → пустой стор + лог. Bootstrap не падает.
- **Версионирование:** записанная версия ключа хранится в служебном `$versions`;
  при чтении устаревшей формы прогоняется `migrate`.

## Жизненный цикл (проводка)

```
main.ts: build container ─► lifecycle.onShutdownSync(flushSync) + страховка process.on("exit")
   │
   ├─ первый CLI-arg — папка? ─► WorkbenchComponent.setWorkspaceFolder(dir)
   │                              └─► WorkbenchStateService.openWorkspace(dir)  (load per-project стор)
   │                                  └─► onDidOpenWorkspace ─► restore view-состояния фич
   │                                      (поиск, SCM, черновик коммита, секции view)
   │                              (папки нет — пустое окно: workspace-дескрипторы обслуживает
   │                               стор пустого окна workspaceStorage/empty-window/)
   ├─ mount()  ─► LayoutService.restoreLayout()   (перед первым кадром; + sync истины в PanelService)
   ├─ run()
   ├─ await activate()
   ├─ есть явные файлы (или --diff) в CLI?
   │      ├─ да ─► открыть ТОЛЬКО их            (CLI перебивает сессию)
   │      └─ нет ─► папка открыта? ─► restoreOpenEditors()  (реплей путей + активная вкладка)
   │                └─ нет ─► ничего             (пустое окно сессии не имеет)
   └─ focusEditor()
```

- **Пустое окно** (`diode` без аргументов) сессию НЕ восстанавливает: снимок
  открытых вкладок принадлежит воркспейсу, а его нет. Решение и мотивы —
  [docs/TODO/Startup.md](../TODO/Startup.md).

- Проводку «состояние ↔ UI» изолируют два Workbench-сервиса (этап 11, headless):
  **`WorkbenchStateService`** (открытые файлы через `EditorService`) и
  **`LayoutService`** (layout: читает/пишет `WorkbenchLayoutElement` через
  публичные геттеры/сеттеры; сам элемент приходит от владельца view через шов
  `attachLayout`).
- **Write-through:** `WorkbenchLayoutElement.onDidChangeLayout` (плейн-колбэк, без
  DI — элемент про сервисы не знает) фаерит на drag сэша и на команды (toggle/resize);
  `LayoutService.attachLayout` подписывает его на `captureLayout()`. Открытые
  файлы — собственная подписка `WorkbenchStateService` на
  `EditorService.onActiveEditorChanged` + `onDidGroupsChange` →
  `captureOpenEditors()`; раскладка полосы групп (drag саша групп, resize,
  тумблер оси) приходит хуком `EditorPartComponent.onDidChangeGroupLayout`.
- **Полоса групп редакторов** (сплиты): снимок `workbench.editors.groups`
  (`{orientation, groups: [{files, activeIndex, editors?, activeEditor?}],
  weights, activeGroup}`, default `null`). `editors` — вкладки любого вида в
  порядке полосы, записями `{typeId, value}` фабрик вкладок
  (`IEditorPaneFactory.serialize`, `services/editor/browser/editorPaneFactory.ts`);
  вкладка без сериализации (untitled, `jdt:`, страница расширения) в снимок не
  попадает. `files` пишется дальше — для сборок, не знающих `editors`, и для
  прогрева грамматик (`getOpenEditorsToRestore`). Ось/доли/вместимость приходят срезом
  `IEditorGroupsLayoutView` (`attachEditorLayout`, реализует
  `EditorPartComponent` структурно). Плоский `workbench.editors.openEditors`
  продолжает писаться снимком активной группы — сессия совместима со сборками
  до сплитов в обе стороны (unknown-key preservation хранит групповой ключ при
  откате). Рестор: `null` → конверсия плоского ключа в одну группу; группа без
  `editors` читается по `files` (записи текстовой фабрики); запись, которую
  повторить уже нельзя (файл удалён, вида нет в этой сборке), молча выпадает —
  как у upstream `IEditorSerializer`; опустевшие группы схлопываются, лишние для
  текущего терминала группы сливаются в последнюю влезающую (`canFitGroups`).
- **Активная вкладка нижней панели** живёт не в layout-элементе, а в
  `PanelService`, поэтому у неё свой write-through: подписка `LayoutService` на
  `onDidChangeActiveView` → `PANEL_ACTIVE_VIEW_STATE`. На restore вкладка
  активируется программно (`setActiveView`, не `activateView`) — ленивые фичи не
  будятся, TERMINAL восстанавливается с placeholder'ом без спавна шелла.
- **Переносы видов** — `views.customizations` (ключ и форма эталона без
  бейджей): `{viewContainerLocations: {контейнер → место}, viewLocations: {вид →
  контейнер}}`, только отличия от дефолта; место — строка `"sidebar"` |
  `"panel"` | `"auxiliarybar"`. Сгенерированный контейнер в стор не
  описывается: его место зашито в id (`workbench.views.service.<место>.<uuid>`),
  на старте он создаётся заново по первому виду, который в нём стоит. Scope —
  `workspace` (у эталона PROFILE; решение человека — раскладка по-проектно).
  Пишет `ViewsService` на каждый перенос, читает до сборки контейнеров и на
  Open Folder; рестор и сброс на Open Folder стор не пишут.
- **Вторичная боковая панель** — ключи эталона: `workbench.auxiliaryBar.hidden`,
  `workbench.auxiliaryBar.size`, `workbench.auxiliarybar.activepanelid` (все
  `workspace`, как остальная раскладка; у эталона размер — PROFILE, это
  отступление ради «раскладка — по-проектно»). У `hidden` и `size` дефолт
  `null` — «в этом воркспейсе не сохраняли»: видимость тогда выводит
  `workbench.secondarySideBar.defaultVisibility`, ширина остаётся динамической
  (30, но не шире четверти окна). Часть без единого контейнера рестор не
  показывает, что бы ни лежало в сторе (как у эталона, не нашедшего
  `activepanelid`). Активная вкладка — свой write-through по
  `AuxiliaryBarService.onDidChangeActiveView`, как у нижней панели.
- **restoreLayout** во время restore глушит авто-capture (re-entrancy guard);
  синхронизация истины видимости в `PanelService`/`AuxiliaryBarService` — тоже
  внутри него: первый старт воркспейса не записывает выведенную из настройки
  видимость как сохранённую.
- **restoreOpenEditors** пропускает отсутствующие на диске файлы (как VS Code) и
  переотображает индекс активной вкладки на выживших.
- **Смена папки в рантайме** (`setWorkspaceFolder`): `openWorkspace(newDir)` сначала
  синхронно флашит текущий workspace-стор, затем синхронно грузит новый и
  файрит `IStateService.onDidOpenWorkspace` (аналог `IStorageService.onDidChangeTarget`
  VS Code). Фичи, чьё view-состояние живёт в workspace-сторе, подписаны на него сами
  и перечитывают состояние уже из стора проекта. Стор пустого окна, открытый на
  старте, события не даёт.
- **Dispose:** `dispose()` глушит писателя — снимает запланированную
  debounced-запись и больше её не взводит. Ничего НЕ пишет: durability остаётся
  за `flushSync`. Нужен владельцу недолговечного хранилища (временный каталог
  теста, профиль на один прогон): без него отложенная запись срабатывает уже
  после сноса каталога и своим `mkdir` пересоздаёт его. В проде не нужен —
  сервис живёт весь процесс, а перезагрузка окна поднимает новый.
- **Flush:** `flushSync` — участник синхронной фазы прощания
  (`LifecycleService.onShutdownSync`, подписывает `main.ts`): выход, перезагрузка
  окна и выход по инспектору сбрасывают состояние до `exit`/замены процесса.
  Страховка — `process.on("exit")` для путей мимо прощания (SIGINT в
  `NodeTerminalBackend`, `process.exit` в обход протокола).

## Три хранилища

Машинное состояние живёт в трёх местах, и сводить их в одно не нужно:

- **`StateService`** (этот документ) — состояние UI/сессии workbench'а и
  **memento расширений** (`ExtensionContext.globalState`/`workspaceState`, ключи
  `extensionState/<id>`, см. [Extensions.md](Extensions.md)): plain JSON,
  debounce + `flushSync`.
- **Секреты расширений** (`ExtensionContext.secrets`) — отдельный
  `<profileDir>/secrets.json`: права 0600, синхронная запись, значения не
  логируются. У vscode общий стор для секретов допустим только с шифрованием —
  его у нас нет, отсюда отдельный файл.
- **Приватные каталоги расширений** (`globalStorageUri`/`storageUri`/`logUri`)
  — файлы самих расширений; хост гарантирует только родителя.

## Известные ограничения

- **Cross-process last-writer-wins:** два инстанса Diode на одном воркспейсе
  затирают состояние друг друга (у каждого своя in-memory копия; сохранение
  unknown-ключей — внутрипроцессное). VS Code решает это SQLite-локом (запрещён
  GOAL).
- **SIGKILL / жёсткий креш** минует `"exit"` → несохранённое теряется; debounce
  ограничивает потерю.
- **Битый файл → сброс:** unparseable-содержимое (и его unknown-ключи) теряется
  при следующей записи.

## Тестирование

- `NULL_STATE_SERVICE` (`platform/state/common/nullStateService.ts`) + `stateModuleDefault`
  — no-op для тестов/demo, которым персистентность не нужна (`get` отдаёт дефолт).
- Юниты: `platform/state/node/stateService.test.ts` (round-trip, tolerant-load, unknown-key
  preservation, стор пустого окна и переключение на проект, версии),
  `workbench/browser/workbenchStateService.test.ts` (открытые редакторы),
  `workbench/services/layout/browser/layoutService.test.ts` (restore/capture layout, сайдбар/панель).
- Integration: `workbench/browser/workbench.statePersistence.test.ts` — реальный `StateService`
  через `createAppTestHarness({ stateService })`, round-trip restore на двух
  «запусках».
- Демо: `e2e/scenarios/sessionLayout.scenario.ts` (видимая раскладка, которая
  персистится; сам рестарт скриншотом не покрыть — он за юнит/integration тестами).
