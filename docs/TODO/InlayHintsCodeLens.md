# Inlay hints и code lens: что не вошло в ядро

Ядро inlay hints — #934, шов extension host — #935; ядро code lens — #936, шов — #937. Устройство — [Editor.md](../arch/Editor.md#editorcontribinlayhints-inlay-hints), [code lens](../arch/Editor.md#editorcontribcodelens-code-lens).

- [ ] Tooltip подсказки по наведению (#1498): нужен участник hover с `suggestHoverAnchor`, шов мыши его вставку уже отдаёт.
- [x] Ctrl+клик по части метки (`location`, `command`) и подчёркивание активной части (#1495).
- [x] Двойной клик по подсказке применяет `textEdits` (#1493).
- [x] Провозить через шов extension host `tooltip`, `textEdits`, `location` и `command` частей (#1492).
- [x] `resolveInlayHint` и кэш сессий подсказок в субпроцессе (#1492): `InlayHintItem.resolve` зовут двойной клик и наведение мыши.
- [ ] Кэш подсказок при переключении вкладок (`_inlayHintsCache` эталона): сейчас после открытия они приходят заново.
- [ ] Подсказки в диффе и OUTPUT: сейчас только редактор файла.
- [x] Tooltip линзы (`command.tooltip`) по наведению мыши (#1544).
- [ ] Кэш линз в storage (`codeLensCache.ts` эталона): сейчас после открытия линзы приходят заново.
- [ ] Перезапрос линз по фокусу и отмена по потере фокуса (`onDidFocusEditorText`/`onDidBlurEditorText` эталона).
- [ ] Линзы в диффе и OUTPUT: сейчас только редактор файла.
- [ ] `golang.go` в реестре сайта (`extensions/golang.go.json`, #941): после релиза с линзами и подсказками убрать из `limits` и readme «no run test code lenses», добавить в `works`. Раньше нельзя — `works`/`limits` не привязаны к версии, а выпущенный редактор этого не умеет.
- [ ] `ColorDetector` шлёт первый запрос прямо из конструктора, как делал `InlayHintsController` до #941 (документ ещё не в extension host, ответ «not synced», до правки не переспрашивает). Не проверено живьём: воспроизвести на втором открытом файле; эталон зовёт `beginCompute` там же, но у него нет гейта по синхронизации.
