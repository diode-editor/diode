# Multi-root и `.code-workspace`

Статус: **взято в работу** (решение человека, 21.12.2026) — цепочка issues ниже, делает агентский луп.
Рамка: поведение, команды и API расширений как в VS Code, нового UI по минимуму.

База сверки — `77abddd25` (main на 21.12.2026), эталон — VS Code 1.127.0. Первое исследование цены
(28.09.2026, `4c34aa66`) — в истории этого файла.

## Что уже есть

- **`.code-workspace` с N папками** (#1454) — разбор как в эталоне (порядок, `name`, дубликаты, негодные записи),
  `diode web.code-workspace`, Open Workspace from File, идентичность по пути файла, слои настроек
  ([arch/Configuration.md](../arch/Configuration.md#файл-воркспейса-code-workspace)). Воркспейс без папок — состояние
  `workspace` с приветствием в Explorer; папки нет на диске — окно открывается. `getWorkspaceFolder` ядра отдаёт
  самую глубокую папку; context key `workspaceFolderCount`.
- **Настройки каждой папки в ядре** (#1460) — у каждой папки свой слой `.diode/settings.json` с разделами `tasks` и
  `launch`; чтение, запись и событие выбирают его ресурсом
  ([arch/Configuration.md](../arch/Configuration.md#настройки-каждой-папки)). Редактор, сохранение, Explorer и вотчер
  читают настройки папки своего файла.
- **Настройки папок у расширений** (#1461) — `getConfiguration(section, scope)`, `inspect`, `update` и
  `affectsConfiguration(section, scope)` выбирают папку по scope; настройки добавленной папки доступны к
  `onDidChangeWorkspaceFolders` ([arch/Configuration.md](../arch/Configuration.md#настройки-каждой-папки)).
- **Add/Remove Folder в открытом воркспейсе** (#1455) — команды в палитре, меню File и меню корня; правка `folders`
  руками подхватывается на ходу
  ([arch/Configuration.md](../arch/Configuration.md#файл-воркспейса-code-workspace)). Первая папка та же — хост
  расширений живёт и получает `onDidChangeWorkspaceFolders`, другая — перезапуск
  ([arch/Extensions.md](../arch/Extensions.md)). Из окна папки и пустого окна — следующий пункт.
- **Безымянный воркспейс и Save Workspace As** (#1456) — Add/Remove Folder в любом окне, вход в воркспейс без
  перезагрузки: вкладки, стор, `workspaceState` и профиль переезжают
  ([arch/Configuration.md](../arch/Configuration.md#файл-воркспейса-code-workspace)).
- **Вопрос при уходе из безымянного и `diode a b`** (#1457) — Save / Don't Save / Cancel при выходе и переходе в другую
  папку или воркспейс, `window.confirmSaveUntitledWorkspace`; несколько каталогов в аргументах — безымянный воркспейс
  ([arch/Configuration.md](../arch/Configuration.md#файл-воркспейса-code-workspace)).
- **Close Workspace и Open Workspace Configuration File** (#1459) — папка или воркспейс закрывается в пустое окно того же
  процесса ([arch/Configuration.md](../arch/Configuration.md#файл-воркспейса-code-workspace)).
- **Поиск по всем папкам** (#1463) — результаты под строками папок, `./имя` в полях include и exclude
  ([Search.md](Search.md#несколько-папок)).
- **Подписи «папка • путь» и выбор папки** (#1462) — одна функция подписи на все списки, пикер папки,
  Open Folder Settings (палитра и меню корня), «папка последнего активного файла» для диалогов и относительного ввода
  ([arch/Configuration.md](../arch/Configuration.md#файл-воркспейса-code-workspace)).
- **Quick Open по всем папкам** (#1464) — один индекс на все папки со своими настройками, `web/index` сужает до папки
  ([arch/workbench/QuickInput.md](../arch/workbench/QuickInput.md#поиск-файлов-quick-open-вне-процесса-редактора)).
- **Задачи каждой папки и файла воркспейса** (#1465) — Run Task, Configure Task, `fetchTasks` и `preLaunchTask`
  различают папки, `tasks` с целью `Workspace` пишется в файл воркспейса
  ([arch/workbench/Tasks.md](../arch/workbench/Tasks.md)).
- **Папка нового терминала** (#1466) — Create New Terminal, `+` и создание с профилем спрашивают папку; без вопроса —
  первая ([arch/workbench/Terminal.md](../arch/workbench/Terminal.md)).
- **Source Control на первой папке с репозиторием** (#1469) — выбор по порядку папок, переход к следующему при удалении
  папки ([arch/workbench/SourceControl.md](../arch/workbench/SourceControl.md)).
- **Отладка по папкам** (#1467) — конфигурации `launch.json` каждой папки и блока `launch` файла воркспейса, запуск в
  своей папке, выбор запоминается вместе с папкой, сеанс подписан `имя (папка)`
  ([Debugger.md](Debugger.md#несколько-папок)).
- **Пути в API расширений** (#1468) — `getWorkspaceFolder` и `asRelativePath` берут самую глубокую папку, имя папки
  впереди при нескольких; строковый `createFileSystemWatcher` следит за всеми папками и подхватывает добавленные,
  `findFiles` отдаёт файл вложенных папок один раз ([arch/Extensions.md](../arch/Extensions.md)).
- **Приёмка на стоковых расширениях** (#1471) — встроенный TypeScript следит за набором папок
  ([arch/StockExtensions.md](../arch/StockExtensions.md#typescript-встроенный-diode-lsp-typescript-typescript-language-server)),
  `json.schemas` и `html.customData` добавленной папки действуют сразу, ESLint линтит каждую папку по её конфигу и
  настройкам, клиент на `vscode-languageclient` шлёт серверу `workspace/didChangeWorkspaceFolders`, Maven for Java
  добавляет созданный проект папкой. Демо — `multiRootTypescript`, `multiRootEslint`, `mavenAddFolder`.
- **`IWorkspaceContextService`** — единственный источник правды о папках; `computeWorkspaceId`; `scope`
  обязателен у каждого ключа настроек.
- **Провод хоста** везёт массив папок; `workspaceContains:` и `findFiles` обходят все.
- **Почти готовы к N папкам:** `${workspaceFolder:имя}` в резолвере переменных, сниппеты по папкам,
  Loaded Scripts, ссылки терминала.
- **`updateWorkspaceFolders`** (#1458) — добавить, убрать, заменить и переименовать папки, как в эталоне: в воркспейсе
  правится файл, из окна папки и пустого окна — вход в безымянный воркспейс; список у расширения меняется сразу
  ([arch/Extensions.md](../arch/Extensions.md)).
- **Explorer держит N корней** (#1453): в окне из `.code-workspace` папки — строки верхнего уровня в порядке
  `folders`, подпись — `name`; первые пять раскрыты; у каждого корня свой провайдер (`files.exclude` от своего
  корня, свой вотчер), ключ строки несёт номер корня — вложенные корни независимы; reveal идёт в самый
  глубокий корень; Rename/Delete/Cut/Copy в меню корня нет, `Delete`/`F2`/Cut его пропускают,
  `explorerResourceIsRoot`; нечитаемый корень — строка с `!` и `list.invalidItemForeground`.

## Чего нет

| Где            | Что зашито на одну папку                                                   |
| -------------- | -------------------------------------------------------------------------- |
| Source Control | один репозиторий на окно — от расширения и провода до поля коммита (#1470) |

## Как устроена смена папок в эталоне

Прежняя мысль «v1 перезагружает окно на Add/Remove Folder» отпала — эталон обходится дешевле:

- **Вход в воркспейс** (из пустого окна или окна папки) — создаётся безымянный воркспейс, стор переносится,
  хост расширений перезапускается, окно живёт. События папок нет.
- **Правка набора внутри воркспейса** — меняется `folders` в файле, стреляет `onDidChangeWorkspaceFolders`.
  Хост перезапускается, только если сменилась **первая** папка (`rootPath`).
- Удаление единственной папки ведёт в воркспейс без папок, а не в пустое окно.

## Этапы и issues

Порядок держит «Blocked by» на GitHub. Буквы — этапы первого исследования, на них ссылаются комментарии в коде.
Там же встречаются M6 (`scope` у каждого ключа настроек) и M8 (идентичность воркспейса) — обе механики сделаны.

| Этап | Issue                                                      | Что                                                                              | Ждёт                |
| ---- | ---------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------- |
| A, C | [#1453](https://github.com/diode-editor/diode/issues/1453) | корни строками в Explorer — **сделано**                                          | —                   |
| A, E | [#1454](https://github.com/diode-editor/diode/issues/1454) | `.code-workspace` с N папками открывается — **сделано**                          | #1453               |
| E, F | [#1455](https://github.com/diode-editor/diode/issues/1455) | Add/Remove Folder, `onDidChangeWorkspaceFolders` — **сделано**                   | #1454               |
| E    | [#1456](https://github.com/diode-editor/diode/issues/1456) | безымянный воркспейс, Save Workspace As — **сделано**                            | #1455               |
| E    | [#1457](https://github.com/diode-editor/diode/issues/1457) | вопрос при выходе, `diode a b` — **сделано**                                     | #1456               |
| F    | [#1458](https://github.com/diode-editor/diode/issues/1458) | `updateWorkspaceFolders` полностью — **сделано**                                 | #1456               |
| E    | [#1459](https://github.com/diode-editor/diode/issues/1459) | Close Workspace, Open Workspace Configuration File — **сделано**                 | #1457               |
| D    | [#1460](https://github.com/diode-editor/diode/issues/1460) | настройки каждой папки в ядре — **сделано**                                      | #1454               |
| D, F | [#1461](https://github.com/diode-editor/diode/issues/1461) | `getConfiguration` со scope папки, `inspect`, `update` — **сделано**             | #1460               |
| C, H | [#1462](https://github.com/diode-editor/diode/issues/1462) | подписи «папка • путь», выбор папки, Open Folder Settings — **сделано**          | #1454               |
| C    | [#1463](https://github.com/diode-editor/diode/issues/1463) | поиск по всем папкам — **сделано**                                               | #1460               |
| C    | [#1464](https://github.com/diode-editor/diode/issues/1464) | Quick Open по всем папкам — **сделано**                                          | #1460, #1462        |
| H    | [#1465](https://github.com/diode-editor/diode/issues/1465) | задачи папок и файла воркспейса — **сделано**                                    | #1460, #1462        |
| H    | [#1466](https://github.com/diode-editor/diode/issues/1466) | папка нового терминала — **сделано**                                             | #1462               |
| H    | [#1467](https://github.com/diode-editor/diode/issues/1467) | отладка по папкам — **сделано**                                                  | #1465               |
| F    | [#1468](https://github.com/diode-editor/diode/issues/1468) | `asRelativePath`, `getWorkspaceFolder`, watcher — **сделано**                    | #1454               |
| G    | [#1469](https://github.com/diode-editor/diode/issues/1469) | Source Control: первая папка с репозиторием — **сделано**                        | #1455               |
| G    | [#1470](https://github.com/diode-editor/diode/issues/1470) | Source Control на несколько репозиториев — **ждёт человека**, без метки для лупа | #1469               |
| —    | [#1471](https://github.com/diode-editor/diode/issues/1471) | приёмка на стоковых расширениях, встроенный TypeScript — **сделано**             | #1458, #1461, #1468 |

## Решения человека

10.10.2026:

- `.code-workspace` нужен и сам по себе — как закоммиченный набор настроек над одним каталогом; формат эталона,
  `.diode/settings.json` папки ложится поверх файла.

    21.12.2026:

- Строка корня в Explorer показывается и при одной папке в `.code-workspace`, как в эталоне.
- При выходе из безымянного воркспейса спрашиваем Save / Don't Save / Cancel. Отступление: эталон на Linux и
  Windows для последнего окна не спрашивает и восстанавливает набор при старте, а у нас `diode` без аргументов
  открывает пустое окно.
- Удаление и замена единственной папки — как в эталоне (безымянный воркспейс).
- Source Control пока работает с одним репозиторием по умолчанию (первая папка с git); окно под несколько — отдельно, #1470.
- Репозиторий выше открытой папки открывается молча, как сейчас (эталон спрашивает).

**Не делаем:**

- `--add`/`--remove` — «никаких дополнительных флагов»: `diode` — процесс на окно, о других он не знает;
- Duplicate Workspace — копию даёт Save Workspace As;
- перетаскивание корней — в Explorer его нет вообще;
- панель REPOSITORIES — в эталоне она скрыта.

## Связанные документы

- [arch/Configuration.md](../arch/Configuration.md) — слои настроек, файл воркспейса
- [arch/State.md](../arch/State.md) — стор воркспейса
- [arch/Extensions.md](../arch/Extensions.md), [API-COVERAGE](../public/API-COVERAGE.md) — поверхность API
- [arch/workbench/SourceControl.md](../arch/workbench/SourceControl.md) — слой SCM
- [Startup](Startup.md) — аргументы запуска
