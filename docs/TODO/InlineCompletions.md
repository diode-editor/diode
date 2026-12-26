# Призрачные подсказки (inline completions / ghost text)

Статус: v1 сделана — `vscode.languages.registerInlineCompletionItemProvider`
end-to-end: рендер серым курсивом за кареткой и В СЕРЕДИНЕ строки (+ view zones
под многострочные),
`InlineCompletionsService` с автозапросом на правку, Tab принимает
(`editor.action.inlineSuggest.commit`), Esc гасит, настройка
`editor.inlineSuggest.enabled`. Имена команд/ключей/цветов — дословно vscode
(сверено с тегом 1.127.0). Демо — фикстурное расширение
`e2e/fixtures/user-data-with-inline-ghost` (канированный «LLM» с задержкой) +
сценарии `inlineCompletion` / `inlineCompletionCancel` + функциональный
`e2e/inlineCompletions.test.ts`.

Устаревший запрос отменяется: провайдер получает настоящий
`CancellationToken`, который стреляет на новом запросе, правке, уходе каретки,
Escape, смене редактора и по таймауту. Escape при этом снимает и отложенный
авто-запрос (иначе дебаунс досчитывал бы своё уже после «не надо» и приводил
призрака секундой позже); ключ `inlineSuggestionRequestPending` продлевает
биндинг Escape на окно ожидания ответа — у upstream такого ключа нет, там
отмена едет из observable-графа. Ответ отменённого запроса не показывается,
даже если провайдер отмену проигнорировал. Транспорт — общий для всех методов
RPC (`$/cancelRequest` в `RpcEndpoint`); токен ядра доезжает пока только у
призрачных подсказок, остальных провайдеров отменяет срок ответа хоста.
Шов — docs/arch/Extensions.md.

## Настройки триггера и таймаута

Три ключа в `editor.inlineSuggest.*`, все читаются НА КАЖДОМ обращении —
правка `settings.json` применяется без перезапуска (конфиг живой: watcher →
`ConfigurationService.reload`):

| ключ | дефолт | что делает |
|---|---|---|
| `enabled` | `true` | гейтит **только автозапрос**; команда trigger работает всегда |
| `delay` | `50` | пауза перед авто-запросом после правки, мс |
| `requestTimeout` | `5000` | сколько ждать ответ провайдера, мс |

`enabled: false` — это и есть «ручной режим»: подсказка приходит только по
`editor.action.inlineSuggest.trigger` (**Alt+\\**). Так же гейтит и upstream —
там `enabled` не влияет на команду-триггер.

Имена `delay`/`requestTimeout` — **наши**: в vscode 1.127 таких ключей нет
(дебаунс там адаптивный и зашит константой, а таймаута ответа нет вовсе —
вместо него `CancellationToken`). Похожий по имени upstream-ключ
`editor.inlineSuggest.minShowDelay` — про другое: он задерживает *показ* уже
полученного ответа, запрос уходит сразу. Образец имени `delay` —
`editor.quickSuggestionsDelay`.

Alt+\\ тоже не из ядра vscode (там у команды клавиши нет) — комбинация
приходит от расширения GitHub Copilot; взята, потому что пользователь её знает
и конфликта у нас нет. Терминал шлёт её как ESC + `\`, tuidom разбирает в
`{key: "\\", altKey: true}` — проверено на живом кадре.

`requestTimeout` едет в **самом запросе** (`IInlineCompletionRequest.timeoutMs`),
а не берётся из таблицы сроков хоста, как у остальных запросов
(`DEFAULT_REQUEST_TIMEOUTS`). Асимметрия осознанная: этот
таймаут человек правит руками и ждёт эффекта сразу. Негодные значения
(строка, `NaN`, отрицательное) откатываются на дефолт — редактор стартует и
ведёт себя как без настройки (`readMillisecondsSetting`).

Демо-фикстура умеет две ручки под ручную проверку: `inlineGhost.responseDelay`
(насколько «медленный» провайдер — задержка держится на любом ответе, иначе
отмену не увидеть) и канал OUTPUT «Inline Ghost». В канале на каждый запрос
идёт нумерованная цепочка `#<n> старт <kind> delay=<мс> prefix=<…>` /
`#<n> отменён` / `#<n> ответ <k> пунктов` / `#<n> B опрошен` (второй
провайдер): по ней видно и число запросов при наборе, и `triggerKind`, и какая
отмена какому старту пара. Там же два спец-триггера: `never` (провайдер молчит
всегда — проверка таймаута) и `stubborn` (отвечает вопреки отмене — проверка
того, что отменённый ответ на экран не прорывается).

