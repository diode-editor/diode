# File open benchmark

- Recorded: 2026-12-29T13:28:56.295Z, commit `2c3159f5978f`, diode nightly-2c3159f
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 27 ms; binary floor (`diode --version` over PTY, median): 83 ms; for reference `node --version`: 6 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **204 ms** | 148 ms | 231 ms | 356 ms | 8 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **211 ms** | 155 ms | 238 ms | 366 ms | 9 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **223 ms** | 166 ms | 249 ms | 374 ms | 10 ms | 331 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **318 ms** | 261 ms | 345 ms | 451 ms | 6 ms | 380 MB | 5 |
| `log500m` | 497 MB | 5295839 | **214 ms** | 158 ms | 241 ms | — (plaintext) | 6 ms | 348 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 8 ms | 8 ms | 8 ms | 8 ms | 6 ms |
| node ready (bootstrapComplete) | 91 ms | 92 ms | 93 ms | 108 ms | 83 ms |
| bundle executed (main:start) | 91 ms | 92 ms | 93 ms | 108 ms | 83 ms |
| config loaded | 119 ms | 121 ms | 122 ms | 135 ms | 109 ms |
| keybindings loaded | 122 ms | 121 ms | 122 ms | 138 ms | 112 ms |
| session state loaded | 122 ms | 122 ms | 122 ms | 138 ms | 112 ms |
| extensions scanned | 111 ms | 113 ms | 111 ms | 127 ms | 100 ms |
| themes ready | 126 ms | 128 ms | 130 ms | 143 ms | 116 ms |
| DI container created | 131 ms | 132 ms | 134 ms | 148 ms | 120 ms |
| workbench mounted | 184 ms | 189 ms | 187 ms | 199 ms | 170 ms |
| first frame | 184 ms | 189 ms | 187 ms | 199 ms | 170 ms |
| workbench activated | 192 ms | 197 ms | 196 ms | 207 ms | 178 ms |
| grammars preloaded | 198 ms | 203 ms | 202 ms | 213 ms | 180 ms |
| file read from disk | 202 ms | 208 ms | 216 ms | 313 ms | 193 ms |
| file decoded | 202 ms | 208 ms | 216 ms | 313 ms | 193 ms |
| document built | 203 ms | 208 ms | 217 ms | 313 ms | 193 ms |
| tokenizer attached to editor | 230 ms | 236 ms | 250 ms | 347 ms | — |
| tabs opened | 208 ms | 216 ms | 227 ms | 325 ms | 218 ms |
| built-in extensions registered | 398 ms | 404 ms | 417 ms | 491 ms | 310 ms |
| frame with file text | 229 ms | 234 ms | 248 ms | 345 ms | 239 ms |
| frame with highlighting | 356 ms | 363 ms | 375 ms | 451 ms | — |
| extension host up | 702 ms | 764 ms | 840 ms | 1272 ms | 523 ms |
| startup complete | 381 ms | 389 ms | 399 ms | 474 ms | 291 ms |
| to text (black box) | 231 ms | 238 ms | 249 ms | 345 ms | 241 ms |
| to highlight (black box) | 356 ms | 366 ms | 374 ms | 451 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 2 ms | 0 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 42 ms | 16 ms | 15 ms | 10 ms | — | 9 ms | 5 ms |
| `medium` failed | 44 ms | 18 ms | 15 ms | 13 ms | — | 13 ms | 12 ms |
| `large` failed | 41 ms | 23 ms | 24 ms | 21 ms | — | 16 ms | 15 ms |
| `xlarge` failed | 40 ms | 35 ms | 28 ms | 26 ms | — | 17 ms | 104 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
