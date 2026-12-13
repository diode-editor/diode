# File open benchmark

- Recorded: 2026-12-13T02:03:13.023Z, commit `214d63d26973`, diode nightly-214d63d
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 19 ms; binary floor (`diode --version` over PTY, median): 63 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **137 ms** | 94 ms | 156 ms | 248 ms | 5 ms | 303 MB | 11 |
| `medium` | 126.7 KB | 2000 | **146 ms** | 102 ms | 165 ms | 255 ms | 8 ms | 307 MB | 11 |
| `large` | 1.3 MB | 20000 | **159 ms** | 115 ms | 178 ms | 270 ms | 5 ms | 319 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **239 ms** | 196 ms | 259 ms | 330 ms | 6 ms | 369 MB | 5 |
| `log500m` | 497 MB | 5295839 | **148 ms** | 105 ms | 168 ms | — (plaintext) | 2 ms | 352 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 66 ms | 66 ms | 70 ms | 84 ms | 63 ms |
| bundle executed (main:start) | 66 ms | 66 ms | 70 ms | 84 ms | 63 ms |
| config loaded | 85 ms | 84 ms | 91 ms | 101 ms | 84 ms |
| keybindings loaded | 86 ms | 84 ms | 91 ms | 102 ms | 84 ms |
| session state loaded | 86 ms | 84 ms | 91 ms | 102 ms | 84 ms |
| extensions scanned | 78 ms | 78 ms | 86 ms | 97 ms | 78 ms |
| themes ready | 89 ms | 88 ms | 94 ms | 107 ms | 87 ms |
| DI container created | 92 ms | 91 ms | 97 ms | 111 ms | 90 ms |
| workbench mounted | 126 ms | 128 ms | 137 ms | 150 ms | 123 ms |
| first frame | 126 ms | 128 ms | 137 ms | 150 ms | 123 ms |
| workbench activated | 131 ms | 134 ms | 142 ms | 161 ms | 128 ms |
| grammars preloaded | 137 ms | 138 ms | 148 ms | 165 ms | 130 ms |
| file read from disk | 139 ms | 141 ms | 157 ms | 235 ms | 139 ms |
| file decoded | 139 ms | 141 ms | 157 ms | 235 ms | 139 ms |
| document built | 139 ms | 142 ms | 157 ms | 235 ms | 139 ms |
| tokenizer attached to editor | 157 ms | 163 ms | 178 ms | 257 ms | — |
| tabs opened | 143 ms | 147 ms | 164 ms | 243 ms | 154 ms |
| built-in extensions registered | 276 ms | 281 ms | 296 ms | 355 ms | 209 ms |
| frame with file text | 156 ms | 161 ms | 176 ms | 255 ms | 167 ms |
| frame with highlighting | 247 ms | 253 ms | 270 ms | 329 ms | — |
| extension host up | 489 ms | 550 ms | 600 ms | 962 ms | 361 ms |
| startup complete | 267 ms | 271 ms | 287 ms | 346 ms | 198 ms |
| to text (black box) | 156 ms | 165 ms | 178 ms | 259 ms | 168 ms |
| to highlight (black box) | 248 ms | 255 ms | 270 ms | 330 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 2 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 26 ms | 12 ms | 9 ms | 8 ms | — | 5 ms | 3 ms |
| `medium` failed | 27 ms | 14 ms | 11 ms | 10 ms | — | 6 ms | 5 ms |
| `large` failed | 26 ms | 19 ms | 15 ms | 19 ms | — | 16 ms | 14 ms |
| `xlarge` failed | 46 ms | 34 ms | 25 ms | 17 ms | — | 11 ms | 59 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
