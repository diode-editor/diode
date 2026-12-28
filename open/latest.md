# File open benchmark

- Recorded: 2026-12-28T17:51:03.200Z, commit `1614b778507b`, diode nightly-1614b77
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 76 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **185 ms** | 133 ms | 210 ms | 326 ms | 10 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **190 ms** | 139 ms | 215 ms | 337 ms | 11 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **199 ms** | 147 ms | 223 ms | 350 ms | 8 ms | 332 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **302 ms** | 250 ms | 326 ms | 424 ms | 18 ms | 379 MB | 5 |
| `log500m` | 497 MB | 5295839 | **201 ms** | 149 ms | 225 ms | — (plaintext) | 5 ms | 352 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 9 ms | 6 ms |
| node ready (bootstrapComplete) | 81 ms | 85 ms | 84 ms | 97 ms | 77 ms |
| bundle executed (main:start) | 81 ms | 85 ms | 84 ms | 97 ms | 77 ms |
| config loaded | 105 ms | 111 ms | 111 ms | 124 ms | 101 ms |
| keybindings loaded | 105 ms | 111 ms | 111 ms | 127 ms | 101 ms |
| session state loaded | 106 ms | 111 ms | 112 ms | 127 ms | 101 ms |
| extensions scanned | 97 ms | 101 ms | 105 ms | 118 ms | 92 ms |
| themes ready | 110 ms | 116 ms | 116 ms | 131 ms | 106 ms |
| DI container created | 115 ms | 120 ms | 120 ms | 135 ms | 110 ms |
| workbench mounted | 168 ms | 168 ms | 168 ms | 181 ms | 164 ms |
| first frame | 168 ms | 168 ms | 167 ms | 181 ms | 164 ms |
| workbench activated | 175 ms | 176 ms | 175 ms | 190 ms | 171 ms |
| grammars preloaded | 181 ms | 181 ms | 180 ms | 195 ms | 173 ms |
| file read from disk | 185 ms | 185 ms | 194 ms | 297 ms | 189 ms |
| file decoded | 185 ms | 185 ms | 194 ms | 297 ms | 189 ms |
| document built | 185 ms | 185 ms | 194 ms | 298 ms | 189 ms |
| tokenizer attached to editor | 208 ms | 214 ms | 224 ms | 327 ms | — |
| tabs opened | 190 ms | 193 ms | 204 ms | 308 ms | 208 ms |
| built-in extensions registered | 365 ms | 375 ms | 388 ms | 461 ms | 285 ms |
| frame with file text | 207 ms | 212 ms | 222 ms | 326 ms | 225 ms |
| frame with highlighting | 324 ms | 337 ms | 350 ms | 423 ms | — |
| extension host up | 647 ms | 714 ms | 791 ms | 1196 ms | 492 ms |
| startup complete | 349 ms | 360 ms | 372 ms | 445 ms | 268 ms |
| to text (black box) | 210 ms | 215 ms | 223 ms | 326 ms | 225 ms |
| to highlight (black box) | 326 ms | 337 ms | 350 ms | 424 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 1 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 36 ms | 19 ms | 12 ms | 12 ms | — | 8 ms | 5 ms |
| `medium` failed | 38 ms | 14 ms | 14 ms | 13 ms | — | 9 ms | 7 ms |
| `large` failed | 35 ms | 23 ms | 27 ms | 20 ms | — | 14 ms | 21 ms |
| `xlarge` failed | 32 ms | 31 ms | 24 ms | 20 ms | — | 22 ms | 95 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