Архитектура: рендер — docs/arch/Editor.md («Ghost text»), шов —
docs/arch/Extensions.md («Inline-completion seam»).

## Якоря в эталоне

По ним прошла сверка механики «призрак в середине строки» (n-4); пути — от `src/vs/` эталона (`node scripts/vscode-ref.mjs`).

- Ghost text у upstream — не отдельный рендер, а **injected-text декорация**: `editor/contrib/inlineCompletions/browser/view/ghostText/ghostTextView.ts` ставит `after: {content, …, cursorStops: InjectedTextCursorStops.Left}` — отсюда «каретка слева от фантома» как норма, а не как наш выбор.
- Математика инъекций живёт во **вью-модели**: `editor/common/modelLineProjectionData.ts` (`injectionOffsets`; `translateToInputOffset` ≈ наш `documentOffset`, `translateToOutputPosition(affinity)` ≈ наши `composedOffset`/`composedCaretOffset`) и `editor/common/viewModel/monospaceLineBreaksComputer.ts` — брейки wrap считаются по тексту **с** инъекциями. У нас вставки компонует сам рендер (`common/viewModel/lineInsertions.ts`, `IInlineInsertion`), а `common/viewModel/lineBreaksComputer.ts` меряет ту же композитную строку.
- «Движение каретки гасит подсказку» — тоже эталон: `editor/contrib/inlineCompletions/browser/controller/inlineCompletionsController.ts` гасит на `CursorChangeReason.Explicit || source === 'api'`.

## Осознанные отличия v1 от upstream (люфты)

- ~~**Каретка только в конце строки.**~~ Закрыто (заявка n-4): первая строка
  подсказки вклеивается фантомными колонками в layout строки каретки
  (теперь — одна из вставок `IInlineInsertion`, `common/viewModel/lineInsertions.ts`), хвост строки уезжает вправо, и
  по той же композитной строке считают колонки overlay-проходы этой строки —
  подсветка токенов хвоста, фоны диапазонов, волны диагностик, каретки, hit-test.
  Остаточные люфты этой механики:
  - **Многострочная подсказка mid-line**: хвост строки остаётся на строке каретки
    (после `lines[0]`), а не уезжает под последнюю строку фантома, как у upstream —
    зона несёт только фантомный текст, документной строке в неё не переехать.
  - **Каретка ровно на границе фрагмента wrap** с фантомом остаётся без
    аппаратного курсора на кадр (фантом рисуется в конце предыдущего ряда, а
    каретка адресуется следующим — то же отсутствие cursor affinity, что в
    docs/TODO/WordWrap.md).
