# File open benchmark

- Recorded: 2026-11-30T21:13:05.233Z, commit `d36d4bd65950`, diode nightly-d36d4bd
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 74 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **175 ms** | 126 ms | 199 ms | 321 ms | 4 ms | 299 MB | 11 |
| `medium` | 126.7 KB | 2000 | **182 ms** | 132 ms | 206 ms | 329 ms | 15 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **193 ms** | 144 ms | 217 ms | 342 ms | 4 ms | 318 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **294 ms** | 244 ms | 318 ms | 424 ms | 8 ms | 364 MB | 5 |
| `log500m` | 497 MB | 5295839 | **195 ms** | 146 ms | 219 ms | — (plaintext) | 6 ms | 336 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 9 ms | 6 ms |
| node ready (bootstrapComplete) | 79 ms | 79 ms | 83 ms | 92 ms | 75 ms |
| bundle executed (main:start) | 79 ms | 80 ms | 83 ms | 92 ms | 75 ms |
| config loaded | 101 ms | 107 ms | 106 ms | 117 ms | 100 ms |
| keybindings loaded | 103 ms | 107 ms | 107 ms | 118 ms | 100 ms |
| session state loaded | 103 ms | 107 ms | 107 ms | 118 ms | 100 ms |
| extensions scanned | 95 ms | 97 ms | 102 ms | 109 ms | 92 ms |
| themes ready | 107 ms | 111 ms | 112 ms | 122 ms | 104 ms |
| DI container created | 112 ms | 115 ms | 116 ms | 127 ms | 108 ms |
| workbench mounted | 161 ms | 161 ms | 161 ms | 173 ms | 155 ms |
| first frame | 161 ms | 161 ms | 161 ms | 173 ms | 155 ms |
| workbench activated | 168 ms | 168 ms | 170 ms | 180 ms | 163 ms |
| grammars preloaded | 174 ms | 174 ms | 175 ms | 186 ms | 166 ms |
| file read from disk | 177 ms | 178 ms | 189 ms | 284 ms | 180 ms |
| file decoded | 177 ms | 178 ms | 189 ms | 284 ms | 180 ms |
| document built | 177 ms | 178 ms | 189 ms | 284 ms | 181 ms |
| tokenizer attached to editor | 199 ms | 205 ms | 218 ms | 320 ms | — |
| tabs opened | 182 ms | 186 ms | 197 ms | 296 ms | 202 ms |
| built-in extensions registered | 357 ms | 365 ms | 377 ms | 457 ms | 274 ms |
| frame with file text | 198 ms | 204 ms | 216 ms | 316 ms | 218 ms |
| frame with highlighting | 319 ms | 328 ms | 341 ms | 424 ms | — |
| extension host up | 625 ms | 696 ms | 769 ms | 1198 ms | 473 ms |
| startup complete | 345 ms | 352 ms | 363 ms | 445 ms | 260 ms |
| to text (black box) | 199 ms | 206 ms | 217 ms | 318 ms | 219 ms |
| to highlight (black box) | 321 ms | 329 ms | 342 ms | 424 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 32 ms | 14 ms | 12 ms | 12 ms | — | 10 ms | 4 ms |
| `medium` failed | 35 ms | 24 ms | 15 ms | 11 ms | — | 8 ms | 6 ms |
| `large` failed | 33 ms | 25 ms | 29 ms | 24 ms | — | 14 ms | 21 ms |
| `xlarge` failed | 26 ms | 30 ms | 25 ms | 20 ms | — | 14 ms | 86 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
