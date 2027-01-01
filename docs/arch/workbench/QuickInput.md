# QuickInput и Quick Open

Часть справочника по слою Workbench — модель слоя и каноны в [../Workbench.md](../Workbench.md).

Квик-инпут и квик-опен поверх ОДНОГО общего виджета.

- `browser/parts/quickinput/quickInputComponent.ts` — `Component`; владеет
  единственным переиспользуемым `QuickPickElement` (`view.id = "quickInput"`;
  внутри — `InputElement` строки запроса) и его overlay-сессией
  (`closeOnEscape`, `pointerPolicy: "close-on-outside"`).
  Overlay-хост — late-init шов `attachHost(BodyElement)` (как у
  DialogService). API для сервисов-клиентов: `show()` (позиция: центр, ~10%
  от верха + open + focus), `hide()`, `isOpen()`, канал закрытия `onDidClose`
  (Escape / клик мимо / программное — один путь). Стили: пуш
  `unthemedQuickPickStyles` — пикер пока на исторической unthemed-палитре,
  маппинг на ключи темы — отдельная задача.
- `browser/parts/quickinput/quickInputService.ts` — VS Code-style QuickInput: `input(opts)`
  (InputBox: title/prompt/placeholder/value/`password`/`validateInput` —
  сообщение валидации несёт строгость, Enter блокирует только ошибка;
  валидация может быть асинхронной, устаревшие ответы отбрасываются),
  `quickPick(opts)` (фильтруемый список, `activeIndex`, `onDidChangeActive` —
  шов live-preview) и `quickPickMany(opts)` (чекбоксы, `Space` переключает,
  ответ — в порядке исходного списка; пустой набор ≠ отмена). Промисы
  резолвятся значением/выбранным айтемом или `undefined` при отмене; новый
  вызов отменяет предыдущий. На каждый показ полностью ре-инициализирует
  состояние и колбэки общего виджета.
  **Флейворное состояние общего виджета сбрасывает `resetFlavorState()`** —
  обязательный первый шаг ЛЮБОГО показа (и у Quick Open тоже): чекбоксы
  множественного выбора и маска поля пароля иначе протекают в следующего
  хозяина — палитра рисовала бы `[ ]` перед каждой командой, а Quick Open —
  звёздочки вместо запроса.
- **Потеря фокуса.** Клик мимо закрывает пикер, если у показа нет `ignoreFocusOut` (`view.ignoreFocusOut`,
  сбрасывается `resetFlavorState()`) и `workbench.quickOpen.closeOnFocusLost` не выключен. Иначе сессия оставляет
  пикер на экране (`ownsTarget` ручается за любую цель), и открытый пикер уже не значит «клавиатура у пикера»:
    - `QuickInputComponent.hasFocus()` решает, глушит ли пикер шорткаты воркбенча (сама сессия —
      `capturesKeyboard: false`), закрывает ли его Escape и истинны ли `inQuickOpen`, `inFilesPicker` и родня;
    - фокус при закрытии возвращается туда, откуда пользователь пришёл в пикер в последний раз
      (`previousFocusElement` эталона), поэтому `restoreFocus` движка (помнит фокус на открытии) не используется;
      строка меню, меню и диалоги поверх пикера не считаются, а пикер, который закрывает клик, помнит только
      фокус на открытии; элемента уже нет — `returnFocus`, то есть редактор;
    - `QuickOpenService.show` с префиксом другого провайдера заменяет открытый Quick Open, с тем же — фокусирует.

    Отличие от эталона: закрывает только клик, а не любой уход фокуса. У `createQuickPick`/`createInputBox`
    расширения `ignoreFocusOut` читается как `true`, но до первого присваивания не уходит в хост, и действует
    дефолт хоста `false`: так же ведёт себя эталон (`extHostQuickOpen.ts`).

