# File open benchmark

- Recorded: 2026-11-30T13:26:45.526Z, commit `7ba35a72f87e`, diode nightly-7ba35a7
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 72 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **175 ms** | 127 ms | 199 ms | 314 ms | 9 ms | 298 MB | 11 |
| `medium` | 126.7 KB | 2000 | **185 ms** | 137 ms | 209 ms | 334 ms | 10 ms | 304 MB | 11 |
| `large` | 1.3 MB | 20000 | **197 ms** | 149 ms | 221 ms | 345 ms | 5 ms | 318 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **306 ms** | 258 ms | 330 ms | 430 ms | 0 ms | 363 MB | 5 |
| `log500m` | 497 MB | 5295839 | **202 ms** | 154 ms | 226 ms | — (plaintext) | 7 ms | 346 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 8 ms | 12 ms | 6 ms |
| node ready (bootstrapComplete) | 78 ms | 79 ms | 81 ms | 105 ms | 77 ms |
| bundle executed (main:start) | 78 ms | 79 ms | 81 ms | 105 ms | 77 ms |
| config loaded | 103 ms | 104 ms | 107 ms | 131 ms | 106 ms |
| keybindings loaded | 103 ms | 104 ms | 109 ms | 131 ms | 106 ms |
| session state loaded | 103 ms | 104 ms | 109 ms | 131 ms | 107 ms |
| extensions scanned | 96 ms | 95 ms | 102 ms | 123 ms | 96 ms |
| themes ready | 108 ms | 109 ms | 113 ms | 136 ms | 111 ms |
| DI container created | 112 ms | 114 ms | 117 ms | 139 ms | 115 ms |
| workbench mounted | 158 ms | 164 ms | 163 ms | 186 ms | 163 ms |
| first frame | 158 ms | 164 ms | 162 ms | 186 ms | 163 ms |
| workbench activated | 166 ms | 171 ms | 170 ms | 194 ms | 170 ms |
| grammars preloaded | 171 ms | 177 ms | 176 ms | 199 ms | 173 ms |
| file read from disk | 174 ms | 183 ms | 191 ms | 299 ms | 185 ms |
| file decoded | 174 ms | 183 ms | 191 ms | 299 ms | 185 ms |
| document built | 174 ms | 183 ms | 191 ms | 300 ms | 185 ms |
| tokenizer attached to editor | 198 ms | 211 ms | 221 ms | 332 ms | — |
| tabs opened | 179 ms | 190 ms | 200 ms | 311 ms | 208 ms |
| built-in extensions registered | 351 ms | 370 ms | 378 ms | 465 ms | 280 ms |
| frame with file text | 197 ms | 209 ms | 219 ms | 330 ms | 225 ms |
| frame with highlighting | 314 ms | 334 ms | 343 ms | 430 ms | — |
| extension host up | 613 ms | 694 ms | 749 ms | 1195 ms | 489 ms |
| startup complete | 339 ms | 358 ms | 366 ms | 452 ms | 263 ms |
| to text (black box) | 199 ms | 209 ms | 221 ms | 330 ms | 226 ms |
| to highlight (black box) | 314 ms | 334 ms | 345 ms | 430 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 3 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 35 ms | 15 ms | 12 ms | 12 ms | — | 8 ms | 4 ms |
| `medium` failed | 38 ms | 20 ms | 13 ms | 12 ms | — | 6 ms | 6 ms |
| `large` failed | 47 ms | 22 ms | 28 ms | 18 ms | — | 17 ms | 17 ms |
| `xlarge` failed | 41 ms | 31 ms | 27 ms | 28 ms | — | 15 ms | 95 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
