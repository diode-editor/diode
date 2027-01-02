# Виджеты над редактором

Часть справочника по слою Workbench — модель слоя и каноны в [../Workbench.md](../Workbench.md).

Попапы и док-виджеты над активным редактором устроены формой «владелец виджета»
([../Workbench.md](../Workbench.md#три-формы-пары)): сервис фичи командует компонентом-виджетом.

## Попап у каретки

- `parts/editor/caretAnchoredOverlay.ts` — `CaretAnchoredOverlay`: попап у
  каретки редактора (аналог upstream `IContentWidget`) — overlay-сессия с
  опциями, общими для suggest/hover/parameter hints (фокус не забирает,
  `capturesKeyboard: false`, клик мимо закрывает), и размещение `"below"` /
  `"aboveElseBelow"` (`ContentWidgetPositionPreference`; у hover сторону выбирает
  `editor.hover.above`). Компоненты попапов
  содержат его полем, хост — `LayoutService.mainContainer`.

## Find

- `contrib/find/browser/findComponent.ts` — `Component`; **композиционный
  корень**, собранный из примитивов (`view` = `SizedBoxElement`(preferredWidth×3)
  → `BoxContainerElement` → `HFlexElement` со строкой запроса `InputElement`,
  счётчиком совпадений и кнопками ↑ ↓ ✕ `ButtonElement`; `view.id = "findWidget"`).
  Ручного рендера нет — рамку/фон/раскладку дают примитивы, цвета из темы через
  `getFindWidgetStyles` (`editorWidget.*` + счётчик `descriptionForeground` +
  «No results» `editorError.foreground`; кнопки из `getDialogButtonStyles`).
  Дерево строится ОДИН раз в конструкторе и мутируется на месте (`setCounter`/
  `setQuery` меняют только текст/цвет счётчика и его зазор) — строка запроса
  никогда не переподключается к дереву и не теряет фокус между нажатиями.
  Публичная поверхность для `FindService` — на самом компоненте
  (`getQuery`/`setQuery`/`setCounter`/`focus` + колбэки `onQueryChange`/`onNext`/
  `onPrev`/`onClose`), а не на `view`. Overlay-сессия — в ЛОКАЛЬНОМ слое группы
  редакторов (`pointerPolicy: "passthrough"` — док-виджет, клики мимо уходят в
  редактор); хост (`OverlayHostElement` группы) `FindComponent` берёт у полосы групп
  (`EditorPartComponent.groupOverlayHost`, зависимость DI) при первом Ctrl+F в группе. `show()` позиционирует
  виджет (правый край группы с 1-колоночным отступом, под tab strip, под тулбаром отладки — см. ниже) и фокусирует input.

### Угол группы: тулбар отладки и find

Правый верхний угол группы (под tab strip) делят док-виджеты — тулбар отладки и find. Механизм общий,
`browser/parts/editor/`:
- `groupCornerStack.ts` — `GroupCornerStack` (DI-синглтон): угол каждой группы — стопка в порядке `CORNER_ORDER`
  (тулбар, потом find). Виджет, который сдвигает нижних, берёт слот и сообщает высоту (`setHeight`, 0 — скрыт);
  верхняя строка любого — `topOf(groupId, order)`: 1 + высоты показанных слотов выше. `onDidChange(groupId)` — верх
  в группе мог сдвинуться, владельцы перепозиционируются. Find — низ стопки, под ним никого: слота не берёт, только
  читает `topOf` при показе и по `onDidChange` (тулбар пришёл или ушёл — find опускается или поднимается).
- `cornerDockElement.ts` — `CornerDockElement`: строка оверлей-слоя группы на всю её ширину, прижимает виджет к
  правому краю с отступом в колонку **на каждом layout** — слой ставит элементы в фиксированные точки, а ширина
  группы меняется сплитом, сашем и окном. Сама строка прозрачна: не красит и не берёт клик (`hitTestSelf` →
  `false`), клик мимо виджета уходит в редактор. Новую ширину сообщает после кадра (`onDidChangeWidth`, микрозадача):
  виджет, зависящий от неё, пересобирается вне layout.
- `contrib/debug/browser/debugToolbar.ts` — `DebugToolbar`: кнопки меню `DebugToolBar` (`глиф + подпись`, глиф
  цветом `debugIcon.*Foreground`, недоступные — `disabledForeground`, hover — `toolbar.hoverBackground`) в рамке
  find (`editorWidget.*`) внутри `CornerDockElement`. Подписи — пока ряд влезает в группу, иначе только глифы.
  Кнопки только для мыши (сессия без захвата клавиатуры и фокуса). Показан, пока сессия не `inactive`,
  `debug.toolBarLocation` — `floating`/`commandCenter` и не все сессии `suppressDebugToolbar`; живёт в активной
  группе: при смене группы сессия оверлея и слот переезжают. Find позиционируется по-прежнему один раз при показе
  (его ширина от ширины группы на ресайз не пересчитывается).

- `contrib/find/browser/findService.ts` — состояние поиска query → matches → current
  index: `open` (сеет запрос из однострочного выделения), `close` (курсор
  остаётся на текущем совпадении, подсветка снимается), `next`/`prev`
  (циклично), recompute по `onQueryChange` (стартовый индекс — первое
  совпадение от курсора); подсветка/reveal — `setSearchDecorations`/
  `revealRange` активного `TextEditorPane`. Смена активного редактора закрывает
  виджет (подписка на `onActiveEditorChanged` — find оперирует только
  активным редактором). На документе с диска проход идёт фоном порциями
  (`BackgroundFind`, счётчик «Searching…»/«N of M…», кап 19 999, Next/Prev за капом ищут по документу) —
  [Editor.md](../Editor.md#документ-на-диске).

## Suggest

- `contrib/suggest/browser/suggestComponent.ts` — компонент suggest-попапа; владеет
  `CompletionListElement` (`view.id = "suggestWidget"`; цвета — токены `editorSuggestWidget.*`
  каскадом) и overlay-сессией в глобальном body-слое
  (хост — `LayoutService.mainContainer`, сессия создаётся в конструкторе;
  `capturesKeyboard: false` — редактор сохраняет
  фокус, команды идут по `suggestWidgetVisible`; `close-on-outside`).
  `openAt(anchor)`/`setAnchor` — позиционирование у каретки
  (`TextEditorPane.getCaretAnchor`).
- `contrib/suggest/browser/completionService.ts` — логика автодополнения: `trigger()`
  (провайдеры из реестра `ILanguageFeaturesService.completionProvider` + word-based
  fallback `collectWordCompletions` из всех открытых редакторов), сессия
  попапа (живой `prefixRange`, re-filter по событию каретки, авто-suggest и
  триггер-символы по `onDidType` редактора — правка accept, undo и вставка
  набором не считаются, — с задержкой `autoSuggestDelayMs`; ответа провайдеров
  ждёт без срока, а запрос «в полёте» отменяет сам, когда каретка ушла из
  слова, — `cancelRequestIfCaretLeft`),
  accept (замена префикса/провайдерского range с догоном каретки;
  `item.command` исполняется напрямую через `CommandRegistry.execute` в
  микротаске), делегаторы select*/accept/hide для команд, `onFocusChanged`
  (зовёт `WorkbenchContextKeys.handleFocusChange` при смене фокуса —
  клавиатурный уход с редактора закрывает попап).
- **Каретку, сдвинутую не клавиатурой, попап не фильтрует, а закрывается** — как `SuggestModel._onCursorChange`
  эталона: источник `command` (расширение ставит `editor.selections` — Escape у vim двигает каретку влево) или `mouse`
  (`cursorChangeSource.ts`) закрывает попап и отменяет запрос; иначе Enter в Normal-режиме vim принял бы пункт.
  Команда `type` сама размечает свою правку как `keyboard` (`overrideCursorChangeSource`, у эталона
  `trigger('keyboard', Handler.Type)`), поэтому ввод через `default:type` расширения, переопределившего `type`,
  фильтрует попап как обычный набор. Отступление: неразмеченная смена (undo, find) по-прежнему фильтрует, эталон
  закрывает и на ней.
- **Отбор и порядок пунктов — как `CompletionModel` эталона** (#1372). Шов в tuidom: у
  `CompletionListElement` есть `matcher(word, candidateCount) → (item) → score | { score, highlights } | null`; по умолчанию —
  подстрока без учёта регистра (для других хостов движка), Diode ставит свой. Фабрика —
  `editor/contrib/suggest/browser/completionModel.ts` `createCompletionMatcher`: дословный `filters.ts`
  эталона (`src/vs/base/common/filters.ts`, переносится `npm run import:vscode-editor` вместе с тестом
  эталона), `fuzzyScoreGracefulAggressive` при ≤ 2000 кандидатах (иначе `fuzzyScore`),
  `firstMatchCanBeWeak: !matchOnWordStartOnly`; пункт с `filterText` матчится и считается только по нему. Пустое слово
  матчер не зовёт — проходят все. Сортировка в списке: `sortGroup` (сниппеты `top`/`bottom`) → счёт по
  убыванию → `sortText` в нижнем регистре, если он у обоих → label → kind → исходный порядок
  (`defaultComparator` эталона); `preselect` — среди пунктов со счётом первого. Слово выросло — матчер
  видит только прошлые совпадения (`Refilter.Incr`). Слово одно на список (`prefixRange`), а не своё у
  каждого пункта (`editStart` эталона). Debug Console (`replSuggest.ts`) ставит тот же матчер, но со
  словом пункта: список получает весь ввод до курсора, `replMatcher` берёт его хвост длиной `length`
  пункта.
- **Подсветка совпавших символов** (#1382) — `createMatches(score)` эталона: матчер Diode отдаёт
  `{ score, highlights }`, диапазоны `[start, end)` — индексы строки `label`. Пункт без `filterText` или с
  `filterText`, равным label без учёта регистра, — совпадения самого матча; иначе `anyScore` по label (ранг
  остаётся от `filterText`, пустой `anyScore` — пункт без подсветки). Рендер — tuidom `renderRow`: жирный и
  `editorSuggestWidget.highlightForeground`, на выбранном ряду `editorSuggestWidget.focusHighlightForeground`
  (→ `list.focusHighlightForeground` → `list.highlightForeground`); у усечённого лейбла — только видимая часть,
  у deprecated подсветки нет. Состояние `frozen` эталона (снятие жирного) не воспроизводим.
- **`editor.suggest.filterGraceful`/`matchOnWordStartOnly`** — дословно эталона, `language-overridable`;
  `CompletionService` читает их (`readSuggestFilterOptions` с языком редактора) и ставит матчер при каждом
  открытии попапа — смена настройки действует со следующего попапа. `filterGraceful: false` — всегда
  `fuzzyScore`; `matchOnWordStartOnly: false` — `firstMatchCanBeWeak: true`. Debug Console читает их же без
  language override (`IReplSuggestHost.filterOptions`).
- **Панель описания приезжает асинхронно** (`resolve`), уже после показа списка, а overlay-сессия
  запоминает геометрию на `openAt`: в дереве панель есть, в кадре — нет. Поэтому после смены
  содержимого сессия пере-анкорится (`SuggestComponent.refreshDetailsLayout`; `markDirty` на виджете
  не помогает), тот же путь — при сворачивании панели.

### Авто-открытие при наборе (quick suggest)

Приведено к эталону (`SuggestModel._doTriggerQuickSuggest`, `LineContext.shouldAutoTrigger`,
`_waitForInlineCompletionsAndTrigger`); код — `quickSuggestions.ts` + `CompletionService.doQuickSuggest`.

- **Слово, а не символ**: попап открывается, только если каретка в конце слова (или сразу за его первым
  символом) и слово не число; слово — по `wordPattern` языка, без него `DEFAULT_WORD_REGEXP` эталона (пробел, скобка, `.`, `-`, `42`
  попап не открывают; кириллица — открывает).
- **Где — `editor.quickSuggestions`**: дефолт эталона — код `offWhenInlineCompletions`, комментарии и
  строки `off`. Вид токена — по TextMate-скоупам символа перед кареткой (`comment`/`string`,
  `meta.embedded` — снова код). Для `[json]`/`[jsonc]` строки включены `configurationDefaults`
  расширения `diode-settings`, иначе ключи settings.json не подсказывались бы.
- **Ничего не подошло — попапа нет**; авто-попап закрывается, когда добор отфильтровал список в ноль
  (неполный — перезапрашивается). Явный Ctrl+Space показывает полный список. **Отступление:** попап по
  триггер-символу ведёт себя как явный — наш префикс после символа включает его (`d.`: `WORD_CHAR`
  берёт точку ради ключей settings.json), и без провайдерского `range` не подошло бы ничего.
- **Задержка** — `editor.quickSuggestionsDelay` (10 мс); по триггер-символу — следующим тиком.
- **Уступает призраку**: в `offWhenInlineCompletions` при inline-провайдере и
  `editor.inlineSuggest.enabled` сначала ждёт исхода запроса призрака — показан → попапа нет, пусто →
  открывается, нет ответа 750 мс → открывается, а запрос призрака бросается. Плюс
  `editor.inlineSuggest.suppressSuggestions`, `editor.suggestOnTriggerCharacters`.
- **`editor.wordBasedSuggestions`** — пять режимов эталона; дефолт `offWithInlineSuggestions` = как
  `matchingDocuments`, гасит слова только при inline-провайдере И включённом Copilot
  (`github.copilot.enable`) — с Supermaven без Copilot слова остаются, как в vscode.
- **Символы фиксации** (`CompletionItem.commitCharacters`, эталон `CommitCharacterController`): на
  `onWillType` редактора символ из `commitCharacters` выбранного пункта при открытом попапе принимает пункт,
  затем печатается обычным набором — два шага undo, а триггер-символ (`.` у TypeScript) открывает новый
  список. Выключает `editor.acceptSuggestionOnCommitCharacter`. Набор не ждёт resolve: правки, которых
  ещё нет в кэше, догоняют вставку отдельным шагом undo, когда resolve ответит (эталонные «async
  additional edits»), и бросаются, если документ менялся раньше их начала или перечитан.
- **Режим вставки** (`editor.suggest.insertMode`, эталон `getOverwriteInfo`): `range` пункта приходит из
  хоста как `{ insert, replace }` (`vscode`-шный `{ inserting, replacing }`), дефолт `insert` заменяет
  только до каретки — `con|sole` + `const` → `constsole`; `replace` затирает слово справа.
  `acceptAlternativeSelectedSuggestion` (Shift+Enter / Shift+Tab) берёт противоположный режим. Пункт без
  `range` всегда заменяет префикс: дефолтного replace-диапазона эталона (слово целиком) у нас нет.
- **Отступы** (эталон вставляет пункт сниппетом с `adjustWhitespace`): строки 2+ многострочного
  `insertText` получают ведущие пробелы текущей строки, нормализованные по `tabSize`/`insertSpaces`
  редактора (`adjustTextWhitespace` в `snippetSession.ts`); `keepWhitespace` — вставка как есть.
- **Пункт-сниппет** (`insertTextRules & InsertAsSnippet`, #1290) идёт через `SnippetController2.apply` по всем
  кареткам — сессия, как у `insertSnippet`. `additionalEdits` применяются первыми (`undoStopAfter: false`), сниппет
  за ними (`undoStopBefore: false`) — один шаг undo; диапазоны вставки переживают правки-спутники трекнутыми
  декорациями (импорт строкой выше их сдвигает). Переменные — тем же `readSnippetVariables`
  (`snippetVariables.ts`), что и у `insertSnippet`: буфер обмена читается при принятии, если шаблону он нужен
  (отступление: эталон читает его при построении списка). Принятие commit character-ом не ждёт ничего
  (`snippetVariablesNow`): `$CLIPBOARD` там пуст, комментарии — только из уже загруженной конфигурации языка. Обычный
  текст вставляется по-прежнему одной правкой. `editor.suggest.snippetsPreventQuickSuggestions` (дефолт `false`)
  глушит quick suggest, пока идёт сессия.
- Не сделано: режим `inline` (попап просто не открывает), провайдерский `suppressSuggestions`,
  retrigger при переходе к новому слову (`_onNewContext`).

### Сниппеты расширений (`contributes.snippets`)

`workbench/contrib/snippets/browser/` — порт `contrib/snippets` эталона (имя эталона; `contrib/snippet` — сессия,
это другое). `snippetsService.ts`: `registerExtensionSnippets` зовёт `startWorkbench` с набором расширений окна и
читателем ассетов (`readExtensionFile` из `main.ts`), как `viewsWelcome`; проверки записи — `toValidSnippet` эталона
(нет `path`; без `language` не `.code-snippets`; неизвестный язык; путь с `..`) — `warn` в лог расширений. Файл,
названный двумя записями (`javascript` + `javascriptreact`), — один файл двух языков. **Ничего не читается на
старте**: `getSnippets(language, path)` грузит при первом запросе только файлы, которые могут служить языку
(язык записи в цепочке `a.b` → `a` или записи без языка), и держит разобранное. `snippetsFile.ts` — формат
`snippetsFile.ts` эталона (JSONC через `jsonc-parser`, битое — лог и что разобралось; `prefix`/`body` строкой или
массивом, группы, `scope` через запятую, `include`/`exclude` по имени файла или пути с `/`, без регистра).
Без `prefix` сниппет хранится (его находит Insert Snippet), в подсказки не идёт. Порядок —
источник (displayName расширения), потом имя; `_disambiguateSnippets` эталона не перенесён: он сравнивает объекты
лейблов и никогда не срабатывает. Нет учёта недавних (`snippets.usageTimestamps`) и выключенных сниппетов —
их UI нет. Набор расширений окна фиксирован: установка, удаление, отключение — после Reload Window, как у
остальных вкладов.

`snippetCompletionProvider.ts` — `SnippetCompletionProvider` эталона в 0-based: якоря — каждый столбец до слова
под кареткой (слова целиком пропускаются, символ сразу за словом — якорь) и начало слова; слово — по `wordPattern`
языка. Сниппет подходит, если текст от якоря до конца слова — подпоследовательность префикса (`isPatternInWord`),
так `#reg` находит `#region`, а `markdownlint-dis` — `markdownlint-disable`; пробельный якорь — только для префикса
с пробела. После пробела и на пустой строке — все сниппеты в каретку. Автозакрытый символ справа съедается, если
префикс — эта пара. Пункт: `label` = префикс, `labelDescription` = имя, `detail` = описание или имя (его и видно
в ряду попапа), `kind: Snippet`, `sortText` `z-<prefix>` (`a-` у своих сниппетов), `InsertAsSnippet` (сессия — как у пункта-сниппета выше),
документация (`resolve`) — тело без табстопов. Язык — документа (эталон берёт встроенный язык под кареткой).

**Insert Snippet** (#1295) — `commands/insertSnippet.ts`, `InsertSnippetAction` эталона: одна ядровая команда
`editor.action.insertSnippet` для палитры («Snippets: Insert Snippet»), `keybindings.json` (`args`) и
`executeCommand` расширений. Разбор аргументов — `Args.fromUser`: `snippet` (шаблон) > `name` (сниппет этого имени
языка `langId`, иначе языка файла, с пустым `prefix` тоже, без фильтра `include`/`exclude`; незарегистрированный
`langId` или имя без совпадения — ничего) > пикер. Вставка — `SnippetController2.insert` в каждую каретку с теми же
переменными, что у `insertSnippet` (сессия сливается с текущей). Read-only редактор — ничего: `enablement:
"!editorReadonly"` (палитра читает его, как и `editorLangId`, у активного редактора — команды нет в списке) плюс проверка
в самой команде: ключ — фокусного редактора, а расширение зовёт её и с фокусом в другом месте.
`snippetPicker.ts` — `pickSnippet` эталона на `createQuickPick`: группа на источник, пункт — `prefix` (или имя),
справа имя, второй строкой описание или тело; поиск по всем трём (`matchOnDetail`); пусто — «No snippet available».
Отступление: кнопки «Hide from IntelliSense» нет (нет `snippets.ignoredSnippets`).

**Surround with Snippet и Fill File with Snippet** (#1298). `commands/surroundWithSnippet.ts` —
`editor.action.surroundWithSnippet` («Snippets: Surround with Snippet...», `enablement: "!editorReadonly &&
editorHasSelection"`): сниппеты языка файла, чьё тело берёт выделение (`Snippet.usesSelection` —
`$TM_SELECTED_TEXT`/`$SELECTION` по разбору тела), без file templates; выбранный — `insertAtSelections`, тот же путь,
что у Insert Snippet (каждое выделение — свой `TM_SELECTED_TEXT`). `commands/fileTemplateSnippets.ts` —
`workbench.action.populateFileFromSnippet` («Snippets: Fill File with Snippet»): `getSnippets(undefined, …,
{ fileTemplateSnippets: true })` — шаблоны всех языков, ряд на пару шаблон × язык, группа на язык (по id, шаблон без
языка — первой группой); выбор сперва ставит файлу язык шаблона (переменные комментариев — уже его), потом
`SnippetController2.apply` на весь текст. Отступления: нет подходящих — пикер всё равно открывается с «No snippet
available» (эталон молчит); шаблон без языка оставляет язык файла (эталон ставит plain text); Surround не берёт file
templates (эталон берёт, если тело использует выделение).

`snippetCodeActions.ts` — `SnippetCodeActions` эталона: при `editor.snippets.codeActions.enabled` (по умолчанию
`true`, смена — перерегистрация) два ядровых `CodeActionProvider` на `*`, kind `refactor.surround`. Непустой
диапазон запроса — до четырёх «Surround With: <имя>» и «More...» (команда Surround); пустой файл — до четырёх
«Start with: <имя>» (шаблоны его языка) и «Start with Snippet» (команда Fill File). Наш `CodeActionProvider`
применяет действие по id: провайдер держит последний ответ, действие применяется только к активному редактору того же
файла и той же `versionId` (эталон кладёт её в workspace edit), — `SnippetController2.apply` на диапазон запроса.
Отступление: заголовок «Surround With: <имя>» вместо голого имени под заголовком группы — групп в нашем меню нет.
Провайдер на `*` делает `editorHasCodeActionsProvider` истинным везде — так и в эталоне.

`CompletionService.setSnippetSuggestSupport` — `setSnippetSuggestSupport` эталона: провайдер сниппетов
спрашивается вместе с зарегистрированными, но **вне их групп** — его пункты не заменяют слова буфера (слова
приходят, когда нет пунктов других провайдеров) и не прячут их. Триггер-символом не спрашивается (символов не
объявляет, `providerFilter`). Настройки дословно эталона: `editor.snippetSuggestions` (`none` и
`editor.suggest.showSnippets: false` — `kindFilter`: из попапа уходят все пункты `kind: Snippet`, в том числе
от language server'а, провайдер сниппетов не спрашивается); `top`/`bottom` — `sortGroup` пункта списка
(tuidom ≥ 0.44), он сравнивается раньше ранга совпадения, как `snippetUpComparator` эталона ставит вид раньше
счёта.

### Tab completion (`editor.tabCompletion`)

Настройка дословно эталона (`on`/`off`/`onlySnippets`, по умолчанию `off`, language-overridable).

- `onlySnippets` — `snippets/browser/tabCompletion.ts`, порт `TabCompletionController` эталона. Ключ
  `hasSnippetCompletions` — **контрибьютор контекстных ключей** (тянется перед каждой клавишей), а не слушатель
  выделения: сниппеты, чей префикс оканчивает текст слева от каретки до пробела (`getNonWhitespacePrefix`, до 100
  символов: `x.for` тоже раскрывается, `x.` остаётся), или равен выделению в одной строке. Сниппеты — синхронно
  (`SnippetsService.getSnippetsSync`, как `getSnippetsSync` эталона: что уже прочитано, остальное начинает грузиться).
  Команда `insertSnippet` на Tab — вес `EditorContrib`, `when: editorTextFocus && !inSnippetMode` (в сессии Tab
  ходит по табстопам, `!tabMovesFocus` эталона не нужен — Tab из редактора фокус не уводит). Один сниппет —
  `CompletionService.acceptBest` с провайдером из одного пункта (вставка, переменные и мультикаретка — общим путём
  accept'а), несколько — `showSimpleSuggestions` с ними.
- `on` — `insertBestCompletion` в `suggestActions.ts` (вес `EditorContrib + 90`, enablement
  `textInputFocus && atEndOfWord && !suggestWidgetVisible && !inSnippetMode`). `atEndOfWord` (`WordContextKey`
  эталона) считает `CompletionService` только при `on` с учётом секции языка — поэтому `config.editor.tabCompletion
  == 'on'` эталона в условии не нужен (ключ `config.*` секцию языка не видит). Оба ключа считаются, только пока
  фокус в редакторе: контрибьюторы опрашиваются на каждую клавишу. `acceptBest()` — `triggerSuggestAndAcceptBest`:
  обычный запрос без показа попапа, принимается пункт, который выбрал бы попап; нет пунктов или лучший уже набран
  (`makesTextEdit`) — `false`, и команда зовёт `tab`, если каретка не сдвинулась. Перебора альтернатив повторным
  Tab (`insertNextSuggestion`) нет.
- Видимый призрак inline suggestion забирает Tab первым: `editor.action.inlineSuggest.commit` на Tab — вес 200
  (`WorkbenchContrib`), как в эталоне, выше `insertBestCompletion`.

### Пользовательские и workspace-сниппеты

#1297. `SnippetsService` (`_initUserSnippets`/`_initWorkspaceSnippets`/`_initFolderSnippets` эталона) держит ещё две
папки: профиля — `IUserDataProfile.snippetsHome` (`<профиль>/snippets/`, создаётся на старте, как у эталона) и
каждой папки воркспейса — **`<папка>/.diode/`** (отступление: у эталона `.vscode/`; у нас каталог проекта свой, как
у `settings.json`/`tasks.json`, `.vscode/` не читается). В папке профиля `<язык>.json` — сниппеты ровно этого языка
(`_filepathSelect`: без цепочки `a.b` → `a`, `scope` внутри не действует), `*.code-snippets` — языки из `scope`,
без него — все; в `.diode/` — только `*.code-snippets`. Источник (`Snippet.source`) — `User Snippet`,
`Global User Snippet`, `Workspace Snippet`, `snippetSource` — `User`/`Workspace`/`Extension`: в этом порядке
`getSnippets` отдаёт группы, подсказки сортируют `a-<prefix>` выше `z-<prefix>` расширений, пикер Insert Snippet
подписывает группы «User Snippets», «Workspace Snippets» и именем расширения.

Папка перечитывается целиком (новые объекты `SnippetFile` — файл читается заново при следующем запросе) на
любую операцию окна внутри неё (`IFileService.onDidRunOperation`: сохранение, создание, удаление, перенос — это
заменяет `onDidSave` эталона) и на изменения с диска (`ITreeFileWatcher`, только прямые дети). Папки ещё нет
(`.diode/` в свежем проекте) — вотчер ждёт её появления в родителе и переезжает в неё. Перечитывание, которое
обогнало более позднее, отбрасывается (номер запроса). `getSnippets` ждёт идущие перечитывания
(`_joinSnippets`). Смена папок воркспейса снимает сниппеты старых папок. Битый JSONC и нечитаемая папка — в лог
`Snippets`. Папка профиля берётся на старте окна: профиль меняется перезапуском окна.

**Configure Snippets** (`commands/configureSnippets.ts`, `workbench.action.openSnippets`, «Snippets: Configure
Snippets», в меню File рядом с настройками — у нас нет меню Preferences и шестерёнки): пикер эталона —
«Existing Snippets» (сначала `.code-snippets` с языками до четырёх и «...» или «(global)», затем `<язык>.json`),
«New Snippets»: «New Global Snippets file...», «New Snippets file for '<папка>'...» на каждую папку воркспейса (без
папки — нет), затем языки с именем, у которых ещё нет файла. Новый `.code-snippets` — ввод имени с проверками
эталона («Invalid file name», «'x' is not a valid file name», «'x' already exists»), `.code-snippets` дописывается;
файл пишется с закомментированным шаблоном эталона и открывается; `<язык>.json` создаётся так же, а существующий
не перезаписывается. Отступление: путь файла (`detail` эталона) в пикере не показан. Нет: JSON-схемы
для этих файлов (механизма схем JSON нет), `snippets.ignoredSnippets`, синхронизации.

### Choice сниппета: эксклюзивный провайдер

`CompletionService.showSimpleSuggestions(provider)` — аналог `showSimpleSuggestions` эталона: попап только с
пунктами этого провайдера, без слов буфера и **при выделении и нескольких каретках** (обычный запрос их
отсекает). Accept заменяет текст вокруг первичной каретки, а у остальных — тот же текст вокруг каждой
(`createEditsAndSnippetsFromSelections` эталона); где там другой текст — заменяется выделение этой каретки.
Каретки встают в конец каждой вставки.

Потребитель — choice сниппет-сессии (`SnippetChoiceCompletions` в `workbench/contrib/snippet/browser/snippetService.ts`,
порт `_handleChoice` и провайдера из `snippetController2.ts` эталона). Пока сессия на choice, в реестре
`completionProvider` стоит провайдер с селектором `language + scheme + pattern` документа и `exclusive: true` —
остальные провайдеры языка не спрашиваются, ни явным Ctrl+Space, ни набором; ушла с choice — провайдер снят.
Пункты: `kind: Value`, `label = insertText` = вариант, `sortText` `a`, `aa`, … (авторский порядок), `range` —
плейсхолдер, `command: jumpToNextSnippetPlaceholder`; пока текст плейсхолдера — один из вариантов, `filterText`
`<текст>_<вариант>`, чтобы фильтр по выделенному тексту не прятал остальные. Отвечает только на позиции первичной
каретки. Приход на новый choice открывает попап в микротаске после смены выделения; уход закрывает его (пока
провайдер эксклюзивен, открытый попап — его). Shift+Tab на choice — `jumpToPrevSnippetPlaceholder` с весом
`EditorContrib + 91`, выше Shift+Tab suggest эталона (`acceptAlternativeSelectedSuggestion`, у нас его нет).

## Подсказка параметров

Попап сигнатуры у каретки — contrib `parameterHints`: `ParameterHintsService`
(логика), `ParameterHintsComponent` (overlay-сессия), `ParameterHintsElement`
(рамка, счётчик перегрузок `1/2`, метка сигнатуры с подсветкой активного
параметра, описания под разделителем).

- **Провайдеры не склеиваются.** Реестр `ILanguageFeaturesService.signatureHelpProvider`
  обходится по очереди, берётся первый непустой ответ — так предписывает vscode API,
  и иначе было бы нечего делать с двумя разными `activeParameter`.
- **Триггер-символы объявляет сервер, а не ядро.** Они едут метаданными
  регистрации провайдера (`(`, `,`, `<` и ретриггер `)` у `typescript-language-server`),
  поэтому хардкода скобок в ядре нет, и дженерики работают бесплатно.
- **Жизнь при наборе.** Триггер — набор символа (`onDidType` редактора, как
  upstream), а не любая вставка: `(` с авто-закрытием пары и typeover `)`
  считаются набором, вставка блока — нет. Пока попап показан, правка и движение
  каретки перезапрашивают подсказку; ответ `null` закрывает попап (так его гасит
  закрывающая скобка). Задержка — `triggerDelayMs` (120 мс), устаревшее отбрасывает
  `LatestRequest`.
- **Выбранная перегрузка не сбрасывается**: в запрос уезжает эхо показанной
  подсказки (`activeSignatureHelp`), и сервер находит по нему прежнюю сигнатуру.
- **Перенос метки — со своими офсетами** (`signatureLayout.ts`): `wrapText` движка
  схлопывает пробелы, и подсветка после переноса уехала бы. Диапазон активного
  параметра — как в VS Code: пара офсетов как есть, строковая метка — по границе
  слова (голый `indexOf` подсветил бы `name` внутри `nameLength`).
- **Попап — над строкой каретки**, потому что suggest предпочитает низ, и у одной
  каретки они живут одновременно; нет места сверху — уходит вниз (тогда оба внизу).
- **Бинды.** Основной — аккорд Ctrl+K Ctrl+Space, канонический Ctrl+Shift+Space —
  вторым: на legacy он неотличим от Ctrl+Space (`triggerSuggest`). Ctrl+K Ctrl+P
  занят пикером открытых редакторов, Ctrl+K Ctrl+I на legacy недостижим. Стрелки
  и Escape перехватываются, только пока попап показан, и уступают suggest
  (`!suggestWidgetVisible` в `when`).
- **Класс-ловушка.** Конвертер стокового `vscode-languageclient` конструирует
  `new SignatureHelp()` (без аргументов), `SignatureInformation`,
  `ParameterInformation` и читает `SignatureHelpTriggerKind.*` на каждом запросе —
  без них в `vscodeTypes` конвертация падает целиком, а след уходит только в
  `client.outputChannel` (та же ловушка, что у `CompletionList`).

Чего нет: markdown в описаниях (плоский текст, общий `stripMarkdown` с hover),
скролла длинного описания (высота клампится), мышиного триггера и кликов по
стрелкам перегрузок.
