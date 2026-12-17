# File open benchmark

- Recorded: 2026-12-17T21:19:38.472Z, commit `dfef802c9350`, diode nightly-dfef802
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **181 ms** | 130 ms | 205 ms | 334 ms | 17 ms | 304 MB | 11 |
| `medium` | 126.7 KB | 2000 | **183 ms** | 133 ms | 207 ms | 327 ms | 6 ms | 312 MB | 11 |
| `large` | 1.3 MB | 20000 | **204 ms** | 153 ms | 228 ms | 343 ms | 16 ms | 322 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **297 ms** | 247 ms | 322 ms | 419 ms | 5 ms | 371 MB | 5 |
| `log500m` | 497 MB | 5295839 | **195 ms** | 145 ms | 219 ms | — (plaintext) | 15 ms | 343 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 8 ms | 9 ms | 6 ms |
| node ready (bootstrapComplete) | 82 ms | 80 ms | 87 ms | 93 ms | 74 ms |
| bundle executed (main:start) | 82 ms | 80 ms | 87 ms | 93 ms | 74 ms |
| config loaded | 104 ms | 105 ms | 110 ms | 121 ms | 101 ms |
| keybindings loaded | 107 ms | 106 ms | 110 ms | 121 ms | 101 ms |
| session state loaded | 107 ms | 106 ms | 110 ms | 121 ms | 102 ms |
| extensions scanned | 98 ms | 97 ms | 102 ms | 113 ms | 97 ms |
| themes ready | 111 ms | 110 ms | 114 ms | 125 ms | 106 ms |
| DI container created | 115 ms | 114 ms | 119 ms | 129 ms | 110 ms |
| workbench mounted | 163 ms | 160 ms | 165 ms | 179 ms | 154 ms |
| first frame | 163 ms | 160 ms | 165 ms | 179 ms | 154 ms |
| workbench activated | 171 ms | 168 ms | 172 ms | 186 ms | 163 ms |
| grammars preloaded | 177 ms | 173 ms | 178 ms | 192 ms | 165 ms |
| file read from disk | 180 ms | 178 ms | 195 ms | 293 ms | 179 ms |
| file decoded | 180 ms | 178 ms | 195 ms | 293 ms | 179 ms |
| document built | 180 ms | 179 ms | 195 ms | 293 ms | 180 ms |
| tokenizer attached to editor | 203 ms | 206 ms | 225 ms | 324 ms | — |
| tabs opened | 185 ms | 186 ms | 205 ms | 304 ms | 202 ms |
| built-in extensions registered | 374 ms | 367 ms | 382 ms | 457 ms | 281 ms |
| frame with file text | 202 ms | 205 ms | 223 ms | 322 ms | 219 ms |
| frame with highlighting | 334 ms | 326 ms | 343 ms | 419 ms | — |
| extension host up | 659 ms | 685 ms | 777 ms | 1209 ms | 494 ms |
| startup complete | 360 ms | 351 ms | 367 ms | 441 ms | 262 ms |
| to text (black box) | 205 ms | 207 ms | 228 ms | 322 ms | 219 ms |
| to highlight (black box) | 334 ms | 327 ms | 343 ms | 419 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 0 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 38 ms | 17 ms | 12 ms | 11 ms | — | 7 ms | 4 ms |
| `medium` failed | 34 ms | 18 ms | 12 ms | 11 ms | — | 11 ms | 6 ms |
| `large` failed | 34 ms | 20 ms | 25 ms | 23 ms | — | 15 ms | 19 ms |
| `xlarge` failed | 26 ms | 39 ms | 37 ms | 30 ms | — | 13 ms | 87 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
