# Задачи (tasks)

Часть справочника по слою Workbench — модель слоя и каноны в [../Workbench.md](../Workbench.md).

Фича `contrib/tasks/` — задачи VS Code (`contrib/tasks` эталона: `abstractTaskService` +
`terminalTaskSystem` + `taskQuickPick`), первая итерация — только запуск; трекер и границы —
[TODO/Tasks.md](../../TODO/Tasks.md), API расширений — [Extensions.md](../Extensions.md) («Задачи расширений»).

- **Модель** (`common/tasks.ts`): задача tasks.json (`CustomTask` эталона) и задача провайдера
  (`ContributedTask`) — одна форма `ITask` с источником (`workspace` | `workspaceFile` | `extension`). Id задачи
  tasks.json — `$core.<label>` (у эталона — uuid по имени в пределах сессии), в окне воркспейса у задач
  папки — `$core.<папка>|<label>`; задачи провайдера — `${расширение}.${_key}`, у задачи папки с
  `|<папка>` на конце (одно определение в двух папках — две задачи и два исполнения, `taskIdentity.ts`);
  «та же задача» — `getMapKey` (папка или файл воркспейса + id). Дефолты `presentation` и
  `runOptions` — эталонные.
- **`.diode/tasks.json`** (`common/taskConfiguration.ts`): каталог проекта — тот же, что у
  `.diode/settings.json` (`platform/workspace/common/workspaceConfigFolder.ts`, у эталона —
  `.vscode`); `.vscode/tasks.json` не читается, как и `.vscode/settings.json` (импорт настроек VS Code
  — отдельной задачей). Схема 2.0.0 в объёме первой итерации:
  `shell`/`process`, `command` (строка, массив, `{value, quoting}`), `args`, `options`
  (`cwd`/`env`/`shell`), `presentation`, `runOptions`, `detail`, `hide`, `isBackground`, `group`
  (`kind` из четырёх групп эталона, другой — группы нет), секции `linux`/`osx`/`windows`, глобальные `options`/`presentation`. Неподдержанное —
  предупреждение в лог `Tasks` (тексты эталона, где они есть), задача не падает. Запись с типом
  провайдера — кастомизация задачи расширения (`ConfiguringTask` эталона, `IConfiguringTask`):
  определение по схеме типа из `contributes.taskDefinitions` (типа нет — ошибка эталона), подпись —
  `label` или «тип: первое обязательное». Сервис сливает её с задачей провайдера по `_key`
  определения (`createCustomizedTask` ≈ `createCustomTask`: `label`, `detail`, `hide`, `group`,
  `isBackground`, матчеры, `presentation`, `options`, `runOptions` записи поверх; id, определение и
  исполнение — провайдера); не дал провайдер такой задачи — ошибка эталона в лог, `resolveTask`
  провайдера не спрашивается. Тот же файл — раздел `tasks` настроек ([Configuration.md](../Configuration.md),
  слой воркспейса): `getConfiguration('tasks').update('tasks', […], Workspace)` расширения пишет сюда,
  и `fetchTasks` видит задачу. Файл перечитывается на каждом запросе
  задач (дёшево; правка применяется без вотчера), о проблемах одного и того же текста говорится
  один раз.
