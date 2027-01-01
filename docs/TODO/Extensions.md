# Extensions — VS Code-совместимые расширения

Цель: загружать расширения по формату VS Code (`package.json` с `contributes`) — встроенные и из
каталога пользователя, с разгрузкой через `IDisposable` и инкрементальным добавлением точек вклада.

Готовое — в справочниках: рантайм, extension host, активация, вклады — [docs/arch/Extensions.md](../arch/Extensions.md);
магазин (реестр, формат, клиент) — [docs/arch/Marketplace.md](../arch/Marketplace.md); UI магазина —
[docs/arch/workbench/ExtensionsView.md](../arch/workbench/ExtensionsView.md); готовность API —
[docs/public/API-COVERAGE.md](../public/API-COVERAGE.md). Ниже — только открытое.

---

## Детекторы редактора

- [ ] `ColorDetector` спрашивает провайдеров прямо в конструкторе, как `LinkDetector` до #958: редактор строится раньше,
  чем документ доходит до extension host, ответ пуст и второго запроса нет. Подозрение по коду, не воспроизведено:
  проверить на файле, открытом после регистрации провайдера цветов; лечится `schedule(0)` только для первого запроса.

## Вклады (`contributes`)

- [ ] `contributes.iconThemes` / `productIconThemes` — файловые иконки.
- [x] Language configuration: `indentationRules` на Enter, при наборе, в командах Reindent Lines / Reindent Selected
  Lines (#1513) и при вставке — `editor.autoIndentOnPaste` (#1537).
- [ ] Language configuration: bracket matching, folding markers.
  `onEnterRules` (#985) и `notIn` у auto-closing пар (#1502) работают.
- [x] `contributes.snippets` — загрузка файлов сниппетов и пункты в попапе подсказок (#1293),
  `editor.snippetSuggestions`, `editor.suggest.showSnippets`.
- [x] `editor.action.insertSnippet` с `langId` + `name` и пикер Insert Snippet (#1295); пользовательские и
  workspace-сниппеты, `Configure Snippets` (#1297).
- [x] Tab completion — `editor.tabCompletion` (`onlySnippets`, `on`) (#1296); `insertNextSuggestion`/
  `insertPrevSuggestion` (повторный Tab перебирает альтернативы) — нет.
- [ ] Surround With, Fill File with Snippet (эпик #1215); JSON-схема файлов сниппетов (схемы JSON есть с
  `json-language-features` #1412, но схемы ядра `vscode://schemas/…` — сниппетов, настроек, keybindings — серверу
  не отдаём, вариант (б) эпика #1377).
- [x] Встроенный `json-language-features` эталона (#1412): подсказки, hover и диагностика по JSON-схеме, формат,
  символы, свёртка, цвета, `JSON: Sort Document`, загрузка http-схем с кэшем → [StockExtensions.md](../arch/StockExtensions.md#json-встроенный-vscodejson-language-features).
- [x] `contributes.jsonValidation` расширений (#1413): схемы стоковых (Claude Code, prettier, markdownlint,
  basedpyright) на своих файлах; ключи настроек редактора — только в своих `settings.json`.
- [x] `contributes.resourceLabelFormatters` (#1410): имя вкладки и пункта Ctrl+Tab ресурса чужой схемы (GitLens —
  `a.ts (1a2b3c4)`), `services/label/common/labelService.ts`.
- [ ] Остальные потребители `resourceLabelFormatters`: заголовок окна (с `workspaceSuffix`), breadcrumbs, история quick
  open, подпись `resourceUri` в `showQuickPick`, hover вкладки — у эталона всё через `ILabelService.getUriLabel`, у нас
  отформатирован только basename вкладки.
- [ ] Запись настройки в секцию языка (`WorkspaceConfiguration.update(…, overrideInLanguage)`) — пока отказ.
- [ ] `menus.commandPalette` стоковых расширений: фильтр палитры есть, но включён только у встроенных
  (`extensionMenuContributor.ts`). Включить для всех — после ключей, которые читают их `when`
  (`explorerResourceIsFolder` у editorconfig — иначе `EditorConfig.generate` пропадёт из палитры,
  e2e `editorconfig-stock`); `redhat.java` уже совпадает с эталоном (`java:serverMode`).
- [ ] Конфликты точек вклада: сейчас резолвятся только по id расширения, не по перекрывающимся language ids.

### Не типизированы в `IExtensionManifest`

Секции ниже манифест принимает как `unknown` (индексная сигнатура `contributes`); тип и потребитель
появляются вместе с фичей. `iconThemes`, `snippets` — пунктами выше и ниже.

- [ ] `colors`
- [ ] `debuggers`, `breakpoints`, `problemMatchers`, `problemPatterns` — потребители уже есть (отладка, задачи), читают секции как `unknown`
- [ ] `jsonValidation` — читает клиент json-language-features (#1413); типа и проверки точки вклада с сообщениями эталона нет
- [ ] `terminal` (`profiles` читает `terminalExtensionPoints.ts`), `walkthroughs`
- [ ] `notebooks`, `notebookRenderer`
- [x] `authentication` — объявленные провайдеры и неявное `onAuthenticationRequest:<id>` (#1414)
- [ ] `customEditors`
- [ ] `typescriptServerPlugins`, `htmlLanguageParticipants`

## Активация и lifecycle

- [ ] Восстановление вкладок ресурсов провайдера ФС расширения (`memfs:`, `gitlens:`) после перезапуска: эталон
  восстанавливает `FileEditorInput` любой схемы и ждёт активацию `onFileSystem:`; у нас на старте провайдера
  нет, и такие вкладки пропадают (развилка 4 эпика #1377, решение — не делать в #1407).
- [ ] Кнопки на тосте неудовлетворённой зависимости, как у эталона (`mainThreadExtensionService`):
  «Install and Reload» (зависимость есть в магазине), «Reload Window» (установлена, но не загружена).
- [ ] `extensionPack`: члены пака ставятся вместе с ним (несовместимый член — пропуск с логом, как у
  эталона); страница расширения — вкладки Dependencies / Extension Pack.
- [ ] `IDisposable`-цепочка: при выгрузке убираются все вклады (TokenizationRegistry, CommandRegistry, …).
- [~] Горячий reload одного расширения (dispose → re-register) без перезапуска. Грубый ответ есть —
  перезагрузка окна (`workbench.action.reloadWindow`); горячему нужна dispose-цепочка выше.
- [ ] Остальные события активации (`onFileSystem`, `onWalkthrough`, `onTerminal*`, …; `onAuthenticationRequest` — #1414) — по мере
  появления поверхностей; активные — таблица в [API-COVERAGE](../public/API-COVERAGE.md#activation-events-activationevents).

## Extension host

- [~] API `vscode.*` дальше — по рейтингу пробелов [матрицы](../extensions/api-matrix.generated.md) и
  [API-COVERAGE](../public/API-COVERAGE.md).
- [~] Изоляция исключений: упавшее расширение не валит host (RPC + try/catch, `unhandledRejection`-гард);
  осталась диагностика.
- [ ] Маршрутизация ошибок RPC обратно в `editor.options =`, чтобы fire-and-forget не глотал.
- [x] `window.onDidChangeTextEditorOptions` — события нет; `editor.options.cursorStyle` (#888) и отступы
  меняются без него. Нужен продюсер на хосте: смена отступов, переопределение формы курсора, смена
  `editor.cursorStyle`. (#1231: `options` в `editor.propertiesChanged`.)
- [x] `registerFileDecorationProvider` по запросу, как эталон (#1276): проводник спрашивает провайдеров о
  показанных файлах, сервис `workbench/services/decorations` кэширует ответы до события провайдера.
- [x] Файловые декорации в деревьях расширений со строкой с `resourceUri` (MAVEN → Dependencies у `vscode-maven`,
  #1278): буква и цвет, `●` у строки-папки, настройки `explorer.decorations.*`.
- [x] Файловые декорации во вкладках (`workbench.editor.decorations.colors/badges`) и в Open Editors (#1494).
- [x] Tooltip файловой декорации в подсказке строк Explorer и деревьев расширений с `resourceUri` (#1542).
- [ ] Tooltip файловой декорации у вкладок и в Open Editors — когда у них появится всплывающая подсказка.
- [ ] Запрос декораций только по видимым в окне строкам дерева: нужен хук видимого диапазона в
  `TreeViewElement` (tuidom); сейчас спрашиваем обо всех раскрытых, расход держат пакет и кэш.
- [ ] Перерисовка строк проводника по событию декораций без перечитывания каталогов: сейчас `refresh()` дерева
  заново читает все раскрытые папки (так было и при push-пути); нужен метод `TreeViewElement` (tuidom),
  перестраивающий элементы строк из кэша детей, — тогда и `affectsResource` события пригодится.
- [ ] `LogOutputChannel.trace…error` теряют `...args`, `Error` пишется как `{}` (`JSON.stringify`); эталон
  форматирует аргументы и стек (`extHostOutput`).
- [ ] Перезапуск субпроцесса при крэше (сейчас при выходе extension host'а все RPC падают).
- [ ] Markdown-ссылки `[текст](url)` в `window.show*Message` — тост показывает их сырым текстом, эталон
  рендерит ссылкой (`parseLinkedText`, `src/vs/base/common/linkedText.ts` у нас уже есть). Видно на
  «Go to Project Configuration» в JS-файле без jsconfig (#864).

## UI-вклады: `viewsContainers` / `views`

Устройство — [arch/workbench/Views.md](../arch/workbench/Views.md#виды-расширений-contributesviewscontainers--views).
Виды `type: "webview"` — ⛔ by design, как весь webview ([API-COVERAGE](../public/API-COVERAGE.md#not-supported-by-design)).

- [x] Переключатель контейнеров на заголовке сайдбара — замена activity bar (`containerSwitcher.ts`).
- [x] `viewsContainers` (`activitybar`/`panel`/`secondarySidebar`) и `views` —
  `api/browser/viewsExtensionPoint.ts`: контейнеры, секции-заглушки, `when` вживую, `collapsed`,
  команда `workbench.view.extension.<id>`, `<view>.focus`, неявный `onView:<id>` и его активация.
- [x] `visibility: hidden` — вид скрыт до явного показа («⋯» → Views, `<view>.focus`), выбор хранится.
- [x] `viewsWelcome` для видов расширений — `api/browser/viewsWelcomeExtensionPoint.ts` +
  `extensionViewWelcomes.ts`: текст со ссылками, кнопки, `when`/`default`/`enablement` вживую,
  `command:` с JSON-аргументами, `https:` наружу; потребитель — стоковый terraform (#823).
- [ ] `viewsWelcome` для встроенных видов (`explorer`, `scm`, `workbench.explorer.emptyView`, …) —
  сейчас чужие записи у них не показываются; иконки `$(name)` в тексте welcome рисуются как есть.
- [x] Иконки контейнеров и видов (codicon `$(name)` в переключателе) и `TreeView.badge` (#1507).
- [ ] `contextualTitle`, `initialSize`,
  `group` (порядок чужого вида в контейнере).
- [ ] Контекстное меню пункта переключателя («Move To», «Reset Location» — у эталона на иконке
  activity bar); сейчас — в «⋯» заголовка.
- [x] TreeView-API поверх RPC (`registerTreeDataProvider`/`createTreeView`, pull по handles как
  `extHostTreeViews` эталона, рендер в `TreeViewElement`) — #822. `TreeItem.tooltip` — #1535,
  `resolveTreeItem` — #1541, путь у строки с `resourceUri` — #1542. Хвосты: drag and drop.
- [x] Меню пункта дерева расширения (`view/item/context`, inline-глифы, аргумент — объект провайдера,
  мультивыбор) — #824. Хвост: `$focusedTreeItem` (`TreeViewPaneHandleArg`) для команд `view/title`.

## Магазин

- [ ] **id без учёта регистра в `--install-extension` и в поиске меты.** Open VSX пишет `golang/Go`, а
  id в манифесте — `golang.go`; реестр хранит id манифеста (сверка при установке побайтная), поэтому
  `--install-extension golang.Go` отвечает «not found». В эталоне `ExtensionIdentifier` сравнивается
  без регистра — клиенту нужен канонический id из `index.json` перед запросом `meta/<id>.json`
  (Pages регистрозависим).
- [x] `categories` и `tags` из манифеста: сборщик реестра переносит их командой `sync-manifest`, клиент
  читает их из индекса и меты; по ним работают фильтры поиска `@category:`/`@tag:`.
- [ ] Автодополнение тегов поиска расширений по `@` (`Query.suggestions` эталона): у поля поиска
  `FilteredListControl` нет подсказок — нужна доработка в tuidom.
- [ ] Отзыв версии (`yanked`): иммутабельность запрещает удаление, а скомпрометированную версию надо
  уметь снять.
- [ ] Перезагрузка окна оставляет висеть процесс-супервизор (заблокирован в `spawnSync`, держит
  терминал и память). Плата за то, что новое окно не дерётся за терминал с шеллом; альтернатива —
  отдельный launcher на каждом старте, то есть лишние сотни миллисекунд к запуску всегда.
- [ ] Строка курсора на странице расширения подсвечена (тело — `ListViewElement`, он всегда рисует
  курсор); отключаемого курсора у виджета нет — если убирать, это задача в tuidom.
- [ ] Метка вкладки при коллизиях: две страницы с одинаковым `displayName` от разных publisher'ов
  дадут одинаковые метки (у файлов разводку делает таб-стрип по пути, здесь пути нет).
- [ ] Нужна ли секция `INSTALLED` или достаточно бейджа `Installed` на записи каталога.
- [ ] `--registry` на недоступный источник при старте: только ошибка во вьюлете или ещё и
  предупреждение на старте.
- [ ] Момент миграции на open-vsx как источник discovery — открыт (смена источника, не формата).
- [ ] Бейдж с числом доступных обновлений на контейнере `EXTENSIONS` (у эталона `NumberBadge` на activity
  bar, считает `outdated`). Механика есть — `ViewsService.setViewBadge` (#1507), осталось звать её. Вне этапа 2 ExtensionUpdates.
- [ ] Межпроцессная блокировка `extensions.json` профиля и `extensions/.obsolete`: гонка CLI и окна (и двух окон
  при автообновлении) может потерять запись или пометку. Сейчас — атомарный `rename` и перечитывание профиля
  перед каждой установкой (решение Ж4). Хвост этапа 0 ExtensionUpdates (эпик закрыт, спеки —
  `git show 188ea93e:docs/TODO/ExtensionUpdates.md`).

---

## Открытые вопросы

- Unbundled vs bundled extensions при SEA-сборке.
- Notebook — отдельный большой подпроект.
