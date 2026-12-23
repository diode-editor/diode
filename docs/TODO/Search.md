# Search — поиск по файлам

Панель поиска по содержимому файлов (аналог сайдбар-панели Search в VS Code).
Движок — ripgrep, бандлится под каждую платформу и распаковывается в рантайме
(как node-pty). Переключение Explorer↔Search — без activity bar: пункт меню View
и команда `workbench.view.search` (`Ctrl+Shift+F`).

## Сделано (минимальный срез)

- **Движок** — `services/search/common/textSearch.ts` (типы, `buildRgArgs`,
  `parseRgMatchLine`, порт `ITextSearchService`) + `services/search/node/textSearchService.ts`
  (spawn `rg --json`, потоковые результаты, отмена, cap 10k) + `loadRipgrep.ts`
  (dev `@vscode/ripgrep` / SEA-ассет `rg.bundle`).
- **Пакетирование** — `scripts/pack-ripgrep.mjs` → `dist/rg.bundle`, врезано в
  `build-dist`/`build-sea`/`build-selfextract`. Зависимость `@vscode/ripgrep`.
- **UI** — `contrib/search/browser/searchComponent.ts` (запрос + тумблеры
  Aa/`\b`/`.*`, include/exclude, счётчик, поиск по мере ввода) +
  `searchResultRows.ts` (фабрики строк с посимвольной подсветкой) поверх
  виртуализирующего `ListViewElement` (`@tuidom/elements/list`) (фокус, курсор,
  клавиатура, hover — от контейнера).
- **Интерактивные результаты** — режимы VS Code-семантики: `list` — файлы
  плоским списком, матчи-дети сворачиваются; `tree` — иерархия каталогов со
  сжатием одиночных цепочек (`searchResultTree.ts`, близнец `scmChangeTree`),
  стрим в tree-режиме пересобирает строки по троттлу. Пара команд
  `search.action.viewAsTree`/`viewAsList` живёт в «⋯»-меню заголовка с галочкой
  активного режима (персист `workbench.search.viewMode` v2 по-проектно).
  Enter/двойной клик по матчу открывает файл на строке/колонке совпадения (шов
  `SearchRevealTargetDIToken` → EditorService, по образцу Problems).
- **Панель как merged одно-view контейнер** — заголовок SEARCH с «⋯» рисует
  PaneHeaderElement (`ViewsService.mergeSingleView`); хедер с отступами,
  поля без фона, под каждым линия (как в ttt); переключатели Aa/ab/.* — кнопки tuidom без
  скобок, активные в цветах `inputOption.active*`; include/exclude спрятаны за шевроном на
  линии запроса — тот же глиф, что у дерева (`workbench.action.search.toggleQueryDetails`,
  Ctrl+Shift+J, персист раскрытости по-проектно, автораскрытие при непустых
  полях).
- **Collapse All / Expand All** — поэтапный CollapseDeepestExpandedLevel как в
  VS Code (сначала матчи под файлами, потом всё дерево); пара сменяется в
  «⋯»-меню по ключам `hasSearchResult`/`viewHasSomeCollapsibleResult`.
- **Кольцо фокуса** — Down/Up и Ctrl+Down/Ctrl+Up: query → include → exclude →
  список и обратно (`search.focus.nextInputBox`/`previousInputBox`,
  `search.action.focusSearchFromResults`, ключи `searchInputBoxFocus`/
  `firstMatchFocus`).
- **F4/Shift+F4 — следующий/предыдущий результат** откуда угодно
  (`search.action.focusNextSearchResult`/`focusPreviousSearchResult`, `when:
  hasSearchResult`): раскрывают вьюху без фокуса, курсор встаёт на матч (по кругу,
  свёрнутая группа раскрывается), матч открывается в редакторе. Клавиша общая с
  references-view и разводится весом, как в эталоне: `references-view.next/prev`
  там — встроенное расширение (`BuiltinExtension`, 300) и при результате ссылок
  выигрывает у поиска (`WorkbenchContrib`, 200); peek-навигация эталона (90) — ниже
  обоих. Демо — сценарий `searchNextResult`.
- **Сайдбар-своп** — `browser/parts/sidebar/sidebarService.ts`, команды
  `contrib/search/browser/searchActions.ts` + `showExplorerAction`.
- e2e: сценарий `e2e/scenarios/searchInFiles.scenario.ts` (демо + скриншоты:
  «⋯»-меню, детали за шевроном, list/tree, поэтапный collapse, открытие на позиции)
  + функциональный `e2e/searchInFiles.functional.test.ts`.

## Несколько папок

- **Кто ищется** — `services/search/common/searchFolders.ts` (`resolveSearchFolders`, `QueryBuilder` эталона): запрос
  на папку со своими exclude- и ignore-настройками. `./имя/путь` в полях — папка по **имени**, неизвестное имя —
  «Workspace folder does not exist: …» в строке счётчика. При одной папке `./` — путь в ней.
- **Вложенная папка** вырезается glob'ом из поиска внешней: файл находится один раз и с настройками своей папки.
  Шаблон include, ведущий в неё от внешнего корня (`pkg/core`), действует и в ней: ей передаётся остаток шаблона.
  Не выбрана полем include — остаётся частью внешней.
- **Один поиск** — `TextSearchService` держит по `rg` на папку, лимит 10k и отмена общие; папка, которой нет, остальным
  не мешает.
- **Строки папок** появляются, когда совпадения есть в двух и более (и в списке, и в дереве). Id строк — по
  абсолютному пути, поэтому переход «одна папка → две» посреди поиска сохраняет курсор и свёрнутость.
- **Смена папок** убирает результаты удалённой; сам поиск не повторяется, добавленную видит следующий.
- **Отступления от эталона:** один `./` ничего не находит (эталон его отбрасывает и ищет везде), исключённая целиком
  вложенная папка не возвращается через внешнюю. Демо — сценарий `multiRootSearch`.

## Дальше (отложено)

- **Кросс-платформенный rg** — бандл/распаковка верифицированы на linux-x64; macOS/
  Windows — как у node-pty, отдельной задачей (CI-матрица).
- Прочее из VS Code: replace, подсветка контекста, история запросов, счётчик в
  статус-баре. (`search.exclude`/`files.exclude` и `search.use*IgnoreFiles` —
  сделаны, см. [docs/arch/Configuration.md](../arch/Configuration.md).)
- `--hidden` в поиске по содержимому — как у эталона и у Quick Open; якорение
  шаблонов exclude-настроек (`anchorRgGlob`) — пока только у Quick Open: поле
  «files to exclude» идёт тем же списком, и для него эталон разворачивает `foo`
  в `**/foo` — развести наборы, тогда якорить и здесь.