- **Группы build/test** (#1527, `browser/taskGroups.ts` — `_runTaskGroupCommand` эталона): Run Build Task и Run
  Test Task берут задачу по порядку: configured-задача, чей глоб `isDefault` подошёл активному файлу (несколько —
  пикер из них) → единственный configured-дефолт (`isDefault: true`; провайдеры ещё не спрошены) → единственный
  дефолт среди всех задач группы, с задачами расширений → пикер (дефолтов, если их несколько, иначе всей группы).
  Задачи с `hide` в этом пикере есть, как у эталона. **Отступления:** глоб, не подошедший файлу, дефолтом не
  считается (эталон запускает такую задачу, если она единственная с `isDefault`); задача без глоба рядом не
  отменяет пикер из нескольких подошедших; глоб действует для файлов своей папки, у задачи файла воркспейса —
  любой. Пустой пикер ведёт в Configure Default Build/Test Task (ниже). Безусловный аккорд —
  `Ctrl+K Alt+B`: `Ctrl+K B` — Run and Debug, а `Shift+B` legacy-терминал от `B` не отличает.
  Демо — `e2e/scenarios/buildTask.scenario.ts`.
- **Несколько папок** (окно из `.code-workspace`): источники — `.diode/tasks.json` каждой папки и блок
  `tasks` файла воркспейса, у каждого свои `inputs`; ошибка одного файла не прячет задачи остальных.
  Описание строки пикера — имя папки (у задачи файла — имя файла), с `detail` — `папка • detail`;
  терминал — `build (backend)`, строка запуска — `Executing task in folder …`. `cwd`, `inputs` и
  `${workspaceFolder}` — папки задачи. У задачи файла и у задачи расширения со scope `Workspace`
  папки нет: без `cwd` она бежит в первой, а `${workspaceFolder}` без имени при нескольких папках —
  ошибка резолвера. Запись-кастомизация действует на задачу своей папки, запись файла — на задачи
  первой папки и задачи без папки. `preLaunchTask` ищет задачу в папке своей конфигурации, задачу расширения без папки — из любой
  (`debugTaskRunner.ts`). Configure Task открывает файл самой задачи, а для строки файла и
  задачи без папки спрашивает папку. Демо — `e2e/scenarios/multiRootTasks.scenario.ts`.
- **Переменные** — общий резолвер `services/configurationResolver/` (им же пользуется отладка),
  раздел «Резолвер переменных» ниже. Задачи — как `_acquireInput` эталона: перед стартом `TaskService` отдаёт
  `resolveWithInteraction` то, что подставляет система задач (`variableSourcesOf` рядом с `launchOf`:
  команда с опциями, определение, `filePrefix` инлайн-матчеров; секция `tasks`, `inputs` — из
  tasks.json, читается только при встрече `${input:…}`); каждый `${input:…}` и `${command:…}`
  спрашивается один раз, отмена любого — отмена запуска (без ошибки). Система задач получает в
  контексте `resolve` (строка или JSON-дерево) — подстановку с этими значениями, остальное (имена
  матчеров из реестра) — без взаимодействия. Задача, которая уже бежит (`getRunning`), ничего не
  спрашивает: решает её `instancePolicy`. Rerun — новый запуск последней задачи; без `reevaluateOnRerun` —
  с прежними значениями переменных (`TaskRunAnswers` в `lastRun`).
- **Зависимости** (#1529; `browser/taskTreeRun.ts` — `_executeTask` эталона, разбор — `dependenciesFrom`):
  `dependsOn` (метка, определение или их массив) и `dependsOrder` есть только у записей tasks.json, в том числе у
  кастомизации задачи провайдера; задача без `command` — составная (`isCompositeTask`), расширениям она уходит без
  `execution`. `TaskTreeRun` живёт один запуск: ищет зависимость в файле, где она записана, потом среди задач
  провайдеров его папки и задач расширений без папки (`resolveDependency`; не нашлась — сообщение эталона в `Tasks`,
  вывод показывается, остальные бегут), общую зависимость двух веток запускает раз, уже бегущую — ждёт. По умолчанию все
  сразу, при `sequence` — по очереди до первого ненулевого кода; ненулевой код любой — код родителя, его команда не
  запускается. Фоновая зависимость готова на конце цикла (`whenReady`; бегущая между циклами — сразу), без
  фонового матчера — на выходе; вышедшая посреди цикла — тоже «готова», как у эталона. Пока зависимости
  бегут, родитель активен без терминала (`runAfter`, `isWaiting`): Terminate его не берёт, а Restart отвечает «Failed to
  terminate and restart task …», как у эталона. События родителя — `dependsOnStarted` на каждую запущенную зависимость
  и `end` без терминала, если своей команды не было. Переменные дерева общие (`VariableAnswers` резолвера):
  `${input:…}` спрашивается раз, отменённый ввод в дереве — успех без запуска (`exitCode: 0` эталона). Цикл —
  «There is a dependency cycle. …», все задачи на нём не бегут (сводка без кода). **Отступления:** цикл ищется по
  графу ожиданий, а не по предкам, — две параллельные зависимости друг от друга у эталона ждут вечно;
  параллельные зависимости с общим вводом спрашивают его один раз (эталон — каждая); переменные общие у задач
  одной папки и одного файла `inputs`, а не у всего дерева (у эталона `${workspaceFolder}` одной папки достаётся
  задаче другой); `dependsOrder` кастомизации действует (эталон его теряет); `end` приходит и после упавшей
  зависимости. Демо — `e2e/scenarios/taskDependsOn.scenario.ts`.
- **Исполнение** (`browser/terminalTaskSystem.ts`): шелл по умолчанию — `DefaultShellResolverDIToken`
  (`getSystemShell`; шов в `terminal/common`, потому что имя шелла нужно до создания терминала),
  `-c` + командная строка `_buildShellCommandLine` с таблицей экранирования эталона; процесс —
  исполняемый файл с аргументами. «Executing task: …» (`formatMessageForTerminal`) при `echo`.
  Терминал задачи — `waitOnExit` (`getWaitOnExitValue`): после выхода печатает код выхода и
  «Terminal will be reused by tasks, press any key to close it.» и ждёт; **честный reuse** (В5):
  ждущий терминал перезапускается на месте `TerminalService.relaunchInstance` — `dedicated` берёт
  свой, `shared` — свой или последний освободившийся той же `presentation.group`, `new` — всегда
  новый; `clear` стирает вывод. События — в порядке эталона: Start → Active → ProcessStarted →
  ProcessEnded → Inactive → End (+ Terminated, если терминал закрыли), плюс `changed` на смену
  набора бегущих. `reveal` always/silent (показать при коде ≠ 0)/never, `focus`. Терминал задачи,
  перенесённый в editor area, показывается своей вкладкой (`TerminalEditorService.reveal`, фокус —
  только при `focus`), панель не трогается — как `revealTerminal` эталона; новый терминал задача
  всегда создаёт в панели. **Отступление** (#814): silent-при-ошибке и Show Running Task тоже
  editor-aware, у эталона они зовут `showPanel` вслепую.
- **Матчеры проблем** (#808; `common/problemMatcher.ts` + `common/problemCollectors.ts` — перенос
  `problemMatcher.ts`/`problemCollectors.ts` эталона): модель, разбор inline-матчера tasks.json
  (сообщения эталона в лог `Tasks`, битый матчер пропускается, задача остаётся), встроенные паттерны и
  матчеры эталона дословно. В `ITask.problemMatchers` — имя (как написано, с `$` или без) или
  разобранный объект; имя разрешается при запуске (`_resolveMatchers`: неизвестное — «Problem matcher
  … can't be resolved» в лог), в `filePrefix` подставляются переменные задачи. Секция ОС заменяет
  `problemMatcher` задачи; кастомизация провайдерской задачи перекрывает его матчеры целиком. Обычная
  задача с матчерами получает `StartStopProblemCollector` (стратегия Clean): строки терминала задачи
  (`onLineData` сессии терминала — `LineDataEventAddon` эталона в `XtermSurface`: перенесённые строки
  склеены, без escape-последовательностей; шелл и pty `CustomExecution` одинаково) идут в матчеры по
  очереди, маркеры ресурса уходят в `MarkerService` под `owner` матчера, когда вывод перешёл к другому
  ресурсу, остальное — на выходе. Ресурсы, где у этих owner'ов были маркеры до запуска и которые вывод
  не упомянул, к выходу очищаются (с учётом `applyTo`: открыт ли документ — модель текстового файла
  в редакторе). Выход процесса у терминала ждёт разбора всего вывода до него (последняя строка без
  перевода — тоже строка), а события конца задачи (ProcessEnded…End) — доставки маркеров. Terminate
  и закрытие терминала оставляют найденное. `presentation.revealProblems`: `always` — Problems вместо
  терминала на старте, `onProblem` — Problems на выходе, если было совпадение; `reveal: silent`
  показывает терминал и при ошибках (severity ≥ Error) в выводе с кодом 0. **Отступления:** в tasks.json
  неизвестное имя матчера не ошибка разбора («Invalid problemMatcher reference» эталона), а сообщение
  при запуске; `Severity` эвристика Windows (`#77475`, длиннее сообщение — заменяет) не перенесена.
- **Фоновая часть матчера** (#1520): `background` (`activeOnStart`, `beginsPattern`, `endsPattern`),
  устаревшие `watching` и пара `watchedTaskBeginsRegExp`/`watchedTaskEndsRegExp` становятся
  `IProblemMatcher.watching`; паттерн без `file` получает `file: 1`, как у эталона, даже если группа 1 —
  не файл. `WatchingProblemCollector` (`common/problemCollectors.ts`) режет вывод на циклы: `aboutToStart()`
  начинает цикл матчерам с `activeOnStart`; строка начала внутри цикла и строка конца вне его — обычные
  строки. Начало цикла **только запоминает**, что чистить (ресурс из группы `file` или все ресурсы owner'а),
  и забывает найденное раньше; маркеры не упомянутых снова ресурсов уходят на конце цикла. `onDidStateChange`
  отдаёт начало и конец (с именованными группами строки конца), `done()` убирает маркеры вотчера.
  **Отступления:** предупреждение об устаревшем `watching` пишется в лог `Tasks` (у эталона —
  `deprecationMessage` схемы tasks.json, схемы у нас нет); обход `onModelRemoved` (повтор строк цикла при
  закрытии файла) и события `onDidFindFirstMatch`/`onDidFindErrors`/`onDidRequestInvalidateLastMarker` не
  перенесены.
- **Фоновые задачи** (#1522, `TerminalTaskSystem.watchProblems`): `isBackground`-задача с фоновым матчером
  получает `WatchingProblemCollector` на строках терминала. Своего Active у фоновой задачи нет: Active — начало
  цикла, Inactive — конец (с `activeOnStart` первый Active идёт перед Start); `getBusyTasks()` — задачи, у которых
  сейчас открыт цикл, и все нефоновые. Маркеры последнего ресурса доставляются и посреди цикла, если вывод молчит
  3 с (`forceDelivery`). Когда закрылся последний открытый цикл и в нём были ошибки (не предупреждения):
  `revealProblems: onProblem` открывает Problems, иначе `reveal: silent` показывает терминал. Выход процесса —
  ProcessEnded, по Inactive на каждый незакрытый цикл, End; доставленные маркеры уходят вместе с вотчером, а
  недоставленные маркеры последнего ресурса остаются, если до цикла у него маркеров не было, — как у эталона. Матчер без фоновой части — «Task … is a
  background task but uses a problem matcher without a background pattern» в лог `Tasks`. **Отступления:** такой
  матчер маркеров не собирает (решение issue; эталон собирает), и вывод `Tasks` сам не открывается; Problems открывается без фокуса, как у
  обычных задач (эталон на конце цикла его забирает); при нескольких
  фоновых матчерах задача занята до конца последнего цикла (у эталона — до конца первого); именованные группы
  строки конца не становятся переменными `taskVar:`; событий `ProblemMatcherFoundErrors`/`Ended` нет.
- **`preLaunchTask` на фоновой задаче** (#1524, `debug/browser/debugTaskRunner.ts`, как у эталона): сессия
  стартует на первом Inactive задачи; уже бегущая задача ждётся, только если занята (`getBusyTasks`). ProcessEnded
  без кода выхода (терминал закрыл пользователь) приходит раньше Inactive и отменяет старт. Процесс, вышедший сам
  посреди цикла, — тоже Inactive: код выхода не учитывается, решают маркеры. Запуск зависимости (`dependsOnStarted`) —
  уже начало. Задача, не ставшая Active за 5 с
  (нефоновая — за 10 с) после старта терминала, — ошибка «The task '…' has not exited and doesn't have a
  'problemMatcher' defined…», сама задача продолжает работать. **Отступление:** конфигурации compound'а с общей
  задачей ждут один её запуск (`pendingRuns`); эталон запускает её повторно, потому что до появления терминала
  задача у него ещё не активна.
- **Матчеры из расширений** (#809; `common/problemMatcherRegistry.ts` — `ProblemPatternRegistry` и
  `ProblemMatcherRegistry` эталона в одном классе, экземпляр держит `TaskService`):
  `contributes.problemPatterns` и `contributes.problemMatchers` всех расширений окна. Регистрирует их
  `bindExtensionTasks` из каталога расширений — статический вклад манифеста, расширение не
  активируется. Сначала паттерны всех расширений, потом матчеры (`deps` эталона): матчер может
  ссылаться на паттерн другого расширения (`"pattern": "$tsc"`) и на `base` — встроенный или
  зарегистрированный раньше. Невалидный вклад — сообщения эталона в лог `Tasks` с id расширения
  (`Invalid problem pattern. The pattern will be ignored.` + JSON паттерна; у матчера — тексты
  `ProblemMatcherParser`), остальные регистрируются. Любое сообщение парсера паттерна делает паттерн
  невалидным: у эталона все они — `error`. Совпадение имени со встроенным или с вкладом раньше —
  **последний выигрывает** (`add` эталона пишет в тот же словарь); порядок — порядок списка
  расширений окна. Пока реестр не готов, `getWorkspaceConfiguration` (разбор tasks.json: `base` и
  `$pattern` inline-матчера) и `run` ждут `onReady()`, как `_computeWorkspaceFolderTasks`/
  `_executeTask` эталона, — матчер не теряется с «can't be resolved». Матчеры из расширений годятся в
  tasks.json, в задачах провайдеров и как `base`. **Отступление:** дельты удаления нет — набор
  расширений статичен на жизнь окна, удалённое или выключенное расширение пропадает из реестра после
  перезагрузки окна (у эталона `delta.removed` удаляет имя и у встроенного матчера с тем же именем).
  `$tsc` объявлен в манифесте `extensions/diode-lsp-typescript` дословно по
  typescript-language-features эталона (паттерн `tsc`, матчер `tsc`: owner `typescript`, source `ts`,
  `applyTo: closedDocuments`, `fileLocation: ["relative", "${cwd}"]`); `$tsc-watch` — тоже дословно,
  `$tsgo-watch` не перенесён. Код маркера — как у эталона, число без `TS` (`2322`).
- **Сервис** (`browser/taskService.ts`): списки (tasks.json + провайдеры с таймаутом 5 с,
  `task.autoDetect`, `when` типа из `contributes.taskDefinitions`), запуск с `task.saveBeforeRun`
  (`prompt` — модальный `DialogService.confirm`, как `dialogService.confirm` эталона; безымянные
  буферы не сохраняются — Save As посреди запуска задачи не открываем), политика повторного
  запуска (`instancePolicy`: prompt — пикер «Select an instance to terminate», terminateNewest/
  Oldest — перезапуск, warn, silent), Rerun (редакторы сохраняются всегда; нечего — Run Task),
  Restart (задача tasks.json — в нынешнем виде файла), Show Running Tasks, ключ `taskRunning`
  (сервис выставляет его сам на каждом событии системы задач, а не опросом на нажатии), ключи
  `shellExecutionSupported`/`processExecutionSupported`/`customExecutionSupported` — всегда `true`
  (в эталоне их ставит node-хост расширений через `registerSupportedExecutions`; без них тип
  `hardhat` с `"when": "shellExecutionSupported"` не попадал в Run Task).
  Ошибки разбора tasks.json (не предупреждения) — строкой в лог `Tasks` и тостом эталона «There
  are task errors. See the output for details.» с «Show Output» (панель Output на канале Tasks),
  один раз на текст файла.
  Активатор провайдеров, типы задач и мост pty `CustomExecution` ставит проводка extension host'а
  (`bindExtensionTasks`) — без неё сервис работает с одним tasks.json.
- **Пикер Run Task** (`browser/taskQuickPick.ts`): первый уровень — configured и по строке на тип
  (`$(folder) <type>`) + «Show All Tasks...», второй — задачи типа + «Go back ↩». Разделителей
  групп у нашего quick pick нет — подпись группы («configured»/«contributed») стоит подсказкой
  справа у первой строки группы; `detail` (`task.quickOpen.detail`) идёт не второй строкой, а в
  описание строки. Кастомизации стоят в «configured» по подписи, задачу провайдера под ними
  ищут только по выбору (первый уровень провайдеров не опрашивает, как эталон с `ConfiguringTask`).
  Своих задач нет — строка «Configure a Task» (ведёт в Configure Task).
- **Configure Task** (`browser/configureTask.ts`, `_runConfigureTasks` эталона): пикер всех задач
    - «Create tasks.json file from template» / «Open tasks.json file», пока своих нет. Своя (или
      кастомизированная) задача — tasks.json открывается кареткой на её записи; задача провайдера —
      её кастомизация (`customizationEntryOf` ≈ `_createCustomizableTask`) дописывается в конец `tasks`
      и файл открывается на ней; строка файла — шаблоны эталона (`common/taskTemplates.ts`: MSBuild,
      maven, .NET Core, Others; табы → пробелы по `editor.insertSpaces`/`tabSize`). Правка текста —
      `common/tasksJsonEdits.ts`: запись вставляется перед `]` руками, а не `modify` jsonc-parser — тот
      переформатировал бы соседнюю запись и унёс бы её хвостовой комментарий; остальной текст файла
      не меняется. Битый файл — предупреждение эталона, открытый с несохранёнными правками — ошибка
      эталона, файл не пишется; чистый открытый перечитывается сразу после записи.
- **Configure Default Build Task / Configure Default Test Task** (#1528, `browser/configureDefaultTask.ts` —
  `_runConfigureDefaultBuildTask`/`…TestTask` эталона): пикер всех задач (нет ни одной — Configure Task), первым —
  текущий дефолт группы (`currentDefaultTask`: задача, чей глоб подошёл активному файлу, иначе единственная с
  `isDefault: true`) с подписью «… is already marked as the default build task». Выбранная получает
  `{kind, isDefault: true}`, прежняя понижается до строки группы, каждая — в файле своей папки (или файле
  воркспейса); задаче расширения без записи дописывается кастомизация. Выбран сам текущий дефолт с записью —
  файл просто открывается. Файл открывается после обеих правок: понижение может сдвинуть строки. У записи меняется только `group`
  (`setTaskEntryGroup`), в одну строку — так значение подходит записи любой раскладки. **Отступления:** эталон
  переписывает запись целиком и дописывает ей `problemMatcher: []`; текущий build-дефолт он ищет среди дефолтов
  всех групп, а test-дефолт — первый с любым `isDefault`, даже с неподошедшим глобом; не удалась первая запись —
  прежний дефолт не трогаем; пикер показывается и при единственной задаче с `task.quickOpen.skip`.
- **Команды** (`browser/taskActions.ts`): `workbench.action.tasks.{runTask,reRunTask,restartTask,
terminate,showTasks,configureTaskRunner,configureDefaultBuildTask,configureDefaultTestTask}` с заголовками палитры эталона и аргументами (`runTask` —
  подпись или определение `{type,…}`, `terminate` — `'terminateAll'`); меню Terminal меню-бара
  (новое: New Terminal, Run Task..., Show Running/Restart/Terminate — последние гаснут без
  `taskRunning`, Configure Tasks..., Configure Default Build Task...).
  Команда кончается запуском, а не задачей.
- **Статус-бар** (`browser/taskStatusBarContribution.ts`): `$(tools) N` бегущих, id
  `status.runningTasks`, клик — Show Running Tasks; подсказок у записей статус-бара нет. Там же прогресс
  «Building...» (#1530) — `ProgressService` с местом `window` и `command` (клик — Show Running Tasks): виден, пока
  среди `getBusyTasks()` есть задача группы `build` хотя бы с одним матчером — фоновая на время цикла, обычная от
  старта до выхода. **Отступление:** эталон считает события Active/Inactive и на Terminated обнуляет счётчик, то
  есть закрытие одной из двух сборок гасит прогресс; у нас он живёт до конца последней. Из нескольких прогрессов
  окна виден последний начатый, как у эталона: долгая сборка не заслоняет то, что началось во время неё.
- **Настройки** — узел `workbench/common/configuration/tasksConfiguration.ts` (центрально, как
  остальные узлы фич — см. [таблицу долга](../../TODO/VscodeStructureFollowUps.md#где-канон-состав-фичи-ещё-не-выполнен)).

**Отступления от эталона** (сверх «не входит» трекера): нет workspace trust — Run Task ничего не
спрашивает; задача расширения со scope `Workspace` в окне воркспейса принадлежит воркспейсу, а
`${workspaceFolder}` без имени у неё и у задачи файла воркспейса — ошибка (эталон молча берёт первую
папку для обеих); reuse терминала только между задачами одного
вида исполнения (шелл/процесс ↔ `CustomExecution` — новый терминал); задачи tasks.json получают id
по метке, а не uuid; на Windows аргументы шелла уходят массивом (у эталона для cmd/powershell —
одной строкой); пикер второго уровня на время загрузки провайдеров (до 5 с) не показывается —
busy-состояния (`picker.busy` эталона) у нашего quick pick нет; `markdownDescription` настроек —
обычным `description` (реестр настроек markdown-описаний не знает). Configure Task: кнопки-шестерёнки
«Configure Task» у строк Run Task нет (кнопок у строк нашего quick pick нет); выделения у редактора
нет — запись показывается кареткой в её начале и прокруткой к ней (по центру, если видна не вся); кастомизация задачи провайдера
без папки пишется в tasks.json выбранной папки (у эталона — ничего не делает); файл без задач
получает ключи шаблона `modify`'ем поверх своих ключей (у эталона — `updateValue('tasks', …)`).

## Резолвер переменных (`services/configurationResolver/`)

Перенос `IConfigurationResolverService` эталона, `ConfigurationResolverServiceDIToken`:

- `common/configurationResolverExpression.ts` — обход строки или JSON-дерева (значения и ключи на
  любой глубине), `${…}` со сбалансированными скобками; подставленное значение сканируется снова, но
  не на ту же переменную (`${env:A}` = `${env:A}` не зацикливается).
- `common/variableResolver.ts` — синхронный `evaluateSingleVariable`: все переменные эталона
  (`workspaceFolder[:имя]`, `workspaceFolderBasename`, `cwd`, `env:`, `config:`, `userHome`, файл
  редактора и его части, `fileWorkspaceFolder[Basename]`, `fileDirnameBasename`, `lineNumber`,
  `columnNumber`, `selectedText`, `execPath`, `execInstallFolder` (папка бинаря),
  `extensionInstallFolder:id`, `pathSeparator`/`/`), тексты отказов дословно. Неизвестная,
  `${command:}` и `${input:}` без значения — как есть.
- `browser/configurationResolverService.ts` — снимок окна (активный файловый редактор, папки,
  настройки, окружение) и взаимодействие: `${command:id}` — `CommandRegistry` с конфигурацией
  аргументом (алиасы — `variables`), строка или отмена; `inputs` — `promptString` (quick input,
  `password`), `pickString` (дефолт первым с «(Default)», опция `{label, value}` → `label: value`),
  `command`. Последние 5 значений — в состоянии воркспейса (`configResolveInputLru`, ключ
  `секция.id`, пароль не запоминается) и становятся значением по умолчанию; поля ввода разных
  резолвов идут по очереди. Расширения (`extensionInstallFolder`) подключает модуль хоста расширений
  (`setExtensions`).
- Отступления: `inputs` передаёт вызывающий (наш tasks.json сервис задач читает сам, а не секцией настроек, у
  эталона пятый параметр — `ConfigurationTarget`); нет `contributeVariable` (`${defaultBuildTask}`,
  `taskVar:`) и `resolveWithEnvironment` — пока без потребителя; ключи платформ (`windows`/`osx`/
  `linux`) резолвер не применяет — задачи применяют их при разборе; добавлен синхронный
  `resolveWithValues` — `VariableResolver` системы задач эталона.
