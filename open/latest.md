# File open benchmark

- Recorded: 2026-12-30T04:04:57.983Z, commit `96bc9ccd5d38`, diode nightly-96bc9cc
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 78 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **183 ms** | 131 ms | 209 ms | 330 ms | 23 ms | 318 MB | 11 |
| `medium` | 126.7 KB | 2000 | **193 ms** | 140 ms | 218 ms | 335 ms | 10 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **202 ms** | 149 ms | 227 ms | 351 ms | 7 ms | 333 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **306 ms** | 254 ms | 332 ms | 428 ms | 11 ms | 379 MB | 5 |
| `log500m` | 497 MB | 5295839 | **202 ms** | 149 ms | 227 ms | — (plaintext) | 2 ms | 360 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 9 ms | 6 ms |
| node ready (bootstrapComplete) | 84 ms | 87 ms | 85 ms | 98 ms | 80 ms |
| bundle executed (main:start) | 84 ms | 87 ms | 85 ms | 98 ms | 80 ms |
| config loaded | 110 ms | 110 ms | 111 ms | 120 ms | 103 ms |
| keybindings loaded | 110 ms | 110 ms | 111 ms | 121 ms | 104 ms |
| session state loaded | 110 ms | 110 ms | 111 ms | 121 ms | 104 ms |
| extensions scanned | 101 ms | 102 ms | 102 ms | 115 ms | 94 ms |
| themes ready | 115 ms | 117 ms | 115 ms | 127 ms | 109 ms |
| DI container created | 119 ms | 122 ms | 119 ms | 132 ms | 113 ms |
| workbench mounted | 167 ms | 170 ms | 170 ms | 183 ms | 159 ms |
| first frame | 167 ms | 170 ms | 170 ms | 183 ms | 159 ms |
| workbench activated | 174 ms | 178 ms | 177 ms | 191 ms | 167 ms |
| grammars preloaded | 180 ms | 183 ms | 183 ms | 197 ms | 170 ms |
| file read from disk | 184 ms | 189 ms | 196 ms | 301 ms | 182 ms |
| file decoded | 184 ms | 189 ms | 196 ms | 301 ms | 182 ms |
| document built | 184 ms | 189 ms | 196 ms | 301 ms | 182 ms |
| tokenizer attached to editor | 209 ms | 217 ms | 229 ms | 332 ms | — |
| tabs opened | 189 ms | 197 ms | 206 ms | 313 ms | 206 ms |
| built-in extensions registered | 372 ms | 376 ms | 390 ms | 465 ms | 287 ms |
| frame with file text | 208 ms | 215 ms | 227 ms | 331 ms | 226 ms |
| frame with highlighting | 330 ms | 335 ms | 351 ms | 428 ms | — |
| extension host up | 652 ms | 717 ms | 791 ms | 1217 ms | 483 ms |
| startup complete | 357 ms | 359 ms | 374 ms | 450 ms | 268 ms |
| to text (black box) | 209 ms | 218 ms | 227 ms | 332 ms | 227 ms |
| to highlight (black box) | 330 ms | 335 ms | 351 ms | 428 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 1 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 39 ms | 19 ms | 13 ms | 11 ms | — | 10 ms | 5 ms |
| `medium` failed | 36 ms | 18 ms | 14 ms | 12 ms | — | 9 ms | 7 ms |
| `large` failed | 51 ms | 29 ms | 30 ms | 22 ms | — | 13 ms | 19 ms |
| `xlarge` failed | 30 ms | 26 ms | 23 ms | 15 ms | — | 14 ms | 83 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
