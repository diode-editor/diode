# File open benchmark

- Recorded: 2026-12-01T11:50:29.772Z, commit `ce7697faacc2`, diode nightly-ce7697f
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 27 ms; binary floor (`diode --version` over PTY, median): 80 ms; for reference `node --version`: 5 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **181 ms** | 129 ms | 209 ms | 334 ms | 12 ms | 300 MB | 11 |
| `medium` | 126.7 KB | 2000 | **188 ms** | 135 ms | 215 ms | 336 ms | 4 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **198 ms** | 146 ms | 225 ms | 347 ms | 7 ms | 319 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **302 ms** | 250 ms | 329 ms | 432 ms | 1 ms | 363 MB | 5 |
| `log500m` | 497 MB | 5295839 | **207 ms** | 155 ms | 234 ms | — (plaintext) | 8 ms | 339 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 8 ms | 9 ms | 10 ms | 6 ms |
| node ready (bootstrapComplete) | 84 ms | 87 ms | 91 ms | 110 ms | 84 ms |
| bundle executed (main:start) | 84 ms | 87 ms | 91 ms | 110 ms | 84 ms |
| config loaded | 110 ms | 112 ms | 118 ms | 134 ms | 110 ms |
| keybindings loaded | 111 ms | 113 ms | 119 ms | 135 ms | 111 ms |
| session state loaded | 111 ms | 113 ms | 120 ms | 135 ms | 111 ms |
| extensions scanned | 104 ms | 107 ms | 109 ms | 126 ms | 102 ms |
| themes ready | 116 ms | 118 ms | 124 ms | 139 ms | 115 ms |
| DI container created | 120 ms | 122 ms | 128 ms | 143 ms | 119 ms |
| workbench mounted | 168 ms | 171 ms | 173 ms | 190 ms | 167 ms |
| first frame | 168 ms | 171 ms | 173 ms | 190 ms | 167 ms |
| workbench activated | 176 ms | 178 ms | 181 ms | 197 ms | 176 ms |
| grammars preloaded | 182 ms | 184 ms | 186 ms | 203 ms | 178 ms |
| file read from disk | 184 ms | 190 ms | 199 ms | 296 ms | 188 ms |
| file decoded | 184 ms | 190 ms | 199 ms | 296 ms | 188 ms |
| document built | 185 ms | 190 ms | 200 ms | 296 ms | 188 ms |
| tokenizer attached to editor | 208 ms | 214 ms | 226 ms | 330 ms | — |
| tabs opened | 190 ms | 196 ms | 208 ms | 307 ms | 211 ms |
| built-in extensions registered | 368 ms | 374 ms | 381 ms | 465 ms | 284 ms |
| frame with file text | 207 ms | 212 ms | 225 ms | 328 ms | 229 ms |
| frame with highlighting | 333 ms | 336 ms | 346 ms | 432 ms | — |
| extension host up | 650 ms | 709 ms | 771 ms | 1227 ms | 493 ms |
| startup complete | 356 ms | 360 ms | 370 ms | 453 ms | 269 ms |
| to text (black box) | 209 ms | 215 ms | 225 ms | 329 ms | 234 ms |
| to highlight (black box) | 334 ms | 336 ms | 347 ms | 432 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 1 ms | 3 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 34 ms | 15 ms | 13 ms | 12 ms | — | 10 ms | 4 ms |
| `medium` failed | 35 ms | 21 ms | 13 ms | 13 ms | — | 10 ms | 5 ms |
| `large` failed | 43 ms | 28 ms | 24 ms | 22 ms | — | 18 ms | 21 ms |
| `xlarge` failed | 31 ms | 34 ms | 30 ms | 23 ms | — | 15 ms | 94 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
