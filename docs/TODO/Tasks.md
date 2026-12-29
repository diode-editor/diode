# Tasks — задачи (tasks) в Diode

Аналог задач VS Code: ядро редактора (`contrib/tasks/`, Run Task и соседи) и API
расширений `vscode.tasks`. Первая итерация — **только запуск**; problem matchers обычных задач —
#808. Устройство и отступления от эталона — [docs/arch/workbench/Tasks.md](../arch/workbench/Tasks.md),
провод — [docs/arch/Extensions.md](../arch/Extensions.md).

Эталон — `src/vs/workbench/contrib/tasks/` и `api/{common,browser,node}/*Task*.ts`
(`node scripts/vscode-ref.mjs`).

## Первая итерация — сделана (#572, `.diode/tasks.json` — #575)

- [x] S1 «Tasks: Run Task» — двухуровневый пикер: configured из `.diode/tasks.json`,
  затем по пункту на тип провайдера (`contributes.taskDefinitions`) → задачи типа, «Go back ↩»;
  «Show All Tasks...».
- [x] S2 задачи из `.diode/tasks.json` (2.0.0; каталог проекта Diode, `.vscode/` не читается): `type: shell|process`, `label`, `command`
  (строка | `{value, quoting}`), `args`, `options.cwd/env/shell{executable,args}`,
  `presentation`, `detail`, `isBackground`, `runOptions`, секции `linux`/`osx`/`windows`,
  глобальные `options`/`presentation`.
- [x] S3 Rerun Last Task (`workbench.action.tasks.reRunTask`; нечего — открыть Run Task;
  `runOptions.reevaluateOnRerun`).
- [x] S4 Terminate Task (пикер бегущих + «All Running Tasks», аргумент `'terminateAll'`),
  Restart Running Task, Show Running Tasks.
- [x] S5 вывод в терминале задачи: «Executing task: …», сообщение о коде выхода,
  «Terminal will be reused by tasks, press any key to close it.»; `presentation.panel`
  dedicated/shared/new — честный reuse терминала.
- [x] S6 запуск уже бегущей задачи — `runOptions.instancePolicy` (дефолт `prompt`:
  «Select an instance to terminate» → перезапуск).
- [x] S7 провайдеры: `tasks.registerTaskProvider`, `contributes.taskDefinitions`, `onTaskType:`.
- [x] S8 `tasks.executeTask`, `taskExecutions`, `onDidStart/EndTask`,
  `onDidStart/EndTaskProcess`, `TaskExecution.terminate()`, `fetchTasks`.
- [x] S9 `CustomExecution` на pty расширения.
- [x] Статус-бар `$(tools) N` бегущих задач (`status.runningTasks`).
- [x] Настройки: `task.autoDetect`, `task.saveBeforeRun`, `task.quickOpen.skip`,
  `task.quickOpen.detail`, `task.slowProviderWarning`, `task.verboseLogging`.

## Не входит (отложено — отдельными задачами)

Записано заранее, чтобы первая итерация не расползлась.