- **Взаимодействие с suggest-попапом** — как у эталона:
  - quick suggest уступает призраку: `editor.quickSuggestions` в режиме
    `offWhenInlineCompletions` ждёт исхода запроса призрака до 750 мс, призрак
    показан — попап не открывается ([Suggest.md](Suggest.md), US-22). Сервис
    призраков отдаёт suggest своё состояние (`IInlineSuggestionsState`: показан /
    ждём ответа / бросить запрос);
  - `editor.inlineSuggest.suppressSuggestions` (дефолт `false`);
  - под открытым попапом провайдер спрашивается о выбранном пункте (`context.selectedCompletionInfo`), заново
    на каждую смену пункта или его диапазона (#1497). Рисуется только подсказка, которая **дополняет** пункт
    (`augments` ≈ `singleTextEditAugments`); остальные живут невидимыми (`inlineSuggestionVisible` ложен) и
    возвращаются на экран, когда попап закрыт без принятия. Tab/Enter/Escape под попапом — его клавиши;
  - принятый пункт для дополняющей подсказки — набранный текст: она остаётся за кареткой, следующий Tab принимает
    её. **Отступление:** эталон после принятия перезапрашивает (как после любой правки), и провайдер, отвечающий
    только на `selectedCompletionInfo`, свою подсказку терял бы; у нас совпавший набор и раньше не перезапрашивал;
  - Escape: подсказка, полученная про пункт, видна до ответа на запрос без пункта, и он её заменяет — как у эталона
    (`seedInlineCompletionsWithSuggestWidget`).
  - Остаточные люфты: если принятие пункта добавило строки выше (авто-импорт) или сам пункт многострочный,
    подсказка гаснет и запрашивается заново — сессия привязана к номеру строки, эталон сдвигает её правкой.
- **Не сделано:** `editor.suggest.preview` (выбранный пункт сам призраком, дефолт `false`),
  `editor.inlineSuggest.experimental.showOnSuggestConflict`, предвыбор пункта попапа по подсказке
  (`suggestControllerPreselector`) и подъём попапа над строкой при многострочном призраке (`forceRenderingAbove`).
- **Lifecycle-хуки не реализованы** (proposed API): `handleItemDidShow` / `handlePartialAccept`
  / `handleEndOfLifetime`. Нужны провайдерам с телеметрией (Copilot). Время жизни ответа уже
  есть (`disposeInlineCompletions` → `languages.releaseInlineCompletions`), но в субпроцессе живут
  только команды пунктов — хукам понадобятся сами пункты.
- **Политика провайдеров упрощена**: все матчащие опрашиваются, ответы
  конкатенируются, показывается первый видимый пункт. Без `yieldsToGroupIds`-
  графа и цикла вариантов Alt+] / Alt+[ (`.showNext/.showPrevious`).
- **Автозапрос идёт на любую правку**, и на `TextEditor.edit` расширения тоже; у upstream правка
  перезапрашивает только при активной модели (`_isActive`: включают набор, вставка из буфера и команды из
  `triggerCommands`, выключают `stop()` и уход каретки). После принятия модель там активна: сам
  `editor.action.inlineSuggest.commit` входит в `triggerCommands` и сразу спрашивает новую подсказку
  (`noDelay`) — у нас запрос после принятия подавлен.
- **Матчинг — строгий префикс** (`range.start..caret` — префикс
  `filterText ?? insertText`); upstream минимизирует edit и матчит fuzzy
  (`computeGhostText`: LCS, режимы prefix/subword/subwordSmart).
- **Движение каретки гасит подсказку** (живая сессия пере-показывается только на
  правке — `onCaretChanged`); upstream пере-фильтрует по `isVisible` и умеет
  rebase кэша ответов по правкам (`createStateWithAppliedEdit`).
- **`range.end` правее каретки не заменяется**: принятие вставляет текст в
  диапазон `range.start`..каретка, хвост строки остаётся как есть (upstream
  заменяет весь `range` и показывает это в ghost text). Для mid-line подсказок с
  таким `range` это разойдётся с ожиданием провайдера.
- **Частичное принятие** (`.acceptNextWord` Ctrl+Right / `.acceptNextLine`),
  `additionalTextEdits`, мульти-курсорные secondary edits — не в охвате. Когда частичное
  принятие появится, пункт-сниппет оно принимает целиком, как эталонный `acceptNextWord`.
- **Пункт с `SnippetString`** (#1292): призрак — текст шаблона, Tab — сниппет-сессия на
  `range.start`..каретка. Переменные шаблона в призраке пусты (эталонный
  `SnippetParser.toString()`) и разрешаются при принятии.
- **Табы в строках-зонах** (`lines[1..]`) выравниваются по колонкам самой
  подсказки, а не экрана (`DisplayLine` строится от текста подсказки); зоны
  игнорируют `scrollLeft` и клиппятся по JS-символам (унаследовано от
  zone-рендера — см. Editor.md). В `lines[0]` этого люфта больше нет: она часть
  композитной строки, и таб добивает до экранной границы.
- **Настройки** — `enabled`, `delay`, `requestTimeout` (см. выше),
  `.suppressSuggestions`, `.suppressInSnippetMode` (#1292); `.showToolbar`, `.syntaxHighlightingEnabled` (подсветка
  фантома токенизатором), `.minShowDelay`, `.fontFamily` и inline edits (NES) — нет. Графической
  страницы настроек нет — только `settings.json` и его автодополнение.

## Часть 2 — реальный провайдер

Интеграция настоящего LLM-провайдера: отдельное расширение по рецепту
ruff/basedpyright-стека (платформенные vsix, магазин) либо builtin с
HTTP-клиентом. Понадобится решить активацию (сегодня только
`*`/`onStartupFinished`/`onLanguage:*`) и, вероятно, дебаунс/отмену на стороне
расширения.
