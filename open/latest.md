# File open benchmark

- Recorded: 2026-12-22T04:40:16.966Z, commit `8b16454385cb`, diode nightly-8b16454
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **184 ms** | 135 ms | 209 ms | 327 ms | 12 ms | 311 MB | 11 |
| `medium` | 126.7 KB | 2000 | **183 ms** | 134 ms | 208 ms | 326 ms | 17 ms | 316 MB | 11 |
| `large` | 1.3 MB | 20000 | **203 ms** | 153 ms | 228 ms | 351 ms | 16 ms | 327 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **299 ms** | 249 ms | 323 ms | 425 ms | 9 ms | 375 MB | 5 |
| `log500m` | 497 MB | 5295839 | **198 ms** | 148 ms | 223 ms | — (plaintext) | 6 ms | 348 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 7 ms | 6 ms |
| node ready (bootstrapComplete) | 81 ms | 83 ms | 88 ms | 95 ms | 79 ms |
| bundle executed (main:start) | 81 ms | 83 ms | 88 ms | 95 ms | 79 ms |
| config loaded | 105 ms | 106 ms | 114 ms | 122 ms | 106 ms |
| keybindings loaded | 105 ms | 106 ms | 114 ms | 123 ms | 106 ms |
| session state loaded | 105 ms | 106 ms | 114 ms | 123 ms | 106 ms |
| extensions scanned | 97 ms | 97 ms | 106 ms | 118 ms | 95 ms |
| themes ready | 109 ms | 114 ms | 118 ms | 127 ms | 110 ms |
| DI container created | 114 ms | 118 ms | 122 ms | 131 ms | 114 ms |
| workbench mounted | 168 ms | 164 ms | 172 ms | 184 ms | 161 ms |
| first frame | 168 ms | 164 ms | 172 ms | 184 ms | 161 ms |
| workbench activated | 176 ms | 171 ms | 180 ms | 192 ms | 167 ms |
| grammars preloaded | 181 ms | 176 ms | 185 ms | 197 ms | 170 ms |
| file read from disk | 184 ms | 181 ms | 198 ms | 292 ms | 182 ms |
| file decoded | 184 ms | 181 ms | 198 ms | 292 ms | 182 ms |
| document built | 184 ms | 181 ms | 198 ms | 292 ms | 182 ms |
| tokenizer attached to editor | 209 ms | 207 ms | 228 ms | 324 ms | — |
| tabs opened | 190 ms | 188 ms | 207 ms | 304 ms | 202 ms |
| built-in extensions registered | 366 ms | 365 ms | 388 ms | 463 ms | 285 ms |
| frame with file text | 208 ms | 205 ms | 226 ms | 323 ms | 222 ms |
| frame with highlighting | 327 ms | 326 ms | 351 ms | 425 ms | — |
| extension host up | 658 ms | 698 ms | 782 ms | 1196 ms | 493 ms |
| startup complete | 351 ms | 350 ms | 373 ms | 447 ms | 266 ms |
| to text (black box) | 209 ms | 208 ms | 228 ms | 323 ms | 223 ms |
| to highlight (black box) | 327 ms | 326 ms | 351 ms | 425 ms | — |
| gap black − white (text) | 3 ms | 3 ms | 3 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 32 ms | 16 ms | 15 ms | 13 ms | — | 7 ms | 4 ms |
| `medium` failed | 33 ms | 16 ms | 13 ms | 12 ms | — | 9 ms | 5 ms |
| `large` failed | 39 ms | 32 ms | 24 ms | 28 ms | — | 15 ms | 26 ms |
| `xlarge` failed | 25 ms | 32 ms | 17 ms | 19 ms | — | 19 ms | 91 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
