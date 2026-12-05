# File open benchmark

- Recorded: 2026-12-05T22:51:22.820Z, commit `0467ca4d1b00`, diode nightly-0467ca4
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 74 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **185 ms** | 136 ms | 210 ms | 337 ms | 16 ms | 299 MB | 11 |
| `medium` | 126.7 KB | 2000 | **181 ms** | 131 ms | 205 ms | 327 ms | 9 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **193 ms** | 144 ms | 217 ms | 341 ms | 18 ms | 319 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **302 ms** | 252 ms | 326 ms | 430 ms | 27 ms | 363 MB | 5 |
| `log500m` | 497 MB | 5295839 | **197 ms** | 148 ms | 222 ms | — (plaintext) | 5 ms | 334 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 8 ms | 6 ms | 7 ms | 10 ms | 6 ms |
| node ready (bootstrapComplete) | 81 ms | 81 ms | 84 ms | 98 ms | 75 ms |
| bundle executed (main:start) | 81 ms | 81 ms | 84 ms | 98 ms | 75 ms |
| config loaded | 105 ms | 104 ms | 104 ms | 121 ms | 99 ms |
| keybindings loaded | 105 ms | 105 ms | 104 ms | 124 ms | 100 ms |
| session state loaded | 105 ms | 105 ms | 104 ms | 124 ms | 100 ms |
| extensions scanned | 98 ms | 96 ms | 97 ms | 117 ms | 91 ms |
| themes ready | 113 ms | 110 ms | 112 ms | 128 ms | 104 ms |
| DI container created | 118 ms | 115 ms | 116 ms | 132 ms | 109 ms |
| workbench mounted | 167 ms | 162 ms | 163 ms | 180 ms | 158 ms |
| first frame | 167 ms | 162 ms | 163 ms | 180 ms | 158 ms |
| workbench activated | 175 ms | 169 ms | 170 ms | 189 ms | 166 ms |
| grammars preloaded | 181 ms | 176 ms | 176 ms | 195 ms | 168 ms |
| file read from disk | 185 ms | 180 ms | 188 ms | 295 ms | 181 ms |
| file decoded | 185 ms | 180 ms | 189 ms | 295 ms | 181 ms |
| document built | 186 ms | 180 ms | 189 ms | 295 ms | 181 ms |
| tokenizer attached to editor | 210 ms | 206 ms | 218 ms | 329 ms | — |
| tabs opened | 191 ms | 187 ms | 198 ms | 306 ms | 203 ms |
| built-in extensions registered | 375 ms | 365 ms | 374 ms | 464 ms | 279 ms |
| frame with file text | 209 ms | 203 ms | 216 ms | 326 ms | 222 ms |
| frame with highlighting | 337 ms | 327 ms | 341 ms | 430 ms | — |
| extension host up | 670 ms | 700 ms | 760 ms | 1220 ms | 488 ms |
| startup complete | 363 ms | 352 ms | 362 ms | 452 ms | 264 ms |
| to text (black box) | 210 ms | 205 ms | 217 ms | 326 ms | 222 ms |
| to highlight (black box) | 337 ms | 327 ms | 341 ms | 430 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 1 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 39 ms | 16 ms | 14 ms | 13 ms | — | 11 ms | 4 ms |
| `medium` failed | 34 ms | 18 ms | 14 ms | 12 ms | — | 10 ms | 5 ms |
| `large` failed | 39 ms | 29 ms | 25 ms | 22 ms | — | 16 ms | 16 ms |
| `xlarge` failed | 28 ms | 25 ms | 17 ms | 17 ms | — | 18 ms | 83 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