- [x] Группы `build`/`test` (#1527): Run Build Task (Ctrl+Shift+B, везде — Ctrl+K Alt+B), Run Test Task,
  `isDefault` — boolean или глоб по активному файлу.
- [x] Configure Default Build Task и Configure Default Test Task (#1528); сюда же ведёт пустой пикер группы.
- [x] `dependsOn` / `dependsOrder` (#1529): параллельно или по очереди, составная задача без `command`, фоновая
  зависимость готова на конце цикла.
- [ ] Автозапуск: `runOptions.runOn: folderOpen`, `task.allowAutomaticTasks`, Manage Automatic Tasks.
- [ ] История «recently used» в пикере (`task.quickOpen.history`).
- [x] `inputs` / `${input:…}` / `${command:…}` — общий резолвер `services/configurationResolver/` (#1137).
- [x] Configure Task (`workbench.action.tasks.configureTaskRunner`) и шаблоны tasks.json
  («Create tasks.json file from template»), «Configure a Task» в пустом Run Task.
- [ ] User Tasks (Open User Tasks), Open Workspace Tasks, кнопка «Configure Task» у строк Run Task.
- [ ] Rerun Task для активного терминала (`rerunForActiveTerminal`), Rerun All Running Tasks.
- [x] Записи tasks.json с типом провайдера (кастомизация задачи расширения) сливаются с задачей
  провайдера по ключу определения.
- [ ] `resolveTask` провайдера для такой записи, когда `provideTasks` задачи не дал (сейчас —
  ошибка эталона в лог `tasks`, задачи нет).
- [ ] `runOptions.instanceLimit` > 1 — одна копия задачи, лимит пишется предупреждением.
- [x] Мультирут (#1465): задачи каждой папки и блока `tasks` файла воркспейса.
- [ ] Импорт `.vscode/tasks.json` (вместе с настройками VS Code) — сейчас `.vscode/` не читается.
- [ ] Повторное использование терминала между задачами РАЗНЫХ видов исполнения
  (шелл/процесс ↔ `CustomExecution`) — у эталона так можно, у нас такая задача получает новый
  терминал.
- [ ] `task.quickOpen.showAll` (медленный одноуровневый пикер).
- [x] **Problem matchers обычных задач** (#808): встроенные матчеры эталона (`$msCompile`,
  `$lessCompile`, `$gulp-tsc`, `$jshint`, `$jshint-stylish`, `$eslint-compact`, `$eslint-stylish`,
  `$go`), inline-форма в tasks.json (полная схема, `base`, многострочный паттерн с `loop`), вывод
  терминала задачи построчно → маркеры Problems по мере вывода, стратегия Clean, `applyTo`,
  `presentation.revealProblems`.
- [x] Матчеры и паттерны расширений (`contributes.problemMatchers`/`problemPatterns`) и `$tsc` (#809):
  `$tsc` — в манифесте `diode-lsp-typescript`, оживают `$nvcc` (cpp), `$lessc` (less), `$node-sass` (scss).
- [x] Фоновая часть матчера (#1520): разбор `background`/`watching`/`watchedTask*RegExp`, сборщик
  `WatchingProblemCollector`, `$tsc-watch` в манифесте `diode-lsp-typescript`.
- [x] Фоновые задачи с матчером (#1522): Problems по циклам вывода, Active/Inactive и `getBusyTasks` по циклам,
  `revealProblems: onProblem` и `reveal: silent` на конце цикла с ошибками.
- [x] Прогресс «Building...» в статус-баре (#1530), пока работает задача группы `build` с матчером.
- [x] `preLaunchTask` на фоновой задаче (#1524): отладка ждёт конца цикла, а не выхода процесса; задача без
  фонового матчера — ошибка эталона через 5 с.
- [ ] Пикер матчера при запуске («Continue without scanning the task output») и
  `task.problemMatchers.neverPrompt` (решение человека 2026-10-24 — не сейчас).
- [ ] Show Task Log; события `ProblemMatcherStarted`/`FoundErrors`/`Ended` (у эталона `hasErrors`
  родителя учитывает зависимости).
- [ ] Хвост большого быстрого вывода теряется на выходе процесса (#808, тест
  `embeddedTerminalSession.lineData.test.ts`, `skip`): процесс напечатал ~100 КБ и сразу вышел — последние
  килобайты не доходят до `onData` node-pty (голый скрипт на node-pty теряет их в 1–2 прогонах из 40, и на 1.1.0,
  и на 1.2.0-beta.13 эталона; таймаут уничтожения сокета ни при чём). У нас чаще: главный поток читает pty
  медленнее, чем pty host VS Code. Выход сессии уже ждёт поздний вывод (`DataFlushTimeout` эталона), остальное —
  ниже нас (node-pty/ядро); разбирать, если упрётся в реальный lint большого проекта.

## Не будет (вне цели)

- Переподключение к задачам после перезагрузки окна (`task.reconnection`).
- Уведомление ОС о завершении задачи (`task.notifyWindowOnTaskCompletion`).
