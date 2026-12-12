# File open benchmark

- Recorded: 2026-12-12T21:54:13.194Z, commit `06b5977e310e`, diode nightly-06b5977
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 23 ms; binary floor (`diode --version` over PTY, median): 68 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **155 ms** | 110 ms | 177 ms | 273 ms | 7 ms | 304 MB | 11 |
| `medium` | 126.7 KB | 2000 | **158 ms** | 113 ms | 181 ms | 275 ms | 5 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **165 ms** | 120 ms | 187 ms | 289 ms | 17 ms | 319 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **238 ms** | 193 ms | 261 ms | 340 ms | 16 ms | 370 MB | 5 |
| `log500m` | 497 MB | 5295839 | **169 ms** | 124 ms | 191 ms | — (plaintext) | 4 ms | 348 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 9 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 72 ms | 74 ms | 77 ms | 85 ms | 69 ms |
| bundle executed (main:start) | 72 ms | 75 ms | 78 ms | 85 ms | 69 ms |
| config loaded | 93 ms | 92 ms | 96 ms | 101 ms | 90 ms |
| keybindings loaded | 93 ms | 95 ms | 96 ms | 101 ms | 90 ms |
| session state loaded | 93 ms | 96 ms | 96 ms | 101 ms | 91 ms |
| extensions scanned | 86 ms | 88 ms | 91 ms | 96 ms | 82 ms |
| themes ready | 96 ms | 99 ms | 101 ms | 107 ms | 94 ms |
| DI container created | 100 ms | 102 ms | 105 ms | 110 ms | 97 ms |
| workbench mounted | 143 ms | 145 ms | 145 ms | 157 ms | 142 ms |
| first frame | 143 ms | 145 ms | 145 ms | 157 ms | 142 ms |
| workbench activated | 149 ms | 151 ms | 151 ms | 165 ms | 149 ms |
| grammars preloaded | 154 ms | 156 ms | 156 ms | 169 ms | 151 ms |
| file read from disk | 156 ms | 159 ms | 166 ms | 238 ms | 160 ms |
| file decoded | 156 ms | 159 ms | 166 ms | 238 ms | 160 ms |
| document built | 156 ms | 159 ms | 167 ms | 239 ms | 160 ms |
| tokenizer attached to editor | 175 ms | 182 ms | 188 ms | 262 ms | — |
| tabs opened | 160 ms | 165 ms | 173 ms | 248 ms | 177 ms |
| built-in extensions registered | 301 ms | 305 ms | 316 ms | 368 ms | 237 ms |
| frame with file text | 174 ms | 180 ms | 186 ms | 260 ms | 191 ms |
| frame with highlighting | 273 ms | 275 ms | 289 ms | 339 ms | — |
| extension host up | 532 ms | 592 ms | 624 ms | 990 ms | 410 ms |
| startup complete | 292 ms | 294 ms | 307 ms | 357 ms | 225 ms |
| to text (black box) | 177 ms | 181 ms | 187 ms | 261 ms | 191 ms |
| to highlight (black box) | 273 ms | 275 ms | 289 ms | 340 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 28 ms | 17 ms | 11 ms | 11 ms | — | 6 ms | 3 ms |
| `medium` failed | 31 ms | 15 ms | 12 ms | 11 ms | — | 10 ms | 5 ms |
| `large` failed | 25 ms | 25 ms | 19 ms | 20 ms | — | 20 ms | 16 ms |
| `xlarge` failed | 39 ms | 38 ms | 32 ms | 27 ms | — | 18 ms | 62 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