- **Занят и выключен** (`busy`, `enabled` у `createQuickPick`/`createInputBox`).
    - `busy` — спиннер в конце строки ввода, левее её кнопок, вместо полосы прогресса эталона; появляется через 800 мс
      (`busyDelay` эталона), гаснет сразу. Таймер живёт в `QuickPickQueryRowElement`, закрытие пикера его гасит, и
      следующий показ отсчитывает задержку заново.
    - `enabled = false` — виджет глушит всё, кроме Escape и клика мимо, а фокус переходит со строки ввода на сам
      `QuickPickElement`. Так правка закрыта и для команд воркбенча (`input.cut`, `input.paste`, `input.undo`): они
      работают с полем в фокусе, а клавиши поля в приложении — это команды. Поэтому `inputWidgetFocus` у выключенного
      пикера `false`, и диспетчер пропускает к нему команды квик-инпута по одному `inQuickOpen`. Отличие от эталона: там
      поле `readonly`, и каретка в нём ходит.

- **Команды эталона** (`quickAccessActions.ts` → `contrib/quickaccess/browser/quickOpenActions.ts`):
  `closeQuickOpen`, `acceptSelectedQuickOpenItem`, `quickOpenSelectNext/Previous` и родственные зовут
  `QuickInputService.acceptOpen/closeOpen/navigateOpen/toggleOpen/focusOpen`: те работают с общим виджетом,
  кто бы его ни открыл, и без открытого показа ничего не делают. Диспетчер пропускает эти команды к
  оверлею и без `when` в привязке (`QUICK_INPUT_COMMANDS`): иначе пользовательская привязка глушилась бы.
  Отступления от эталона: `alternativeAccept…` равен обычному accept (у нашего accept нет модификаторов),
  `quickInputBack` нажимает Back, если он есть; клавиша `Alt+Left` живёт в виджете и работает только при видимой кнопке (клавиша эталона на Windows; `Ctrl+Alt+-` с Linux до терминала не доходит), у `quickOpenNavigate*` нет
  подтверждения по отпусканию, мак-привязок `⌃N`/`⌃P` на `quickOpenSelect*` нет: на маке эти клавиши заняты.
- **Множественный выбор открывается без активной строки**, как `trySelectFirst` эталона: первый шаг встаёт
  на первую строку, вниз и вверх одинаково. `Space` на свежем списке по-прежнему отмечает первую строку.
- **`detail`** — вторая строка пункта под подписью (`quickPickRows.ts`), как в эталоне; пустой — строки нет. Переводы
  строк становятся пробелами. Первое совпадение `matchOnDetail` подсвечено: владелец отдаёт виджету запрос
  (`detailQuery`), а не диапазоны в пунктах — их сверяют по ссылке, копировать нельзя. Список по-прежнему не выше
  десяти строк экрана, `PageUp`/`PageDown` шагают на столько строк пунктов, сколько видно. Отступление: у `label` и
  `description` пикеров расширений совпадения не подсвечены.
- **Зацикливание.** Команды `quickOpenSelect*` и `quickOpenNavigate*` в одиночном списке идут по кругу, как
  `shouldLoop` эталона. Стрелки упираются в край: это отступление, наши клавиши не меняем.
- **События на действия владельца** (`createQuickPick(events, { echoOwnerChanges: true })`, так зовёт адаптер
  расширений): `activeItems` и `selectedItems` от расширения возвращаются событиями, одиночный выбор ещё и
  принимается. Файловый диалог этого не включает: для него `onDidChangeActive` значит «двинул пользователь».
- **Поздние `items`** (`lateItems`, в проводе `itemsPending` + `window.showQuickPick.items`, эталонные
  `$show` и `$setItems`): показ открыт и отменяем до их прихода, поэтому порядок показов совпадает с порядком
  вызовов, а промис, который никогда не выполнится, не вешает `closeQuickOpen`.
