# File open benchmark

- Recorded: 2026-12-26T20:00:50.495Z, commit `ffd315a755a9`, diode nightly-ffd315a
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **190 ms** | 140 ms | 215 ms | 339 ms | 27 ms | 312 MB | 11 |
| `medium` | 126.7 KB | 2000 | **189 ms** | 139 ms | 214 ms | 335 ms | 9 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **206 ms** | 156 ms | 231 ms | 353 ms | 4 ms | 330 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **306 ms** | 255 ms | 330 ms | 429 ms | 6 ms | 376 MB | 5 |
| `log500m` | 497 MB | 5295839 | **207 ms** | 157 ms | 232 ms | — (plaintext) | 2 ms | 347 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 8 ms | 6 ms | 7 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 82 ms | 83 ms | 88 ms | 99 ms | 76 ms |
| bundle executed (main:start) | 82 ms | 83 ms | 88 ms | 99 ms | 76 ms |
| config loaded | 109 ms | 109 ms | 115 ms | 124 ms | 104 ms |
| keybindings loaded | 109 ms | 109 ms | 115 ms | 127 ms | 104 ms |
| session state loaded | 109 ms | 109 ms | 115 ms | 127 ms | 104 ms |
| extensions scanned | 99 ms | 102 ms | 106 ms | 117 ms | 94 ms |
| themes ready | 116 ms | 114 ms | 119 ms | 131 ms | 108 ms |
| DI container created | 121 ms | 117 ms | 123 ms | 135 ms | 112 ms |
| workbench mounted | 171 ms | 165 ms | 171 ms | 185 ms | 160 ms |
| first frame | 171 ms | 165 ms | 171 ms | 185 ms | 160 ms |
| workbench activated | 179 ms | 173 ms | 179 ms | 193 ms | 167 ms |
| grammars preloaded | 184 ms | 179 ms | 185 ms | 200 ms | 170 ms |
| file read from disk | 187 ms | 184 ms | 199 ms | 298 ms | 185 ms |
| file decoded | 187 ms | 184 ms | 200 ms | 298 ms | 185 ms |
| document built | 187 ms | 184 ms | 200 ms | 299 ms | 185 ms |
| tokenizer attached to editor | 215 ms | 212 ms | 232 ms | 330 ms | — |
| tabs opened | 193 ms | 192 ms | 209 ms | 309 ms | 209 ms |
| built-in extensions registered | 379 ms | 376 ms | 392 ms | 469 ms | 291 ms |
| frame with file text | 214 ms | 211 ms | 230 ms | 328 ms | 228 ms |
| frame with highlighting | 339 ms | 335 ms | 352 ms | 429 ms | — |
| extension host up | 677 ms | 715 ms | 792 ms | 1232 ms | 494 ms |
| startup complete | 364 ms | 359 ms | 378 ms | 453 ms | 274 ms |
| to text (black box) | 215 ms | 214 ms | 231 ms | 330 ms | 232 ms |
| to highlight (black box) | 339 ms | 335 ms | 353 ms | 429 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 1 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 39 ms | 15 ms | 13 ms | 15 ms | — | 9 ms | 4 ms |
| `medium` failed | 33 ms | 18 ms | 13 ms | 12 ms | — | 13 ms | 5 ms |
| `large` failed | 35 ms | 33 ms | 25 ms | 22 ms | — | 16 ms | 21 ms |
| `xlarge` failed | 29 ms | 32 ms | 31 ms | 24 ms | — | 15 ms | 102 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
