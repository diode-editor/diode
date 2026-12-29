# File open benchmark

- Recorded: 2026-12-29T02:16:59.546Z, commit `c844f9e503e5`, diode nightly-c844f9e
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 23 ms; binary floor (`diode --version` over PTY, median): 76 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **181 ms** | 129 ms | 204 ms | 321 ms | 19 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **183 ms** | 131 ms | 207 ms | 330 ms | 6 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **198 ms** | 146 ms | 222 ms | 344 ms | 7 ms | 333 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **292 ms** | 239 ms | 315 ms | 407 ms | 10 ms | 378 MB | 5 |
| `log500m` | 497 MB | 5295839 | **194 ms** | 142 ms | 218 ms | — (plaintext) | 2 ms | 363 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 7 ms | 7 ms | 8 ms | 6 ms |
| node ready (bootstrapComplete) | 80 ms | 80 ms | 84 ms | 92 ms | 76 ms |
| bundle executed (main:start) | 80 ms | 81 ms | 84 ms | 92 ms | 76 ms |
| config loaded | 106 ms | 105 ms | 107 ms | 120 ms | 103 ms |
| keybindings loaded | 106 ms | 106 ms | 107 ms | 120 ms | 103 ms |
| session state loaded | 106 ms | 106 ms | 107 ms | 120 ms | 103 ms |
| extensions scanned | 97 ms | 99 ms | 98 ms | 111 ms | 96 ms |
| themes ready | 111 ms | 110 ms | 112 ms | 125 ms | 108 ms |
| DI container created | 115 ms | 114 ms | 115 ms | 128 ms | 112 ms |
| workbench mounted | 163 ms | 160 ms | 163 ms | 174 ms | 157 ms |
| first frame | 163 ms | 160 ms | 163 ms | 174 ms | 157 ms |
| workbench activated | 170 ms | 167 ms | 170 ms | 181 ms | 164 ms |
| grammars preloaded | 175 ms | 173 ms | 176 ms | 186 ms | 167 ms |
| file read from disk | 179 ms | 178 ms | 190 ms | 281 ms | 179 ms |
| file decoded | 179 ms | 178 ms | 190 ms | 281 ms | 179 ms |
| document built | 179 ms | 178 ms | 190 ms | 282 ms | 179 ms |
| tokenizer attached to editor | 203 ms | 206 ms | 221 ms | 314 ms | — |
| tabs opened | 185 ms | 186 ms | 200 ms | 293 ms | 200 ms |
| built-in extensions registered | 360 ms | 366 ms | 380 ms | 444 ms | 277 ms |
| frame with file text | 202 ms | 204 ms | 219 ms | 312 ms | 217 ms |
| frame with highlighting | 321 ms | 329 ms | 344 ms | 407 ms | — |
| extension host up | 629 ms | 696 ms | 761 ms | 1184 ms | 472 ms |
| startup complete | 346 ms | 352 ms | 366 ms | 429 ms | 261 ms |
| to text (black box) | 204 ms | 207 ms | 222 ms | 315 ms | 218 ms |
| to highlight (black box) | 321 ms | 330 ms | 344 ms | 407 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 3 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 44 ms | 17 ms | 11 ms | 18 ms | — | 8 ms | 3 ms |
| `medium` failed | 39 ms | 16 ms | 12 ms | 11 ms | — | 9 ms | 5 ms |
| `large` failed | 41 ms | 30 ms | 22 ms | 24 ms | — | 16 ms | 19 ms |
| `xlarge` failed | 25 ms | 27 ms | 21 ms | 24 ms | — | 20 ms | 100 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
