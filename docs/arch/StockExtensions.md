# Стоковые расширения: заметки по конкретным

Что надо знать о конкретных сторонних расширениях, которые работают в Diode: их особенности,
курируемые дефолты, на чём они спотыкались. Общая механика расширений —
[Extensions.md](Extensions.md), магазин — [Marketplace.md](Marketplace.md), конвенция тестов на
сток (расширение берётся из магазина, версию не пиним) —
[TESTING.md](../TESTING.md#тесты-на-стоковые-расширения--из-магазина-конвенция).

## Записи магазина

Критерий записи `proxy-openvsx`: расширение реально работает в Diode, а где есть смоук в
`e2e/marketplace/checks.ts` — он зелёный. Обновление версии — PR с новой записью в `versions[]`;
замена стока нашим форком — смена артефакта в новой версии, схему не трогает. Сьюты, e2e и
сценарии на эти расширения берут их ИЗ МАГАЗИНА.

- **`detachhead.basedpyright`** — смоук: undercurl «is not assignable» на `.py`. Приложение держит
  курируемый дефолт `basedpyright.importStrategy: "useBundled"` (`curatedConfigInjection` в
  `main.ts`) — без него активация падает на API `ms-python.python`; смоук магазина доказывает, что
  дефолт применяется и при установке из реестра.
- **`charliermarsh.ruff`** (#305) — первая запись с **платформенными артефактами**: universal-сборки
  нет, шесть записей одной версии с `targetPlatform` (linux/darwin/win32 × x64/arm64; alpine/armhf
  не включены — таких хостов у diode нет) и гейт `engines.diode`. Внутри vsix — нативный бинарь
  `bundled/libs/bin/ruff`, его исполняемость восстанавливает `installVsix` (exec-бит из
  zip-атрибутов). Курируемый дефолт `ruff.importStrategy: "useBundled"` — детерминированный
  нативный сервер без Python. Смоук — undercurl F401.
- **`meta.pyrefly`** (#1302, сайт#66) — 1.5.0, шесть платформенных записей с нативным `bin/pyrefly`,
  как у ruff; 1.5.9001 на Open VSX — pre-release. Гейт `engines.diode: ">=0.21.1"`. Курируемых дефолтов
  нет: `pyrefly.pyreflyExecutable: "from-environment"` без `ms-python.python` сам падает на вшитый
  бинарь. Грабли:
  - **Без `pyrefly.toml` ошибок типов нет**, и это не поломка. Пресет `basic` не включает
    `bad-assignment`, поэтому `x: int = "a"` чист — в VS Code так же. Смоук и сценарий кладут пустой
    `pyrefly.toml`.
  - **Префикс автодополнения.** Пункты Pyrefly без `range`, а префикс считался по `WORD_CHAR` с точкой:
    `os.pa` фильтровалось по `os.pa`, и попап на наборе не открывался. Теперь префикс — слово языка у
    каретки (`wordPattern`, иначе `DEFAULT_WORD_REGEXP`), как `getWordUntilPosition` эталона.
  - **Code lens «Overrides / Implemented by»** зовёт `vscode.executeDocumentSymbolProvider`. Команда
    появилась здесь: верхние символы всех провайдеров по началу диапазона, каждый — `MergedInfo`
    эталона.

  Рядом с basedpyright ошибки двоятся: `configurationDefaults` Pyrefly гасит его language services,
  но не диагностики. Смоук — undercurl `bad-assignment`; демо — `pyrefly-lsp`.
- **`bmewburn.vscode-intelephense-client`** (#1303, сайт#67) — PHP Intelephense 1.18.5, universal:
  сервер — node-скрипт `node_modules/intelephense` внутри vsix, его форкает `vscode-languageclient`
  (`TransportKind.ipc`), то есть на бинаре он идёт в run-as-node. PHP не нужен, стабы стандартной
  библиотеки — в vsix. Лицензия проприетарная (freemium): rename, code actions, folding и прочее
  помеченное PREMIUM включает только ключ (**Intelephense: Enter licence key**) — это не пробел Diode.
  Грабли:
  - **`console.Console` в снапшоте.** Сервер падал при старте на бинаре (`e.Console is not a
    constructor`), а из исходников работал: node теряет `console.Console` в userland-снапшоте, вход
    снапшота возвращает его ([Common.md](Common.md#верхний-уровень-модулей-и-v8-снапшот)). Гейт
    `engines.diode` в запись не поставить — опубликованная версия неизменна, поэтому «нужен Diode
    0.21.1+» записан в `limits` и readme записи.
  - **Форматтер не трогает пробелы после `function`** (`function   ugly(…)` остаётся) — так отвечает
    сам сервер, правки применяются верно.

  Смоук — undercurl `Undefined function` (P1010); демо — `intelephense-lsp`.
- **`mads-hartmann.bash-ide-vscode`** (#1304, сайт#69) — Bash IDE 1.43.2, universal: bash-language-server
  — node-скрипт `out/server.js` (tree-sitter на WASM), форк через `TransportKind.ipc`, как у Intelephense;
  работает и на выпущенном 0.21.0, гейта нет. Диагностики — машинный `shellcheck`, Format Document —
  машинный `shfmt`; без них сервер пишет предупреждение в Output → Bash IDE, остальное живёт. CI ставит
  оба apt'ом в job `e2e`, локально без них смоук и демо пропускаются (`bashToolsMissing`). Статический
  разрыв `SnippetTextEdit` — шум `vscode-languageclient`, в матрице он уже `ok`. Рядом с
  `timonwong.shellcheck` каждая диагностика ShellCheck двоится — так и в VS Code, сказано в readme
  записи. Смоук — undercurl SC2086 и hover на функции из `source`-файла; демо — `bash-ide`.
- **`redhat.vscode-xml`** (#1305, сайт#70) — XML 0.30.0, пять платформенных записей с нативным LemMinX
  (`server/lemminx-*`, GraalVM native image), как у ruff; Java не нужна. Universal-сборка — только Java-сервер,
  в реестр не взята; `0.30.2026112808` из issue — pre-release. При Java на PATH расширение само выбирает
  Java-сервер из того же vsix (`xml.server.preferBinary: false`, как в VS Code). Тост о телеметрии Red Hat
  смоук и демо гасят `redhat.telemetry.enabled: false`, как у YAML. Воркспейс с XSD/DTD расширение на старте
  спрашивает тостом про Workspace Index (как в VS Code); демо его закрывает. Грабли:
  - **Авто-закрытие рисовалось дважды.** На `>` расширение зовёт `insertSnippet("$0</extra>")` после
    каретки, а сервер ещё и отвечает inline-подсказкой `</extra>`: призрак оставался рядом со вставленным
    тегом, Tab вставил бы его второй раз. Теперь правка, вписавшая в диапазон подсказки ровно её текст,
    гасит призрак, как `inlineCompletionIsVisible` эталона ([Extensions.md](Extensions.md)). Гейт
    `engines.diode: ">=0.21.1"`.

  `XML: Open XML Documentation` — webview, в `limits`. Смоук — undercurl `ETagRequired` и одно `</extra>`
  после набора `<extra>`; демо — `xml-lemminx`.
- **`myriad-dreamin.tinymist`** (#1309, сайт#74) — Tinymist Typst 0.15.12, шесть платформенных записей с нативным
  `out/tinymist` (сервер, компилятор Typst и typstyle), как у ruff; тулчейна нет. В манифесте только
  `onWebviewPanel:typst-preview`, встаёт расширение при открытии `.typ` по неявному событию языка. Грабли:
  - **Активация падала.** `activate()` без проверки зовёт `languages.registerDocumentDropEditProvider` и
    `registerDocumentPasteEditProvider` — первая теперь no-op, вторая работает (#1531). Гейт `engines.diode: ">=0.21.1"`.
  - **Многострочные сообщения в Problems склеиваются** (`…in codeHint: …`): строка дерева tuidom даёт `\n`
    нулевую ширину — баг движка (tuidom/tuidom#142), не обходится здесь. Hover показывает их строками.
  - **Enter в `.typ` — команда `tinymist.onEnter`**: запрос к серверу, потом `default:type "\n"` в текущую
    позицию. Набор, пришедший до ответа, обгоняет перевод строки (и в VS Code) — сценарий ждёт новую строку.

  `*strong*` и `_emphasis_` жирные и курсивные только по семантическим токенам — это признак живого сервера.
  Превью, Symbol/Content и прочие панели — webview, в `limits`; деревья Tool/Package/Label работают. Смоук —
  жирный `*Strong*`, Export PDF рядом с файлом, `#tab` → `table`, undercurl; демо — `tinymist`.
- **`GraphQL.vscode-graphql`** (#1306, сайт#71) — GraphQL 1.0.1, universal: сервер `graphql-language-service-server`
  на Node.js внутри vsix, тулчейна нет; работает на выпущенном 0.21.0, гейта нет. Язык `graphql`, грамматика и
  инъекция в `gql`-шаблоны JS/TS живут в зависимости `GraphQL.vscode-graphql-syntax` (`extensionDependencies`) —
  у неё своя запись в реестре, ставится следом за основным. Без файла graphql-config (`.graphqlrc*`,
  `graphql.config.*`) работает только подсветка. Активация `workspaceContains:**/package.json` будит расширение
  в любом JS-проекте: без конфига сервер пишет `graphql-config error, only highlighting is enabled` в свой канал
  Output, на экран ничего, как в VS Code; сказано в readme записи. Смоук — undercurl неизвестного поля,
  подсвеченный `query` (грамматика зависимости) и hover с описанием из схемы; демо — `graphql`.
- **`astro-build.astro-vscode`** (#1307, сайт#72) — Astro 2.17.5, universal: language server, TypeScript и Prettier
  внутри vsix, тулчейна нет. Грабли: `tsdk` клиент берёт в `activate()` из
  `<env.appRoot>/extensions/node_modules/typescript/lib` (как Volar) и без него падает на `reading 'tsdk'` —
  теперь там ссылка на наш TypeScript ([Common.md](Common.md), `loadAppRoot.ts`), отсюда гейт
  `engines.diode: ">=0.21.1"`. Astro: Find File References на время команды пишет в настройки воркспейса
  `references.preferredLocation` встроенного references-view — ключ объявлен дословно как в эталоне; наш peek и
  так панель Locations. Без `astro` в `node_modules` проекта сервер показывает тост `Couldn't find Astro in
  workspace` и работает дальше, как в VS Code; сказано в readme записи. TS-плагин расширения
  (`astro-ts-plugin-bundle`) работает во встроенном TypeScript: `.ts` видит тип импортированного `.astro`.
  Drag and drop файла в редактор (`DocumentDropEdit`) — в `limits`. Смоук — undercurl во frontmatter,
  подсвеченный `const`, hover на компоненте и Find File References; демо — `astro`.
- **`unifiedjs.vscode-mdx`** (#1308, сайт#73) — MDX 1.8.18, universal: language server и tsserver-плагин
  `@mdx-js/typescript-plugin` внутри vsix, тулчейна нет. Грабли: TypeScript-часть `.mdx` (диагностика JSX, hover)
  идёт не от своего сервера, а от встроенного TypeScript через плагин с `languages: ["mdx"]`; будит его расширение
  вызовом `extensions.getExtension('vscode.typescript-language-features').activate()`, а наш `activate()` отказывал
  неактивному — в сессии только с `.mdx` оставалась одна подсветка. Теперь `Extension.activate()` просит хост
  (`extensions.activate`, зависимости первыми). Клиент Volar зовёт `languages.registerDocumentDropEditProvider` без
  проверки — без функции падал после старта сервера и терял свои disposables; теперь это no-op. `tsdk` — как у
  Astro, из `env.appRoot`, отсюда гейт `engines.diode: ">=0.21.1"`. Ctrl+I (Toggle Emphasis) в терминале без kitty
  keyboard protocol приходит как Tab — в `limits` и readme. Смоук — undercurl в JSX-выражении, подсвеченные
  заголовок и тег, hover на компоненте и Toggle Strong; демо — `mdx`.
- **`NomicFoundation.hardhat-solidity`** (#1310, сайт#76) — Solidity 0.9.3, universal: language server на Node.js
  внутри vsix, `prettier-plugin-solidity` для Format Document. **`partial`.** Тулчейн — сам Hardhat: проект Hardhat
  без `hardhat` в `node_modules` сервер не грузит (`Cannot find module 'hardhat'`) и даёт только подсветку; solc
  качает Hardhat проекта в `~/.cache/hardhat-nodejs`. Смоук и демо берут `hardhat@2` из npm в кэш
  (`hardhatFixture.ts`) и линкуют в проект, в CI — сеть. Грабли:
  - **Тип задач `hardhat` не попадал в Run Task**: `taskDefinitions` с `"when": "shellExecutionSupported"`, а
    ключ у нас никто не ставил. Теперь `TaskService` выставляет его и соседей (`processExecutionSupported`,
    `customExecutionSupported`) в `true`, как node-хост эталона ([Tasks.md](workbench/Tasks.md)). Без гейта
    `engines.diode`: остальное работает и на 0.21.0.
  - **Hardhat 3 — без solc-диагностики**, это `limits`. Для Hardhat 3 сервер качает solc встроенным Hardhat 2.22
    (undici 5), а тот берёт глобальный диспетчер undici; после первого `fetch` в процессе (его делает Hardhat 3)
    там диспетчер встроенного undici node 26, и `request` падает (`HH502: Couldn't download compiler version list`,
    в статусе языка — Validation blocked). На node 22 (Electron VS Code) работает — несовместимость расширения с
    Node ≥ 24, не пробел Diode; hover, F12, completion и формат в Hardhat 3 живы. Hardhat 2 не задет: компилятор
    там из Hardhat проекта в отдельном процессе.

  Foundry (`forge`) вживую не проверялся — на машине его нет. Hover на модификаторе в заголовке функции сервер
  оставляет пустым, как в VS Code. Смоук — undercurl solc, подсвеченный `contract`, hover на `balances`, F12 в
  `Ownable.sol` и тип `hardhat` в Run Task; демо — `hardhat-solidity`.
- **`redhat.ansible`** (#1311, сайт#77) — Ansible 26.11.1, universal: ansible-language-server — node-скрипт внутри vsix,
  зависимости `ms-python.python`, `ms-python.vscode-python-envs`, `redhat.vscode-yaml` ставятся из реестра следом.
  Работает на выпущенном 0.21.0, гейта нет, правок Diode не понадобилось. Тулчейн машинный: hover и опции модулей —
  `ansible-doc` (ansible-core), диагностики — `ansible-lint`; CI ставит оба pipx'ом (`.github/actions/ansible-tools`),
  локально без них смоук и демо пропускаются (`ansibleToolsMissing`). Язык `ansible` даёт `filenamePatterns`
  расширения (`playbook.yml`, `*playbook*.yml`, `tasks/`, `roles/**/main.yml`, …) — прочий YAML остаётся YAML.
  Диагностика ansible-lint стоит на строке начала задачи (`- name:`), не на модуле. `partial`: Ansible Development
  Tools и формы Content Creator — webview, Lightspeed — вход Red Hat (`auth-lightspeed`), MCP-сервер — без языковых
  моделей; всё деградирует с предупреждением в канале Extensions, остальное живёт. На первом старте
  `ms-python.python` может показать тост «An Invalid Python interpreter is selected» — гонка его поиска окружений,
  на следующем старте нет; сказано в readme записи. Смоук — язык `ansible`, undercurl ansible-lint и hover модуля
  из `ansible-doc`; демо — `ansible`.
- **`ms-python.black-formatter`** (#1312, сайт#78) — 2026.8.0, universal: black 26.5.1 и его LSP-сервер — чистый
  Python внутри vsix (`bundled/libs`), зависимость `ms-python.python` ставится из реестра следом и отдаёт машинный
  `python3` — курируемый дефолт интерпретатора не нужен. CI ничего не ставит: `python3` на раннере есть, локально без
  него смоук и демо пропускаются (`pythonMissing`). Грабли: правки black — дифф difflib, и финальный перевод строки
  у файла без него приходит вставкой в `(lineCount, 0)`, на строку за документом. `clampPositionToDocument` (и
  `validatePosition` документа в extension host) прижимали такую позицию к `(lastLine, 0)`: `\n` вставал перед
  последней строкой, и каждое сохранение с formatOnSave добавляло пустую строку. Теперь строка за документом — его
  конец, строка до него — начало, как `validatePosition` эталона; своя копия старого прижатия в save participant
  удалена (модель прижимает сама). Отсюда гейт `engines.diode: ">=0.21.1"`. Попутно: `Output: Show <канал>` только
  переключал канал и скрытую панель не открывал (а с ним и Show Git Output) — теперь открывает вид Output без фокуса,
  как `showChannel(id, true)` эталона.
  `limits` — только notebook. Смоук — Format Document до вывода black на кадре и файл на диске после сохранения,
  побайтно равный выводу black (с финальным `\n`); демо — `black`.
- **`ms-python.mypy-type-checker`** (#1313, сайт#79) — **запинен 2026.4.0**, а не последний 2026.8.0: сборки Open VSX
  2026.6.0 и 2026.8.0 битые — `bundled/tool/lsp_server.py` импортирует `vscode_common_python_lsp`, а пакета в vsix
  нет, сервер падает на старте с `ModuleNotFoundError` в любом редакторе. Новую версию в реестр — только после
  живой проверки, что пакет вернулся (`bundled/libs/vscode_common_python_lsp`). Universal: mypy 1.15.0 и LSP-сервер —
  чистый Python внутри vsix, зависимость `ms-python.python` отдаёт машинный `python3` (нужен ≥ 3.10 — проверка
  самого расширения). Работает на выпущенном 0.21.0, гейта нет, правок Diode не понадобилось; CI ничего не ставит,
  локально без `python3` смоук и демо пропускаются (`pythonMissing`). Notebook-ячейки mypy-сервер пропускает сам,
  поэтому `limits` — только пин версии. Команда в палитре — `Mypy: Restart Server` (категория `Mypy`). Смоук —
  undercurl в открытом файле и ошибка неоткрытого файла в Problems (`reportingScope: workspace`); демо — `mypy`.
  Грабли демо: после Restart Server трассировка LSP новых диагностик (уровень `info` даёт `Trace.Messages`, как в
  VS Code) за секунду уносит строку перезапуска из видимой части Output — демо возвращается к ней поиском (Ctrl+F)
  в логе, а не ловит её по времени.
- **`stylelint.vscode-stylelint`** (#1315, сайт#81) — 3.0.0, universal. Линтер расширение не бандлит, как ESLint:
  сервер грузит `stylelint` из `node_modules` проекта (иначе глобальный, иначе молчит), поэтому смоук и демо ставят
  `stylelint` и `stylelint-config-standard` в проект (`writeNpmProject`, `npm` на раннере есть — отдельного action
  не нужно, без `npm` кейс пропускается). Проверено со Stylelint 18. Работает на выпущенном 0.21.0, гейта нет,
  правок Diode не понадобилось; статический разрыв `SnippetTextEdit` — общий код `vscode-languageclient`, сервер
  Stylelint таких правок не шлёт. Lint All Files читает файлы с диска, несохранённые правки открытого файла в его
  результат не попадают — в VS Code так же. Пункты дополнения `stylelint-disable*` приходят без `range` и с `/* `
  внутри `insertText`: набранное `/* stylelint-dis` превращается в `/* /* stylelint-disable-line rule */`, потому что
  заменяется только слово под кареткой — как в VS Code; набирать надо без `/*`. Смоук — undercurl, `Stylelint(<rule>)`
  в Problems, Lint All Files с неоткрытым файлом и `source.fixAll.stylelint` при сохранении; демо — `stylelint`.
- **`ms-python.flake8`** (#1314, сайт#80) — 2026.8.0, universal: flake8 7.3.0 и LSP-сервер — чистый Python внутри
  vsix, в отличие от mypy пакет `vscode_common_python_lsp` в сборке есть. Интерпретатор — машинный `python3` через
  `ms-python.python`, гейта нет, правок Diode не понадобилось; CI ничего не ставит, локально без `python3` смоук и
  демо пропускаются (`pythonMissing`). Сервер сам перезапускается на смене `flake8.*` в
  `.diode/settings.json` и линтит только на открытии и сохранении: новый `.flake8` действует после сохранения или
  `Flake8: Restart Server`. Quick fix `Flake8: Run document formatting` (только E2xx) зовёт Format Document — без
  Python-форматтера Diode пишет «No formatter» в статус-баре, как эталон; сказано в readme записи. `limits` — только
  notebook. Смоук — undercurl F401 и `Flake8(F401)` в Problems; демо — `flake8`.
- **`ms-python.debugpy`** (#1318, сайт#84) — Python Debugger 2026.6.0, платформенные артефакты (набор ruff): внутри
  vsix — debugpy 1.8.20 (Python, `bundled/libs`), интерпретатор — машинный `python3` через зависимость
  `ms-python.python` из реестра; CI ничего не ставит, локально без `python3` смоук и демо пропускаются
  (`pythonMissing`). `ms-python.python` сам не отлаживает (его `extensionPack` у нас не ставится), так что дубля нет —
  в его записи «отладки нет в магазине» заменено ссылкой на debugpy. Грабли: `activate()` после регистрации
  отладчика зовёт предложенный `workspace.registerPortAttributesProvider` (`portsAttributes`), которого не было, —
  активация падала посреди: F5, шаги и Debug Console жили (зарегистрированы раньше), а no-config-отладка
  (`debugpy app.py` в новом терминале — коллекция окружения с `PATH` к `bundled/scripts`) и API расширения
  терялись. Теперь это no-op (портов Diode не пробрасывает), отсюда гейт `engines.diode: ">=0.21.1"`. Визуализаторы
  (`registerDebugVisualization*`) — no-op с прошлых задач, это единственный пункт `limits`. В палитре команда
  называется `Python Debugger: Python Debugger: Debug Python File` — заголовок расширения уже несёт категорию, в VS
  Code так же. Сразу после шага CALL STACK ~420 мс показывает под новым верхним кадром кадры прошлой остановки
  (после Step Out — `main` дважды и «Load 1 More Stack Frames»), пока не догрузится остаток, — это эталонный
  `callStackView` против мигания, а не пробел; демо ждёт стек целиком. Смоук — F9, F5 по `debugpy`-конфигурации и
  остановка в `add()` с `a`, `b` в VARIABLES; демо — `debugpy`.
- **`vscjava.vscode-java-debug`** (#1319, сайт#85) — Debugger for Java 0.60.0, universal. Отладочный сервер — бандл
  jdt.ls внутри `redhat.java`, но в манифесте зависимости нет (в VS Code её тянет Extension Pack for Java): readme
  записи велит ставить `redhat.java` рядом, смоук и демо ставят её сами (`installVsix`).
  Нужен JDK (без него не стартует `redhat.java`), локально без JDK смоук и демо
  пропускаются (`jdkMissing`); в CI JDK есть на раннере, отдельного action не нужно. Фикстура собирается под
  `maven.compiler.release` 17: на раннере `JAVA_HOME` — 17, программа запускается на JDK проекта, а цель 21
  потребовала бы 21. Грабли: на выпущенном 0.21.0 code lens `Run | Debug` не появляется — расширение активируется
  раньше `redhat.java` и берёт её API через `Extension.activate()`, которое до #1349 отказывало неактивному
  расширению; отсюда гейт `engines.diode: ">=0.21.1"`, правок Diode не понадобилось. `Run Java`/`Debug Java` в
  эталоне скрыты из палитры (`commandPalette` `when: false`) — они в меню ▾ кнопки Run в заголовке редактора и в
  контекстном меню; «Run Java из палитры» спеки проверяется через ▾. `registerTerminalLinkProvider` — no-op с прошлых
  задач, LM-инструменты игнорируются (единственный пункт `limits`). Смоук — code lens, F9 и F5 без `launch.json`,
  остановка в `App.add(int,int)` с `a`, `b` в VARIABLES; демо — `java-debug`.
- **`vscjava.vscode-java-test`** (#1328, сайт#96) — Test Runner for Java 0.47.0, universal, **`partial`**, гейт
  `engines.diode: ">=0.22.0"` (зависимость `vscode-java-debug` требует 0.21.1, проверено на выпущенном 0.22.0),
  правок Diode не понадобилось. `redhat.java` и `vscode-java-debug` объявлены в `extensionDependencies` — установка
  по id тянет обе из реестра. Open VSX пишет лицензию `None`, в `LICENSE.txt` vsix — MIT. JUnit 5 фикстура берёт
  из Maven Central при импорте jdt.ls (в CI `~/.m2` в кэше), цель — `maven.compiler.release` 17, как у java-debug.
  Грабли: контейнер Testing появляется только с первым контроллером, а контроллер расширение создаёт после старта
  jdt.ls и сразу ставит `java:testRunnerActivated` — смоук ждёт этот ключ, демо — глиф запуска у метода, а не
  `Java: Ready`. Тесты расширение запускает через `debug.startDebugging` с `noDebug`, поэтому на запуске открывается
  и Debug Console (как в VS Code), вывод теста — там, а Test Results пишет «did not record any output». `limits`:
  профиль `Run Tests with Coverage` не предлагается (покрытия нет, #1215 п.3), лишние профили из `java.test.config`
  не выбрать — запускается профиль по умолчанию. Смоук — Run All из вида Testing, `1/2` и `5 != 6` после
  падающей строки; демо — `java-test`: дерево до методов, Run All и Test Results, глиф в гаттере, Debug Test at
  Cursor с брейкпоинтом, Go to Test Subject и Go to Test.
- **`fwcd.kotlin`** (#1321, сайт#87) — Kotlin 0.2.36, universal, **`partial`**, гейта нет, правок Diode не понадобилось.
  Серверов в vsix нет: на первом старте расширение качает kotlin-language-server и kotlin-debug-adapter с GitHub, и
  распаковка **виснет навсегда** (статус-бар `Unpacking Kotlin Language Server...`, `activate()` не завершается).
  Причина — рантайм, а не API: `extract-zip@2` → `yauzl@2` → `fd-slicer` ставит своему ReadStream `destroyed = true`
  до конца чтения, а `Readable.resume()` в Node 26 выходит сразу для уничтоженного потока (в 22/24 — нет), и хвост
  первого deflate-entry больше 64 КБ остаётся в буфере. Воспроизводится голым node 26 вне Diode; общий пробел — в
  #1215. Обход в readme записи и в `limits`: релизы руками и `kotlin.languageServer.path` / `kotlin.debugAdapter.path`.
  Вторые грабли: первый старт спрашивает «Ok, continue / Disable», и `activate()` ждёт ответа; неотвеченный вопрос
  Diode закрывает через минуту (`NOTIFICATION_ASK_TIMEOUT_MS`), расширение принимает `undefined` за Disable и пишет
  `kotlin.languageServer.enabled: false` в пользовательские настройки. Поэтому сессия drive с ним не доходит до
  `ready`, пока вопрос висит (`--no-wait-ready` и клик), а смоук и демо жмут кнопку (`acceptKotlinFirstRun`).
  **JDK 25 сервер не переживает**: встроенный компилятор Kotlin 2.1 падает на старте
  (`IllegalArgumentException: 25.0.5.1` из `JavaVersion.parse`), а `JAVA_HOME` раннера — 25. Action отдаёт JDK 21
  раннера в `KOTLIN_JAVA_HOME`, фикстура — в `kotlin.java.home` (его расширение передаёт серверу и Gradle как
  `JAVA_HOME`), остальным Java-сьютам `JAVA_HOME` не трогаем; в readme и `limits` — JDK 11–21 (сайт#88).
  Classpath сервер берёт у `gradle` из PATH (или `./gradlew`), без него stdlib нет и `println` — unresolved reference;
  Gradle (8.14.3, с кэшем `~/.gradle`) и распакованные серверы (`node_modules/.cache/diode-kotlin-fixture`) ставит
  `.github/actions/kotlin-tools`, JDK — раннера; локально без любого из них смоук и демо пропускаются
  (`kotlinToolsMissing`). Отладчик запускает собранные классы — демо собирает проект `gradle classes` перед
  `Debug` из code lens. Гонка сервера: правка, пришедшая, пока он переиндексирует символы после Gradle, может
  остаться без lint (изменение он принял — `Re-parsing`, а `Linting` не идёт) до следующей правки, и в Problems висит
  старая ошибка; поэтому демо после исправления ждёт сохранённый текст, а не чистые Problems. Смоук — `TYPE_MISMATCH` в Problems без `UNRESOLVED_REFERENCE` (classpath Gradle приехал),
  undercurl и hover `fun greet(): String`; демо — `kotlin`.
- **`vscjava.vscode-gradle`** (#1320, сайт#86) — Gradle for Java 3.18.0, universal: Gradle-сервер и языковой сервер —
  jar'ы на JDK машины, Gradle приходит через `gradlew` фикстуры `e2e/fixtures/gradleSample` (настоящий wrapper
  Gradle 9.2.1: вид Gradle Daemons зовёт `gradlew --status`, заглушка оставила бы его пустым; Gradle 8.x на Temurin 25,
  на котором расширение запускает Gradle на раннере, падает с `Unsupported class file major version 69`). Дистрибутив (~130 МБ) кэширует
  `.github/actions/gradle-cache`; Java берёт `user.home` из passwd, а не из `$HOME`, поэтому изоляция HOME в e2e
  `~/.gradle` не переносит. Грабли: `TreeView.reveal` строил цепочку родителей только через `getParent` провайдера,
  а Gradle на каждый запрос отдаёт свежую строку `Tasks` между проектом и группами, которую его `getParent`
  пропускает, доходя до папки воркспейса, которой в однокорневом дереве нет, — Find Gradle Task ничего не
  раскрывал. Теперь, как `_resolveParent` эталона, показанный элемент поднимается по своим строкам, и только
  неизвестный спрашивает `getParent`. Это не гейт записи: `works` от этого не зависит, кроме Find Gradle Task.
  Цифра у задачи в Recent Tasks всегда `(0)` и в VS Code (readme записи). Без JDK смоук и демо пропускаются
  (`gradleJdkMissing`). Смоук — дерево с `gradle-sample` и `Tasks`, `gradle: hello` с `BUILD SUCCESSFUL`; демо —
  `gradle`: дерево, Run Task из контекстного меню, Pin Task, Recent Tasks, Gradle Daemons, автодополнение в
  `build.gradle` (набор по клавише: один `sendText` попап не открывает).
- **`christian-kohler.path-intellisense`** (#1325, сайт#92) — Path Intellisense 2.8.0, universal, `full`, гейт
  `engines.diode: ">=0.22.1"`. Грабли — два отличия от эталона:
  - **Группы по score.** Расширение регистрирует один провайдер на `javascript` и тот же ещё раз на `*`. Мы
    спрашивали всех разом, и в `.js` каждый файл шёл два раза (три — с путями встроенного TypeScript). Теперь, как
    `provideSuggestionItems` эталона, провайдеры идут группами равного score (`orderedGroups`), и первая группа с
    пунктами (или с сохранёнными при ретриггере) заканчивает запрос; сниппеты — рядом, вне групп
    (`provideCompletionGroups`). В HTML поэтому отвечает встроенный HTML-сервер (`lib/`), а `*`-провайдер
    расширения не спрашивается — так же в VS Code.
  - **`[...]` в глобах.** `tsconfig.json` для маппинга `baseUrl` расширение ищет `findFiles("[tj]sconfig.json")`, а
    наш `globToRegExp` читал скобки буквально. Теперь наборы как в `parseRegExp` эталона: `!`/`^` первым — отрицание,
    `-` — диапазон, `]` сразу после `[` — член набора, `/` внутри выбрасывается.

  Пути встроенного TypeScript остаются рядом с пунктами расширения, как в VS Code; readme расширения советует
  `javascript.suggest.paths: false`. Ключи `js/ts.suggest.paths` (и устаревшие `javascript.*`/`typescript.*`) теперь
  есть у `diode-lsp-typescript`: middleware выбрасывает пункты `File`/`Folder`. `external module name` эталон тоже
  выбрасывает, но typescript-language-server даёт ему kind `Module`, как и namespace, — имена пакетов остаются.
  Ключ, добавленный или убранный на ходу со значением по умолчанию (`"js/ts.suggest.paths": true` рядом с
  `typescript.suggest.paths: false`), не доходил до extension host: изменение считалось по слитой модели, а она не
  меняется. Теперь `ConfigurationSnapshot.changeFrom` сравнивает каждый слой, как `compareAndUpdate*Configuration`
  эталона, и `inspect()` в расширении видит ключ сразу.
  Смоук — `"./` в `.js` при `js/ts.suggest.paths: false`: каждый пункт один раз, вход в `lib/`, маппинг `@shared`.
- **`ms-vscode.makefile-tools`** (#1323, сайт#90) — Makefile Tools 0.12.17, universal, **`partial`**, гейт
  `engines.diode: ">=0.22.1"`. Работает на `make` и компиляторе машины (на раннере CI оба есть, без них кейс
  пропускается — `makefileToolsMissing`). Грабли те же, что у CMake Tools (фикс пришёл с #1364): `makefile.configureOnOpen` объявлен с
  `default: null`, и только `null` заставляет расширение спросить «Would you like to configure…» при открытии папки с
  `Makefile`; на 0.22.0 `?? defaultValue` превращал `null` в `undefined`, вопрос не появлялся и проект не
  конфигурировался сам (руками `Makefile: Configure` работал). Заодно уходит необработанное исключение в телеметрии
  настроек (`makefile.panel.visibility`, `defaultLaunchConfiguration` — тоже `null`). Кнопок в статус-баре у 0.12 нет
  и в VS Code (создаются скрытыми): конфигурация и цели — в виде Makefile (Project Outline). Проблем-матчер — только
  из `problemMatchers` конфигурации (`$gcc` с `fileLocation: autoDetect` и `${command:makefile.makeBaseDirectory}`
  работает). `limits`: отладка запускает `cppdbg` и IntelliSense-провайдер ходит в Microsoft C/C++, которого нет на
  Open VSX; вместо него — `makefile.compileCommandsPath` и clangd. Смоук — вопрос при открытии, цель `hello` из quick
  pick в Project Outline, сборка в терминале; демо `makefile-tools` — ещё конфигурация Debug и запуск бинаря.
- **`ms-vscode.cmake-tools`** (#1322, сайт#89) — CMake Tools 1.25.10, universal, на `cmake` и компиляторе машины (в
  образе CI-раннера они есть, action не нужен). Гейт `engines.diode: ">=0.22.1"`: на 0.22.0 расширение не
  активировалось и не конфигурировало. Грабли — три отличия от эталона, каждое роняло основной сценарий:
  - **`EventEmitter.fire` без своего эмиттера.** Расширение отдаёт `emitter.fire` колбэком другому объекту, и
    `fire` зовётся с чужим `this`. `Emitter.fire` эталона там тихо ничего не делает, наш бросал `this.listeners is not
    iterable` — и активация падала. Теперь `fire` с чужим `this` — no-op.
  - **`null` — значение настройки.** У `cmake.cacheInit` нет ни `default`, ни `type`, дефолт по `getDefaultValue` —
    `null`; `WorkspaceConfigStore.get` превращал его в `undefined` через `??`, и Configure падал молча (исключение
    глотает `catch` расширения, видно только по `Failed to configure project`). Теперь `defaultValue` отвечает только
    за отсутствующий ключ, как `ExtHostConfiguration.get`.
  - **`filenames` языка без учёта регистра.** Манифест объявляет `CMakelists.txt`, эталон сравнивает
    `equals(…, true)`; у нас `CMakeLists.txt` был Plain Text.

  Заодно API-команда `vscode.revealTestInExplorer` (CMake: Reveal Test Explorer): `TestItem` уходит полным id в
  `_revealTestInExplorer`. Отладка таргета — `limits`: нужен `cppdbg` из Microsoft C/C++, которого нет на Open VSX;
  Edit CMake Cache (UI) — webview. Смоук — кит в квик-пике, `hello (Executable)` в Project Outline, F7 с
  `Build finished with exit code 0`; без `cmake`/`g++` пропускается (`cmakeToolsMissing`).
- **`alefragnani.Bookmarks`** (#1324, сайт#91) — 14.1.1, universal, чистый JS без тулчейна. Гейт
  `engines.diode: ">=0.22.1"`: на 0.22.0 ломались два сценария. Грабли — три отличия от эталона:
  - **Неканонический путь в `openTextDocument`.** Uri закладки расширение собирает само:
    `folder.uri.with({ path: "/ws/" + "/" + relative })` — с двойным слэшем. Эталон открывает документ под
    `asCanonicalUri` (`normalizePath` для схем с файловым провайдером), и `/ws//a.ts` — тот же `/ws/a.ts`; у нас
    клик по строке дерева Bookmarks открывал вторую вкладку с отдельной моделью того же файла. Теперь адаптер
    основной стороны нормализует путь `file:` (`UriUtils.normalizePath`) в `workspace.openTextDocument` и
    `editor.showTextDocument` (через него же `vscode.open`), а `openTextDocument` отвечает каноническим uri, по
    которому подпроцесс берёт документ (`ensureDocumentData` эталона).
  - **`TextEditor.selection` забирал фокус.** Bookmarks: List на каждый активный пункт квик-пика ставит
    `selection` и зовёт `revealRange`; наш `setActiveEditorSelections` вдобавок фокусировал редактор, и ArrowDown
    с Enter уходили в текст вместо квик-пика. `$setSelections` эталона фокус не трогает — теперь и наш.
  - **Клик по строке дерева во время его обновления терялся.** На каждую добавленную или изменённую закладку
    Bookmarks обновляет корень дерева; подпроцесс сразу забывал handle'ы строк, и клик по ещё нарисованной строке
    до перечитки корня молча ничего не делал. Эталон держит старые узлы до ответа `$refresh`
    (`_nodesToClear`) — теперь и мы: их команды работают, пока основная сторона не перечитала корень.

  Меню строки (`editor/lineNumber/context`, #1374): правый клик по номеру строки — Add Bookmark / Add Labeled
  Bookmark, на строке с закладкой — Remove Bookmark (`when` по массиву `bookmarks.linesWithBookmarks` из
  `setContext`, команды читают `lineNumber` и `uri` аргумента); правый клик по `●` в полосе глифов — то же меню.
  Запись магазина ещё называет это `limits` — правится в репозитории сайта отдельно. `limits`: What's New — webview.
  Смоук — иконка в гаттере на двух строках, Jump to Previous, клик по строке дерева в той же вкладке; демо —
  `bookmarks` (плюс List, Toggle Labeled, закладка из меню строки и закладки после перезагрузки окна).
- **`formulahendry.auto-rename-tag`** (#1326, сайт#93) — 0.1.10, universal, свой языковой сервер — node-скрипт
  внутри vsix, тулчейна нет. Активация `*` старт не замедляет (перезагрузка окна с расширением и без — в пределах
  шума). Гейта нет: переименование пары работает и на 0.22.0. Грабли:
  - **Undo откатывал одно переименование.** На каждую букву расширение переименовывает парный тег
    `TextEditor.edit` с `undoStopBefore: false` и `undoStopAfter: false`. В эталоне правка без стопа перед ней
    присоединяется к открытому шагу набора, и Ctrl+Z откатывает букву вместе с переименованием. У нас к шагу
    присоединялась только предыдущая правка расширения без стопа после, а шаг набора — нет: undo откатывал одно
    переименование, расширение видело правку в парном теге и переименовывало обратно. Теперь шаг открыт, пока его
    не закроют (→ [EditorPart.md](workbench/EditorPart.md)); readme записи просит Diode 0.22.1 ради undo.
  - **Очень быстрый набор теряет переименование** — гонка самого расширения: ответ сервера на устаревшую версию
    документа отбрасывается, а следующая буква уже сравнивает с непереименованной парой. В темпе человека не
    воспроизводится; смоук и демо `auto-rename-tag` ждут строку сервера `Auto Rename Tag has been initialized.` в
    его канале OUTPUT (раньше правка ничего не переименовывает), а демо — ещё и переименования после каждой буквы.

  В HTML при `editor.linkedEditing: true` расширение выключает себя само — пару правит встроенная связанная правка.
- **`mechatroner.rainbow-csv`** (#1327, сайт#95) — 3.24.1, universal, чистый JS, тулчейна нет. Колонки красят
  грамматики расширения (скоупы `rainbow1`…`rainbow10` на цвета темы), диалект с `;` или `|` в `.csv` от 10 строк
  расширение распознаёт само и меняет язык документа. Гейта нет: всё, кроме цвета CSV Lint, работает на 0.22.0.
  Грабли:
  - **CSV Lint — это не диагностика, а пункт статус-бара.** Вердикт расширение пишет иконкой (`$(error)`,
    `$(alert)`, `$(pass)`), цветом пункта (`StatusBarItem.color`, CSS-строка) и текстом в `tooltip`. `color` был
    стабом — теперь красит текст пункта (CSS-строка или `ThemeColor`, как `IStatusbarEntry.color` эталона); readme
    записи просит Diode 0.22.1 ради цвета. Текст ошибки («запись 3 — 4 поля», «Click to recheck») и справка о колонке —
    во всплывашке над пунктом при наведении мыши (#1375); ссылки в ней пока не кликаются.
  - Hover с именем колонки — только по команде (`editor.action.showHover`), как всякий hover в Diode.

  `limits`: RBQL и выбор разделителя (Set rainbow separator) — webview; обводка трекинга колонки — border-декорация,
  клетке её нечем нарисовать. CSV Lint расширение гоняет само при открытии файла (`rainbow_csv.enable_auto_csv_lint`),
  а ручной прогон полсекунды держит серый «processing» — красный до команды ещё не ответ на неё. Смоук — три колонки
  трёх цветов и красный `CSVLint` после открытия; демо — `rainbow-csv` (плюс hover, зелёный CSV Lint после правки,
  Align / Shrink, TSV и `;`).
- **`vscodevim.vim`** (#1330, сайт#97) — 1.32.4, universal, чистый JS, тулчейна нет. Гейт `engines.diode: ">=0.22.2"`:
  печатные клавиши доходят до vim только через команду `type`, которую он переопределяет (#1383), а `O`, `cc`, `:q!`,
  `:e!`, `gd` и прокрутка зовут встроенные команды, добавленные после 0.22.1 (#1384, #1385). Грабли:
  - **Подсветка поиска рисовала свотч.** Тип декорации `searchHighlight` у vim несёт `after: { color: "transparent",
    backgroundColor }` без `contentText` — у эталона это `::after` без `content`, он не рисуется. Мы считали пустой текст
    с цветом свотчем ColorDetector и вставляли `■ ` за каждым совпадением. Теперь без `contentText` вставки нет;
    свотч — только у явного пустого или пробельного `contentText` (Tailwind).
  - IME-хуки vim (`compositionStart`/`compositionEnd`/`replacePreviousChar`) не срабатывают: композиции в терминале нет.
  - В Visual каретка — тонкая черта, блок над концом выделения vim рисует декорацией (как в эталоне).
  - `unhandled rejection … globalStorage/vscodevim.vim/.registers` в логе хоста — баг расширения и в эталоне: каталог
    `globalStorageUri` vim создаёт только при первой записи истории (`:` или `/`), а регистры пишет и раньше.

  Окна и вкладки (`Ctrl+W h/j/k/l`, `:tabn`, `:tabm`, размеры) — с #1387 (тот же гейт). `limits`: `cursorMove` (`gj`/`gk`,
  `M`, `zh`/`zl` — #1386), `:ls`, quickfix (`:copen`/`:cn`), `:lopen`, `:vimgrep`, `:retab`, `gO`, ручные свёртки, относительные
  номера строк (`vim.smartRelativeLine`). Смоук — Normal с блочной кареткой, `jdd`, `:w` (файл на диске), `/foo` без
  свотча и `n`; демо — `vim` (сценарии приёмки: `w`/`x`, `dd`, `yy`+`p`, `u`, `.`, Insert, Visual + `d`, `:w`, поиск).
- **`KevinRose.vsc-python-indent`** (#967) — universal, Enter в `.py` идёт через
  `pythonIndent.newlineAndIndent`. Enter между скобками (`foo(|)`, висячий отступ) зовёт
  `insertSnippet` без `await`, с пустым edit builder: без этого метода перевод строки терялся.
  `insertSnippet` разбирает шаблон в ядре (`editor/contrib/snippet`, #1031) и открывает сниппет-сессию
  (#1032): с `pythonIndent.useTabOnHangingIndent` Tab после висячего отступа уводит каретку к закрывающей скобке
  (`$0` эталона в конце вставки, перед `)`). Каретка едет в том же запросе `editor.insertSnippet`, что и
  правка: следующая клавиша приходит раньше ответа расширения. Смоук — набор посимвольно, файл на диске после `def f(x):` и `foo(`, Tab к скобке с `useTabOnHangingIndent`.
  Клавиша, обогнавшая ответ на Enter, сделала бы правку устаревшей и потеряла бы перевод строки
  (проверка версии как в эталоне), поэтому клавиши ждут ответа → [Extensions.md](Extensions.md).
- **`dbaeumer.vscode-eslint`** — universal. Расширение НЕ бандлит линтер: eslintServer резолвит
  библиотеку eslint из `node_modules` открытого проекта, поэтому тестовые обвязки доносят её сами
  (`eslintFixture.ts`: кэшируемый `npm install eslint` + симлинк в воркспейс; закоммитить такую
  фикстуру нельзя). Смоук — undercurl `no-extra-semi`; e2e — fix on save.
- **`Catppuccin.catppuccin-vsc`** (#84) — первая цветовая тема: четыре темы через
  `contributes.themes` (Mocha / Macchiato / Frappé — `vs-dark`, Latte — `vs`), `tokenColors` inline,
  141 цвет с альфой из 564 — носитель для композитинга tuidom. Runtime-часть (`dist/main.cjs`,
  перегенерация тем из настроек) не используется: файлы тем читаются из vsix как есть. Смоук —
  `"workbench.colorTheme": "Catppuccin Mocha"` → фон редактора в кадре равен `editor.background` из
  `themes/mocha.json`, тема есть в пикере.
- **`golang.go`** (сайт#19) — universal, гейт `engines.diode: ">=0.9.2"` (до #657 активация падала на
  `vscode.debug`). `support: partial`: отладчика нет (`debug test` — тост), Testing view нет,
  welcome/pprof — webview; code lens, inlay hints, навигация, ссылки импортов, `@`, `#` и обе иерархии работают; требование Go toolchain — пунктом в `limits` и в readme (решение человека,
  как JDK у `redhat.java`). gopls в vsix нет — расширение ставит его само `go install`; смоук кладёт
  заранее собранный gopls в GOBIN (в CI — `.github/actions/go-tools`), без Go кейс пропускается
  (`requires` у чека). Open VSX пишет id как `golang/Go` — см. открытый пункт про регистр id в
  [TODO/Extensions.md](../TODO/Extensions.md#магазин).
- **`Anthropic.claude-code`** (сайт#20) — шесть платформенных vsix по 125–138 МБ (внутри бинарь CLI;
  universal на Open VSX нет). Гейт `engines.diode: ">=0.9.5"` — терминал вкладкой справа (#675),
  `config.*` в when (#676) и `editor/title` (#677); решение человека — запись опубликована до
  релиза, у 0.9.4 она «несовместима», dev-сборки ставят. Лицензия проприетарная — в `license`
  дословная строка манифеста, байты не хостим. `support: partial`: webview-чат, `Ctrl+Esc` только с
  kitty-протоколом; нужен `claude` CLI в PATH — терминальный режим набирает голое `claude`, вшитый
  бинарь не использует. Смоук — пункт статус-бара, лок с `ideName: "Diode"` и MCP `initialize`
  пробным клиентом (настоящий CLI не запускается — [TESTING.md](../TESTING.md)).
- **`Gruntfuggly.todo-tree`** (#862, сайт#26/#27) — Open VSX 0.0.215 (последняя там; 0.0.226 с VS
  Marketplace не берём — байты пришлось бы хостить). Гейт `engines.diode: ">=0.12.0"`: нужны
  `env.appRoot` с rg по пути VS Code (#870) и субпроцесс, переживающий `uncaughtException` (#873) —
  таймер подсветки 0.0.215 зовёт `ThemeColor(...)` без `new`, в OUTPUT → Extension Host это строка
  `uncaught exception in extension code`, дерево живёт. `support: partial`: нет подсветки тегов в
  тексте (мост декораций — только gutter и overview ruler), иконки контейнера, tooltip'ов, бейджей
  Git/Problems на узлах файлов (`showBadges` лишь ставит `resourceUri` — у нас это иконка файла), и
  иконок строк тегов по умолчанию: расширение генерирует их SVG-файлами в globalStorage, `ThemeIcon`
  появляется только для codicon'а из настройки (`"icon": "$(flame)"`). Узлы стартуют свёрнутыми,
  компактные папки склеивают корень воркспейса с единственной папкой (`workspace/src`), как в VS Code.
  Внешние изменения файлов — только с `todo-tree.general.enableFileWatcher` (дефолт `false`); при
  запуске из исходников `diode.log` в воркспейсе меняется непрерывно и сбрасывает 500-мс дебаунс
  watcher'а — проверять на бинаре. Тот же `diode.log` даёт «лишние» теги в счётчике статус-бара
  (замечание «6 при трёх тегах» из спеки — это он). Смоук — `TODO : first` в кадре после показа
  контейнера с `todo-tree.tree.expanded: true`.
- **`EditorConfig.EditorConfig`** — прокси на сток; смоук — `[*.tabbed] indent_size=3` применяется.
- **`formulahendry.auto-close-tag`** — прокси на сток Open VSX 0.5.15; смоук — набранный `>` закрывает тег,
  каретка остаётся между тегами, отмена удаления `>` не закрывает его второй раз (`event.reason`, нужен
  Diode новее 0.12.3). Предел самого расширения: `.then` после `editor.edit` возвращает каретку и при
  отвергнутой устаревшей правке, поэтому символы, набранные быстрее ответа хоста, встают не по порядку
  (`<em>xtte`). Живьём — только на первой правке и с интервалом клавиш около 3 мс; при обычном наборе не
  воспроизводится. Эталон отвергает устаревшую правку той же проверкой версии (`mainThreadEditor.applyEdits`).
- **`DavidAnson.vscode-markdownlint`** — прокси на сток Open VSX 0.62.1, линтер в бандле, без языкового сервера. Гейт
  `engines.diode: ">=0.12.5"`: на 0.12.4 `markdownlint.openConfigFile` пишет конфиг по умолчанию в активный документ,
  а не в безымянный `.markdownlint.json` (#931). Сниппеты комментариев `markdownlint-disable` предлагаются в попапе
  подсказок (#1293). Смоук — MD018 в Problems, quick fix через `Ctrl+.`, конфиг в отдельной вкладке. После
  `source.fixAll` каретка сдвигается: расширение заменяет документ целиком через `editor.edit`.
- **`yzhang.markdown-all-in-one`** — прокси на сток Open VSX 3.6.2, без языкового сервера. Гейт `engines.diode: ">=0.12.6"`:
  расширению нужны ядровые `tab`, `editor.action.insertLineAfter` и `editor.action.insertSnippet` (#968), в 0.12.5 их нет.
  `support: partial`. Привязки `enter`, `tab`, `ctrl+b`, `ctrl+i` ограничены языками Markdown в `when`: вне `.md` клавиши
  ведут себя как раньше, `Ctrl+B` переключает боковую панель. Поэтому у `insertLineAfter` нет ядровой `ctrl+enter` эталона.
  В терминале без расширенных клавиш `Ctrl+I` — тот же байт, что Tab, а `Ctrl+M` — что Enter; остаётся палитра. Линза оглавления в 3.6.2 — только
  статус (`Table of Contents (up to date)`, `command: ''`), кнопки Update нет, обновляют `toc.update` и сохранение
  (`toc.updateOnSave`). Подсказки файлов и якорей — за настройкой `markdown.extension.completion.enabled`, по умолчанию
  выключена, как и в эталоне. Своего превью Markdown в Diode нет, поэтому `markdown.previewStyles`, `markdownItPlugins` и
  `autoShowPreviewToSide` не действуют. `setDecorations` виден частично: зачёркивание рисуют и грамматика (`markup.strikethrough` темы), и декорация расширения
  (`textDecoration: line-through`, #1058) — без второй его не было бы только в теме без стиля зачёркивания; у code span
  нет фона, а рамки не будет и дальше (`border` клетке нечем нарисовать). При
  активации расширение пишет в stderr `"undefined" is not valid JSON`: читает `VSCODE_NLS_CONFIG`, которого у нас нет,
  ловит ошибку и работает на английском.
- **`christian-kohler.npm-intellisense`** — прокси на сток Open VSX 1.4.5, `support: full`, правок в ядре не понадобилось.
  Гейт `engines.diode: ">=0.12.5"` — последний тег на момент записи. Читает устаревший `workspace.rootPath`: без открытой
  папки не регистрирует ни провайдер, ни команду, как и в VS Code. Встроенный TS-клиент тоже предлагает зависимости из
  `package.json`, поэтому `left-pad` в попапе ничего не доказывает: смоук смотрит на `@types/…`, у которого TS срезает
  префикс. `npm-intellisense.import` вставляет строку в позицию каретки (`selection.start`), а не в начало файла; `;\r\n`
  из `importLinebreak` приводится к EOL документа. Escape в quick pick даёт в расширении `TypeError` (`item.label` от
  `undefined`) — в журнале это `unhandled rejection`, файл не меняется, хост жив. Смоук выбирает пункт стрелкой, а не
  набором `@types`: `@` закрывает попап, и пока tsserver не прогрелся, тот не возвращается (ядро, не расширение).
- **`biomejs.biome`** — прокси на сток Open VSX 3.8.1, бинаря в расширении нет: сервер берётся из `@biomejs/biome` в
  `node_modules` проекта, без пакета расширение молчит, как и в VS Code. Берём релизный канал: `2026.10.241124` из «latest»
  Open VSX — pre-release, реестр его отвергает. Гейт `engines.diode: ">=0.12.8"`: нужны `editor.defaultFormatter` и format on
  type из коммитов после тега 0.12.7. `support: partial`: нет пикера Format Document With, Biome выбирают настройкой.
  Триггер format on type у сервера — `}`, а не `;` и не Enter. Inlay hints, линзы, навигацию и символы сервер не даёт, смоук
  проверяет это по журналу. У команд форматирования лимита времени нет, как в эталоне; format on save обрывается на
  дедлайне участника сохранения (5 с), и большой файл сохраняется без форматирования. Смоук ставит пакет в каталог проекта через `npm` и без него пропускается.
- **`oxc.oxc-vscode`** (#1316, сайт#82) — 1.64.1, universal. Ни oxlint, ни oxfmt в расширении нет, как у Biome: оба
  сервера — `oxlint --lsp`/`oxfmt --lsp` из `node_modules` проекта, запускаются `node` с PATH; смоук и демо ставят
  `oxlint` и `oxfmt` в проект (`writeNpmProject`, без `npm` кейс пропускается). Гейта нет. Грабли: `oxc.applyAllFixesFile`
  применяет только safe-фиксы, как `oxlint --fix`, — у `no-debugger` фикс лишь suggestion, поэтому фикстура включает
  `prefer-const`; `oxc.fixKind: "safe_fix_or_suggestion"` Fix all не расширяет, `debugger` убирает только quick fix.
  Сообщения oxlint двухстрочные (`help:` второй строкой) — строка Problems соединяет строки сообщения двумя пробелами
  (в VS Code — несколько строк в узле дерева, у нас строка дерева одна). Логи сервера в Output (`Oxc (Lint)`,
  `Oxc (Fmt)`) идут уровнем `[error]`: languageclient пишет так stderr сервера, куда oxc шлёт и INFO. Смоук — undercurl,
  `no-debugger` с `help:` в Problems, Fix all, Format Document, Toggle oxlint; демо — `oxc`.
- **`streetsidesoftware.code-spell-checker`** (#1317, сайт#83) — 4.10.0, universal, `support: partial`: сервер CSpell и
  словари внутри vsix, тулчейна нет. Две правки Diode, отсюда гейт `engines.diode: ">=0.21.1"`. Активация падала на
  `window.onDidChangeActiveNotebookEditor` — у `window` теперь есть notebook-члены редакторов, как у `workspace` члены
  документов: редакторов нет, события не стреляют. Деревья Spelling Issues и Words with Issues живут в контейнере
  панели: `openView` активировал вкладку, пока панель скрыта, а показ панели событий видов не давал — дерево так и не
  узнавало, что оно на экране, и стояло с начальным `message` «No open documents.». Теперь показ панели и
  вспомогательной панели даёт `onDidShowView` их активной вкладке, а скрытие — `onDidHideView`, как
  `onDidChangeViewVisibility` эталона. Без второго закрытая панель открывалась заново на каждом движении курсора:
  расширение раскрывает слово в Words with Issues, только пока `treeView.visible`, а оно оставалось `true`. Скрытие
  сайдбара `visible` всё ещё не гасит — у сайдбара нет события видимости. Поведение
  расширения, а не наше: Add Word to Workspace Dictionary пишет в кастомный словарь воркспейса, без него — в
  `cSpell.words` настроек воркспейса, а не в `cspell.json` (туда — quick fix «to config» или Add Word to CSpell
  Configuration); дерево Spelling Issues показывает только видимые в редакторах файлы. `limits` — webview (Info view,
  Configuration Info, страница настроек) и notebook. Смоук — undercurl на `.md`, строка находки в дереве панели,
  открытой из скрытого состояния, и Disable Spell Checking For Workspace; демо — `code-spell-checker`.
- **`bradlc.vscode-tailwindcss`** (#974) — прокси на сток Open VSX 0.16.0. Сервер — отдельный процесс, `tailwindcss` берётся
  из проекта (v3 и v4), а стартует сервер, только если в воркспейсе есть конфиг v3 или CSS с импортом Tailwind: в проекте без
  него расширение молчит, как в VS Code. Гейт `engines.diode: ">=0.12.8"`: правки ядра после тега 0.12.7. Первый запрос
  цветов и ссылок сервер держит до сборки проекта — дольше 5 с, поэтому у цветов и ссылок дедлайна больше нет, как в эталоне;
  `ColorDetector` спрашивает провайдеры тиком позже, когда документ уже у хоста (иначе файл, открытый по ходу сессии,
  оставался без квадратиков до правки). Hover отдаёт CSS
  блоком кода, а `stripMarkdown` срезал внутри кода `*` как курсив и `\` как экранирование (`calc(var(--spacing) * 4)`,
  селектор `.bg-\[\#ff0000\]`) — код теперь прячется до разметки и экранирований, как в CommonMark, а попап сохраняет
  отступ строк кода. Пункт подсказки вида Color рисует квадратик своего цвета вместо значка, как `colorspan`
  эталона: цвет берётся эталонным `ColorExtractor` из label, detail или края documentation (у Tailwind — `"#fe9a00"`), поле
  `color` у пункта — tuidom 0.30.0. `support: partial`: квадратик перед именованным цветом в тексте (`bg-red-500`) расширение
  рисует само через `setDecorations` со вставкой `before` и цветом в `renderOptions` диапазона — мост этого не знает (класс C,
  #1023); через `registerColorProvider` идут только произвольные значения (`bg-[#ff0000]`), у них квадратик есть.
  `editor.quickSuggestions.strings` расширение не просит и не трогает: подсказки в `class="` открываются по триггерным символам
  сервера (пробел, `-`, `"`, `:`), с дефолтом `strings: off`, как в эталоне. Смоук — undercurl конфликта `p-4`/`p-6`, квадратик
  у `bg-[#ff0000]`, CSS в hover, quick fix, квадратик в подсказке `text-amber-`, `tailwindCSS.sortSelection`, линза
  `Generates 11 classes` в CSS v4; пакет ставится через `npm`, без него кейс пропускается.
- **`tamasfe.even-better-toml`** — прокси на сток Open VSX 0.21.2, сервер taplo в WASM внутри расширения. Гейт
  `engines.diode: ">=0.12.8"`: нужны ссылки из #1012 и замена текста в поле rename, обе правки вышли после тега 0.12.7.
  `support: partial`: схемы из каталога schemastore не подхватываются. Причина проверена: 0.21.2 сравнивает `$schema`
  каталога с `https://json.schemastore.org/schema-catalog.json`, а живой каталог отдаёт `https://www.schemastore.org/…`;
  тот же каталог с одним исправленным значением `Cargo.toml` получает схему. В коде taplo адрес поправлен после 0.21.2,
  новой версии в Open VSX нет. Работают `#:schema` и `evenBetterToml.schema.associations`. Сообщение в OUTPUT
  `did not match any variant of untagged enum SchemaCatalog` — про это, а не про нас. Ссылки сервер отдаёт только при
  `evenBetterToml.schema.links: true` и только для ключей, у которых в схеме есть `x-taplo.links`. При синтаксической
  ошибке сервер не проверяет дубликаты ключей, поэтому `conflicting keys` видно только в файле без синтаксических ошибок.
  Статус-бар остаётся `no schema selected` до первой правки файла: текст меняется только по уведомлению
  `taplo/didChangeSchemaAssociation`, а расширение подписывается на него после `client.start()`. Подсказки и hover при этом
  уже работают. В пикере `TOML: Select Schema` схема из `associations` видна дважды: список отдаёт сервер, причину не
  разбирали, выбор пункта работает. Inlay hints, линзы, implementation, иерархии, linked editing и format on type сервер не
  даёт: это фиксируют `extensionHost.toml.test.ts` и смоук по журналу.
- **`shardulm94.trailing-spaces`** — прокси на сток Open VSX 0.4.4. Подсветка хвостовых пробелов — фон
  `trailing-spaces.backgroundColor` (по умолчанию `rgba(255,0,0,0.3)`, композит над фоном редактора, #981); рамку
  `borderColor` клетке нарисовать нечем, она пропадает. Подсветка стоит на координатах последнего `setDecorations`:
  расширение шлёт его на каждое изменение документа. `Delete - Modified Lines Only` сравнивает документ с файлом на диске, git не
  использует: в репозитории и вне его поведение одно, безымянный документ чистится целиком. `trimOnSave` — will-save
  `waitUntil`: каретка в удалённом хвосте встаёт на конец текста, undo возвращает пробелы и каретку, следующее
  сохранение чистит снова. Сообщение «Deleting N trailing space regions» в статус-баре обрезано общим пределом
  `MAX_ITEM_WIDTH` (24 ячейки, `extensionStatusBarAdapter.ts`), в эталоне предел — 40% ширины окна. Смоук — колонка
  каретки в кадре и байты файла, для команды и для `trimOnSave`.
- **`vscjava.vscode-maven`** (#977) — прокси на сток Open VSX 0.45.3. Гейт `engines.diode: ">=0.12.6"`: нужны `window.createInputBox` и кнопка Back (`New Project`), константно ложные `commandPalette` и ключ `isWorkspaceTrusted`. Плагины в дереве приходят со строки без `id`, а после `mvn help:describe` расширение переименовывает строку: handle такой строки строится из подписи и меняется, поэтому `treeView.refresh` несёт `previousHandle`, и воркбенч перечитывает родителя (как `getItemsToRefresh` эталона). В Dependencies конфликт и его предки до корня несут `resourceUri` с `?hasConflict`, дубль — `?isDuplicate`; провайдер декораций расширения (без события, только по запросу) отвечает `C` цветом `list.warningForeground` и `D` цветом `list.deemphasizedForeground`, и они видны у правого края строк (#1278; стоковый кейс — `extensionHost.mavenTreeView.test.ts`, нужен `mvn`). `support: partial`: `Debug` в меню цели плагина отладчик не запускает (тост расширения `Debugger for Java is required`), пункт в меню чужого вида `javaProject.maven` не показывается. Нужен `mvn` из PATH или `maven.executable.path`: без него тост `Maven executable not found in PATH`, битый явный путь расширение передаёт в терминал как есть. `maven.goal.custom` и `maven.project.effectivePom` без аргумента не показывают ничего или падают, и в эталоне тоже: у них `when: never`, зовут их из дерева или через `maven.goal.execute` → `Custom ...`. Quick fix `Add a dependency` появляется, только когда каретка внутри `<dependencies>`, а не на самом теге. Генерация архетипа задаёт вопросы в терминале (`Define value for property`), фокус туда не переходит, как в эталоне. Смоук — `a:b` в секции, чистая от `when: never` палитра и `BUILD SUCCESS` цели, без `mvn` кейс пропускается (`requires`).
- **`llvm-vs-code-extensions.vscode-clangd`** (#976, сайт#43) — прокси на сток Open VSX 0.6.0, universal. Гейт
  `engines.diode: ">=0.12.8"`: нужны ключи `resource*` (без них `Alt+O`, `Shift+Alt+T` и пункты меню редактора с
  `resourceLangId == cpp` молчали) и `reveal` сразу после `setContext` (`Show AST` ставит `clangd.ast.hasData` и зовёт
  `reveal(null)`, не дожидаясь ключа; изменения ключей у нас расходились микрозадачей позже, `when` вида ещё был
  ложен, и секция оставалась закрытой — теперь `setContext` рассылает изменение сразу, как эталон). Бинаря в расширении нет: `clangd` из PATH или `clangd.path`, без него тост с кнопкой Install, загрузка —
  `clangd_<версия>` в globalStorage, расширение само пишет `clangd.path` и делает `clangd.restart` (на linux/arm64 сборки
  нет: «No clangd 23.1.0 binary available»). Без `compile_commands.json` у clangd нет фонового индекса: F12 на функцию из
  другого файла ведёт на объявление в заголовке, `#`, Implementations, входящие вызовы и подтипы видят только открытые
  файлы — в сьютах они идут с базой компиляции. `#` отдаёт определение, а не объявление. `support: partial`: неактивные
  ветки препроцессора приглушены: тип с `isWholeLine` и `opacity` (`clangd.inactiveRegions.opacity`, 0.55) смешивает цвет
  текста с фоном (#1058), смоук сверяет цвет комментария в `#if 0` и вне его. `commandPalette` у стока не
  применяется (общая строка «not applied yet»): `Types: Show Base Classes` видна в палитре и вне C++. Сьюты
  `extensionHost.clangd*` и CI-шаги ставят `clangd` из apt; без него — пропуск (`clangdMissing`). Смоук — undercurl на
  `int x = "s";`, сценарий `clangd` — подсказки, `Alt+O`, дерево типа и AST.
- **`redhat.vscode-yaml`** (#972, сайт#40) — прокси на сток Open VSX 2.0.0, сервер `yaml-language-server` в бандле. Open VSX
  отдаёт «latest» `2.1.2026102308`, но это pre-release (`preRelease: true`), реестр его не берёт. Гейт
  `engines.diode: ">=0.12.8"`: ссылки (#1012) и `@` (#989) влиты после тега 0.12.7. `support: partial`. Схема — из
  модлайна `# yaml-language-server: $schema=...` (относительный путь работает без сети), `yaml.schemas` или каталога
  schemastore.org (`.github/workflows/*.yml` → `GitHub Workflow` в статус-баре, клик — пикер схем, линза над первой
  строкой открывает схему через провайдер содержимого). Без сети схема по URL пропускается, YAML-проверки (`Map keys
  must be unique`) остаются. Сервер отдаёт символы, F12 и rename по якорям, ссылки на `$ref: "#/…"`, quick fix `Delete
  unused anchor`, on-type на Enter (отступ после `key:` и `- `, нужен `editor.formatOnType`); inlay hints,
  implementation, иерархий и linked editing у него нет — это фиксирует `extensionHost.yaml.test.ts`. `configurationDefaults`
  `[yaml]` дают `strings: true` в `editor.quickSuggestions`: plain-скаляр (`shell: b`) — строковый токен грамматики, и
  без этой настройки попап бы не открылся; в комментарии он молчит. В кавычках (`shell: "b`) авто-подсказок нет, как и в
  эталоне: диапазон пункта у сервера начинается с кавычки, а `"b` с меткой `bash` фильтр не сводит. Hover сервера
  начинается с `#### <заголовок схемы>` — `stripMarkdown` снимает ATX-заголовки вне fenced-блоков. Пределы в `limits`:
  hover без markdown-рендера, URL схемы из модлайна обрезан в статус-баре общим `MAX_ITEM_WIDTH` (24 ячейки). При старте
  расширение спрашивает про телеметрию Red Hat тостом: смоук, сьют и сценарий ставят `redhat.telemetry.enabled: false`.
- **`svelte.svelte-vscode`** (#975) — прокси на сток Open VSX 110.3.2; сервер, компилятор Svelte и TypeScript лежат в
  vsix, ставить ничего не надо. Гейт `engines.diode: ">=0.12.8"`: символы документа (#989) и рабочей области (#1014) и
  `showTextDocument` рядом из этой задачи — после тега 0.12.7. Inlay hints и линза ссылок идут по настройкам TypeScript
  (`typescript.inlayHints.*`, `typescript.referencesCodeLens.enabled`): своих ключей для них манифест не объявляет, сервер
  читает чужие, как в VS Code. TS-плагин `typescript-svelte-plugin` (#1283) грузится во встроенный TypeScript через
  `contributes.typescriptServerPlugins` (#1282) и включается `_typescript.configurePlugin` по `svelte.enable-ts-plugin`
  (по умолчанию `false`; вопрос «включить TS-плагин?» приходит при первом открытом `.svelte`, `Enable` пишет настройку):
  `.ts` видит пропсы импортированного компонента в completion и hover, F12 ведёт в `.svelte` (и в шим-класс, как в
  эталоне), rename пропса из `.ts` правит атрибут в разметке. Плагин работает только в проекте с `svelte` в
  `node_modules` («not a Svelte project» иначе) — тесты и смоук берут его симлинком из vsix (`linkSvelteRuntime`). Он
  загружен и выключенным, и тогда прячет шим `declare module '*.svelte'` из типов `svelte`: импорт `.svelte` в `.ts` даёт
  2307, как в VS Code с тем же плагином. Включённый после того, как tsserver загрузил проект с выключенным плагином, он не
  видит уже разрешённые импорты `.svelte` (tsserver не переразрешает их на `configurePlugin`, эталон шлёт ту же команду и
  требует Restart TS Server; у нас — перезапуск Diode); вкл/выкл в проекте, загруженном с включённым, — сразу. Подробности
  — `extensionHost.svelte.tsPlugin.test.ts`. Сниппеты (`contributes.snippets`) предлагаются в попапе подсказок (#1293). Rename из разметки переименовывает импорт через алиас
  (`greet as salute`): сервер всегда просит у TS префикс и суффикс, в VS Code так же. Call hierarchy видит вызовы, а не
  ссылки: `on:click={increment}` — не вызов. Type hierarchy, on-type и ссылок документа у сервера нет, тест это фиксирует.
  `Extract Component` создаёт файл и пишет текст в его модель без вкладки: файл грязный до сохранения, выход спрашивает
  про него, как в эталоне; в корне проводника он появляется только после refresh — известная дыра «корень дерева
  Explorer не наблюдается» ([FileTreePerformance](../TODO/FileTreePerformance.md)). `Show Compiled Code` открывает превью рядом
  и просит у провайдера содержимого текст по `window.activeTextEditor`: новая пустая группа становилась активной до
  открытия, и превью писало «no svelte file selected»; теперь, как в эталоне, группа добавляется без активации, а
  активирует её открытие. Смоук — undercurl, `Enable` и настройка в файле,
  `Show Compiled Code`, рестарт сервера, пропсы `Button` в completion `main.ts`, открытого после ответа, и undercurl
  встроенного TypeScript в `.ts`.
- **`Angular.ng-template`** (Angular Language Service) — прокси на сток Open VSX 22.2.0, universal, гейт
  `engines.diode: ">=0.18.0"`, `support: partial`. Ядро не правилось: сервер `@angular/language-server` и TypeScript
  лежат в vsix, клиент — `vscode-languageclient` по `TransportKind.ipc`, документы `{scheme: file, language: html}` и
  `{scheme: file, language: typescript}`. TypeScript берётся из поставки расширения, если не задан `typescript.tsdk`, в
  VS Code так же. Angular в vsix нет: клиент спрашивает сервер `IsInAngularProject`, и ответ «да» только с
  `@angular/core` в `node_modules` проекта, поэтому обвязки доносят его сами (`angularFixture.ts`: кэшируемый
  `npm install`, симлинк в воркспейс). Работают ngtsc-диагностика в `.html` и во встроенном `template:`, completion
  членов, компонентов и привязок, hover (и во встроенном `template:`) и F12 из шаблона в компонент, ссылки из `.ts` в шаблон, линза `Go to component`,
  `Go to template` и `View Template Typecheck Block`, подсветка шаблонов инъекциями грамматик. Сервер расширение
  форкает по **каталогу** `server`: бинарь в режиме node (`runAsNode`) импортировал путь как ESM-модуль и на 0.18.0
  падал с `ERR_UNSUPPORTED_DIR_IMPORT`. Запись уже была опубликована с гейтом 0.18.0, а опубликованную версию не
  правят; решение человека — запись не снимать, исправление выходит в следующей версии. Смоук магазина ставит
  расширение бинарём, поэтому ловит именно это. Пределы:
    - HTML во встроенном `template:` (#1203) — как в VS Code: middleware расширения кладёт весь текст `.ts` в
      виртуальный документ `angular-embedded-content://html/<uri>.html` своего `TextDocumentContentProvider` и
      сливает ответ Angular с `vscode.executeCompletionItemProvider`/`vscode.executeHoverProvider` по нему; отвечает
      встроенный `html-language-features`. Hover — ответ Angular, если он есть (на элементе это `(element) span:
      HTMLSpanElement`), иначе HTML (MDN на статическом атрибуте). Две детали ядра, обе калька эталона: документ
      без модели запрашивает языковые фичи (`openDocumentWithoutModel`, в эталоне так делает создание модели в
      `$tryOpenDocument`) — это и будит HTML-расширение по `onLanguage:html`, когда открыт только `.ts`; API-команда
      держит документ ссылкой на время вызова (`referenceDocument`, `createModelReference` эталона), и документ
      провайдера, который никто не открывал, закрывается вместе с ней — у провайдера Angular нет `onDidChange`, и
      следующий вызов обязан перечитать текст. Активация в эталоне не ждётся, поэтому самый первый запрос, который
      будит HTML-расширение, может прийти без HTML-тегов. Сьют — `extensionHost.angular.embeddedHtml.test.ts`,
      герметичный близнец — `extensionHost.htmlLsp.virtualDocument.test.ts`.
    - Find All References из `.ts` показывает `.ts`-места дважды: отвечают встроенный TypeScript и Angular. Эталон
      дедуплицирует в `goToSymbol.ts` (`_sortedAndDeduped`), `getReferences.ts` — нет (#1200).
    - Rename из `.ts` не доходит до шаблона, **в VS Code так же**: `rename.ts` эталона берёт провайдер, чей
      `prepareRename` дал место, а middleware Angular пропускает `prepareRename` только внутри строковых литералов,
      так что готовит и переименовывает встроенный TypeScript.
    - В логе бывает `Notification angular/projectLoadingStart defines 0 params but received 1 arguments` —
      несоответствие внутри самого расширения, на работу не влияет.

    Смоук — undercurl ngtsc(2339) под `missingProp` в `.html`; сьют — `extensionHost.angular.test.ts`, демо —
    `angular-lsp`.

- **`timonwong.shellcheck`** (#970) — прокси на сток Open VSX 0.48.4. Гейт `engines.diode: ">=0.12.8"`: нужны ссылки в редакторе (#953) и правки этой задачи из коммитов после тега 0.12.7. `shellcheck.runtime: "auto"` на десктопе — это `native`, сам на wasm не падает: без бинаря расширение пишет `The shellcheck program was not found`, кнопка `Try experimental WebAssembly` тоста переключает настройку. При первом запуске этот тост стоит в очереди за `What's New` (тосты идут по одному), редактор живёт. `Apply fix` расширение отдаёт, только если запрошенный диапазон лежит внутри диагностики, поэтому `Ctrl+.` шлёт точное выделение, как `CodeActionOracle`, а если под кареткой исправлений нет, они добираются запросом `only: quickfix` с конца ближайшего маркера строки (`includeNearbyQuickFixes` эталона, но он спрашивает у всех маркеров, и настройки у нас нет). `support: partial`: нет walkthrough (сниппеты предлагаются в попапе, #1293) — кнопка `See What's New` только пишет в лог `command "workbench.action.openWalkthrough" not found`. С `shellcheck.markdownDiagnostics` hover под диагностикой показывает и блок расширения: `stripMarkdown` срезает HTML-теги (`supportHtml` до UI не доходит и не нужен), иконки `codicon` и цвета не рисуются (#1021). `Show wiki` и ссылка в `# shellcheck disable=` идут через внешний открыватель: браузер, а без графической сессии тост с адресом. Клика по коду в Problems нет: `Diagnostic.code.target` до панели не доезжает. Hover открывается командой (`Ctrl+K Ctrl+U`), наведения мышью в редакторе нет. Смоук — wasm, без внешнего инструмента: undercurl, код в Problems, hover с `markdownDiagnostics` без тегов, `Apply fix`, диагностика при наборе, `Disable`, ссылка, модальный диалог.
- **`waderyan.gitblame`** (#1234, сайт#61) — прокси на сток Open VSX 13.1.0: 14.0 требует `vscode >=1.138`, последний совместимый с нашим 1.127 — 13.1. Гейт `engines.diode: ">=0.19.1"`. Расширение встаёт по `onFileSystem:file` (его `workspaceContains:**/.git/HEAD` прячет дефолтный `files.exclude`, в эталоне так же) и ищет git через `git.path`: дефолт обязан быть `null`, как в эталоне — на пустой строке `?? "git"` не срабатывал, и расширение звало пустую команду («Not in a git repository»). С `gitblame.inlineMessageEnabled` blame текущей строки стоит после неё (пустой диапазон на столбце `MAX_SAFE_INTEGER`, `after` + MarkdownString `hoverMessage`); Show Hover (`Ctrl+K Ctrl+U`) с кареткой в конце строки показывает ховер — по умолчанию строку `git blame`, с `gitblame.extendedHoverInformation: "inline"` — коммит, автора и время. `<br>` между строками ховера срезается вместе с тегами, и строки склеиваются (рендеринга markdown нет). Мышиного ховера нет. Сьют — `e2e/gitBlameStock.test.ts`.
- **`eamodio.gitlens`** (#1410, сайт#99) — прокси на сток Open VSX 19.7.0: сборки `2026.12.*` там — pre-release, 19.7.0 —
  последний релиз. Гейт `engines.diode: ">=0.22.2"`: нужны вкладка ресурса провайдера (#1407) и имя из
  `resourceLabelFormatters` (#1410). `support: partial`. Работают blame текущей строки после неё и в статус-баре,
  полосы и blame в гуттере и «GitLens: Open File at Revision...»: quick pick коммитов файла, выбор открывает
  `gitlens:` ресурс (провайдер `isReadonly`) вкладкой только для чтения рядом с рабочей копией. Имя вкладки
  `a.ts (1a2b3c4)` — из `contributes.resourceLabelFormatters` (`${path} (${query.ref})`, `tildify`), иконка — по
  имени файла. Не работают webview: Commit Graph, Home, Launchpad, Commit Details, Inspect, Visual File History —
  на открытии тост «webviews can't be shown in the terminal». GitLens CLI (`gk`) не ставится («CLI is not
  installed» в логе), на редактор это не влияет. Смоук и сценарий-демо `gitlensRevisionTab` — палитрой, как
  пользователь: Open File at Revision → первый коммит → вкладка `a.ts (<sha7>)` с текстом первого коммита, набор в
  ней отказан; общий ход — `e2e/helpers/gitlensFixture.ts`.
- **`maptz.regionfolder`** — на Open VSX не опубликован, немодифицированный vsix перевыложен в
  `artifacts/` реестра (`kind: "proxy-hosted"`, MIT).

## Отладка C/C++: `vadimcn.vscode-lldb` (CodeLLDB)

Приёмка вехи 1 эпика отладчика — #1149. Запись магазина — `proxy-openvsx` 1.12.3, universal, `support: partial`,
гейт `engines.diode: ">=0.17.0"` (minor, в котором вышел отладчик; dev- и nightly-сборки гейт не блокирует).

- **Первая активация** (`onStartupFinished`) скачивает платформенный пакет (`codelldb-<platform>.vsix`, ~30 МБ) с
  релизов GitHub и ставит его командой `workbench.extensions.command.installFromVSIX` (#1134); прогресс —
  тост «Acquiring CodeLLDB platform package». Без сети адаптер не стартует. Пакет есть и под linux-arm64.
- **API:** `vscode.lm.registerTool` — null-объект (#1133, warn-строка в Output); адаптер —
  `DebugAdapterInlineImplementation` поверх обратного TCP (`ReverseAdapterConnector`); `${command:pickProcess}` —
  quick pick процессов; `contributes.views.debug` (Modules, Excluded Callers) — в Run and Debug: ключ `debug`
  контейнера видов ведёт в `workbench.view.debug`, как `getViewContainer` эталона (до #1149 виды уходили в Explorer).
- **Консоль** по умолчанию в режиме `commands`: ввод — команда LLDB (`frame variable sum`), выражение — с `?`.
- **Проверено живьём** (`drive --install vadimcn.vscode-lldb`, gcc 15, aarch64): F9 + F5 с `preLaunchTask`, остановка
  с подсветкой строки, VARIABLES (массив, структуры, указатель на список), F10/F11/Shift+F11, Continue до следующей
  итерации, WATCH, выражение в Debug Console, `"terminal": "integrated"` + `scanf`, Stop, Restart, attach с
  `${command:pickProcess}`. Сценарий — `codelldb` (`e2e/scenarios/codelldb.scenario.ts`, `network: true`, без gcc —
  пропуск).
- **Не работает:** вывод HTML (`debugger.display_html`, webview), вид дизассемблера; LM-инструменты молча не
  регистрируются.
- **`continued` перед `stopped`.** На шаг CodeLLDB отвечает, шлёт `continued {threadId: 0, allThreadsContinued: true}` и
  через ~10 мс `stopped`; ядро часто разбирает оба события в одной задаче (между двумя событиями эталон границы задачи не
  ставит). Фильтр `continued` в `DebugSession` снимает только остановки, пришедшие до него, иначе он стирал новую, и
  заголовок CALL STACK терял «Paused on step» (отступление, #1149).
- **Как в эталоне, хотя выглядит странно:** после шага CALL STACK держит «Load More Stack Frames», пока не нажмёшь:
  CodeLLDB объявляет `supportsDelayedStackTraceLoading` и не шлёт `totalFrames`, второй запрос остатка стека не меняет нижние кадры, и
  `refreshTopOfCallstack` эталона не шлёт события. Debug Console открывается после ответа на `launch` — уже после
  того, как `runInTerminal` показал терминал, поэтому поверх оказывается консоль.

## Отладка Node.js: `ms-vscode.js-debug` (JavaScript Debugger)

Приёмка вехи 3 эпика отладчика — #1161. Запись магазина — `proxy-openvsx` 1.140.1, universal, `support: partial`,
гейт `engines.diode: ">=0.18.2"` (дочерние сессии #1159 и правки #1161 вышли после 0.18.1). В комплекте js-debug нет
(решение человека 2026-11-14), поэтому путь пользователя — F5 на `.js`: без отладчиков F5 и Ctrl+F5 открывают Run and
Debug (`debug.openView` эталона), кнопка Run and Debug спрашивает «You don't have an extension for debugging
JavaScript…», ответ ищет в магазине `@category:debuggers JavaScript`. После установки F5 предлагает Node.js первым в
списке отладчиков и стартует без `launch.json`.

- **Проверено живьём** (`drive --install`): `launch` с брейкпоинтом (сессия-родитель «Launch Program» и дочерняя
  `app.js [pid]` — js-debug всегда отлаживает через дочернюю сессию), `child_process.fork` — брейкпоинт в дочернем процессе, его сессия в CALL STACK под родителем,
  `attach` к `node --inspect`, JavaScript Debug Terminal, npm-скрипты (`Node.js...` в Select and Start Debugging —
  динамические конфигурации, «Run Script: start» идёт через `node-terminal`), авто-аттач в режиме smart.
- **JavaScript Debug Terminal** перед каждым подключением зовёт `workspace.requestWorkspaceTrust` — API из предложения
  `workspaceTrust` (оно у js-debug в `enabledApiProposals`). Без члена `node app.js` в терминале висел неподключённым;
  теперь он есть в рантайме и отвечает `true` (модели доверия нет). Остальное из предложения (`portsAttributes`,
  `tunnels`) js-debug проверяет на `typeof` и обходится без них.
- **Авто-аттач** у эталона — не js-debug, а встроенное `vscode.debug-auto-launch` (Node Debug Auto-attach): пункт
  статус-бара «Auto Attach: Smart», команда `Debug: Toggle Auto Attach`, IPC-сервер, через который процессы из
  терминала просят js-debug подключиться (`extension.js-debug.setAutoAttachVariables` кладёт переменные в
  `environmentVariableCollection`). Оно у нас встроенное, код эталона дословно (`scripts/import-vscode-editor.mjs`):
  вендорный файл не проходит наш `tsc` (эталон собирает его с `@types/node` 24, где `data` сокета — `Buffer`), поэтому
  прелюдия `// @ts-nocheck`. По умолчанию `debug.javascript.autoAttachFilter` — `disabled`, пункта статус-бара нет;
  переменные достаются только новым терминалам, как в эталоне.
- Сценарий — `js-debug` (`e2e/scenarios/jsDebug.scenario.ts`, `network: true`): F5 без `launch.json`, Debug Terminal,
  Toggle Auto Attach → Smart и `node app.js` в новом терминале.
- **Не работает:** отчёт `Debug: Diagnose Breakpoint Problems` — вебвью. Отладка в браузере (Chrome, Edge,
  встроенный браузер) не проверялась.
- **Как в эталоне, хотя выглядит странно:** в Select and Start Debugging → Node.js... «JavaScript Debug Terminal» и
  «Run Current File» стоят дважды — для папки и для пользовательского launch (`getDynamicConfigurationsByType` эталона
  спрашивает провайдер по каждому launch). Сессия «Run Script: …» не кончается вместе со скриптом — её закрывает Stop,
  и вместе с ней js-debug закрывает свой терминал. В узком сайдбаре имя дочерней сессии в CALL STACK съедает метка
  состояния справа (`PAUSED ON BREAKPOINT`), как ellipsis у эталона.

## Merge Conflict: встроенный `vscode.merge-conflict`

У эталона это часть продукта, поэтому у нас он встроенный, а не запись магазина. Сначала был прокси на
пересборку Eclipse Theia 1.95.3 (#969, #1004), но тогда пользователь не видел линз, пока не поставит расширение
сам, а версия отставала от запинненного тега. Код эталона лежит дословно в `extensions/merge-conflict/src/`
(`scripts/import-vscode-editor.mjs`, `--check` следит за дрейфом). Телеметрия — null-объект
`telemetryReporter.ts`. Активация `onStartupFinished`.

Блоки current и incoming залиты на всю ширину строки токенами `merge.*Background` (#981), подписи
`(Current Change)` / `(Incoming Change)` в заголовках — `after`-вставки (#1054). `Compare` держится на двух правках
ядра: сторона `vscode.diff` читается и из провайдера содержимого, а не только из файлового сервиса (порядок как в
`TextModelResolverService`: сначала провайдер ФС), а `Range.toJSON` отдаёт эталонную пару `[start, end]`:
расширение кладёт `JSON.stringify` диапазонов в query и разбирает обратно как массив. `merge-conflict.next` при
переходе вверх ставит конфликт верхней строкой, и линза над ним остаётся за краем: прокрутка на строку вверх её
показывает. Тест — `e2e/mergeConflict.test.ts` (линза в кадре, `Compare` с обеими сторонами, клик
`Accept Incoming`, байты файла), сценарий-демо — `e2e/scenarios/merge-conflict.scenario.ts`.

## HTML: встроенный `vscode.html-language-features`

Решение человека 2026-11-17 (#1202): код эталона — клиент и сервер — лежит дословно в
`extensions/html-language-features/{client,server}/` (`scripts/import-vscode-editor.mjs`, `--check` следит за
дрейфом), а не `vscode-langservers-extracted` со своим клиентом. Своё — только `main.ts` вместо эталонного
`client/src/node/htmlClientMain.ts` (тот ищет сервер рядом со своим `package.json` на диске, а у builtin файлов на
диске нет) и `lib/settingsSections.ts`. Активация `onLanguage:html`/`onLanguage:handlebars`, сервер стартует лениво
на первом документе.

- **Сборка и поставка.** `build-extensions.mjs` собирает сервер одним ESM-файлом
  `server/out/node/htmlServerMain.mjs` (≈3.3 МБ, `typescript` — внешний), `pack-ts-server.mjs` кладёт его в
  `ts-server.bundle` рядом с `node_modules/typescript` и `jquery.d.ts`: режим `<script>` берёт TypeScript и
  `lib.*.d.ts` того же пакета, что и встроенный tsserver (ассет вырос на ≈3.4 МБ, своей копии TypeScript нет).
  Путь хост отдаёт переопределением дефолта `diode.html.bundledServerPath` (`builtinConfigInjection`, как у TS);
  запуск — эталонный `{ module, transport: ipc }`: `fork` берёт `process.execPath` хоста расширений, под SEA это
  бинарь в node-режиме. Единственная вырезка в коде эталона — каталог `lib.*.d.ts` в `javascriptLibs.ts`: эталон
  ищет его в `../../node_modules` (свои `extensions/node_modules` VS Code), у нас — там, куда резолвится
  `typescript`. Вендоренный код компилируется своим `tsconfig.json` (опции эталона: импорты типов без
  `import type`), корневой его исключает, `npm run typecheck` и `check:diff` гоняют оба.
- **Секции настроек чужих builtin'ов.** Сервер читает секции `css` (`css.lint` целиком в CSS-валидатор) и
  `js/ts` (`implicitProjectConfig.strictNullChecks` без проверки), которые в VS Code всегда объявлены
  `css-language-features` и `typescript-language-features`. У нас их нет, клиент отвечает `null`, и валидация
  всего документа падала на каждой правке. Middleware `workspace/configuration` в `main.ts` дополняет ответ:
  пустая секция и дефолты эталона для ключей, которые сервер разыменовывает.
- **handlebars** подключается, как в эталоне, через `contributes.htmlLanguageParticipants` своего манифеста —
  клиент читает его из `extensions.allAcrossExtensionHosts` (proposed `extensionsAny`, у нас один хост — это
  `extensions.all`). Для этого декларативные расширения теперь в каталоге `extensions.all` с `packageJSON`.
- **Отступления.** Авто-вставка `html/autoInsert` идёт через `insertSnippet`, сниппеты подсказок — сниппет-сессией
  (#1290): каретка встаёт как в VS Code. Картинка Baseline в hover элемента рисуется подписью `!Baseline icon` — markdown движка
  картинок не знает. `editor.suggest.insertMode` у нас нет, ядро и так берёт `replacing`-диапазон — как
  `configurationDefaults` эталона для html. `html.mirrorCursorOnMatchingTag` устарел и в эталоне ни на что не влияет.
- **Тесты** — `extensionHost.htmlLsp*.test.ts` против собранного сервера (completion, hover, авто-вставка, формат,
  символы, folding, ссылки, `<style>`/`<script>`, валидация, handlebars, виртуальный документ через
  `vscode.executeCompletionItemProvider`/`vscode.executeHoverProvider`), демо — `e2e/scenarios/html-language-features.scenario.ts`.
  `formulahendry.auto-close-tag` смоук проверяет на `.xml`: на `.html` закрывали бы оба, как и в VS Code.

## GitHub: встроенный `vscode.github-authentication`

#1417, по рецепту HTML: код эталона дословно в `extensions/github-authentication/src/` (`scripts/import-vscode-editor.mjs`;
без `src/browser/` веб-сборки и `src/test/` под mocha), своё — `main.ts` (вход), `tasClient.ts` (null-подмена
`vscode-tas-client`, экспериментов нет) и общий с Merge Conflict `telemetryReporter.ts`. Провайдеры `github` и
`github-enterprise` (без `github-enterprise.uri` — `NullAuthProvider` эталона, вход отклоняется). Решения человека
2026-12-14…17: только device code и PAT; хранение секретов как есть (`secrets.json` профиля, ключ `github.auth`);
Microsoft-провайдера нет.

- **Потоки — фильтр эталона, без вырезок.** `getFlows` сам оставляет device code и PAT: client secret в исходниках
  эталона нет («brought in before we publish») → local-server и URL-handler выпадают по `supportsNoClientSecret`, а
  `diode://` не проходит `isSupportedClient` → PAT для github.com разрешён. `ExtensionKind.UI` → `ExtensionHost.Local`.
- **Client id — своё OAuth App «Diode»** в организации `diode-editor` (Device Flow включён, токены бессрочные, client
  secret не создан): единственная вырезка — `Config` в `config.ts` (EXCISION + PRELUDE). С client id эталона человек
  авторизовал бы на github.com «Visual Studio Code». Выход удаляет токен только локально, как эталон без secret.
- **`workbench.getCodeExchangeProxyEndpoints`** — команда ядра эталона (`contrib/authentication/browser/actions/`,
  на десктопе `undefined`): провайдер зовёт её до любого потока, без неё каждый поток падал и вход кончался
  «No auth flow succeeded.».
- **Ленивая активация.** У эталона `activationEvents: []`; наше отступление «манифест без событий = `*`» ради
  опубликованных расширений к встроенным больше не применяется (`computeActivationEvents(…, isBuiltin)`), так что
  расширение стартует на первом `getSession`/`getAccounts` (`onAuthenticationRequest:github` из
  `contributes.authentication`). Наш `vscode.references-view` объявил `*` явно.
- **По SSH буфер обмена.** Эталон кладёт код в буфер, затем `openExternal`; без графики `openExternal` кладёт в буфер
  ссылку и пишет «Link copied to clipboard» — код в буфере затёрт, его вводят с модалки или тоста прогресса (развилка
  2026-12-15, дефолт «как есть», вернуться после живого опыта).
- **Типы.** Код компилируется своим `tsconfig.json` (опции эталона), `flows.ts` и `github.ts` — `@ts-nocheck`: они
  трогают члены, которых в нашем `vscode.d.ts` нет (`InputBoxOptions.ignoreFocusOut`, опция `supportedAuthorizationServers` proposed `authIssuers`).
- **Тесты.** `extensionHost.githubAuthentication.test.ts` — настоящий хост, GitHub за подменённым `fetch`
  (`__fixtures__/githubFetchMock.cjs`: расширение-фикстура с `*` подменяет глобальный `fetch` раньше, чем провайдер
  его прочитает): ленивая активация и видимость в `extensions.getExtension`, device code до сессии, PAT после отказа,
  неверный токен, «No» — `Cancelled`, `github-enterprise` без uri. Сток — `bufbuild.vscode-buf` в
  `e2e/marketplace/checks.ts` (без `GITHUB_TOKEN` его `getSession("github", [], { createIfNone: false })` оставляет
  запрос «Sign in with GitHub to use Buf (1)»). Демо — `e2e/scenarios/github-authentication-device-code.scenario.ts`
  (подставной github.com — расширение `github-fake-demo` в `e2e/fixtures/user-data-with-github-demo`). Настоящий
  вход на github.com проверяет человек руками.

## JSON: встроенный `vscode.json-language-features`

#1412, по рецепту HTML: клиент и сервер эталона дословно в `extensions/json-language-features/{client,server}/`
(`scripts/import-vscode-editor.mjs`), своё — `main.ts` вместо эталонного `client/src/node/jsonClientMain.ts` и
`lib/schemaAssociations.ts`. Активация `onLanguage:json`/`jsonc`/`snippets`, сервер стартует на первом документе.

- **Сборка и поставка.** `build-extensions.mjs` собирает сервер одним ESM-файлом
  `server/out/node/jsonServerMain.mjs` (≈0.8 МБ), `pack-ts-server.mjs` кладёт его в `ts-server.bundle` рядом с
  HTML-сервером — своя только строка в списке, распаковка общая. Путь — дефолт `diode.json.bundledServerPath`
  (`builtinConfigInjection`), клиент ждёт распаковку, запуск `{ module, transport: ipc }`. Языковой сервис эталон
  собирает против `vscode-languageserver-types@3.17.5` (у нас дедуплицировался бы на 3.18, где `Diagnostic.message`
  бывает `MarkupContent`, — тип сервера не сходится): версия закреплена `overrides` корневого `package.json`.
- **Схемы.** `$schema` в файле, `json.schemas` (url, `fileMatch`, встроенная `schema`), `jsonValidation` расширений
  (клиент сам читает `contributes.jsonValidation` из `extensions.allAcrossExtensionHosts`), метасхемы для
  `*.schema.json`. `file:`-схемы сервер читает сам, прочие просит у клиента. http(s) — `getSchemaRequestService`
  эталона в `main.ts` (request-light, `If-None-Match`, кэш `globalStorage/json-schema-cache`, schemastore 48 ч без
  запроса), `JSON: Clear Schema Cache`. `localhost` эталон доверяет всегда, остальные — по
  `json.schemaDownload.trustedDomains`; недоверенный домен — маркер и quick fix «Configure Trusted Domains...».
- **`./`-схемы builtin'ов (отступление).** Клиент превращает `./x.json` в файл внутри `extensionUri`, а корень
  builtin'а виртуальный (`/extensions/<name>/out`, код из бандла): `package.json` получал бы «Unable to load schema»
  от схемы `html-language-features`. Middleware `sendNotification` в `main.ts` выбрасывает из
  `json/schemaAssociations` схемы внутри корней, которых нет на диске, и пишет одну строку в канал
  `JSON Language Server`. Цена: такие схемы builtin'ов молча не работают (сейчас — подсказки
  `contributes.html.customData`).
- **`contributes.jsonValidation` расширений** (#1413). Механизм — клиент эталона: ассоциации из
  `extensions.allAcrossExtensionHosts[].packageJSON`, пересчёт на `extensions.onDidChange`. Наша часть —
  `onDidChange` стреляет на любую дельту каталога (id, корень, версия — `extensionsNamespace.ts`), как эталонный
  `deltaExtensions`: обновление тем же id подменяет схему. Установка и удаление в приложении, как у любого
  расширения, вступают после Reload Window; в хосте регистрация на лету схему приносит и уносит (герметичный тест).
  Проверены на стоке (`extensionHost.jsonLsp.stockJsonValidation.test.ts`, скип в оффлайне):
  `DavidAnson.vscode-markdownlint` (`.markdownlint.json`, `./`-схема), `esbenp.prettier-vscode` (`.prettierrc`,
  схема со schemastore), `detachhead.basedpyright` (`pyrightconfig.json`); `Anthropic.claude-code`
  (`.claude/settings.json`) — кейс в `e2e/claudeCode.test.ts`.
- **Ключи настроек редактора — только в своих файлах.** `diode-settings` подсказывает их (и launch-ключи внутри
  настроек) в `**/User/settings.json`, `**/User/profiles/*/settings.json`, `**/.diode/settings.json`,
  `**/.vscode/settings.json` (как схема ядра эталона из `configuration-editing`) и `**/*.code-workspace`. Чужой
  `settings.json` (`.claude/settings.json`) получает только схему своего расширения; `Unknown Configuration
  Setting` ядро и так ставит только своим файлам (`diagnosticsService.ts`, точное сравнение ресурса).
- **Схемы ядра — нет (решение (а)).** `vscode://schemas/…` и `vscode://schemas-associations` ядро не отдаёт: на
  `settings.json`/`keybindings.json`/`launch.json`/`tasks.json` сервер работает без схемы — комментарии разрешены
  (`jsonc`), висячая запятая — предупреждение `Trailing comma` (в эталоне её глушит схема ядра), неизвестные ключи
  он не трогает; ключи подсказывает `diode-settings`, рядом бессхемный `$schema` сервера. Наблюдатель клиента на
  `vscode://schemas-associations/` инертный: `createFileSystemWatcher` с не-`file` базой без провайдера ФС ничего не
  смотрит, как эталон (раньше смотрел `fsPath` на диске).
- **Сниппеты как `jsonc` (отступление).** Комментарии в файлах сниппетов эталон пропускает схемой сниппетов ядра
  (`allowComments`), а сервер сам разрешает их только языку `jsonc`. Схем ядра нет, поэтому `main.ts` в `didOpen`
  называет серверу документ `snippets` языком `jsonc` (`lib/snippetsAsJsonc.ts`): шаблон `Configure Snippets` из
  одних комментариев без ошибок, висячая запятая — предупреждение, как в `settings.json`. Редактор язык не меняет.
- **`json.schemaDownload.enable: false`.** Ошибку загрузки клиент эталона убирает из маркеров, поэтому его quick fix
  «Enable Schema Downloading...» не к чему прицепить; настройку предлагает элемент языкового статуса «Schema download
  issue» (так и в VS Code).
- **Тесты** — `extensionHost.jsonLsp*.test.ts` против собранного сервера (`src/TestUtils/JsonLanguageFeaturesHarness.ts`):
  completion/hover/диагностика по `$schema` и `json.schemas`, `json`/`jsonc`, метасхема, http-схема с локального
  сервера теста и её кэш после перезапуска, недоверенный домен, формат и `keepLines`, символы, свёртка, цвета,
  `json.sort`, `package.json` и `settings.json`, `jsonValidation` расширения-фикстуры (`./` и http-схема,
  `fileMatch` с `**/` и `!`, установка/удаление/обновление на лету); демо — `e2e/scenarios/json-language-features.scenario.ts`.

## TypeScript: встроенный `diode-lsp-typescript` (typescript-language-server)

Не из магазина: builtin, сервер вшит в поставку ([Extensions.md](Extensions.md)). Тесты —
`extensionHost.typescriptLsp.{navigation,symbols}.test.ts`, демо — `typescript-navigation`.

- **Работает:** Go to Implementations (панель при нескольких, переход при одном), Go to Type Definition, F12 с
  несколькими целями (панель `Definitions` и `editor.gotoLocation.multipleDefinitions: goto`), подсветка вхождений
  двумя цветами, linked editing JSX-тегов в `.tsx`, `@` и `@:` с containerName, `#` по файлам проекта, call hierarchy
  в обе стороны.
- **Сервер не отдаёт, провайдера нет:** declaration, on-type formatting, document links, type hierarchy. Пунктов
  `Go to Declaration` и `Show Type Hierarchy` в контекстном меню `.ts` нет.
- **Подсветка вхождений идёт мимо LSP.** Сервер отображает `writtenReference` в Read, а Write отдаёт только для
  `definition`, которого `documentHighlights` не присылает: всё пришло бы цветом чтения. Middleware
  `provideDocumentHighlights` спрашивает tsserver через `typescript.tsserverRequest` и различает виды, как
  `convertDocumentHighlight` эталона (`lib/documentHighlights.ts`). Нет ответа — обычный запрос. `export { x }` и
  параметр tsserver считает записью: это его решение, в VS Code так же.
- **F12 на вызове перегрузки — одна цель:** tsserver называет разрешённую перегрузку. Три цели — на импорте или на
  объявлении.
- **Несколько папок** (#1471). typescript-language-server берёт один корень из `initialize` и о смене папок не знает
  (`workspaceFolders` в его capabilities нет), но проект файла tsserver находит сам, по ближайшему `tsconfig.json`:
  файлам добавленной папки ничего сообщать не надо, перезапуска сервера нет, переходы и поиск ссылок между папками
  работают. Цена одного корня: `projectRootPath` получают только файлы первой папки, поэтому файл другой папки без
  своего `tsconfig.json` возьмёт конфиг и из каталога выше неё, а эталон остановился бы на папке.
  Убранную папку отслеживает клиент (`lib/folderDiagnostics.ts`): её файлы теряют диагностику, даже если вкладка
  открыта, а с возвратом папки получают последнюю присланную. Набор папок окна лежит в `workspaceState` вместе с
  `env.sessionId`: без первой папки хост стартует заново и иначе забыл бы о ней. **Отступление** (решение спеки): эталон открытый
  файл убранной папки диагностирует дальше. Файл, который ни в одной папке окна не был, диагностику сохраняет.
  Тесты — `extensionHost.typescriptLsp.folders.test.ts`, демо — `multiRootTypescript`.
- **Большой проект.** Поиск реализаций популярного метода (`IDisposable.dispose` в этом репозитории) идёт дольше
  5 с; дедлайн выдавал это за пустой ответ, поэтому у навигации его нет. Индикатора прогресса, как у эталона
  (`progressService.showWhile`), пока нет: до ответа кадр не меняется.

## Python: `detachhead.basedpyright` и `charliermarsh.ruff`

Оба — настоящие vsix с open-vsx как есть, ни строчки нашего кода расширения; маршрут «сторонний
vsix», а не строка в таблице builtin-клиента. Сьюты `extensionHost.pythonLsp*`,
`extensionHost.ruffLsp*` и `extensionHost.pythonDuo` (оба сервера разом: диагностики сливаются,
формат отдаёт ruff).

- **basedpyright** форкает `process.execPath` сам (`TransportKind.ipc`) — под SEA это diode-бинарь,
  отсюда env-фикс `DIODE_RUN_AS_NODE` ([Extensions.md](Extensions.md), грабли LSP). Манифестный
  `fromEnvironment` зовёт API `ms-python.python` без try/catch и роняет активацию — курируемый
  дефолт `importStrategy: "useBundled"`. Folding у Python — indentation-based ядра: сервер
  `textDocument/foldingRange` не реализует.
- **basedpyright, inlay hints** (#939) — работают без правок ядра, включены по умолчанию:
  `-> int` после сигнатуры, `: int` у переменной, `a=` перед позиционным аргументом. Тип сервер
  выводит только из аннотаций: на `def f(a, b): return a + b` и `r = f(1, 2)` он сам отвечает
  `-> Any` и не даёт подсказки у `r`, это не потеря на нашей стороне (проверено прямым запросом к
  серверу). `editor.inlayHints.enabled` и `[python]` действуют сразу и сервер не трогают. Настройки
  `basedpyright.analysis.inlayHints.*` доходят до сервера без перезапуска, но подсказки на экране
  меняются со следующего запроса (правка, прокрутка за запрошенное окно): сервер не шлёт
  `workspace/inlayHint/refresh`, а контроллер эталона на чужую настройку не перезапрашивает. Вывод
  про эталон — по исходникам сервера и контроллера, в живом VS Code не сверялось. Code lens у
  сервера нет: `codeLensProvider` нет в ответе на `initialize`, регистрации тоже; появление в новой
  версии покажет `extensionHost.pythonLsp.inlayHints.test.ts`.
- **basedpyright, навигация** (#955) — из правок ядра понадобился только фокус: принятый Go to Line и Go to Symbol ведут в редактор, как
  `gotoLocation` эталона, а не обратно в панель. Ответы сервера закреплены в
  `extensionHost.pythonLsp.navigation.test.ts`, и у них есть нормы, которые легко принять за потерю на
  нашей стороне:
  - Implementations на методе базового класса отдаёт **и сам метод**: база и два наследника — три строки.
    На вызове через базовый тип ответ тот же.
  - Declaration на импортированном имени **не ведёт на строку `import`**: сервер проходит импорт насквозь,
    как и definition. Различаются они только при стабе рядом: definition идёт в `.py`, declaration — в `.pyi`.
  - F12 на вызове перегруженной функции даёт одну цель (реализацию); все `@overload` и реализация — на
    имени объявления. Панель Definitions даёт ещё переменная с двумя присваиваниями.
  - Подсветка различает чтение и запись; у call hierarchy вызывающий с верхнего уровня файла — псевдоэлемент
    `(module) main.py`.
  - `#` находит символы и в неоткрытых файлах: сервер индексирует папку воркспейса сам.
  - Linked editing, document links и type hierarchy сервер не отдаёт: провайдеров нет, это закреплено тестом.
- **basedpyright, format on type** (#955) — `{` в строке ставит `f` перед кавычкой; триггер у сервера один,
  `{`. Включает манифест: `configurationDefaults` `[python] editor.formatOnType: true` доходит до нашего
  `editor.formatOnType`, в живом приложении проверено. Выключатели: `basedpyright.analysis.autoFormatStrings`
  действует на стороне сервера и без перезапуска (он перестаёт предлагать правку),
  `editor.formatOnType: false` в `[python]` — у нас, до запроса. Грабля для тестов: незакрытый `print(f"{`
  оставляет токенайзер сервера внутри f-строки, и `"{` на следующих строках правку уже не получает; тест
  очищает буфер перед каждым набором.
- **ruff**: линт-диагностики — pull с re-pull на правку буфера; quickfix по диагностике (safe-фикс
  `isPreferred`); `source.organizeImports.ruff` / `source.fixAll.ruff` (иерархический матч kinds);
  формат документа и выделения — от нативного `ruff server`, Python не нужен. `importStrategy:
  "useBundled"`: манифестный `fromEnvironment` сканирует окружение, bundled детерминирован, а
  `nativeServer: "auto"` сам выбирает native (bundled заведомо ≥ 0.5.3). Нюанс фикстур: дефолтный
  набор правил ruff 0.16 включает F401/I001, но НЕ E711 (и фикс E711 — unsafe, Fix All его не берёт).

## JavaScript: `dbaeumer.vscode-eslint`

Маршрут «библиотека из проекта»: eslintServer резолвит eslint из `node_modules` открытого проекта
(нет библиотеки или конфига — нет линта, честное сообщение расширения). `Files.resolve()`
vscode-languageserver'а форкает `execPath` с `execArgv: ["-e", <скрипт>]` — runAsNode обязан понимать
eval-режим node, иначе расширение молча не линтит. Диагностики — push (`publishDiagnostics`, а не pull,
как у basedpyright/ruff), quickfix по правилу (`isPreferred`), `source.fixAll.eslint` руками и через
`editor.codeActionsOnSave`. Первый жилец middleware `workspace/configuration`: сервер спрашивает
настройки каждого документа, клиент отвечает `getConfiguration("eslint", uri)`, поэтому в двух папках действуют разные
`eslint.*` (`extensionHost.eslintLsp.folders.test.ts`, на `eslint.options`; демо — `multiRootEslint`). Грабли расширения, не наши:
`eslint.rules.customizations` сервер кэширует по id правила на все документы сразу — первая папка решает за остальные. `eslint.format.enable` не проверялся
(формат закрыт ruff и prettier).

## Java: `redhat.java` (Eclipse JDT LS)

- **Транспорт** — `vscode-languageclient@10`, по умолчанию `TransportKind.pipe` (unix-сокет
  `--pipe=/tmp/lsp-<hash>.sock`): форка `execPath` нет, грабля `DIODE_RUN_AS_NODE` здесь ни при чём.
  Переключается настройкой `java.transport`.
- **Сервер** — `java -jar server/plugins/org.eclipse.equinox.launcher_*.jar -configuration <dir>
  -data <jdt_ws> --pipe=<sock>`, 114 osgi-плагинов в vsix. Проектную модель строит сам сервер (m2e
  для maven, Buildship для gradle), клиент знает о ней только из кастомных нотификаций.
- **`java.server.launchMode: "Hybrid"` (дефолт) — два JVM**: «syntax server» (`config_ss_linux`,
  `ss_ws`) для мгновенной подсветки и параллельно «standard server» (`config_linux`, `jdt_ws`); после
  готовности второго первый выходит сам. Дефолт `-Xmx2G`, на gradle-проектах третьим JVM —
  gradle-демон. Самый тяжёлый LSP из имеющихся (отсюда тяжёлая полоса e2e,
  [TESTING.md](../TESTING.md#прогон-сборка-воркеры-автоповтор-уборка)).
- **Каталоги состояния — из `ExtensionContext`**: `-configuration` копируется в
  `globalStorageUri/<версия>/config_linux` (должен быть записываемым), `-data` =
  `storagePath/jdt_ws`; без `storagePath` — фолбэк в `os.tmpdir()/vscodesws_<rand>`. Состояние сервера
  кэшируется вместе с AppCDS-архивом `jdtls.jsa`: настройка, влияющая на компиляцию, может не
  подхватиться, пока не пересоздан `jdt_ws`.
- **Список проектов — не TreeView.** Вид «Java Projects» живёт в другом расширении
  (`vscjava.vscode-java-dependency`); у `redhat.java` состав проектов виден через
  `setContext("java.projects", […])`, статус-бар / `createLanguageStatusItem` («Java: Ready») и
  `withProgress`.
- **Переимпорт**: клиент через dynamic registration просит watcher'ы на `**/pom.xml`, `**/*.gradle*`,
  `**/.classpath`, `**/src/**`, … — `createFileSystemWatcher` их принимает. Дефолт
  `java.configuration.updateBuildConfiguration: "interactive"` оставлен эталонным: вопрос
  «Synchronize now / Never» у нас отвечаем, подменять его значило бы молча забрать решение у человека.
- **JRE для сервера**: bundled `extension/jre/*/bin/java` → `java.jdt.ls.java.home` →
  `JAVA_HOME`/`PATH`. Минимум JDK 21 (25 при `java.jdt.ls.javac.enabled: "on"`). Платформенные vsix
  (133 МБ) несут JRE 21, `universal` (54 МБ) — нет; на `universal` без JDK расширение падает на
  активации с `showErrorMessage`.
- **Курируемый дефолт `java.jdt.ls.lombokSupport.enabled: false`**: lombok-агент в связке jdt.ls 1.57
  + JDK 21 ломает компиляцию (`Lombok can't parse this source: NoSuchFieldError …
  ConstructorDeclaration.constructorCall`, вместо диагностик — «Internal compiler error»). Дефект
  lombok/JDT, не наш; снять — [TODO/LanguageServers.md](../TODO/LanguageServers.md#java).
- **Не будет (webview)**: редактор настроек форматтера (`contributes.customEditors`; регистрация —
  инертный no-op, иначе падала вся активация), markdown-превью документации, диалог Change Signature.
  Отладка, тесты, «Java Projects» — отдельные расширения Extension Pack for Java.
- **Inlay hints и code lens работают.** Подсказки имён параметров — сразу (`literals`, дефолт
  расширения), `java.inlayHints.parameterNames.enabled: none` убирает их на лету. Линзы —
  `java.referencesCodeLens.enabled` и `java.implementationCodeLens`, дефолты расширения выключены; клик
  идёт через `java.show.references`/`java.show.implementations` в `editor.action.showReferences`.
  `0 references` на кадре есть, как в VS Code; команда у него настоящая, но едет с пустым списком, и
  `peekLocations` молча ничего не открывает (в эталоне `muteMessage` без `noResultsMessage`). **Грабля:** линзы
  приходят сразу, а считает их jdt.ls только после импорта проекта, десятки секунд, поэтому у
  `resolveCodeLens` нет дедлайна, как в эталоне; с дедлайном 5 с кадр навсегда оставался с
  `no commands` ([Extensions.md](Extensions.md)). Тесты —
  `extensionHost.javaLsp.{inlayHints,codeLens}.test.ts`, демо — `java-lens-hints`.
- **Навигация и символы** (#956) работают без правок ядра, проверено на сервере из vsix 1.56.0.
  Implementations, Type Definition, Declaration: у JDT declaration переопределения — метод интерфейса,
  definition — само переопределение. Подсветка вхождений различает запись и чтение, объявление поля
  сервер считает записью. `@` отдаёт пакет, класс, поля и методы по одному разу: свой document symbol
  провайдер расширения поверх клиентского дублей не даёт, берётся первый непустой ответ. `#` отвечает только из
  standard-сервера и находит классы из неоткрытых файлов. Методы из исходников он отдаёт только при
  `java.symbols.includeSourceMethodDeclarations: true`, и сервер называет их без скобок: `measure`.
- **Обе иерархии** (#956): call hierarchy incoming/outgoing и type hierarchy subtypes/supertypes, Java —
  единственный стоковый сервер с обеими. Отвечает только standard-сервер. Сразу после импорта jdt.ls отвечает дольше 5 с, поэтому у
  Implementations и обеих иерархий нет дедлайна на проводе, как в эталоне: с дедлайном панель оставалась
  пустой. Имена в ответе сервера с сигнатурой: `render() : double`.
- **`Java: Show Type Hierarchy`** (#956) показывает дерево через API `vscode.references-view` (`setInput`): без этого
  расширения команда молчала. Рядом работает и нативный `references-view.showTypeHierarchy`. Кнопки заголовка расширения
  привязаны к `view == references-view.tree`, поэтому этот id отдан его дереву.
- **Format on type** (#956): `;`, Enter и `}` форматируют блок при `editor.formatOnType: true`. Эта настройка
  выключена по умолчанию, как в эталоне, и манифест расширения её не включает: из коробки Java не
  форматирует при наборе. `java.format.onType.enabled: false` снимает регистрацию провайдера. Дедлайна на проводе нет, как в эталоне:
  клавиша нажимается один раз, потерянный ответ никто не перезапросит, а следующая правка отменяет запрос.
- **Linked editing и document links** сервер не предоставляет, провайдеров нет. Ссылки в Java-файлах
  находит только детектор ядра.
- Классов-ловушек у этого клиента не всплыло: ошибок конвертации в `client.outputChannel` за прогоны
  нет. Активация → готовность на игрушечном проекте с тёплыми кэшами ≈ 19 с. Тесты —
  `extensionHost.javaLsp.{navigation,hierarchy,symbols,formatOnType}.test.ts`, демо — `java-hierarchy`.

## Vitest: `vitest.explorer`

- **Активация** — `workspaceContains` (`**/*{vite,vitest}*.config*`, `node_modules/.bin/vitest`):
  расширение запускает Vitest проекта (нужен в `node_modules`) и следит за файлами по `**/*`.
- **Тесты** (#1068) — контроллер `vitest` доходит до `TestService`: после активации
  `testing.providerCount > 0`, `testing.canRefresh`; **Test: Refresh Tests** зовёт его `refreshHandler`
  (в OUTPUT → Vitest — новый «Resolving configs»). Вьюха Testing (#1069): контейнер появляется с
  контроллером, дерево `src` → `math.test.ts` → `math` → тесты, Enter открывает файл на строке теста;
  «Update Snapshot» из меню строки получает `TestItem` расширения и запускает тест (в OUTPUT → Vitest —
  `Enqueuing "adds"`, стоковый тест это проверяет). Запуски (#1070): Run Tests зовёт `runHandler` профиля
  Vitest, `adds` ✓, `fails` ✗, родители ✗, сводка `1/2`; «Rerun Failed Tests» запускает только `fails`
  (стоковый тест). Поле редактора (#1073): у `describe("math"` — run-all, у каждого `it(` — run; клик по
  глифу `fails` запускает только его, после прогона глиф — ✗ красным; правый клик — Run Test, Reveal in Test
  Explorer и пункты Vitest из `testing/item/gutter` (стоковый тест). TEST RESULTS (#1071): панель открывается с запуском, в дереве `fails` с сообщением
  `expected 1 to be 2`, в выводе задачи — отчёт vitest с `FAIL` (стоковый тест). Сообщения (#1072): vitest
  шлёт `expectedOutput`/`actualOutput` — у `fails` слева diff «Expected result» `2` / «Actual result» `1`, под
  ним кадры стека с `math.test.ts:8`; «Copy Error» (`testing/message/context`, `when: resourcePath in
  vitest.testFiles` — ключи по месту сообщения) кладёт в буфер отчёт vitest с именем теста и файлом (стоковый тест).
- **Магазин** — запись `vitest.explorer` (`support: partial`, `engines.diode` — релиз с вьюхой Testing).
  Стоковый тест — `extensionHost.vitestExplorer.test.ts`: воркспейс `package.json` + `vitest.config.ts`
  + `src/math.test.ts`, `node_modules` — симлинк на репозиторий diode (vitest там есть).
- «Open Trace View» у vitest (`testing/item/context`, #1069) скрыт его же `when` (`testId in vitest.traceViewTests`).

## Go: `golang.go` (gopls)

- **Активация** — `onLanguage:go` (+ `go.mod`, `go.sum`, `go.work`, `gotmpl`, `go.asm`) и неявные
  `onCommand:`. В `activate()` `startLanguageServer` идёт **до** регистрации дебаггера — поэтому до
  null-объекта `vscode.debug` gopls жил, а ~60 команд `go.*` не появлялись.
- **gopls в vsix нет.** Расширение ищет `go` (`go.goroot` → `GOROOT` → `PATH`) и отсутствующий gopls
  ставит само `go install golang.org/x/tools/gopls@latest` в `GOBIN` — без вопроса, с логом в канале
  «Go»; транспорт — stdio. Платформенных vsix не нужно, но пользователю нужен Go toolchain, а первая
  установка gopls — сеть и минута-две сборки. Без `go` в PATH — эталонный тост «Failed to find the
  "go" binary…» с кнопкой «Go to Download Page», активация отказывает (так же в VS Code). Фикстура
  тестов ставит gopls заранее в кэшируемый GOBIN, авто-установку закрывает один e2e (`goLsp.test.ts`).
- **vscode-go при `isIncomplete: true` ставит ВСЕМ пунктам `filterText` первого** (фильтрует gopls,
  клиент обязан перезапрашивать на каждый символ); gopls кладёт авто-импорт в `additionalTextEdits`
  сразу, resolve-провайдера у него нет.
- **Линзы.** Над `func TestX` — `run test | debug test`, над `package` — `run package tests | run file
  tests` (`go.enableCodeLens.runtest`, провайдер самого расширения, не gopls); в `go.mod` —
  `Reset go.mod diagnostics | Run govulncheck | Run go mod tidy` от gopls. Клик по `run test` гоняет
  `go test` в канал OUTPUT «Go Tests» (`extensions.golang.go.go-tests`). `debug test` доходит до
  `vscode.debug.startDebugging` — null-объект показывает тост и отдаёт `false`.
- **Inlay hints и настройки.** `go.inlayHints.*` расширение кладёт в `ui.inlayhint.hints` из
  middleware `workspace/configuration`, но только если ключ `gopls` (`type: object` без `default`)
  читается объектом — поэтому дефолт по типу ключа манифеста обязателен, как `getDefaultValue` эталона
  (иначе `null`, и смена настройки до сервера не доходит). `workspace/inlayHint/refresh` gopls не шлёт
  вовсе: новое значение видно со следующего запроса (правка, прокрутка за окно, открытие файла) — так
  же и в VS Code. `go.enableCodeLens` расширение применяет сразу, своим `onDidChangeCodeLenses`.
- **Навигация и символы** (тесты `extensionHost.goLsp.{navigation,links,symbols,hierarchy}.test.ts`,
  сценарий `go-navigation`, gopls v0.24.0). Работают без правок ядра: Implementations (на методе
  интерфейса — методы типов, на интерфейсе — типы), Type Definition, подсветка чтения/записи, `@`, `#`, call и
  type hierarchy. На `#` gopls отвечает и символами рантайма (`heldLockInfo` на запрос `Hello`), поэтому
  `matchSymbol` поднимает префикс и полное совпадение имени выше разрозненного совпадения. Middleware `provideTypeDefinition` при непустом выделении, содержащем позицию,
  добавляет в запрос `range`, и gopls отвечает типом выделенного выражения: `pair.Second` даёт `Polite`,
  хотя на той же позиции без выделения — `Pair`. Ссылка импорта — только на путь в кавычках, ведёт на
  pkg.go.dev; `gopls: {"ui.navigation.importShortcut": "Definition"}` её убирает. Declaration, linked
  editing и format on type gopls не предлагает — провайдеры не регистрируются, тест это фиксирует.
- **Решения человека:** отладчик не делаем (`vscode.debug` — null-объект); фичи, которых ядро ещё не
  умеет (outline, Testing view, деревья `go.explorer`/package outline, when-фильтр палитры), ради Go
  отдельно не делаем — заработают сами с ядром. Welcome-страница и pprof — webview, не будет.
- Спайк заново: `PATH=<go>/bin:$PATH npm run -s drive -- start --seed e2e/fixtures/goSample --install
  golang.go --open main.go`, лог — `drive -- output extensions.golang.go.go`.

## Terraform: `hashicorp.terraform`

Платформенный vsix со вшитым `terraform-ls`. Активация падала цепочкой, и каждое звено — урок про
стабы вообще:

1. **Загрузка модуля** — `Class extends value undefined`: 16 классов бандла наследуются от
   `vscode.TreeItem`, в конструкторах — `ThemeIcon`; значения-классы обязаны существовать уже на
   импорте.
2. Первая строка `activate()` — `context.extension.packageJSON`.
3. `env.createTelemetryLogger is not a function` — `@vscode/extension-telemetry` строит логгер в
   конструкторе репортера; статический скан бандла вызов не видит: обращение идёт через
   `this.vscodeAPI`.
4. Конструкторы панелей до старта LS — `authentication.*` и `createTreeView`/`registerTreeDataProvider`
   (null-объекты — [Extensions.md](Extensions.md)).

Классы-значения `DocumentSymbol` и `CallHierarchy*Call` теперь есть в рантайме вместе со швами их
провайдеров: `@` проходит через конвертер languageclient и не оставляет ошибок клиента в OUTPUT.
`InlineValue*` и `registerInlineValuesProvider` теперь настоящие (#1153): провайдер вызывается, пока
отладчик стоит в файле его языка. Автодополнение по схеме AWS работает из вшитых схем без terraform
CLI и `terraform init`; форматирование требует terraform в PATH (`Terraform (CLI) is required`) —
окружение, а не Diode. Запись магазина гейтится `engines.diode >=0.7.3`.

**Code lens.** `terraform.codelens.referenceCount: true` даёт над блоками, на которые есть ссылки, линзу
`N references`; клик идёт через команду расширения `client.showReferences` (не `terraform.showReferences`) в
`editor.action.showReferences` и открывает references view. Расширение читает настройку один раз, при
старте клиента, и только тогда объявляет серверу `experimental.showReferencesCommandId`; `codeLensProvider`
сервер объявляет всегда и без этой настройки отвечает пусто. Поэтому смена настройки на лету линзы не
снимает — расширение предлагает «Reload VSCode window», после перезагрузки их нет. Это поведение самого
vsix, в VS Code то же. Снять линзы без перезагрузки можно настройкой ядра `editor.codeLens: false`.
`inlayHintProvider` `terraform-ls` не объявляет, провайдер inlay hints не регистрируется. Тесты —
`extensionHost.terraformLsp.codeLens.test.ts`, сценарий — `terraform-code-lens.scenario.ts`.

**Навигация и символы** (terraform-ls 0.39; тест `extensionHost.terraformLsp.navigation.test.ts`, сценарий
`terraform-symbols`). Правка ядра одна: `LinkDetector` спрашивал провайдеров прямо из конструктора, раньше
синхронизации документа, и файл, открытый после регистрации провайдера, оставался без ссылок до первой правки.

- **Declaration = Definition.** На `var.region` оба запроса дают один и тот же блок `variable "region"`;
  прямой опрос сервера показал одинаковые ответы и с `linkSupport`, и без него. Различие было бы новым
  поведением сервера — тест это заметит.
- **Ссылки — только на метку блока `provider`**, ведут на `registry.terraform.io/providers/<адрес>/<версия>/docs`.
  На метке `resource` ссылки нет: так отвечает сам сервер, ответ проверен в обход расширения.
- **`@`** — блоки верхнего уровня с именами вида `resource "aws_instance" "web"` (`SymbolKind.Class`),
  атрибуты вложены; `containerName` у верхних блоков пуст, у атрибута это имя его блока.
- **`#`** находит блоки открытого каталога (в том числе из неоткрытого файла) и вызванных модулей; другие
  каталоги рабочей области сервер обнаруживает, но не разбирает, и в `#` их нет. Поэтому
  `indexing.ignorePaths` на выдачу `#` не влияет: настройка доходит до обходчика (в логе сервера
  `skipping walk due to dir being excluded`), а каталог вызванного модуля индексируется и из игнора.
- **Нет на сервере:** implementation, type definition, document highlight, linked editing, format on type,
  call и type hierarchy. Провайдеры не регистрируются, пунктов в контекстном меню `.tf` нет; тест фиксирует
  матрицу, чтобы обновление сервера её заметило.

## Форматирование: `esbenp.prettier-vscode`

Своего форматтера у ядра нет намеренно — форматирует только провайдер расширения. Prettier закрывает
то, что не покрывает ни один LSP (markdown, JSON, YAML, CSS, HTML).

- **ESM-расширение.** prettier с 12.x — `"type": "module"` с `import … from "vscode"`; поддержка ESM
  в extension host (правило эталона `isEsmEntry` + `module.registerHooks` рядом с CJS-стабом)
  появилась ради него. Грабля отладки — [TESTING.md](../TESTING.md#extensiontestharness-testutilsextensiontestharnessts).
- **`TextDocument.positionAt`** — prettier строит минимальную правку через него; пока метод был
  объявлен в `vscode.d.ts`, но не реализован, вызов бросал, языковой шов глотал, и формат выглядел как
  «менять нечего». С тех пор сбой провайдера формата уходит в лог.
- **Библиотека из проекта**: расширение ищет `prettier` в `node_modules` воркспейса, читает его
  `package.json` и грузит динамическим `import()`; при сбое загрузки НЕ откатывается на вшитый, а
  перестаёт форматировать (`Prettier could not be loaded`), старая версия — тост «Version … is
  outdated», нет `node_modules` — вшитый.
- **Кто форматирует `.ts` при двух провайдерах.** Ядро берёт первый подходящий по порядку
  РЕГИСТРАЦИИ (`languagesNamespace.ts`, `provideFormattingEdits`). prettier регистрирует провайдер
  синхронно в `activate()`, LSP-клиент — после хендшейка с сервером, секундами позже, поэтому на
  `.ts` выигрывает prettier при любом разумном прогреве (замерено на бинаре). Пользователь, поставивший
  prettier, этого и хочет; выбор форматтера — в трекере.

## Claude Code: `Anthropic.claude-code` в терминальном режиме

**Решение.** Из четырёх вариантов (терминал с `claude` в сайдбаре; стоковое расширение; своя
чат-панель поверх `claude -p --input-format stream-json`; свой MCP-сервер + хуки) взято **стоковое
расширение в режиме `claudeCode.useTerminal`** (курируемый дефолт `true`):

- расширение лежит в Open VSX, версии в лок-степе с CLI; пользователь ставит его из магазина, мы
  ничего не бандлим;
- в терминальном режиме `ide`-MCP-сервер (WebSocket, лок `~/.claude/ide/<port>.lock`) хостит само
  расширение, CLI к нему подключается: закрытый протокол реализован их кодом — мы его не реверсим, а
  только даём расширению API VS Code (принцип VISION);
- авторизация — пользовательский `claude` с его подпиской: вход claude.ai предлагаем не мы;
- своя чат-панель отвергнута: гонка с UX харнесса, серая зона авторизации, а главное — Claude Code
  сам TUI, «нативный UI» и «терминальный режим» у нас совпадают.

**Что даёт терминальный режим:** выделение и открытый файл уходят в CLI (`selection_changed`,
`at_mentioned` по `Ctrl+Alt+K`), диагностики по запросу (`getDiagnostics`), `openFile`, а правка при
запросе разрешения открывается **дифф-вкладкой** с ✓/↺. Инлайн-предложения в стиле Copilot есть
только у webview-режима, в TUI невозможного. Условия на стороне CLI: `/config` → «Diff tool» = `auto`
(пункт виден только при подключённой IDE), режим разрешений `default` (в accept-edits/bypass дифф не
показывается), подключение проверяется `/ide`. В `-p` режиме CLI к IDE не подключается вовсе.

**Как CLI находит IDE.** Белого списка имён IDE в CLI нет: валидация — совпадение порта из окружения
(`CLAUDE_CODE_SSE_PORT`, его кладёт `environmentVariableCollection` в окружение каждого нашего
терминала) с локом либо `pid` лока в предках процесса `claude`. Лок пишется с `ideName: "Diode"`.
Сервер держит одного клиента: новое подключение выбивает прежнее.

**Раскладка.** Все точки входа терминального режима (пункт статус-бара «✻ Claude Code», кнопка
`editor/title` с `when: config.claudeCode.useTerminal`, `Ctrl+Esc` →
`claude-vscode.terminal.open.keyboard`, палитра) зовут `claude-vscode.terminal.open` →
`createTerminal({ location: { viewColumn: ViewColumn.Beside }, isTransient: true })` — терминал
вкладкой в группе справа; это и есть «правая панель» в VS Code. Вторичная боковая панель у
расширения — только для webview-чата. Свой терминал через `tabGroups`/`TabInputTerminal` оно не
ищет. `Ctrl+Esc` жив только с kitty/csi-u (в legacy это Esc). Группу с `claude` запирает
не расширение (его `claudeCode.lockEditorGroups` — только путь webview), а сам редактор:
`workbench.editor.autoLockGroups.terminalEditor` (дефолт `true`), поэтому файлы из SCM, диффы и
`openFile` CLI открываются в группе с файлами, а не рядом с Claude
([EditorPart.md](workbench/EditorPart.md#группы-редакторов), «Блокировка группы»).

**Грабли активации** (порядок падений): `NotebookCellOutputItem.error(...).mime` на верхнем уровне
модуля (без класса модуль не грузится) → `window.registerUriHandler` → `context.extension.packageJSON`
→ `context.environmentVariableCollection`; позже — `onDidChangeTerminalShellIntegration` (ждёт 3 с и
уходит в `sendText`), `comments.createCommentController` (тред на ханк диффа — у нас инертный),
`languages.onDidChangeDiagnostics` — без него расширение рвало каждое подключение CLI
(`DiagnosticStreamManager.startStreaming` бросал в `.catch` подключения, и тот закрывал сокет: `/ide`
видит IDE, но ни выделения, ни at-mention не приходит). Стек ошибки активации теряется на RPC
(`rpcEndpoint.ts` шлёт только `message`); экспорты esbuild-бандла — геттеры, так что
`module.exports.activate = …` для полифила молча игнорируется.

**Контекст.** Выделение — через 300 мс дебаунса расширения `selection_changed` с текстом, путём и
диапазоном; на подключении расширение досылает последнее выделение через 500 мс. Открытый файл —
тем же событием с пустым выделением на любое движение каретки (своего
`onDidChangeActiveTextEditor` у расширения нет), поэтому возврат на вкладку с сохранённым выделением
обязан слать `onDidChangeTextEditorSelection`, как эталон после `restoreState` (в активной группе —
после смены активного редактора, иначе фильтр `textEditor === activeTextEditor` его отбросит).
`Ctrl+Alt+K` (`claude-code.insertAtMentioned`) — at-mention терминального CLI; `Alt+K`
(`claude-vscode.insertAtMention`) — путь webview-чата и у нас молчит, как и `Open in New
Window/Tab/Side Bar`.

**Протокол предложенного диффа** (MCP-инструмент `openDiff`, сверено с 2.1.304): правая сторона
кладётся в ФС расширения со схемой `_claude_fs_right` (`_claude_vscode_fs_*` — путь webview-чата),
левая — файл с диска (у грязного буфера — копия с диска в `_claude_fs_left`), открывается
`vscode.diff(left, right, title, { preview: false })`. Ключ `claude-code.viewingProposedDiff` зажигается
по видимости сторон диффа (`visibleTextEditors`), кнопки ✓/↺ — `claude-code.{accept,reject}ProposedDiff`
в `editor/title`. Дальше гонка исходов: ✓ и сохранение правой стороны (с правками человека) —
`FILE_SAVED` с её текстом, ↺ и закрытие вкладки — `DIFF_REJECTED`; сохранение принимается только при
`files.autoSave === "off"`; `close_tab`/`closeAllDiffTabs` CLI сначала сохраняет правую сторону
(`TextDocument.save()`), потом `tabGroups.close` — без диалога. Идентичность `Tab` расширению не нужна:
оно сравнивает `input.modified` по строке. Нужное от нас — провайдер ФС с записью и **редактируемым**
документом на чужой схеме ([Extensions.md](Extensions.md), «Провайдеры ФС расширений»), настоящий
`TextDocument.save()`, `files.autoSave`. Перехват команды `type` расширение делает в try/catch — не
поддерживаем.
