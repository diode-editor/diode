# Флаки тестов и цена гейтов

Статус: `[ ]` открыта — живой список флаков и открытые ходы по цене полного прогона.

Как устроены гейты и почему они столько стоят — [docs/MUTATION.md](../MUTATION.md#цена-прогона-и-инкрементальный-режим)
и [docs/TESTING.md](../TESTING.md#прогон-сборка-воркеры-автоповтор-уборка).

## Порядок работы с флаком

Цель — флак копится в списке, а не стоит каждому следующему PR перезапуска CI.

1. **Поймал** (упал тест вне диффа, на соседних прогонах зелёный): `gh run rerun <run id> --failed`.
2. **Записал — в два места, прямо в `main`, без PR:**
   - `test-flakes.json` — файл от корня, полное имя `describe > … > it` (как в выводе vitest),
     `action: "retry"`, короткий `note` по-английски. Это и юнит-, и e2e-тесты; сценарий-демо —
     файл сценария и его `name` (`"file": "e2e/scenarios/regionFolding.scenario.ts"`,
     `"test": "region-folding"`), не слайс `scenarios-<N>.test.ts`. Флак только одной ОС —
     `"platforms": ["win32"]`. С этого коммита vitest (юнит и e2e) и dry run Stryker'а
     повторяют тест сами ([TESTING.md](../TESTING.md#список-известных-флаков-test-flakesjson-testutilsflaketestrunnerts));
   - строка в разделе [«Флаки»](#флаки) ниже — симптом, номер PR и ран. Уже есть — допиши новый ран:
     частота — главный довод, что чинить первым.

   `skip` вместо `retry` — только тесту, который храповики не держит (сеть, порог по стенке).
   Списком не лечатся падение в `beforeAll` и необработанная ошибка после теста — у таких в строке
   пометка «не в test-flakes.json».
3. **Видно, что жив:** прошедший с повтора тест печатает аннотацию `Known flake retried` в job `test`
   или `e2e`.
4. **Починил** — удали запись из `test-flakes.json` и строку отсюда в том же PR. Тест переименован —
   запись правится там же, иначе `testFlakes.test.ts` покраснеет.

## Флаки

Известные флаки юнит-набора и e2e; PR-диффом не задеты, `gh run rerun --failed` зеленит. Тесты
отсюда стоят в `test-flakes.json`, кроме помеченных.

- [ ] `workbench.nerdFont.test.ts`, «off: a folded region shows the Unicode chevron in the gutter»: в строках Explorer
  ещё стоят глифы Nerd Font (run 53078571595, PR #1602, дифф — `resolveTreeItem` деревьев расширений), предыдущий прогон
  того же PR и локальные зелёные. Тест ждёт перерисовку дерева фиксированные 30 мс и проверяет кадр без повтора; чинить —
  `vi.waitFor` вокруг `puaOnScreen`, как в соседнем тесте.
- [ ] Сценарий `debug-pre-launch-watch` (Ubuntu): `waitUntil(screen text predicate) timed out after 10000ms` на втором F5 — оба
  прохода run 52450524138 (PR #1587, дифф — строковый `shellArgs` терминала расширения), на `main` зелёный. Причина видна в
  канале Keybindings: сценарий ждёт только исчезновения `dap:stopped`, F5 приходит через 19 и 173 мс после Shift+F5, когда
  сессия ещё считается остановленной, и уходит в `debug.continue`, а не в `debug.start`. Чинить сценарий: перед вторым F5
  дождаться конца сессии, а не события адаптера.
- [ ] Сценарий `prettier-format` (Ubuntu): `waitUntil(screen text predicate) timed out after 60000ms`, первый проход
  run 52450524138 (PR #1587), второй зелёный; причина не разобрана.
- [ ] `compareActions.test.ts`, «an unmodified file gives a 'The files are identical' tab (US-11)»: уборка временного каталога
  упала с `ENOTEMPTY` в initial test run Stryker'а мутационного гейта (run 52435343821, PR #1587, дифф — строковый
  `shellArgs` терминала расширения); в job `test` того же рана зелёный. Тот же симптом — у `AppTestHarness.dispose` ниже.
- [ ] `extensionsInstall.functional.test.ts` (только Windows): `waitUntil(document predicate) timed out after 10000ms` в
  `openPage` — страница расширения не открылась за 10 с. Первый проход e2e: «US-11/12…» и «US-13…», второй: «US-14…» и
  «US-16…». Run 52007464020, PR #1558, дифф — inline completions под попапом; следующий прогон PR зелёный.
- [ ] `extensionHost.jsonLsp.validation.test.ts`, «`jsonc`: comments are allowed, a trailing comma is a warning»:
  `until(a marker "Trailing comma") timed out after 30000ms` в initial test run Stryker'а мутационного гейта (run
  51995627696, PR #1557, дифф — двойной клик по inlay hint); юнит-job предыдущего прогона зелёный на этом тесте.
  Соседний тест «`json`: comments and a trailing comma are errors», тот же симптом: job `test`, run 53175055247 (PR #1607, дифф — кнопки пунктов quick pick);
  мутационный dry run того же рана и предыдущий прогон PR зелёные.
- [ ] `debugBreakpointKinds.scenario.ts`, «debug-breakpoint-kinds» (только Linux): строка 86 (`await editor.waitForText((t) => t.includes("Pick the program to debug"));`)
  не дождалась за 10 с, на кадре статус-бар ещё с `dap:terminated` от первого запуска. Run 51263550667, первая попытка
  e2e (PR #1482, дифф — поиск по нескольким папкам); вторая попытка зелёная.
- [ ] `manageAccountPreferencesForExtensionAction.test.ts`, «a provider without accounts: upstream's message with Back…»:
  в `afterEach` уборка каталога данных (`rmSync` в `AppTestHarness.dispose`) упала с `ENOTEMPTY` под покрытием в CI
  (run 51256065831, PR #1482, дифф — поиск по нескольким папкам); предыдущий прогон того же PR зелёный. Похоже, кто-то
  ещё пишет в каталог во время удаления, так что упасть может любой тест на этом харнессе.
- [ ] `extensionHostModule.workspaceFolders.test.ts`, «a workspace opened while the settings are being reread wins over
  the old file's folders»: та же уборка в `AppTestHarness.dispose`, тот же `ENOTEMPTY` под покрытием в CI (run 52284551509,
  PR #1577, дифф — меню профилей в Test Explorer); два предыдущих прогона того же PR на этом тесте зелёные.
- [ ] `extensionHost.angular.embeddedHtml.test.ts`, «hover in the inline template: Angular's where it has one, HTML's on a
  static attribute»: `until(the MDN hover of class) timed out after 120000ms` в initial test run Stryker'а мутационного
  гейта (run 51153013357, PR #1478, дифф — безымянные воркспейсы); юнит-job того же рана зелёный.
- [ ] `extensionHost.textDocumentContent.test.ts`, «declares a scheme and serves content through a reverse request»:
  таймаут 5000 мс в initial test run Stryker'а мутационного гейта (run 51117646303, PR #1477, дифф — настройки папок для
  расширений). Первый запуск субпроцесса в файле, в одиночку 1,5 с; юнит-job того же рана зелёный.
- [ ] `workbench.output.test.ts`, «Ctrl+S with focus in Output saves the tab instead of going to Save As»: вкладка
  осталась изменённой дольше таймаута `vi.waitFor` по умолчанию («expected true to be false») в initial test run
  локального мутационного гейта на загруженной машине. PR #1448, дифф — текст Output-канала, сохранения не касается;
  отдельно и в `check:diff` зелёный.
- [ ] `debugContextMenus.app.test.ts`, «a frame: Restart Frame and Copy Call Stack, which copies every frame of the
  thread»: в буфере одна строка стека вместо всех фреймов («expected 1 to be greater than 2»), под покрытием на CI, все
  три попытки. Run 49797899391, PR #1427, дифф — `vscode.authentication`, отладки не касается; локально зелёный. Тест
  ждёт только первую строку буфера, а потом сразу требует весь стек — лечится ожиданием всего стека в `vi.waitFor`.
- [ ] `extensionHost.yaml.test.ts`, «anchors and aliases: symbols, Go to Definition, rename, a `$ref` link and Format
  Document»: в initial test run мутационного гейта ассерт получил `undefined` вместо строки («the given combination of
  arguments (undefined and string) is invalid»). Run 49794115888, PR #1427, дифф — `vscode.authentication`, YAML-сервера
  не касается; в юнит-джобе зелёный.
- [ ] `e2e/marketplace/marketplace.test.ts`, «mvllow.rose-pine@2.15.2 installs from the marketplace» (только Windows):
  таймаут 30000 мс на установке темы. Run 49104361112, PR #1397, дифф — набор через команду `type`, установки
  расширений и сети не касается; проверка только ставит тему, ввода в редактор нет.
- [ ] `ansible.scenario.ts`, «ansible» (только Linux): `waitUntil(screen text predicate) timed out after 30000ms` —
  тост Python-расширения «An Invalid Python interpreter is selected» ложится поверх hover ansible-lint и обрезает его
  текст. Run 47631781217 (обе попытки) и 47625568763 (первая), PR #1369, дифф — `StatusBarItem.color`, hover и тостов
  не касается; `main` зелёный. Лечится закрытием тостов перед hover в сценарии (`notifications.clearAll`) или ожиданием
  текста внутри `#hoverWidget`.
- [ ] `extensionHost.svelte.tsPlugin.test.ts`, «Enable on Svelte's question…»: `until(the TypeScript server) timed out
  after 90000ms` под покрытием в CI (run 46299587307, PR #1301, дифф — сниппеты в inline completions, TS-сервера не
  касается).
- [ ] `fileSink.test.ts`, «serializes Error with stack»: файл лога ещё пуст в момент чтения (`expected '' to contain
  '[ERROR]'`) под покрытием в CI (run 45790209222, PR #1273, дифф — заголовок Search, логирования не касается);
  `main` на той же базе зелёный. Видимо, запись не успела дойти до диска на нагруженном раннере.
  Тот же пустой файл у «writes formatted line per entry» и «appends args separated by tabs» (run 46153049458,
  PR #1279, дифф — разделители quick pick): оба в `test-flakes.json`. Четвёртый — «falls back to String() for
  non-serializable (circular) args» (run 50650820145, PR #1451, дифф — статус-бар), тоже в `test-flakes.json`.
  Пятый — «serializes Error without stack via name and message fallback» (run 50960234662, PR #1472, дифф — строки
  корней в Explorer), тоже в `test-flakes.json`.
  Пять тестов одного файла — повод разобрать саму запись `FileSink` в тестах, а не копить повторы.
- [ ] `e2e/sea-extensions.test.ts`, «boots with --user-data-dir…» (только Windows): `waitFor timed out after 30000ms`,
  на кадре меню и статус-бар с Hello Language, текста редактора нет. Run 51265229334 (PR #1483, дифф — Quick Open по
  нескольким папкам); во второй попытке прошёл, зато так же упал сосед «env.appRoot…»: его запись в `test-flakes.json`
  была без имени `describe` и `retry` не получала, исправлено.
- [ ] `cursorStyle.scenario.ts`, «cursor-style»: за 10 с не дождался `(3 selections)`. Run 53220342758 (PR #1610, дифф —
  закреплённые элементы Language Status, в сценарии не закреплено ничего), Windows, обе попытки e2e; в предыдущем
  ране PR зелёный, раз упал и локально на загруженной машине (кадр не разобран). Причина видна на кадре: пока слева
  висит `Initializing JS/TS language features…`, сегмент `Ln 3, Col 1 (3 selections)` не помещается в 140 колонок и
  прячется целиком (`layoutStatusBarRow`), а tsserver поднимается дольше 10 с. Чинить сценарий: дождаться конца
  инициализации до мультикурсора. Занесён в `test-flakes.json` (`retry`).
- [ ] `e2e/sea-extensions.test.ts`, «env.appRoot holds rg at VS Code's path…» (только Windows): `waitFor timed out
  after 20000ms`, на кадре только строка меню — workbench не отрисовался за 20 с. Run 49649925337 (PR #1424, дифф —
  активация `onFileSystem:` при открытии): обе попытки; предыдущий прогон того же кода (разница — комментарий) на
  Windows зелёный. Ещё раз — run 52512630051 (PR #1591, дифф — прогресс «Building...» в статус-баре): все
  повторы в обоих проходах. И run 53108842986 (PR #1604, дифф — подсказка code lens): так же, все повторы.
  И run 53202078272 (PR #1609, дифф — подсказки кнопок quick input): все повторы в обоих проходах. И runs 53211561531
  (`main`), 53220342758 (PR #1610). Улика: в сыром
  выводе PTY `appRoot-ok` в статус-баре есть, а на разобранном кадре — только меню, то есть приложение отрисовалось.
- [ ] `extensionsSearchFocus.scenario.ts`, «extensions-search-focus» (только Windows): `waitUntil(screen text predicate)
  timed out after 10000ms`, на кадре открытая страница расширения. Run 52512630051 (PR #1591), второй проход зелёный.
  Ещё раз — run 53108842986 (PR #1604, дифф — подсказка code lens), оба прохода: курсор стоял на Tab Setter, а Enter
  открыл страницу первой строки, Acme Sample.
- [ ] `kotlin.scenario.ts`, «kotlin» (только Linux): `waitUntil(screen text predicate) timed out after 180000ms` —
  за 180 с отладчик Kotlin (JVM) не встал на точку останова (`PAUSED ON BREAKPOINT`), hover, completion и F12 до
  этого прошли. Run 49088634562 (PR #1396, дифф — подсветка совпадений в completion): обе попытки e2e; на `main` так же —
  run 49063803589 (обе попытки) и 49071808375 (первая). Ещё повтор: run 52172998892 (PR #1569, дифф — авто-отступ при
  наборе), первый проход, перезапуск файла зелёный.
- [ ] `buf-lsp.scenario.ts`, «buf-lsp», и marketplace-проверка `bufbuild.vscode-buf` (только Linux): за 180 с нет
  волнистой линии от buf. Run 49876059778, попытка 2 (PR #1427, дифф — vscode.authentication): сценарий, обе
  попытки, `Failed to install buf: Error: Can't fetch release 'latest':` через 100 мс — ответ GitHub не OK, тихий
  `getSession("github")` уже отвечает сразу. Run 49637624449 (PR #1424): только проверка магазина, обе попытки; теперь и она в `test-flakes.json`. Run 46259453512 (PR #1289, дифф — сценарий rename-symbol): оба теста, обе попытки e2e;
  run 46201872433 (PR #1282): только проверка, вторая попытка зелёная; `main` зелёный. Run 51263550667 (PR #1482, дифф — поиск по нескольким папкам): сценарий, вторая попытка e2e, все три повтора, первая зелёная. Как vscode-buf 0.8.19 берёт
  бинарь (`out/src/state.js`, `github.js`): без `buf.commandLine.path` и `buf` в PATH — `GET
  api.github.com/repos/bufbuild/buf/releases/latest` с таймаутом 5 с, токен только из `GITHUB_TOKEN`/`GH_TOKEN`
  или входа в GitHub; шаг e2e в CI его не даёт, значит анонимно, 60 запросов в час на IP. Неудача — `Failed to
  install buf: …` в OUTPUT, сервер `LANGUAGE_SERVER_DISABLED`, всплывашка «Failed to install Buf CLI», без повтора.
  Оба теста, обе попытки через минуты — похоже на лимит, а не на таймаут. Run 48996529092 (PR #1388, дифф —
  фильтр автодополнения): marketplace-проверка, обе попытки; пост-мортем показал `Failed to install buf: Error: Can't
  fetch release 'latest'` — подтверждено, что падает скачивание бинаря, а не редактор. Если лимит — передать `GITHUB_TOKEN: ${{ github.token }}`
  в шаг e2e (права по умолчанию — чтение, репозиторий публичный); `buf` в PATH убрал бы проверяемый путь скачивания.
  Ещё повтор: run 52013673240 (PR #1557, дифф — двойной клик по inlay-подсказке): marketplace-проверка, оба прохода. Run 52034114339 (PR #1559, дифф — `lineComment`
  объектом): сценарий, все три повтора, и marketplace-проверка на перезапуске файла; re-run зелёный. Run 52327641974
  (PR #1579, дифф — иконки терминалов): оба теста, оба прохода; re-run зелёный. Run 53175055247 (PR #1607, дифф — кнопки пунктов quick pick):
  marketplace-проверка, первый проход; второй зелёный. Runs 53209468545 (`main`) и 53220342758 (PR #1610): она же, обе попытки.
  Marketplace-проверка не в `test-flakes.json`: имя её `it` строится из списка расширений, и `testFlakes.test.ts` не
  находит его в исходнике; в списке только сценарий.
- [ ] Marketplace-проверка `streetsidesoftware.code-spell-checker` (только Linux): «moving the cursor opened the
  closed Spell Checker panel again» — за 3 с после закрытия панели курсор на слове с ошибкой снова открыл WORDS WITH
  ISSUES. Run 47518733830 (PR #1362, дифф — Gradle for Java), первая попытка e2e, вторая зелёная. Повтор: run
  49876059778 (PR #1427, дифф — vscode.authentication), обе попытки одного прогона; тот же код на прошлом коммите
  ветки прошёл. Ещё повтор: run 50523845587 (PR #1442, дифф — `LogOutputChannel`). Ещё повтор: run 51449416701 (main, `0.24.0`), re-run зелёный. Ещё повтор: run 52026441253
  (PR #1557, дифф — двойной клик по inlay-подсказке): первый проход зелёный, упал перезапуск файла. Run 52034114339
  (PR #1559, дифф — `lineComment` объектом), оба прохода, re-run зелёный — упало шагом раньше: `waitUntil(screen text
  predicate) timed out after 10000ms` сразу после `workbench.action.closePanel`, курсор ещё в Ln 1, а панель на экране.
  Значит, дело не только в движении курсора. Ещё повтор: run 52172998892 (PR #1569, дифф — авто-отступ при наборе):
  первый проход зелёный, упал перезапуск файла, «opened the closed … again». Ещё повтор: run 52193374859 (PR #1571,
  дифф — `configureHandler` профилей тестов), оба прохода; предыдущий прогон той же ветки зелёный. Ещё повтор: run
  52659872414 (PR #1597, дифф — авто-отступ при вставке), оба прохода; предыдущий прогон той же ветки зелёный. Ещё повтор: run
  53054379992 (PR #1599, дифф — уровни каналов логов), оба прохода; предыдущий прогон той же ветки зелёный. Не в
  `test-flakes.json` по той же причине, что buf: имя `it` строится из списка расширений.
- [ ] Marketplace-проверка `vscjava.vscode-gradle` (только Linux): `waitUntil(screen text predicate) timed out after
  300000ms` (`e2e/marketplace/checks.ts:1819`) — за 5 минут в Gradle Projects не появился проект с Tasks, на кадре всё
  ещё Explorer. Run 52172998892 (PR #1569, дифф — авто-отступ при наборе): первый проход, перезапуск файла зелёный.
  Причина не разобрана. Не в `test-flakes.json` по той же причине, что buf.
- [ ] `inlayHintsLink.scenario.ts`, «inlay-hints-link» (только Linux): ``waitUntil(`left` underlined, `:` not) timed out
  after 10000ms``. Run 52172998892 (PR #1569, дифф — авто-отступ при наборе): первый проход, перезапуск файла зелёный.
- [ ] Marketplace-проверка `redhat.vscode-yaml` (только Linux): `fetch failed (Connect Timeout Error …)` на скачивании
  `.vsix` с open-vsx.org — сеть раннера. Run 52034114339 (PR #1559), первый проход; перезапуск файла зелёный.
- [ ] Marketplace-проверка `redhat.ansible` (только Linux): `waitUntil(screen text predicate) timed out after 60000ms`;
  на последнем кадре курсор на `ansible.builtin.copy` (Ln 5, Col 13), подсказки на экране нет. Run 52026441253
  (PR #1557, дифф — двойной клик по inlay-подсказке): первый проход, перезапуск файла зелёный. Ещё повтор:
  run 52151733802 (PR #1568, дифф — `TreeView.badge`), так же. Причина не разобрана.
  Не в `test-flakes.json` по той же причине, что buf.
- [ ] Marketplace-проверка `vscjava.vscode-java-test` (только Linux): `waitUntil(screen text predicate) timed out after
  120000ms` (`e2e/marketplace/checks.ts:529`) — прогон тестов начат («Test run at …» в TEST RESULTS), статус «Java:
  Ready», но дерево TEST стоит на «0/0 23ms», результатов нет. Run 51137496805 (PR #1477, дифф — настройки папок для
  расширений): первый проход зелёный за 18 с, упал перезапуск файла; сценарий `java-test` в том же прогоне зелёный.
  Повтор: run 51195489251 (PR #1479, дифф — `updateWorkspaceFolders`), оба прохода, дерево на «0/0 62ms»; сценарий
  `java-test` и та же проверка на Windows зелёные.
  Ещё повторы: run 51449416701 (main, `0.24.0`); run 51449456223 (PR #1491, дифф — workflow сайта), вторая
  попытка, — здесь упал и сценарий `java-test` («renders "java-test"», 420 с), третья попытка зелёная. Падает уже
  четвёртый раз за неделю — пора разбирать причину.
  Ещё повтор: run 52013673240 (PR #1557, дифф — двойной клик по inlay-подсказке): первый проход зелёный, упал
  перезапуск файла, дерево на «0/0 36ms». Ещё повтор: run 52151733802 (PR #1568, дифф — `TreeView.badge`), тоже только перезапуск.
  Ещё повтор: run 53175055247 (PR #1607, дифф — кнопки пунктов quick pick), только перезапуск, дерево на «0/0 35ms».
  Второй вид падения, с другим кадром: статус «Java: Warning», тестов нет («No tests have been found»), и вместе с
  проверкой оба прохода падает сценарий `java-test` (420 с), а остальные Java-наборы той же job зелёные. Run 51978207677
  (issue/1492), run 52058230770 (PR #1561, дифф — `workspace.findFiles` через ripgrep) и run 52185906690 (PR #1570,
  дифф — устаревшие результаты тестов: до них не дошло, тесты не найдены). Похоже на Java-кластер ниже:
  этим двум нужен ещё и JUnit из Maven Central; по логу не подтверждено.
  Причина не разобрана. Не в `test-flakes.json` по той же причине, что buf.
- [ ] `api-conformance`, «workspace vscode API - workspace encoding: encode»: `REGRESSIONS`, 204 green, 1 red, re-run зелёный. Run
  52013673240 (PR #1557, дифф — двойной клик по inlay-подсказке); прошлый коммит той же ветки (run 52007211134) и
  соседний PR (run 52016514589) зелёные. Причина не видна: ни лог, ни артефакт `api-conformance-report` не хранят
  текст ошибки теста. Не в `test-flakes.json`: этот прогон идёт мимо vitest.
- [x] Java-кластер (только Linux): `javaHierarchyCommands.test.ts`, все `java-*` сценарии тяжёлой полосы и
  marketplace-проверка `redhat.java` падают ВСЕ разом, обе попытки, примерно в 8 прогонах с 2026-11-17 (main run
  44202675206, 44397576364, 44637159897; PR run 44485995350, 44543101165, 45788532446, 45789149960, 46175198716).
  На экране только «Java: Warning». Причина — Maven Central: импорт pom через m2e качает плагины Maven (compiler,
  resources, surefire, …) даже без зависимостей, а на раннере `~/.m2` каждый раз пустой. Не ответил Central —
  jdt.ls шлёт `ProjectStatus: WARNING`, Maven кэширует неудачу (`*.lastUpdated`) и не повторяет, а redhat.java
  после предупреждения игнорирует `ready`, пока статус не станет OK, — и все Java-наборы job ждут до таймаута.
  Локально зелено, потому что `~/.m2` тёплый: Java берёт `user.home` из passwd, изоляция HOME в e2e его не меняет.
  Воспроизведено с пустым `user.home` и мёртвым зеркалом в `settings.xml` (Warning через 4 с, в OUTPUT
  `PluginResolutionException … failure was cached`). Исправлено кэшем `~/.m2/repository` в CI
  (`.github/actions/maven-cache`); прогон без кэша (первый или после вытеснения —
  GitHub чистит кэш, не тронутый 7 дней) по-прежнему зависит от Central. Открыто: e2e пишут в настоящий
  `~/.m2` разработчика (тот же `user.home`).
- [ ] `workbench.saveConflict.test.ts`, «saves without a prompt when the file was not changed externally»: тесты
  зелёные, но после теста — unhandled rejection: `stat` файла `doc.txt` получил ENOENT, когда `afterEach` уже удалил
  временный каталог (coverage-джоба, run 46158522339, PR #1279, дифф — разделители quick pick, сохранения не касается).
  Повтор не спасает — нужен фикс: дождаться отложенного `stat` или не делать его после `dispose`.
- [ ] `debugInlineValues.scenario.ts`, «debug-inline-values» (только Linux): за 10 с не дождался текста на экране,
  вторая попытка e2e (run 46227498578, PR #1287, дифф — файловые декорации в деревьях расширений, отладчик C не
  трогает); в первой попытке того же прогона зелёный.
- [ ] `terminalWordSelection.scenario.ts`, «terminal-word-selection» (только Linux): за 10 с после тройного клика
  строка не выделилась, первая попытка e2e (run 45725801182, PR #1270, дифф — контейнер скроллбаров, терминал в нём не
  стоит); вторая попытка и `main` зелёные.
  Разбор 2026-11-29: с 15.11 семь настоящих падений, шесть из них — в той же job, где перед ним упал
  `rename-symbol` (из ~180 job без него — одно, run 45789149960). Механизм связи не найден: сирот-процессов после
  упавшего `rename-symbol` локально нет, слайсы в этих job не медленнее остальных. Гипотеза «паузы между нажатиями
  тройного клика длиннее 300 мс на загруженном раннере» не подтвердилась: и старая (по одному RPC), и новая (серия
  одной пачкой) версии проходят 5/5 под полной нагрузкой на CPU. Сценарий теперь печатает время серии и маску
  выделенных клеток строки — следующее падение покажет, что выделено. После фикса `rename-symbol` (#1289) проверить,
  ушла ли корреляция.
- [ ] `quickOpenHistory.scenario.ts`, «quick-open-history» (только Windows): за 10 с после Ctrl+P и ввода
  `e2e/fixtures/sample.ts` вкладка `sample.ts` не появилась, обе попытки e2e (run 44478670132, PR #1239, дифф —
  `TextEditor.visibleRanges`, сценарий расширений не открывает); перезапуск job'а и `main` зелёные.
- [ ] `extensionHost.javaLsp.features.test.ts`, «references finds the declaration and the call»: `references for greet`
  не дождались за 60 с в initial test run Stryker'а mutation-гейта (run 44455464286, PR #1243, дифф — поля
  `CompletionItem` и список подсказок, сьют их не касается); в unit-job зелёный.
- [ ] `extensionHost.fileSystem.test.ts`, «a resource is read end-to-end through the adapter and the core registry»:
  таймаут 5000 мс в initial test run мутационного гейта (run 46155213674, PR #1279, дифф — разделители quick pick,
  файловых провайдеров не касается); в юнит-джобе того же рана зелёный.
- [ ] `embeddedTerminalSession.shellIntegrationEdges.test.ts`, «two zsh terminals started at once — both injected»: за
  10 с в выводе нет `OSC 633;A`, только маркер prompt-sp zsh, под покрытием в CI (run 44461762533, PR #1239, дифф —
  `TextEditor.visibleRanges`, терминала не касается); `main` на той же базе зелёный. Видимо, два zsh разом не успевают
  стартовать на нагруженном раннере.
- [ ] `httpRegistrySource.test.ts`, «the registry's size beats Content-Length»: два отчёта прогресса вместо трёх под
  покрытием в CI (run 44424532677, PR #1238, дифф — команды разработчика терминала, сьют их не касается); `main` на той
  же базе зелёный. Видимо, чанки ответа склеились в один на нагруженном раннере.
- [ ] `extensionHost.settingsCompletion.test.ts`, «the range covers both quotes when the key is already closed»: у
  пункта completion не было `range` под покрытием в CI (run 44214863415, PR #1209, дифф — `vscode.executeHoverProvider`
  и порядок равных провайдеров в `execute*Provider`, которые этот сьют не зовёт); локально 12/12 зелёные.
- [ ] `debugContextMenus.app.test.ts`, «a frame: Restart Frame and Copy Call Stack»: Copy Call Stack скопировал одну
  строку (ждали больше двух) в initial test run Stryker'а mutation-гейта (run 44155048648, PR #1195, дифф — inline
  values редактора); в unit-job и локально зелёный. Видимо, остальные кадры потока ещё не догружены к моменту
  копирования. Лечение — до меню дождаться в виде больше одного кадра.

- [ ] `testResultsOutput.test.ts`, «a live test's output takes only its own appends»: терминал вывода ещё пуст
  (только переводы строк, без `mine`) в initial test run Stryker'а mutation-гейта (run 43948216044, PR #1184, дифф —
  тулбар отладки и цвета статус-бара); в unit-job и локально зелёный. Лечение — ждать текст, а не один кадр.

- [ ] `workbench.encoding.test.ts` (не в `test-flakes.json`: это необработанная ошибка файла, `retry` теста её не
  ловит): после «Escape at any level changes nothing» — `FileOperationError ENOENT` на `lstat` уже удалённого
  `plain.txt` временного каталога, `stat` файлового сервиса пережил тест (run 44099949637, PR #1193, дифф — виды
  брейкпоинтов отладки); `gh run rerun --failed` зелёный. Повтор: run 46557913718, PR #1351 (дифф — ключи
  `shellExecutionSupported` у задач), тот же тест, re-run зелёный. Ещё повтор: run 51456182984 (main, дифф — строка API-COVERAGE), из-за пропущенной строки ещё и
  покрытие веток 99.99% < 100%; re-run зелёный. Лечение — дождаться отложенного `stat` до уборки каталога.

- [x] `extensionHost.onDidChangeWorkspaceFolders.test.ts`, «updateWorkspaceFolders onto one folder»: `expect.poll`
  (1 с) видит только две строки журнала первого субпроцесса — перезапуск не успел под полной локальной нагрузкой,
  дважды (`check:diff` и initial test run Stryker'а, PR #1178, дифф — адаптеры отладки расширений); в одиночку
  зелёный. Лечение — явный срок у `expect.poll` по реальной цене перезапуска: сделано в #1291 (15 с; там флак
  трижды уронил `check:diff` и initial run Stryker'а даже с повторами).

- [ ] `testingDecorations.test.ts`, «the progress clock redraws only the editors with a running test»: `vi.waitFor`
  за 1 с увидел лишь 2 разных кадра настоящего 100-мс тикера `ProgressService` под coverage (run 42780424813,
  PR #1124, дифф — пассивный прогресс вида, тик непассивных не тронут); тот же код зелёный в прошлом прогоне и
  локально. Лечение — фейковые таймеры в тесте вместо реального тикера.

- [ ] `extensionHost.vitestExplorer.test.ts`, стоковый vitest.explorer (#1068): прогон vitest расширения вывел
  `DEV` без `FAIL` в initial test run Stryker'а мутационного гейта (run 42741891573, PR #1117, дифф — sash
  списка вкладок терминала); юнит-job того же прогона зелёный.
  Снова в юнит-job (run 51992962066, PR #1557), и автоповтор его не спас: `writeWorkspace` на втором заходе падает
  с `EEXIST` на `symlink` `node_modules`, каталог теста один на файл. Пока это не починено, `retry` здесь не работает.
  И ещё раз в initial test run Stryker'а (run 53085116219, PR #1602, дифф — `resolveTreeItem` деревьев расширений),
  юнит-job зелёный.
- [ ] `e2e/bench/xlargeBudget.bench.ts`: `undoInsert` median 16 > 16 на ubuntu, ровно на границе бюджета (run
  42745526700, PR #1119, дифф — тест и доки `onDidChangeWorkspaceFolders`). Бенч, не юнит — в `test-flakes.json` не стоит.
- [ ] `e2e/bench/hugeBudget.bench.ts`: `log500m index`, walk median 730 > 700 (замеры 682 и 777) на ubuntu (run
  52447455223, PR #1588, дифф — задачи групп build/test). Бенч — в `test-flakes.json` не стоит.
- [ ] `testResultsOutput.test.ts`, «a new subject starts from a clean surface»: на экране пусто вместо `new` в
  initial test run Stryker'а мутационного гейта (run 42538740300, PR #1094, дифф — вьюлет Extensions); юнит-job
  того же прогона зелёный.
- [ ] `testResultsOutput.test.ts`, «the no-output text»: упал в initial test run Stryker'а мутационного гейта (run
  52044036591, PR #1560, дифф — ссылки в inlay hints); тот же файл, что двумя записями с пустым экраном выше.
- [ ] Сценарий `testing-results-sash`: `the tree at column 63, expected 33` после `Alt+w` на ubuntu (run 52045941077,
  PR #1560, дифф — ссылки в inlay hints): похоже, узел прочитан до перекладки. Локально на той же ветке зелёный.
- [ ] Сценарий `multi-root-typescript`: таймаут 60 с на ubuntu (тот же run 52045941077): в Add Folder to Workspace путь
  дописался к старому значению (`…/web//tmp/…/api/`), диалог остался открыт. Локально на той же ветке зелёный.
  Повтор: run 52163218180 (PR #1568), первый проход.
  Повтор: run 52612956671 и 52632703265 (`main`), run 52635964227 (PR #1596, дифф — кнопки quick input; первый проход зелёный).
  Повтор: run 53271145932 (PR #1612, дифф — ховер редактора), оба прохода; во втором диалог закрылся, а папка не
  добавилась. Автоповтор здесь не работает: `prepare` на втором заходе падает с `EEXIST` на `mkdir` папки `web`.
  То же в `untitled-workspace` на windows (`…\web\C:\…\api\`, run 52125771156, PR #1566, дифф — чекбоксы в деревьях
  расширений); предыдущий прогон той же ветки зелёный. Повтор: run 52185906690 (PR #1570, дифф — устаревшие
  результаты тестов); с него сценарий в `test-flakes.json`. Ещё повтор: run 52193374859 (PR #1571) на ubuntu,
  первый проход, второй зелёный. Run 52327641974, попытка 2 (PR #1579, дифф — иконки терминалов),
  ubuntu: первый проход, диалог закрыт, а папки `api` в дереве нет; повторы внутри прохода падают на `EEXIST` в
  `prepare` (каталог сценария общий), перезапуск файла зелёный. Run 53046796807 (PR #1599, дифф — уровни каналов
  логов), ubuntu: путь дописался к старому, оба прохода; `retry` теперь на всех ОС.
  Run 53174391298 (PR #1608, дифф — кнопка OK в quick input), ubuntu: то же, оба прохода. Похоже на гонку: `Ctrl+A`
  уходит по заголовку диалога, а загрузка каталога (`updateItems`) потом ставит курсор в конец и снимает выделение.
- [ ] Сценарий `linked-editing`: `waitUntil(screen text predicate) timed out after 10000ms` на ubuntu (run 41933177040,
  PR #1065, дифф — сопоставление хорд в реестре клавиш); `--failed` зеленит.
- [ ] `e2e/todoTreeStock.test.ts`, «a click on a tag line moves the keyboard to the editor»: набор не дошёл до строки
  тега за 30 с на ubuntu, все повторы (run 41933177040, PR #1065, тот же дифф); `--failed` зеленит. Тот же прогон —
  первый после #1062 (`auto` снова включает расширенные клавиши на старте), связь не проверена.
- [ ] Сценарий `typescript-navigation`: `waitUntil(the linked tag ranges) timed out after 60000ms` — в `tag.tsx`
  подсветка связанных тегов не пришла за минуту. Ubuntu: `main` e082b0a6 (run 41632750011) и PR #1045 дважды подряд
  (run 41649556011 и его `--failed`), дифф — переменные сниппетов; на той же базе PR #1045 при 29c0db1b зелёный.
  Ещё: `main` fab4d676 (run 42736514194) и PR #1119 (run 42751223918, дифф — тест и доки
  `onDidChangeWorkspaceFolders`); следующий `main` e03f2ec7 зелёный.
  И PR #1478 (run 51153013357, дифф — безымянные воркспейсы), все повторы обоих проходов.
  Ещё: run 52151733802 (PR #1568, дифф — `TreeView.badge`), первый проход.
  Ещё: PR #1587 (run 52435343821, дифф — строковый `shellArgs`), ubuntu, оба прохода.
  Ещё: PR #1588 (run 52447455223, дифф — задачи групп build/test), ubuntu, первый проход.
- [ ] `workbench.workspaceSymbols.accept.test.ts`, «a large answer renders and Enter takes the first row»: 20000
  символов под покрытием упёрлись в таймаут 5 с (run 41405396154, PR #1015); локально 1,1 с и с правкой
  `matchSymbol` этого PR, и без неё. Повторилось в run 41408127273, PR #1017, дифф — redhat.java и references-view. И в run 41578220575 (PR #1042, дифф — сниппеты) все повторы подряд; на `main` тот же тест под покрытием идёт 4,7 с при таймауте 5 с (run 41570204078) — тест на грани, а не случайный флак. Дан явный таймаут 15 с в PR #1042 (замер на `main` и на ветке
  локально под покрытием — 4,7/4,6 с); почему 20 000 строк быстрой выборки идут 2 с даже без покрытия — не разобрано.
- [ ] `extensionHost.typescriptLsp.projectStatus.test.ts`, «No jsconfig → Configure JSConfig…»: метка статуса уже
  `jsconfig.json`, а команда ещё `_typescript.createOrOpenConfig`; проверка команды идёт без ожидания, сразу после
  ожидания метки (run 41297584473, PR #1000, дифф — только тесты terraform).
- [ ] `editorElement.performance.test.ts`, «displayLineFor caps the visible long line»: замер времени, 336 мс при пороге
  298 в dry run Stryker, из-за этого mutation-job остался без вердикта (run 41260477522, PR #985, дифф — команда `type`).
- [ ] Сценарий `java-lens-hints` (heavy): после записи настроек счётчики CodeLens не появились за 180 с, обе попытки
  e2e, в кадре `Java: Ready` и подсказки параметров есть. Ubuntu, `main` 5dc77f229 (run 41990980003, дифф — версия 0.14.3);
  соседние прогоны `main` зелёные.
- [ ] e2e `install-from-vsix`, только windows-latest: `waitUntil(screen text predicate)` не дождался за 10 с — PR #1172
  (run 43708145083, дифф — launch.json дебага, при перезапуске зелёный) и PR #1174 (run 43751747031, дифф — удаление
  профиля). Теперь и на ubuntu: PR #1183 (run 43957528110, дифф — API сессий `vscode.debug`), снят фильтр
  `platforms` в `test-flakes.json`; там же снова `extension-untitled-uri`. И PR #1187 (run 43974946894, дифф — кнопка
  Run в заголовке редактора; кадр стоит на «Please enter a path that exists» в Install from VSIX).
- [ ] e2e `quick-input-validation` и `extension-untitled-uri`, только windows-latest: `waitUntil(screen text predicate)`
  не дождался за 10 с (run 41255028793, PR #959, дифф — inlay hints); на ubuntu и при перезапуске зелёные.
  `extension-untitled-uri` теперь и на ubuntu: `main` fab4d676 (run 42736514194) и PR #1119 (run 42751223918), снят
  фильтр `platforms` в `test-flakes.json`.
- [ ] `workbench.saveConflict.test.ts`, последний тест перед ошибкой — «saves without a prompt when the file was not
  changed externally»: все тесты зелёные, но прогон красный от необработанного rejection `FileOperationError … ENOENT,
  lstat …/diode-saveconflict-*/doc.txt`, похоже, фоновая проверка файла пережила удаление временного каталога.
  Ubuntu, PR #930 (ран 41213738904), `--failed` позеленил. Не в `test-flakes.json`: повтор теста не ловит ошибку вне теста.
- [ ] `extensionHost.todoTree.test.ts` › «TODOS shows the workspace's tags, follows an edit, a click on a tag opens
  its line, the status bar counts them»: `waitUntil: the cursor on FIXME's line did not happen within 10000 ms` —
  похоже на сценарий `todo-tree` ниже (курсор не доехал после клика по узлу). Ubuntu, PR #984 (ран 41256229694), дифф не задет.
- [ ] Сценарий `todo-tree` (`e2e/scenarios/todo-tree.scenario.ts`): `waitUntil(screen text predicate) timed out
  after 10000ms` на ожидании `Ln 4, Col 1` — клик по узлу «FIXME : fixed port» дерево отрисовал, а курсор остался
  на `Ln 1, Col 1`. Ubuntu, `main` 0.12.0 (ран 40334352898, обе попытки, дифф — версия); прогоны до и после зелёные.
- [ ] `extensionHost.typescriptLsp.projectStatus.test.ts` › «a .ts file and, with allowJs, a .js file under a tsconfig
  show the tsconfig path»: статус проекта ещё не `tsconfig.json` в момент чтения (`expected { …(9) } to match object
  { label: 'tsconfig.json', …(1) }`). Свалил dry run мутационного гейта на #885 (ран 40405134308, дифф — гайды
  отступов, LSP не трогает).
- [ ] `editorComponent.diskReload.test.ts` › «the in-memory reload is the reference: the cursor lands on the new
  last line»: `Test timed out in 5000ms`. Свалил job `test` на `main` a0ec0c24 (ран 40098148744, дифф — доки)
  и на PR #805 (ран 40099005560, дифф — e2e-бенч), соседний тест того же файла зелёный.
  И на #802 (ран 40088033182, дифф — follow, путь перечитки в память не трогает). Тест читает ~5 МиБ в piece
  tree дважды: на `main` он же идёт 4,8 с из 5 (ран 40082417816), локально 0,9 с. Лечение — файл поменьше или
  свой срок с замером, а не голый подъём таймаута.
- [ ] e2e windows, SEA-бинарь целиком: stderr каждого запуска начинается с `Error: V8 rejected the code cache
  of …`, и падают все тесты, которые ждут пустой stderr (установка расширений из CLI и реестра, `roleChunks`).
  Свалил e2e windows на PR #873 (ран 40257684987, дифф — обработчик `uncaughtException` в субпроцессе
  расширений, сборку не трогает); прошлый и следующий прогоны той же ветки зелёные. Не в `test-flakes.json`:
  это сборка, а не тест.
- [ ] e2e `extensionUpdates.stage3.functional.test.ts` › «US-3.3: many clock moves in a row — exactly one
  check per 12 hours, no piled-up timers» (windows): `expected 1 to be 2` — после серии `Diode.advanceClock`
  вторая проверка обновлений не успела дойти до реестра. Свалил e2e windows на PR #798 (ран 40034642872,
  дифф — темы), перезапуск зелёный. В `test-flakes.json` (только `win32`).
- [ ] `workbench.encoding.test.ts` › «Save with Encoding on an untitled buffer goes to Save As with the
  encoding set»: `ENOENT: no such file or directory, open '…/untitled-out.txt'` — файл читается раньше,
  чем Save As его дописал. Свалил dry run мутаций (`There were failed tests in the initial test run`)
  на ветке PR 1 этапа 2 OpenPerformance (ран 39853223940, дифф — рендер редактора).
- [ ] `userDataProfilesService.test.ts` › «once the last profile is removed, the registry and binding keys
  leave the file»: `ENOENT … globalStorage/storage.json` после `state.flushSync()`. Похоже на гонку в
  `StateService`, а не в тесте: `writeAsync` (по debounce-таймеру) снимает `dirty` **до** своих `await`, и
  `flushSync`, попавший в это окно, не пишет ничего («не грязно»), а файл читается раньше, чем асинхронная
  запись доехала. Job `test` на #799 (ран 40078667744, дифф — документ на диске, platform/state не тронут).
  Починка — держать `dirty` до фактической записи или дожидаться незавершённой записи в `flushSync`.
- [x] e2e `inline-completion` (не флак — детерминированно от **имени ветки**): на 100 колонках имя
  ветки в статус-баре плюс «Initializing JS/TS language features…» выталкивают «Ln…, Col 43» за край,
  и последний шаг ждёт его 4 с впустую. На `main` имя короткое; ветка
  `worktree-open-perf-stage2-occurrences` (37 символов) валила оба прохода, тот же бинарь с `main` —
  тоже. Обход — короткое имя ветки; починка — ждать результат не по статус-бару. С #1440 бар режет сегмент до 40%
  ширины и скрывает не влезшие целиком (как эталон), и на 100 колонках «Ln, Col» пропадал уже на любой
  ветке, пока висит прогресс TS; сценарий расширен до 140 колонок — там бар влезает целиком.
- [ ] `explorerComponent.decorations.test.ts` › «свёрнутая папка с изменённым файлом глубоко внутри
  — цвет файла и «●»»: `expected '  old\n  pkg/a/b\n C.java\n …' to contain 'util.ts'`. Локально
  на main — 4 из 10. Валит и job `test`, и dry run мутаций (`There were failed tests in the initial
  test run`): #648, #656, #657, #663 (съел вердикт гейта), #678 — дважды подряд.
- [ ] `editorElement.performance.test.ts` › «combined render frame: contentWidth +
  buildVisibleLines × 100 cursor moves — must be fast»: порог 100 мс по стенке, на нагруженном
  раннере выходит за него. Самый частый флак (≈17 сессий за 12–20.10). Кандидат на перевод с
  порога стенки на счётчик работы. Соседний кейс того же файла «buildVisibleLines: cached by
  versionId — 100 render frames must be fast» флакует так же: 131 мс на #734 (ран 39615191048).
  И «first contentWidth on open is bounded by the cap, not the line length»: 206 мс при пороге
  100 на #738 (ран 39631082198).
- [ ] `fileSearchService.integration.test.ts` › «indexes files in nested directories»: ловили
  несколько сессий 18–20.10. В полном прогоне под нагрузкой `platform/` нет в выдаче `search("", 2000)`
  все три попытки подряд, отдельно файл зелёный. Не в test-flakes.json: индекс строится в
  `beforeAll`, повтор теста видит тот же индекс.
- [ ] `treeWatcherMain.integration.test.ts` › «правка файла на диске доезжает до колбэка в процессе
  редактора»: `expected 'changed' to be 'created'` — похоже, первым долетает событие создания
  файла, а не правки.
- [ ] `workbench.fileCreate.test.ts` › «create via context menu › New File... entry prompts and
  creates a file»: `expected false to be true`. Уронил dry run мутаций на #662 (ран 39231486646).
  Соседний кейс «New Untitled File › routes Save on an untitled buffer into Save As and writes the
  chosen path» падает так же: job `test` на #738 (ран 39623475810, PR меняет только комментарии).
  Третий кейс «New File / New Folder › creates a file next to a clicked file» уронил dry run
  мутаций локально (ветка фазы 3 PreviewEditors, файл не тронут; отдельно зелёный).
  Четвёртый кейс «create via context menu › New Folder... entry prompts and creates a folder»: `ENOENT` на `stat`
  созданной папки в полном локальном прогоне связанных тестов (PR #1479); отдельно и в прошлом полном прогоне зелёный.
- [ ] `workbench.saveConflict.test.ts` › «saves without a prompt when the file was not changed
  externally» изредка роняет vitest необработанным `FileOperationError: ENOENT … lstat …/doc.txt`
  уже после теста: проверка конфликта сохранения дёргает `stat` по каталогу, который тест успел
  удалить. В #602 покрасил job `test` (все тесты зелёные, «Errors 1 error») и дал мутанту
  `profileExtensions.ts:248` вердикт `runtime-error` («vitest вышел кодом 1 без упавших тестов»);
  повторился на #660. Чинить в тесте или сервисе сохранения (дождаться проверки до уборки
  каталога), а не в гейте. Не в test-flakes.json: ошибка прилетает после теста, повтор не поможет.
- [ ] `workbench.preferences.test.ts` › «рекордер пишет комбинацию»: 2 из 4 dry run'ов Stryker'а на
  одном коммите (`vi.waitFor` с дефолтным таймаутом 1 с ждёт файл на диске); отдельно файл 3/3
  зелёный. Общий случай — ход «таймауты `vi.waitFor`» ниже.
- [ ] e2e-сценарий `settings-completion` (ubuntu): `waitUntil(screen text predicate) timed out after
  4000ms` на ожидании попапа `editor.` — упал дважды (с автоповтором) на #678 и снова дважды на #787
  (ран 39947482759; дифф — фолдинг, автодополнения настроек не касается; перезапуск job'а зелёный);
  на #795 (ран 40006403681, дифф — манифест git-base и скрипты импорта) упал на первом прогоне и прошёл на
  автоповторе. В `test-flakes.json`.
- [ ] e2e-сценарий `region-folding` (ubuntu): `the provider fold did not appear in 20 attempts` — дважды
  (с автоповтором) на #795 (ран 40006403681; дифф — манифест git-base и скрипты импорта, фолдинга не
  касается); локально на том же коммите сценарий зелёный за 14 с, перезапуск job'а зелёный. Провайдер
  стокового `maptz.regionfolder` (`onStartupFinished`) на медленном раннере не успевает за 20 попыток чорда.
  Снова на #802 (ран 40082114620, дифф — follow документа на диске, фолдинга не касается): дважды, с
  автоповтором.
  Снова дважды (с автоповтором) на #804 (ран 40093826414; дифф — скрипты и скиллы агентского лупа, `src/`
  не тронут; первый коммит той же ветки e2e прошёл). В `test-flakes.json`.
- [x] e2e-сценарий `explorer-compact-segments` (windows): `waitUntil(screen text predicate) timed out
  after 10000ms` — дважды (с автоповтором) на #714 (ран 39587566978), дифф — только комментарии в
  editor, на первом прогоне того же PR зелёный. Причина — баг `QuickInputService.input`: Enter гейтился
  сообщением на экране, а оно ещё от прошлого текста («Please enter a name» для пустого), пока
  асинхронная проверка `exists` для набранного имени не вернулась (на windows диск медленнее); Enter
  молча терялся. Теперь, как у эталона, Enter ждёт проверки именно этого текста.
- [ ] e2e-сценарий `searchNextResult` (`scenarios-1`): `waitUntil(screen text predicate) timed out after
  10000ms` (`searchNextResult.scenario.ts:32`) — windows на ране 39858081412 (ветка ExtensionUpdates
  этапа 0), ubuntu на #784 (ран 39874481793); оба диффа — установка расширений, поиск не трогают. В
  `test-flakes.json`.

- [ ] `externalOpenerService.test.ts` › «spawnDetached › a real process starts and gets its arguments»:
  `expected '' to be 'ok'` — `waitForFile` ждёт появления файла-маркера, а дочерний node ещё не дописал
  его содержимое; гонка существования и содержимого. Ран 39927690627 (PR 2 этапа 2 OpenPerformance,
  дифф — проекция редактора).
- [ ] Мутационный гейт, initial test run Stryker'а: раннер падает по SIGABRT
  (`terminate called after throwing an instance of 'Napi::Error'`, перед этим поток `TimeoutNaNWarning:
  NaN is not a number. Timeout duration was set to 1`), последним в выводе — `debugTerminal.app.test.ts`;
  Stryker дважды перезапускает раннер и сдаётся («Something went wrong in the initial test run»). Ран
  50604808416 (PR #1449, дифф — форматирование) и ран 50630009271 (PR #1451, дифф — статус-бар): нативный
  модуль (вероятно, pty) роняет процесс целиком, `retry` в `test-flakes.json` его не ловит — перезапуск рана.
  Повтор: ран 52646079477 (PR #1596, дифф — кнопки quick input), оба захода; в стеке `node-pty`:
  `Napi::ThreadSafeFunction::CallJS` → `Napi::Error::New` → `FATAL ERROR: Error::Error napi_define_properties`
  в воркере. Ран 52635964227 того же PR: одно такое падение, перезапуск раннера помог.

## Цена полного прогона

Полный проход гейтов перед сдачей на 4 ядрах — десятки минут, почти всё — мутационный гейт; dry
run Stryker'а идёт одним воркером с `bail: 1`, так что любой флак в нём — весь гейт с нуля.
Сделано: `--ignoreStatic` и `--incremental` локально, кэш incremental по ветке в CI, перепроверка
всех выживших вживлением, неизменяемая сборка e2e и тяжёлая полоса JVM, срок dry run 15 минут.
Удешевить один прогон мутанта нечем (MUTATION.md, «Цена прогона») — сокращать надо число прогонов.

- [ ] **Таймауты `vi.waitFor` там, где ждут диск или субпроцесс**, — поднять явно: 5 с не делают
  зелёный тест медленнее, а один упавший тест в dry run — весь гейт. Дефолтный `vi.waitFor` без
  таймаута — десятки мест (editorGroups, терминал).
- [ ] **Сузить dry run, когда дифф трогает «корневой» модуль.** `base/common/lifecycle.ts`
  импортирует почти всё, и dry run становится полным сьютом (~9.7k тестов, perTest-покрытие):
  на #678 ради одного алиаса — ~4 CPU-мин впустую и таймаут на грани.
- [ ] **Шардинг мутаций в CI** — матрица из N job'ов по файлам скоупа (`--mutate`-подмножество);
  wall делится на N, отчёт склеивается из N JSON.
- [ ] **`vitest.related: false`** в `stryker.config.json` (весь набор на мутанта) — рекомендованный
  самим Stryker'ом выход из промаха подбора тестов; раньше упирался в `difficult-move` из-за
  `// @ts-nocheck` песочницы (починено `disableTypeChecks: false`). Замерить цену job'а.
- [ ] Вынести предупреждение раннера `Vitest failed to find test files related to mutated files` в
  комментарий к PR: сейчас оно тонет в логе.
- [ ] Проверить, не теряются ли результаты по таймауту под нагрузкой (`concurrency: 50%` на
  2-ядерном раннере).
- [ ] **Тяжёлое — не на слабой машине.** Локально на слабой машине — юниты, lint, typecheck и
  инкрементальные мутации по тронутым файлам; полный `test:mutation`/`test:e2e` — в CI или на
  сильной машине под той же лизой (`claude-lease`).

С явной уступкой — только записав в правила:

- [ ] Ограничить e2e локально списком сценариев по области фичи, полный набор — в CI.

## Долг мутаций после линт-прогона #333

- [ ] #333 переформатировал 598 файлов, и гейт, считающий скоуп по строкам, впервые отмутировал
  давний код: 71 выживший, гейт на PR пропущен разово, порог оставлен 100 (прецедент —
  [MUTATION.md](../MUTATION.md#ограничение-о-котором-надо-знать)). Остаток (≈50 мутантов, таблицы
  по файлам и строкам) — `git show 3b4c91e7:docs/TODO/MutationDebtAfterLintSweep.md`; строки с тех
  пор могли уйти. Признак «закрыто» — `npm run test:mutation -- --base <ref>` по этим файлам без
  выживших.

## Долг мутаций после EnglishCode (перевод кода на английский)

- [ ] PR волн EnglishCode (#726–#754) правили строки по всему коду, и гейт, считающий скоуп по строкам,
  мутировал давний код. По решению человека 2026-10-21 («мутационные гейты можно скипать») PR
  вливались, не дожидаясь `mutation`; порог оставлен 100. Известные выжившие:
  - `src/vs/workbench/browser/parts/editor/editorPartComponent.ts:193:21` — охраняющий `throw`
    → `false` (ConditionalExpression), вероятно эквивалентный; `:193:62` — текст сообщения → `""`
    (StringLiteral, нет ассерта) — #750.
  - Остальные PR влиты до конца `mutation`: признак «закрыто» — `npm run test:mutation -- --base 407cc622`
    (main сразу после #725, до волн) без выживших в файлах, тронутых только переводом.

## Долг мутаций после чистки комментариев #710

- [x] #710 снял хвостовые комментарии с двух строк, и гейт отмутировал давний код: 2 выживших
  (`real`), гейт на PR пропущен разово по решению человека, порог оставлен 100.
  - `src/vs/workbench/contrib/files/browser/fileOperationsService.ts:270` — `if (trimmed === oldName) return`
    → `if (false)`: не эквивалентный — без раннего выхода в undo ложится шаг «Rename» файла в самого
    себя; убит тестом.
  - `src/vs/workbench/contrib/suggest/browser/collectWordCompletions.ts:28` — `text.length > maxBytes`
    → `>=`: убит тестом на источник ровно в `maxBytes`.
- [x] #714 (editor) снял хвостовой комментарий с одной строки — 2 выживших (`real`), гейт на PR
  пропущен разово по решению человека, порог 100.
  - `src/vs/editor/common/viewModel/editorViewState.ts:1899` — `return region.endLine > region.startLine`
    → `true` и `>=`: эквивалентны — правка начинается после `startLine` и удаляет не больше
    `endLine - startLine - 1` строк, регион схлопнуться не может; погашены `Stryker disable` с причиной.
