# File open benchmark

- Recorded: 2026-11-29T20:35:58.770Z, commit `841a2c272ae4`, diode nightly-841a2c2
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 27 ms; binary floor (`diode --version` over PTY, median): 76 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **174 ms** | 125 ms | 201 ms | 324 ms | 10 ms | 299 MB | 11 |
| `medium` | 126.7 KB | 2000 | **173 ms** | 124 ms | 200 ms | 319 ms | 6 ms | 304 MB | 11 |
| `large` | 1.3 MB | 20000 | **191 ms** | 142 ms | 218 ms | 341 ms | 14 ms | 315 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **300 ms** | 251 ms | 327 ms | 425 ms | 26 ms | 363 MB | 5 |
| `log500m` | 497 MB | 5295839 | **192 ms** | 144 ms | 219 ms | — (plaintext) | 2 ms | 343 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 7 ms | 7 ms | 8 ms | 6 ms |
| node ready (bootstrapComplete) | 78 ms | 79 ms | 82 ms | 94 ms | 74 ms |
| bundle executed (main:start) | 78 ms | 79 ms | 82 ms | 94 ms | 74 ms |
| config loaded | 103 ms | 103 ms | 104 ms | 123 ms | 94 ms |
| keybindings loaded | 105 ms | 103 ms | 105 ms | 123 ms | 96 ms |
| session state loaded | 105 ms | 103 ms | 105 ms | 123 ms | 96 ms |
| extensions scanned | 96 ms | 95 ms | 98 ms | 113 ms | 87 ms |
| themes ready | 109 ms | 107 ms | 111 ms | 127 ms | 104 ms |
| DI container created | 113 ms | 111 ms | 115 ms | 131 ms | 107 ms |
| workbench mounted | 159 ms | 156 ms | 160 ms | 177 ms | 152 ms |
| first frame | 159 ms | 156 ms | 160 ms | 177 ms | 152 ms |
| workbench activated | 167 ms | 165 ms | 167 ms | 186 ms | 160 ms |
| grammars preloaded | 173 ms | 170 ms | 172 ms | 192 ms | 162 ms |
| file read from disk | 176 ms | 174 ms | 189 ms | 296 ms | 177 ms |
| file decoded | 176 ms | 174 ms | 189 ms | 296 ms | 177 ms |
| document built | 176 ms | 175 ms | 189 ms | 297 ms | 177 ms |
| tokenizer attached to editor | 200 ms | 200 ms | 218 ms | 328 ms | — |
| tabs opened | 181 ms | 181 ms | 198 ms | 307 ms | 200 ms |
| built-in extensions registered | 359 ms | 355 ms | 374 ms | 458 ms | 279 ms |
| frame with file text | 199 ms | 198 ms | 216 ms | 327 ms | 217 ms |
| frame with highlighting | 324 ms | 319 ms | 341 ms | 425 ms | — |
| extension host up | 617 ms | 654 ms | 731 ms | 1175 ms | 477 ms |
| startup complete | 347 ms | 344 ms | 362 ms | 447 ms | 263 ms |
| to text (black box) | 201 ms | 200 ms | 218 ms | 327 ms | 219 ms |
| to highlight (black box) | 324 ms | 319 ms | 341 ms | 425 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 0 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 37 ms | 15 ms | 11 ms | 10 ms | — | 8 ms | 4 ms |
| `medium` failed | 33 ms | 15 ms | 12 ms | 13 ms | — | 7 ms | 6 ms |
| `large` failed | 34 ms | 25 ms | 23 ms | 19 ms | — | 16 ms | 17 ms |
| `xlarge` failed | 28 ms | 26 ms | 14 ms | 17 ms | — | 16 ms | 92 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
