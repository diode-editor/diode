# Explorer

Часть справочника по слою Workbench — модель слоя и каноны в [../Workbench.md](../Workbench.md).

Дерево файлов сайдбара и файловые операции.

- `contrib/files/browser/fileTreeDataProvider.ts` — данные дерева (ленивая загрузка по
  уровням, chokidar-watch раскрытых каталогов, статус-декорации/иконки,
  исключения по живой настройке `files.exclude` — см.
  [Configuration.md](../Configuration.md#слой-exclude-настроек)).
  `explorer.compactFolders` — лениво, как эталон: раскрытие узла спускается от
  головы, пока у папки единственный ребёнок-каталог (не симлинк), и
  переписывает узел строки — `path` становится последней папкой, свёрнутые
  предки — в `compactParents`, ключ дерева остаётся
  головой (раскрытие переживает рост и разрыв цепочки). Оторвавшийся при
  разрыве хвост — новая строка со своим ключом и встаёт свёрнутым; так же
  у эталона: id сжатого узла — склейка id цепочки, `preserveCollapseState`
  новый узел «b/c» не узнаёт и берёт `collapseByDefault` Explorer'а. За раскрытым
  компактным узлом следят по каждой папке цепочки: изменение в последней
  перечитывает сам узел, в промежуточной — забывает цепочку и перечитывает
  родителя головы. Сегменты строки провайдер отдаёт дереву как
  `ITreeItem.labelSegments`; текущий сегмент (по умолчанию последний,
  подчёркнут) держит `TreeViewElement` — как `CompressedNavigationController`
  эталона: Left/Right/клик двигают его, выбор живёт по ключу строки и
  переживает refresh и сворачивание строки (у эталона сбрасывается при любой
  перерисовке строки: diode делает refresh на каждое обновление
  git-декораций), сбрасывается при смене цепочки. Команды эталона
  `previous/next/first/lastCompressedFolder` (`compressedFolderActions.ts`,
  Left/Right/Home/End, вес `WorkbenchContrib + 10`) гейтятся ключами
  `explorerViewletCompressed{,First,Last}Focus` — их ставит
  `ExplorerComponent.updateContextKeys` по строке под курсором; на краю
  цепочки ключ снимает бинд, и клавиша уходит дереву (свернуть, к родителю,
  `list.focusFirst`).
- `contrib/files/browser/explorerTreeDataProvider.ts` — вход дерева (`ExplorerView.setTreeInput`
  эталона): над каждым корнем свой `FileTreeDataProvider` (исключения, вотчер, компактные цепочки
  считаются от своего корня; изменение в одном корне перечитывает только его строку). Окно папки
  (`setRootPath`) показывает содержимое папки без строки корня; окно из `.code-workspace`
  (`setWorkspaceRoots`) — папки строками верхнего уровня в порядке `folders`, подпись — `name`, даже
  при одной папке (эталон: всё, что не FOLDER). Вход в воркспейс из окна папки строит дерево заново: раскрытие сбрасывается. Узел помнит id корня (`FileTreeNode.root`), ключ
  строки — `<id>:<путь>`: вложенные корни (`/a` и `/a/b`) показывают файл дважды, раскрытие и
  выбор у строк свои. Смена папок открытого воркспейса (`setRoots`) оставляет провайдер и id тем корням,
  что остались, — их раскрытие и выбор целы при любой перестановке; id удалённого не переиспользуется. Строка корня с компактной цепочкой не сливается (её дети приходят как
  верхний уровень своего провайдера); корень, который не читается, остаётся строкой с `!` и
  `list.invalidItemForeground` (`explorerDecorationsProvider` эталона; проверка — `resolve` корня
  при каждом перечитывании верхнего уровня). Тултипа «Unable to resolve workspace folder» нет:
  у строки дерева тултипа нет вообще.
- `contrib/files/browser/explorerService.ts` — логика Explorer'а (аналог `IExplorerService`):
  корни + владение провайдером (`setRootPath`/`setWorkspaceRoots` пересоздают провайдер и
  файрят `onDidChangeRoot`; первые пять корней раскрывает первый `refresh` с деревом, как эталон без
  сохранённого состояния; `updateWorkspaceRoots` меняет папки в том же дереве и раскрывает
  добавленные, а переход к нулю папок и обратно меняет само представление), `isRoot` — путь папки воркспейса: Explorer её не переименовывает, не
  удаляет и не вырезает (в мультивыборе уходят остальные; меню корня без Copy/Cut/Rename/Delete —
  `ExplorerMenuContext.isRoot`, ключ `explorerResourceIsRoot` ставит компонент по строке под курсором),
  без выбора New File/Paste целят в первый корень, `revealPath` (идёт в самый глубокий
  корень, содержащий файл — `findClosestRoot` эталона; цепочка предков строится по ходу
  раскрытия — следующая строка зависит от найденной компактной цепочки;
  промежуточная папка компактной строки выделяет саму строку, текущий сегмент
  не трогает — как эталон),
  `autoRevealActiveFile` (настройка `explorer.autoReveal`; активный файл передаёт
  `WorkbenchComponent`), выбор (`getSelectedPaths`/`getPasteTargetDir`; у
  компактной строки — папка текущего сегмента, `nodePath`; в мультивыборе —
  все папки цепочки, как `getContext` эталона, а вставка схлопывает вложенные
  пути, как `distinctParents`), цели действия меню (`getContextTargets`: строка
  внутри выделения — всё выделение, вне его — только она, как
  `getMultiSelectedResources` эталона; меню получает их в `ExplorerMenuContext.targets`,
  Delete и Copy Path/Copy Relative Path — через `explorerTargetsArg` и `getCommandTargets`, с клавиши —
  `getSelectedPaths`),
  декорации строк (`decorationOf`: строка файла спрашивает
  `IDecorationsService.getDecoration(Uri.file(path), false)`, папки — `true`,
  у компактной цепочки — последняя папка; цвет-токен резолвит `ThemeService`,
  `explorer.decorations.colors/badges` гасят цвет и бейдж; событие сервиса,
  смена темы и этих настроек — `refresh` дерева, ответ берётся из кэша
  сервиса и провайдеров заново не спрашивает), подсветка
  «вырезанных» по `IFileClipboard.onDidChange` и лог ошибок file-watcher'а
  (`filetree.watcher`, подсказка про inotify-лимит). Дерево приходит через шов
  `IExplorerView` (refresh/reveal/focus/selection/cut-keys):
  `TreeViewElement<FileTreeNode>` соответствует структурно, регистрирует его
  компонент через `attachView`.
- `contrib/files/browser/openEditorsView.ts` — секция OPEN EDITORS; декорации строк
  редакторов — через `EditorDecorations` ([EditorPart.md](EditorPart.md)) по
  `explorer.decorations.*`, как у строк проводника. Их смена обновляет строки, не трогая курсор
  списка; строка «Group N» декораций не получает.
- `contrib/files/browser/explorerComponent.ts` — `Component`; по
  `onDidChangeRoot` строит `TreeViewElement` поверх провайдера сервиса
  (обёрнут `ScrollBarDecorator` + `TitledPanelElement` «EXPLORER»,
  `view.id = "explorer"`; стили — `getFileTreeStyles`/`getScrollBarStyles`),
  вяжет события дерева (expand → watch каталога, активация файла → команда
  `workbench.openFile`) и открывает контекст-меню дерева через
  `ContextMenuService` — делегат с `MenuId.ExplorerContext`, пункты исполняют
  команды `explorer.*`/`fileOperations.*`. Подсказка строки под мышью (`TreeRowHover`,
  [Shell.md](Shell.md#наведённая-подсказка)) — `resourceTitle`: путь по `ILabelService.getUriLabel` (у компактной
  строки — последней папки) и через ` • ` `tooltip` декорации, независимо от `explorer.decorations.*`; событие
  сервиса декораций обновляет открытую, сворачивание секции и смена контейнера закрывают. Правый клик и Shift+F10 — одно
  событие `contextmenu` движка, один путь. Раскрытие папки жестами по строке —
  настройка `workbench.tree.expandMode` (предикат
  `TreeViewElement.expandOnlyOnTwistieClick`, читает её на каждом жесте):
  `singleClick` (дефолт) — папку переключают клик по имени и Enter (`list.select`
  эталона), `doubleClick` — только шеврон, → и двойной клик. На компактной
  строке клик по сегменту и делает его текущим, и переключает строку. Дерево
  Problems настройку пока не читает. Открытие файла мышью — настройка
  `workbench.list.openMode` (предикат `TreeViewElement.openOnSingleClick`, тоже
  на каждом жесте): `singleClick` (дефолт) — клик открывает превью и оставляет
  фокус в дереве, двойной клик — постоянную вкладку с фокусом, средний клик —
  постоянную без фокуса; `doubleClick` — открывает только двойной клик. Enter
  открывает постоянно (`list.select` эталона). Режим приходит вторым аргументом
  `onActivate` (`TreeActivateOptions { pinned, preserveFocus }`) и уходит в
  `workbench.openFile` как `{ preview: !pinned, focus: !preserveFocus }` —
  ровно `explorerView.onDidOpen` эталона. Отступные линии — настройка
  `workbench.tree.renderIndentGuides` (`none | onHover | always`, дефолт
  `onHover`), общая для Explorer, деревьев расширений и Problems: опция движка
  `TreeViewElement.renderIndentGuides` читается на каждой отрисовке, смену
  настройки ловит `onDidChangeTreeIndentGuides` (`workbench/browser/treeIndentGuides.ts`)
  и перерисовывает дерево. Линия предка — `│` в колонке его шеврона; активна
  линия раскрытой папки под курсором/выделением, у листа — линия родителя
  (`tree.indentGuidesStroke`), остальные — `tree.inactiveIndentGuidesStroke`
  (40% альфы) и в `onHover` видны, пока мышь над деревом. Отступление от
  эталона: глиф по центру клетки вместо 1px-рамки, без анимации появления.
- `contrib/files/browser/fileOperationsService.ts` — файловые операции поверх
  `WorkspaceEditService`/`DialogService`/`UndoRedoService`/`IFileClipboard`:
  `runCreate`/`runRename` (промпт имени через узкий шов
  `IExplorerInputPrompt` — срез `QuickInputService.input`, в DI замкнут на
  `QuickInputServiceDIToken`; интерфейс оставлен ради фейков в тестах),
  `requestDelete` (пачка целей: вложенные схлопываются, как `distinctParents`;
  корзина/безвозвратно + подтверждения с текстами `getMoveToTrashMessage`/
  `getDeleteMessage` эталона; все удаления — один `applyFileEdits`, один шаг undo),
  `copySelected`/`cutSelected`/`paste`
  (+ `buildPasteEdits`), workspace-undo/redo, `resolveInputPath` (`~`, корень
  воркспейса).
- `contrib/files/browser/inputWidgetService.ts` — целевой сервис input-команд: держит
  активный `InputElement` (забирает его сам как контрибьютор в опросе
  `WorkbenchContextKeys.update()`) и
  исполняет курсор/правки/выделение/клипборд для него (читают экшены
  `browser/actions/inputActions.ts` под `when: inputWidgetFocus`).

## Bulk edit

`WorkspaceEditService` (`contrib/bulkEdit/browser/workspaceEditService.ts`) ходит на
диск через `IFileService` и это единственный исполнитель bulk edit — и для файловых
операций проводника, и для `workspace.applyEdit` расширений. Открытые буферы видит
через порт `IBulkEditBuffers` (`contrib/bulkEdit/common`: буфер, `"read-only"` или
`null` — «не открыт, правим по диску»), шаги документов забирает из их истории
(`applyExternalEditsDetached`) и складывает в ОДИН элемент `UndoRedoService`, который
ложится в историю всех открытых затронутых буферов (`pushWorkspaceElement`; файл,
открытый позже, принимает его через `adopt`; отказ отмены — тост
`UndoRefusalNotificationContribution`). Корзина — `TrashService` за `ITrashService`
(`platform/files/`). Контракт и люфты — [API-COVERAGE](../../public/API-COVERAGE.md), строка
`workspace.applyEdit`.
