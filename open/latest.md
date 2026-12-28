# File open benchmark

- Recorded: 2026-12-28T00:35:37.086Z, commit `eb495de6df81`, diode nightly-eb495de
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **183 ms** | 132 ms | 207 ms | 330 ms | 10 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **190 ms** | 139 ms | 214 ms | 333 ms | 8 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **199 ms** | 148 ms | 223 ms | 349 ms | 10 ms | 332 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **291 ms** | 240 ms | 315 ms | 414 ms | 1 ms | 378 MB | 5 |
| `log500m` | 497 MB | 5295839 | **197 ms** | 146 ms | 221 ms | — (plaintext) | 4 ms | 352 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 8 ms | 6 ms |
| node ready (bootstrapComplete) | 82 ms | 84 ms | 87 ms | 92 ms | 76 ms |
| bundle executed (main:start) | 82 ms | 84 ms | 87 ms | 92 ms | 76 ms |
| config loaded | 109 ms | 109 ms | 115 ms | 114 ms | 102 ms |
| keybindings loaded | 110 ms | 109 ms | 115 ms | 117 ms | 103 ms |
| session state loaded | 110 ms | 109 ms | 115 ms | 117 ms | 103 ms |
| extensions scanned | 99 ms | 102 ms | 106 ms | 106 ms | 94 ms |
| themes ready | 114 ms | 114 ms | 120 ms | 122 ms | 107 ms |
| DI container created | 118 ms | 117 ms | 124 ms | 126 ms | 111 ms |
| workbench mounted | 165 ms | 166 ms | 170 ms | 171 ms | 157 ms |
| first frame | 165 ms | 166 ms | 170 ms | 171 ms | 157 ms |
| workbench activated | 173 ms | 174 ms | 176 ms | 178 ms | 165 ms |
| grammars preloaded | 178 ms | 180 ms | 181 ms | 185 ms | 167 ms |
| file read from disk | 181 ms | 184 ms | 195 ms | 281 ms | 180 ms |
| file decoded | 182 ms | 184 ms | 195 ms | 281 ms | 180 ms |
| document built | 182 ms | 185 ms | 195 ms | 281 ms | 180 ms |
| tokenizer attached to editor | 205 ms | 212 ms | 224 ms | 315 ms | — |
| tabs opened | 187 ms | 192 ms | 205 ms | 292 ms | 203 ms |
| built-in extensions registered | 369 ms | 372 ms | 385 ms | 452 ms | 281 ms |
| frame with file text | 204 ms | 210 ms | 223 ms | 313 ms | 221 ms |
| frame with highlighting | 330 ms | 332 ms | 349 ms | 414 ms | — |
| extension host up | 649 ms | 694 ms | 776 ms | 1192 ms | 464 ms |
| startup complete | 354 ms | 357 ms | 371 ms | 436 ms | 264 ms |
| to text (black box) | 207 ms | 214 ms | 223 ms | 315 ms | 221 ms |
| to highlight (black box) | 330 ms | 333 ms | 349 ms | 414 ms | — |
| gap black − white (text) | 3 ms | 3 ms | 1 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 38 ms | 19 ms | 14 ms | 12 ms | — | 9 ms | 4 ms |
| `medium` failed | 41 ms | 17 ms | 13 ms | 12 ms | — | 13 ms | 5 ms |
| `large` failed | 38 ms | 28 ms | 21 ms | 23 ms | — | 19 ms | 17 ms |
| `xlarge` failed | 26 ms | 28 ms | 20 ms | 32 ms | — | 14 ms | 93 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
