# File open benchmark

- Recorded: 2026-12-01T07:26:14.601Z, commit `034e094f2824`, diode nightly-034e094
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 26 ms; binary floor (`diode --version` over PTY, median): 76 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **184 ms** | 134 ms | 210 ms | 335 ms | 12 ms | 300 MB | 11 |
| `medium` | 126.7 KB | 2000 | **195 ms** | 145 ms | 220 ms | 349 ms | 21 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **206 ms** | 156 ms | 231 ms | 358 ms | 9 ms | 317 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **326 ms** | 277 ms | 352 ms | 452 ms | 38 ms | 363 MB | 5 |
| `log500m` | 497 MB | 5295839 | **203 ms** | 153 ms | 228 ms | — (plaintext) | 3 ms | 346 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 8 ms | 8 ms | 7 ms | 9 ms | 6 ms |
| node ready (bootstrapComplete) | 81 ms | 85 ms | 88 ms | 102 ms | 77 ms |
| bundle executed (main:start) | 81 ms | 85 ms | 88 ms | 102 ms | 77 ms |
| config loaded | 107 ms | 108 ms | 112 ms | 127 ms | 103 ms |
| keybindings loaded | 108 ms | 108 ms | 115 ms | 127 ms | 105 ms |
| session state loaded | 108 ms | 109 ms | 115 ms | 127 ms | 105 ms |
| extensions scanned | 98 ms | 101 ms | 105 ms | 119 ms | 96 ms |
| themes ready | 112 ms | 114 ms | 120 ms | 134 ms | 110 ms |
| DI container created | 116 ms | 119 ms | 124 ms | 139 ms | 114 ms |
| workbench mounted | 165 ms | 173 ms | 177 ms | 198 ms | 160 ms |
| first frame | 165 ms | 173 ms | 177 ms | 198 ms | 160 ms |
| workbench activated | 173 ms | 181 ms | 185 ms | 207 ms | 169 ms |
| grammars preloaded | 180 ms | 189 ms | 191 ms | 213 ms | 171 ms |
| file read from disk | 183 ms | 194 ms | 204 ms | 321 ms | 185 ms |
| file decoded | 183 ms | 194 ms | 204 ms | 321 ms | 185 ms |
| document built | 183 ms | 194 ms | 205 ms | 321 ms | 185 ms |
| tokenizer attached to editor | 209 ms | 221 ms | 234 ms | 352 ms | — |
| tabs opened | 188 ms | 202 ms | 214 ms | 333 ms | 208 ms |
| built-in extensions registered | 374 ms | 384 ms | 392 ms | 485 ms | 284 ms |
| frame with file text | 208 ms | 219 ms | 231 ms | 350 ms | 227 ms |
| frame with highlighting | 335 ms | 348 ms | 358 ms | 452 ms | — |
| extension host up | 663 ms | 729 ms | 793 ms | 1248 ms | 489 ms |
| startup complete | 358 ms | 372 ms | 380 ms | 474 ms | 268 ms |
| to text (black box) | 210 ms | 220 ms | 231 ms | 352 ms | 228 ms |
| to highlight (black box) | 335 ms | 349 ms | 358 ms | 452 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 0 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 31 ms | 19 ms | 19 ms | 13 ms | — | 10 ms | 5 ms |
| `medium` failed | 38 ms | 24 ms | 14 ms | 14 ms | — | 10 ms | 9 ms |
| `large` failed | 43 ms | 26 ms | 21 ms | 26 ms | — | 20 ms | 22 ms |
| `xlarge` failed | 28 ms | 29 ms | 18 ms | 16 ms | — | 15 ms | 95 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
