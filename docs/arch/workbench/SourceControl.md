# Source Control и граф коммитов

Часть справочника по слою Workbench — модель слоя и каноны в [../Workbench.md](../Workbench.md).
Открытое — [../../TODO/SourceControl.md](../../TODO/SourceControl.md).

Вьюлет Source Control повторяет VS Code: группы ресурсов, stage/unstage/discard (в т.ч. по
множественному выделению), commit input box, sync/branch/stash/remote-операции, меню «⋯» с подменю,
статус-бар, живое слежение, прогресс операций и секция GRAPH. Одно репо, без clone/init/мультирепо.
Номенклатура команд (`git.*`, титулы, `when`) и меню — по эталону; источник правды — `SCM_ACTIONS` и
регистрации меню в `contrib/scm/browser/`.

## Рамка

- **Репозиторий окна один — первой папки воркспейса, у которой он есть** (`WindowRepository` в `extensions/git/main.ts`;
  окно на несколько — [#1470](https://github.com/diode-editor/diode/issues/1470)). Папки проверяются по порядку,
  репозиторий может лежать и выше папки (отступление от `git.openRepositoryInParentFolders: prompt`: открывается молча).
  Он держится, пока в воркспейсе есть его папка или другая папка того же репозитория, — добавленная раньше него папка
  его не сменит. Ушёл — берётся следующий: прежний `GitDecorations` снимается целиком (команды, декорации, схема `git:`,
  вотчеры), ядру уходит `null` по трём каналам, и поднимается новый. Файлы остальных репозиториев — без декораций и полос.
- **Команда принадлежит репозиторию, в котором начата** (`boundToRepository` на списке в `scmActions.ts`): пока открыт
  пикер или диалог, репозиторий мог смениться. Операция везёт `root` из repo-state, расширение отказывает чужому
  (`unavailable`), а ответ, пришедший после смены, ядро не применяет — ни сообщения в поле коммита, ни «Publish branch?».
- **Все user-facing `git.*`-команды живут в ядре** (`CommandAction` в `SCM_ACTIONS` → `WORKBENCH_ACTIONS`):
  пикеры и диалоги — в ядре. Расширение `extensions/git` регистрирует только приватные мосты
  `diode.git.*` (одноимённая регистрация невозможна — `CommandRegistry` перезаписывает по id).
  Транспорт — приватные двусторонние команды, `scm`-неймспейс `vscode.d.ts` не раскомментирован.
- **Refresh** (`git.refresh` — кнопка ⟳ в заголовке CHANGES и палитра, `scm.graph.refresh` — кнопка GRAPH) —
  op `refresh` диспетчера `diode.git.op`: сам git не зовёт, работу делает общий `refreshAll` в конце
  очереди (взведённый debounce watcher'а сбрасывается). Промис резолвится после публикации changes,
  repo-state и лога, поэтому спиннер держится до конца; секцию для спиннера задаёт вызывающий (`viewId`
  у `runGitOp`/`withGitProgress`).
- **Мосты**: мутации staging (`diode.git.stage/unstage/clean` — списки uri), семантический диспетчер
  `diode.git.op {op, params, root?}` (не generic-exec: argv собирает расширение), запросы
  `diode.git.query {kind: refs|stashes|remotes}` для пикеров, push-каналы `diode.scm.publishChanges`
  (+`group`), `diode.scm.publishRepoState`, `diode.scm.publishLog`. В окне без репозитория расширение шлёт по всем трём
  `null`: ядро держит последнее присланное, и без этого после смены или закрытия папки оставалась бы прежняя ветка.
  Полосы пересчитывает приход и уход провайдера схемы `git` (`QuickDiffService`) — во всех видимых редакторах и без
  кэша прочитанных оригиналов.
- **Результат операции** — envelope `{ok:true} | {ok:false, kind, message, stderr}` с классификацией по
  stderr: `auth | conflict | dirty-worktree | push-rejected | no-upstream | not-merged | git-error`.
  Реакции — единый хелпер ядра: `auth` → «git не может спросить credentials в фоне — настройте
  credential helper / ssh-agent»; `push-rejected` → «Pull now?»; `no-upstream` → «Publish branch?»;
  `conflict` → notice, файлы в Merge Changes; `git-error` → notice + stderr в Output. Сетевые вызовы —
  `GIT_TERMINAL_PROMPT=0`, timeout 60 с.
- **Мьютекс мутаций в расширении** — фоновый `git status` тоже пишет index, без мьютекса —
  гонки `.git/index.lock`; после каждой операции — немедленный refresh.
- **Repo-state → when-ключи** `gitHasRepo, gitHasRemotes, gitHasUpstream, gitMerging, gitRebasing,
  gitDetached` — из `git status --porcelain=v2 --branch` + fs-проверок (`MERGE_HEAD`,
  `rebase-merge|rebase-apply`, `CHERRY_PICK_HEAD`).
- **Группы ресурсов**: porcelain `xy` → 0..2 записей по группам `merge | index | worktree | untracked`
  (MM — в двух; unmerged-коды → merge; `??` → untracked). Порядок и заголовки как в VS Code: Merge
  Changes → Staged Changes → Changes, пустые скрыты. Своего заголовка `untracked` не получает — идёт под
  «Changes» (как `git.untrackedChanges: mixed`), но id группы в протоколе остаётся: по нему discard
  выбирает `git clean` вместо `git checkout`, он же — в id строки.
- **Инлайн-кнопка строки одна — Open File**: раскрывается на строке под мышью или под курсором
  сфокусированного списка (`LIST_ROW_ACTIVE_STATE`), в покое отдаёт колонки имени. Stage/unstage/discard
  инлайн-кнопок нет — осознанное отклонение: те же действия есть в контекстном меню и палитре.
- **Space на файле — stage/unstage** (отступление: в VS Code это `list.toggleExpand`, открывающий
  файл; у нас — как в lazygit). Приватная команда `diode.scm.toggleStage` без заголовка в палитре,
  keybinding `space` при `focusedView == 'workbench.scm.changes' && listFocus` — регистрирует
  `ChangesComponent`. Группа строки под курсором задаёт направление (Staged → unstage, иначе stage),
  выделение с курсором внутри фильтруется по этой группе. Курсор сразу уходит на следующий файл той же
  группы в порядке показа (нет — на предыдущий), refresh держит его по id; опустевшая группа — курсор
  на ближайшей строке той же позиции. Нажатия идут очередью: `git.stage` выключен, пока идёт git-операция
  (`gitMutating`), и без очереди быстрый повтор терялся бы. На группе и папке Space сворачивает, как в эталоне.
- **Commit input box** — в теле view над списком (собирает `ChangesComponent`), безрамочный
  `InputElement`, черновик персистится (workspace-scope). Ctrl+Enter — commit; в legacy-терминалах он
  неотличим от Enter — команды доступны из палитры. **Action button** под полем — правила VS Code: есть
  изменения → Commit; чисто и нет upstream → Publish Branch; чисто и расхождение → Sync Changes ↓N ↑M;
  синхронно → Commit выключен; вне репозитория скрыта.
- **Id строк** (e2e-селектор `#id` матчит только `[A-Za-z0-9_-]`): `scmGroup-<group>`,
  `scmRow-<group>-<sanitized-path>`, `scmDir-<group>-<sanitized-path>`.
- **Open Changes — по группе строки**, как `getLeftResource`/`getRightResource` эталона
  (`openScmChange.ts`): Changes — index ↔ рабочее дерево, Staged — HEAD ↔ index (правая сторона —
  `git:`-снимок, только чтение; staged rename — HEAD по старому пути). `A` в Staged — слева пусто, `D` —
  справа пусто; untracked и Merge Changes открывают сам файл. Заголовок — `a.ts (Working Tree)`,
  `a.ts (Index)`, `a.ts (Deleted)`. Группа едет в команду вторым аргументом (Enter/клик, меню —
  `scmSingleResourceArgs`; палитра — строка под курсором): у MM-файла один uri в двух группах. Index
  ядро просит у расширения ref'ом `~` (`diode.scm.originalResource`), в git-uri он `""` (`git show :path`).
  Отступление от эталона: для `A`/`D` эталон открывает одну сторону без диффа, у нас — дифф с пустой.
  Uri вне набора изменений (вызов без группы) по-прежнему сравнивается с HEAD.
- **Упрощения:** stage конфликтного файла — без проверки маркеров (VS Code спрашивает); noVerify-семейство
  без гейта конфигом и Amend-вариантов; Signed-off отложен; Delete Remote Tag выбирает из локальных тегов.

## Граф коммитов (секция GRAPH)

Продуктовая рамка — Source Control Graph VS Code (страница на 50 коммитов, ref'ы «auto», команды
контекстного меню, семантические цвета); **отрисовка дерева** — порт pipe-модели lazygit: настоящие
переходы `╭ ╮ ╯ ╰ ─ │ ┬ ┴` вместо вертикальных полос SVG — в терминале читается только так.

- **Укладка — чистый модуль** `contrib/scm/common/commitGraph.ts`, дословный порт
  `pkg/gui/presentation/graph/{graph,cell}.go`: ни tuidom, ни DI, ни темы. Порядок шагов `getNextPipes`
  и трёх проходов `renderPipeSet` существенен (какая линия куда сдвинется, чей цвет победит). Гейт —
  фикстуры `graph_test.go`, перенесённые дословно (`commitGraph.{fixtures,render,pipes}.test.ts`, со
  сверкой стиля каждого символа). Единственное отличие — вместо ANSI-строки `IGraphLine {text, styles[]}`
  с именем токена темы на символ (красит `TextLabelElement.setCharStyle`).
- **Палитра** (`commitGraphPalette.ts`) — модель VS Code, не lazygit: цвет принадлежит **дорожке**. Линия
  к первому родителю наследует цвет продолжаемой линии, ветка целиком идёт одним цветом; новая дорожка
  берёт следующий из `scmGraph.foreground1..5` по кругу; коммит с текущей или remote-веткой перекрашивает
  свою дорожку в семантический цвет. У lazygit цвет — от автора (`md5 → HSL`): мимо системы тем, а без
  наследования линейная история вышла бы разноцветной.
- **Данные** — `diode.scm.publishLog` с `{commits, hasMore}`, коммит несёт `parents` (`%P`), `refs`
  (`%D`), `author`, `timestamp`; лог `--topo-order` (укладка ждёт потомков выше родителей). Ref'ы — режим
  `auto`: `git log HEAD [<upstream>]`, `--ignore-missing` — иначе исчезнувший upstream опустошал граф.
- **Страница** — `scm.graph.pageSize` (дефолт 50, 1..1000); предел держит расширение, следующая страница —
  операция `logLoadMore`. У git просим на коммит больше: лишний отвечает на «есть ли дальше» → `hasMore`
  → «Load More…». Авто-подгрузки по скроллу нет — осознанно.
- **Строка** — `[граф][бейджи refs][subject]`. Колонки sha нет: в сайдбаре ~30 хеш вытеснил бы тему
  (есть Copy Commit ID). Графика в колонку не выравнивается — текст идёт сразу за последней дорожкой
  строки, как в lazygit; ширина строки от выделения не зависит, текст не прыгает под курсором.
- **Секция ленивая.** Свёрнутый или скрытый GRAPH не стоит ничего: строк нет, укладка не считается, а
  расширению (`ScmGraphService.setActive` → операция `logSetEnabled`) сказано не запускать `git log` —
  иначе он уходил бы подпроцессом на каждое событие watcher'а (каждое сохранение). Опора —
  `ViewsService.isViewExpanded`/`onDidChangeViewExpanded`. Плюс pull-команда ядра
  `diode.scm.graphEnabled`, которую расширение спрашивает при активации: ядро может объявить состояние
  раньше, чем расширение поднялось, а перезапуск extension host'а обнуляет его память; `undefined` —
  «канал не поддержан», работать по-старому. Раскрытие строит секцию из накопленного снимка сразу, не
  ожидая расширения: следующая публикация может быть байт-идентичной, и ядро погасит её по подписи.
- **Команды на коммите** — точка `MenuId.ScmGraphContext` (аналог `scm/historyItem/context`), контекст
  `ScmGraphMenuContext {sha, shortSha, subject}`: Checkout (Detached), Create Branch/Tag, Cherry Pick,
  Revert Commit, Reset to Commit (пикер Mixed/Soft/Hard, hard — с подтверждением), Copy Commit ID/Message.
  Отклонения: Reset to Commit с тремя режимами и Revert Commit в графе VS Code отсутствуют.
- Демо — `e2e/scenarios/scmGraph.scenario.ts`; staging и commit input — функциональные e2e
  `e2e/scmStaging.functional.test.ts`, `e2e/scmCommit.functional.test.ts`; push/pull и пикеры —
  `extensions/git/git.integration.test.ts` с локальным bare-remote.