- `contrib/quickaccess/` — contribution point провайдеров Quick Open
  (аналог `IQuickAccessRegistry` vscode,
  `vs/platform/quickinput/common/quickAccess.ts`): `QuickAccessRegistry`
  выбирает провайдера по самому длинному префиксу запроса; список — явный
  массив `QUICK_ACCESS_PROVIDERS` (`quickAccessProviders.ts`, DI-токены,
  резолв ленивый). Провайдер (`IQuickAccessProvider`) отдаёт
  пункты (`getItems`, запрос целиком — префикс срезает сам; свой префикс
  объявляет статикой `PREFIX`, как vscode-провайдеры) и плейсхолдер, живёт
  по хукам `onShow(refresh)`/`onHide(reason)`; пункт — `QuickAccessItem` с колбэком
  `accept` (пункт без `accept` — информационный хинт, пикер не закрывает).
  `reason` — `accept` (выбрали пункт) или `cancel` (всё остальное: Escape, смена префикса, чужой показ).
  **Хук превью** — `onActiveItemChanged(item)`, аналог `onDidChangeActive` эталона: зовётся и на навигацию,
  и когда новые пункты сделали активной другую строку (колбэк самого виджета — только на навигацию);
  `getInitialActiveIndex(items, query)` задаёт стартовую строку свежего списка.
  Встроенные провайдеры: `FilesQuickAccessProvider` (`""` — дефолтный:
  поиск файлов за портом `IFileSearchService` (`services/search/common/fileSearch.ts`), см.
  [поиск файлов вне процесса редактора](#поиск-файлов-quick-open-вне-процесса-редактора),
  `debounceQuery`, live-refresh по `IFileSearchSession.onDidChange` с сохранением курсора и
  одним запросом в полёте, `file:line[:col]`-суффикс через
  `splitFileQuery` (`base/common/lineColumnQuery.ts`); над результатами поиска —
  **история недавних файлов** (`EditorHistoryService`, см. EditorPart.md), как
  `getEditorHistoryPicks` эталона: пустой запрос — только история, без файлов
  индекса; с запросом — история, отфильтрованная по имени (по пути, если в
  запросе есть `/`), сверху, и результаты поиска без уже показанных файлов;
  настройки `search.quickOpen.includeHistory` и
  `search.quickOpen.history.filterSortOrder`), `CommandsQuickAccessProvider` (`>`:
  `CommandRegistry.listCommands` + шорткаты из
  `KeybindingRegistry`/`ContextKeyService`, fuzzy-фильтр по подписи с
  сортировкой по очкам), `GotoLineQuickAccessProvider`
  (`:`; активный редактор — шов `IGotoLineEditorSource` → `EditorService`
  структурно, биндинг в `workbenchModule.ts`),
  `OpenEditorsQuickAccessProvider` (`edt ` — открытые вкладки,
  `workbench.action.showAllEditors`, Ctrl+K Ctrl+P: список всех групп в
  MRU-порядке через `EditorGroupsService.getOpenEditorsMru()`, переход —
  `revealPane` через границу группы; fuzzy — тот же, что у файлов
  (`fuzzyMatchPrepared` + `BASENAME_BONUS`, раскладка совпадений по колонкам —
  общий `pathMatchRanges.ts`); швы `IOpenEditorsSource` → полоса групп + `EditorService` (метки) и
  `IWorkspaceRootSource` → `ExplorerService`, оба структурно),
  `GotoSymbolQuickAccessProvider` (`@` и `@:`, `workbench.action.gotoSymbol`, Ctrl+Shift+O, ключ
  `inFileSymbolsPicker`; шов `IGotoSymbolEditorSource` → `EditorService`): символы запрашиваются раз на показ у
  первого провайдера с непустым ответом и фильтруются на каждую клавишу; превью — `revealRangeNearBottom` (не центр, как в эталоне: центр закрыт пикером) и фон строки
  `editor.rangeHighlightBackground` без смены выделения, `cancel` возвращает `scrollTop`, выделения и свёрнутые области (шаг превью и `accept` разворачивают только нужную), `accept` ставит
  курсор через `jumps.jump`. Отступления от эталона: у виджета нет сепараторов (имя группы — `hint` первой строки,
  как у tasks), зачёркивания (метка `(deprecated)`), индикатора `busy` (пока ответ в пути, список пуст);
  подсвечена строка имени символа, а не весь его диапазон;
  `WorkspaceSymbolsQuickAccessProvider` (`#`, `workbench.action.showAllSymbols`, Ctrl+T, ключ
  `inWorkspaceSymbolsPicker`): фильтрует сервер, поэтому каждый запрос — RPC ко всем провайдерам разом, через 200 мс
  после набора (поверх 16 мс пикера), новый запрос отменяет предыдущий, старые строки живут до ответа. Стартовый фильтр —
  хук `getDefaultFilterValue` (выделение в одну строку или слово под курсором), он выделен: набор его заменяет. Первое
  слово идёт на сервер, остальные сужают по `контейнер • путь` здесь. Отступление от эталона: без провайдеров — строка
  «No workspace symbol providers» (у эталона пустой список, у нас он выглядит как ошибка); поздняя регистрация
  перезапрашивает. Настройка `search.quickOpen.includeSymbols` подмешивает символы в файловый пикер: провайдер `#` делает
  запрос с `skipLocal`, строки идут **после файлов**, а не вперемешку по score, как в эталоне: у файлов и символов разные
  оценщики, а поздний ответ сдвигал бы уже показанные строки; имя группы «file and symbol results» — `hint`. Соседний
  hold-оверлей Ctrl+Tab (`TabSwitcherComponent`) показывает тот же MRU, но
  без ввода — это разные поверхности над одной моделью.
- **Подготовка запроса — одна на все пикеры.** Строку запроса разбирает
  `prepareQuery` (`base/common/fuzzySearch.ts`, аналог одноимённого
  `vs/base/common/fuzzyScorer.ts`): пробел — **разделитель термов**, а не
  искомый символ, совпасть обязаны все термы (AND), очки суммируются, индексы
  сводятся в один возрастающий набор. Два правила, которые легко нарушить:
  разбор идёт **после** снятия префикса провайдера (у `edt ` он сам кончается
  пробелом) и **один раз на запрос**, до цикла по записям — `PreparedQuery`
  носит и готовую маску символов (`bits`) для дешёвого отсева, которым
  пользуется индекс `FileIndex`. Потребители: палитра, файловый пикер,
  пикер открытых редакторов, Keyboard Shortcuts. Поиск в Extensions view
  остаётся подстрочным сознательно: его матчер (`matchesExtensionQuery`) —
  часть формата реестра магазина, общего с витриной и сайтом.
  **Расширил матчер — проверь каждого потребителя, у которого выдача не
  отсортирована по очкам:** соседа ломает порядок, а не состав. Переход
  Keyboard Shortcuts на термы сделал `Show Hover` шире (`show` и `hover`
  нашлись в id чужих команд), таблица сортировалась по алфавиту, и точное
  совпадение уехало в хвост — поймал только e2e. Лечение — ранжирование
  (`TITLE_MATCH_BONUS` в `keybindingsEditorModel.ts`, как `BASENAME_BONUS`
  у файлового пикера).
- `contrib/quickaccess/browser/quickOpenService.ts` — контроллер показа Quick Open (аналог
  `QuickAccessController`): `show(prefix)` занимает общий виджет, дальше
  ведёт запрос через реестр (смена префикса на лету переключает провайдера),
  к дорогим провайдерам применяет leading+trailing debounce 16мс. О
  конкретных префиксах не знает. Он же — поставщик ключей `inQuickOpen`
  (открыт любой показ на общем виджете, как в эталоне) и
  `inFilesPicker` (провайдер без префикса): на втором висят
  `quickOpenNavigateNext/PreviousInFilePicker` — повторный Ctrl+P / Ctrl+E в
  файловом пикере шагает вниз (с Shift — вверх), как в эталоне; в `when` у них
  ещё `inputWidgetFocus`, иначе диспетчер глушит бинд за оверлеем. Подтверждение
  по отпусканию Ctrl (quick navigate эталона) нет — терминал отпускание надёжно
  не сообщает, выбор — Enter. `show(prefix, { activateSecond })` — курсор на
  второй строке (`workbench.action.quickOpenPreviousEditor`). UI — тот же `QuickInputComponent`;
  сервис-клиент, занявший виджет позже, закрывает предыдущий показ (его
  промис отменяется через `onDidClose`).

## Поиск файлов Quick Open вне процесса редактора

Как в эталоне (`MainThreadSearch` → `ExtHostSearch.$enableExtensionHostSearch`): список файлов и нечёткий
поиск по нему живут **в субпроцессе расширений**, в процессе редактора полного списка нет. Раньше индекс
строился в главном процессе при открытии папки, и на `~` с 14,5 млн файлов редактор падал по heap OOM вместе
с несохранёнными буферами (#1179).

- **Движок** — `services/search/node/fileSearchEngine.ts` (`FileSearchEngine`, порт `IFileSearchProvider`):
  `rg --files` на каждую папку запроса, на ключ кэша один общий индекс; он растёт живьём,
  `onDidChangeIndex(key)` с дебаунсом 50 мс, `clearCache` убивает все rg и освобождает индекс. Сам индекс и матчер — `services/search/common/fileIndex.ts`
  (`FileIndex`): маски символов для отсева, копия в нижнем регистре хранится только если отличается.
- **Лимит** `MAX_INDEXED_FILES` = 500 000 — отступление от эталона (у него лимита нет). Дошли до лимита —
  rg убит, индекс помечен `limitHit`. Замер на длинных путях домашнего каталога: 1 млн записей — ~490 МБ кучи
  и 2–3 с на запрос; 500 тыс. — вдвое меньше; монорепо на 316 тыс. файлов помещается.
- **Несколько папок** — `IFileIndexRequest.folders`: у каждой папки свои exclude- и ignore-настройки, лимит общий.
  Имя папки приписывается к сопоставляемому пути (`web/src/index.ts`, `searchPath` эталона), поэтому `web/index`
  сужает до папки, а `matchedIndices` считаются с именем; у единственной папки имени нет. Вложенная папка
  вырезана glob'ом из обхода внешней (`nestedFolderGlobs`): файл один, с настройками своей папки. Папка, которую
  не обойти, ничего не добавляет и остальным не мешает. Строка пикера — `web • src`, история ищется по тому же
  пути, что индекс. Демо — `multiRootQuickOpen.scenario.ts`.
- **Провод** — `search.fileIndex` / `search.fileQuery` (запросы хоста), `search.clearCache` (уведомление хоста),
  `search.fileIndexChanged` (уведомление субпроцесса). Сторона субпроцесса — `api/node/extHostFileSearch.ts`,
  сторона хоста — customer `SearchCustomer` (`ExtensionHost.fileSearch`): запрос сам поднимает субпроцесс
  (`ensureSubprocess`), Quick Open не ждёт активации расширений. Через провод идут только топ-результаты.
- **Сессии** — `services/search/browser/fileSearchService.ts`, как `FileQueryCacheState` эталона: каждый показ
  пикера (`FilesQuickAccessProvider.onShow`) — свежий обход под новым ключом; пока он идёт, отвечает последний
  завершённый индекс с теми же папками (набор, порядок, имена), exclude-настройками и ignore-флагами. Новый
  индекс завершился — прежний освобождается; незавершённый обход закрытой сессии отменяется. Настройки читаются при открытии
  сессии, отдельной перестройки по их смене нет. Провайдер потерял ключ (субпроцесс перезапущен) — подмена
  забывается, отвечает собственный обход.
- **Провайдер** держит не больше одного запроса в полёте: на большой папке запрос стоит провайдеру до секунды
  (монорепо 316 тыс. — 150–300 мс), а запрос на каждое нажатие и каждый рост индекса копил очередь.
  Ответ на устаревший фильтр не применяется; строки остаются до нового ответа (без мигания).
- **Тесты без субпроцесса** — `AppTestHarness` регистрирует тот же `FileSearchEngine` в процессе, ответы
  приходят асинхронно (`vi.waitFor` по строкам пикера).

## `createInputBox` и кнопки

`window.createInputBox` идёт по тому же каналу `window.quickPick.*`, что и `createQuickPick`: первое обновление несёт `inputBox: true`, и адаптер заводит сессию без списка, с выделенным предзаполненным значением (как в эталоне: набор заменяет его). База обоих на стороне расширения — `ExtHostQuickInput`.

Кнопки (`buttons`) едут на хост целиком, как `TransferQuickInputButton` эталона: `handle` — индекс в массиве расширения, у `QuickInputButtons.Back` он `-1`. Нажатие возвращается событием `triggerButton` с этим `handle`; у переключателя в нём и новое `checked`, которое `ExtHostQuickInput` пишет в `button.toggle` до `onDidTriggerButton`.

- **Back** — отдельный флаг `back` сессии: `←` слева в заголовке рамки, щелчок по стрелке, `Alt+Left` и `workbench.action.quickInputBack` сходятся в `QuickPickElement.goBack`. Ядро пользуется им же (`showQuickPickFlow`).
- **Остальные** рисует `QuickInputButtonBarElement`, по одной планке на `location`: `Title` — справа в верхней рамке (`QuickPickFrameElement.titleButtons`), `Input` — в конце строки запроса, `Inline` — правее неё (`QuickPickQueryRowElement`). Клавиш у них нет, как в эталоне; щелчок пикер не закрывает и выбор не трогает.
- **Не влезла — не рисуется целиком**, следующая, более узкая, остаётся. Заголовок важнее кнопок: они занимают то, что он оставил справа; запросу остаётся не меньше 10 колонок.
- **Подпись** — глиф codicon'а. Картинку терминал не рисует, поэтому `Uri`, `{ light, dark }` и неизвестное имя — отступление: кнопка показана текстом `tooltip`, без него её нет.
- **Переключатель** меняет вид сразу на хосте (`QuickPickSession`), не дожидаясь расширения.
- **OK** — правее всех (`QuickPickQueryRowElement.okButton`), щелчок по ней зовёт тот же `QuickPickElement.accept`, что Enter. Есть у мультивыбора (`ok: "default"` эталона) и у показа со своей подписью `okLabel`: её задаёт файловый диалог (`openLabel`, у сохранения и его вопросов — всегда `OK`, как в эталоне). Место получает последней: не влезла — не рисуется, Enter остаётся. Второй кнопки эталона (`customButton`: «Show Local», «Cancel») нет.

Кнопки пунктов (`QuickPickItem.buttons`) не рисуются: `onDidTriggerItemButton` есть, но молчит: расширения на него подписываются, а без члена активация падает.

## Значок пункта

`QuickPickItem.iconPath` едет в проводе как `icon` (`{ id, color }`, только `ThemeIcon`) рядом с `resourceUri`; глиф выбирает хост (`QuickInputExtensionAdapter`), набор глифов известен только ему. Значок рисует `api/browser/themeIconGlyph.ts`, общий с деревьями расширений.

- **`ThemeIcon.File` с `resourceUri`** — файловая иконка; папка (`ThemeIcon.Folder` или `/` в конце пути) остаётся без значка, как в Explorer. Один `resourceUri` значка не даёт, как в эталоне (в дереве — даёт).
- **Цвет** — `ThemeIcon.color`, на выбранной строке тоже, как в деревьях. Отступление: эталон в пикере цвет теряет (TODO в `mainThreadQuickOpen.ts`). Неизвестный теме цвет отбрасывается, иначе кадр упал бы на токене.
- **Картинка (`Uri`, `{ light, dark }`) и неизвестное имя** — отступление: на их месте пусто. Колонка есть, только если в списке нарисован хоть один значок.
