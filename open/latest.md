# File open benchmark

- Recorded: 2026-11-30T21:49:04.228Z, commit `9c4e18971018`, diode nightly-9c4e189
- Machine: Intel(R) Xeon(R) 6973P-C (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 21 ms; binary floor (`diode --version` over PTY, median): 63 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **144 ms** | 102 ms | 165 ms | 256 ms | 6 ms | 301 MB | 11 |
| `medium` | 126.7 KB | 2000 | **149 ms** | 107 ms | 170 ms | 265 ms | 7 ms | 307 MB | 11 |
| `large` | 1.3 MB | 20000 | **159 ms** | 116 ms | 179 ms | 279 ms | 5 ms | 319 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **230 ms** | 188 ms | 251 ms | 324 ms | 13 ms | 370 MB | 5 |
| `log500m` | 497 MB | 5295839 | **161 ms** | 118 ms | 181 ms | — (plaintext) | 10 ms | 329 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 65 ms | 65 ms | 69 ms | 78 ms | 63 ms |
| bundle executed (main:start) | 65 ms | 65 ms | 69 ms | 78 ms | 63 ms |
| config loaded | 82 ms | 81 ms | 86 ms | 95 ms | 82 ms |
| keybindings loaded | 83 ms | 82 ms | 89 ms | 95 ms | 82 ms |
| session state loaded | 83 ms | 82 ms | 89 ms | 95 ms | 82 ms |
| extensions scanned | 78 ms | 77 ms | 82 ms | 90 ms | 75 ms |
| themes ready | 88 ms | 87 ms | 92 ms | 100 ms | 85 ms |
| DI container created | 92 ms | 90 ms | 95 ms | 103 ms | 88 ms |
| workbench mounted | 130 ms | 129 ms | 130 ms | 138 ms | 127 ms |
| first frame | 130 ms | 129 ms | 130 ms | 138 ms | 126 ms |
| workbench activated | 139 ms | 142 ms | 143 ms | 151 ms | 140 ms |
| grammars preloaded | 143 ms | 146 ms | 148 ms | 155 ms | 143 ms |
| file read from disk | 145 ms | 149 ms | 158 ms | 228 ms | 153 ms |
| file decoded | 146 ms | 150 ms | 158 ms | 228 ms | 153 ms |
| document built | 146 ms | 150 ms | 158 ms | 228 ms | 153 ms |
| tokenizer attached to editor | 162 ms | 169 ms | 179 ms | 251 ms | — |
| tabs opened | 150 ms | 156 ms | 165 ms | 237 ms | 166 ms |
| built-in extensions registered | 286 ms | 290 ms | 305 ms | 348 ms | 219 ms |
| frame with file text | 162 ms | 167 ms | 177 ms | 249 ms | 181 ms |
| frame with highlighting | 256 ms | 264 ms | 278 ms | 323 ms | — |
| extension host up | 503 ms | 560 ms | 614 ms | 953 ms | 387 ms |
| startup complete | 272 ms | 278 ms | 294 ms | 337 ms | 207 ms |
| to text (black box) | 165 ms | 170 ms | 179 ms | 251 ms | 181 ms |
| to highlight (black box) | 256 ms | 265 ms | 279 ms | 324 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 2 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 30 ms | 12 ms | 8 ms | 9 ms | — | 6 ms | 3 ms |
| `medium` failed | 26 ms | 14 ms | 10 ms | 10 ms | — | 7 ms | 6 ms |
| `large` failed | 30 ms | 22 ms | 16 ms | 18 ms | — | 18 ms | 13 ms |
| `xlarge` failed | 29 ms | 25 ms | 17 ms | 19 ms | — | 9 ms | 71 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
