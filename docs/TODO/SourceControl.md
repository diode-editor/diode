# Source Control — follow-up'ы

Статус: `[~]` — вьюлет Source Control (staging, commit, sync/branch/stash/remote, меню «⋯»,
статус-бар, прогресс операций) и секция GRAPH сделаны; устройство —
[arch/workbench/SourceControl.md](../arch/workbench/SourceControl.md). Ниже — только открытое.

## Вьюлет

- [ ] **`diode.scm.publishBusy`** — занятость расширения наружу не публикуется: фоновый refresh по
  watcher'у и чужая операция в очереди мутаций спиннера не дают (есть только прогресс операций,
  запущенных из ядра).
- [ ] **UI-e2e с bare-remote для sync/branch/stash** — сейчас эти потоки покрыты юнитами
  (`syncActions`/`branchActions`/`stashActions`/… `.test.ts`) и интеграцией расширения.

## GRAPH

- [ ] Пикер ref'ов и режим `all` (в VS Code — `scm.graphView.referencesFilter`); сейчас жёстко
  `auto` = HEAD + upstream.
- [ ] Активация коммита: показ его файлов и диффа (нужен multi-diff), Compare with Remote / Merge Base /
  произвольным ref'ом.
- [ ] Действия на бейджах (Checkout ▸ / Delete Branch ▸ / Delete Tag ▸ — динамические подменю по ref'ам
  коммита, приём VS Code).
- [ ] Автоподгрузка по скроллу (`scm.graph.pageOnScroll`), incoming/outgoing псевдо-коммиты.
- [ ] Цвет `scmGraph.historyItemBaseRefColor` зарегистрирован, но не используется — появится вместе с
  Compare with Merge Base.

## Не делаем: `vscode.scm` для расширений

Решение человека 2026-12-24: пользователей у редактора пока нет, поверхность не нужна. Возвращаемся
**только по явному запросу** пользователя; сами в работу не берём, лупу не отдаём.

- **Спрос:** в обзоре топ-200 (2026-11-18) `scm.createSourceControl` зовёт одно расширение, Mermaid Chart.
  Без поверхности не работают провайдеры других VCS (SVN, Mercurial, Perforce, jj): вызов бросает.
- **Цена:** ориентировочно 4 PR. API-слой простой, дорого ядро: оно рассчитано на один git — id групп,
  поле коммита, Space, статус-бар, источник оригиналов quick diff; нет ключей `scmProvider`,
  `scmResourceGroup`, `scmResourceState` и меню `scm/title`, `scm/resourceFolder/context`.
- **Если попросят:** модель провайдеров в ядре (встроенный git — первый провайдер через адаптер, на
  `vscode.scm` его не переводим) → `extHostSCM` и протокол → вьюлет на несколько провайдеров → quick diff
  и приёмка на стоковом расширении. Модель — общая с несколькими репозиториями
  ([#1470](https://github.com/diode-editor/diode/issues/1470)).
- API расширения `vscode.git` (`getAPI`) — отдельный вопрос, этим решением не закрыт.
