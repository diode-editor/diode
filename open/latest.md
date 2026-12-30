# File open benchmark

- Recorded: 2026-12-30T02:33:17.638Z, commit `d4de52d16318`, diode nightly-d4de52d
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 60 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **137 ms** | 96 ms | 156 ms | 241 ms | 8 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **139 ms** | 98 ms | 158 ms | 244 ms | 15 ms | 322 MB | 11 |
| `large` | 1.3 MB | 20000 | **149 ms** | 108 ms | 169 ms | 256 ms | 7 ms | 338 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **219 ms** | 179 ms | 239 ms | 313 ms | 1 ms | 393 MB | 5 |
| `log500m` | 497 MB | 5295839 | **142 ms** | 102 ms | 162 ms | — (plaintext) | 4 ms | 369 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 61 ms | 63 ms | 64 ms | 70 ms | 59 ms |
| bundle executed (main:start) | 61 ms | 63 ms | 64 ms | 70 ms | 59 ms |
| config loaded | 79 ms | 81 ms | 79 ms | 85 ms | 79 ms |
| keybindings loaded | 80 ms | 82 ms | 79 ms | 85 ms | 79 ms |
| session state loaded | 80 ms | 82 ms | 79 ms | 85 ms | 79 ms |
| extensions scanned | 75 ms | 75 ms | 74 ms | 80 ms | 72 ms |
| themes ready | 85 ms | 86 ms | 84 ms | 90 ms | 82 ms |
| DI container created | 88 ms | 88 ms | 87 ms | 93 ms | 84 ms |
| workbench mounted | 124 ms | 122 ms | 124 ms | 129 ms | 119 ms |
| first frame | 124 ms | 122 ms | 124 ms | 129 ms | 119 ms |
| workbench activated | 133 ms | 130 ms | 137 ms | 140 ms | 126 ms |
| grammars preloaded | 137 ms | 133 ms | 140 ms | 144 ms | 128 ms |
| file read from disk | 139 ms | 137 ms | 150 ms | 215 ms | 136 ms |
| file decoded | 139 ms | 137 ms | 150 ms | 215 ms | 136 ms |
| document built | 139 ms | 138 ms | 150 ms | 215 ms | 136 ms |
| tokenizer attached to editor | 155 ms | 156 ms | 170 ms | 239 ms | — |
| tabs opened | 143 ms | 143 ms | 158 ms | 225 ms | 149 ms |
| built-in extensions registered | 270 ms | 273 ms | 282 ms | 337 ms | 200 ms |
| frame with file text | 155 ms | 154 ms | 168 ms | 237 ms | 161 ms |
| frame with highlighting | 241 ms | 244 ms | 256 ms | 313 ms | — |
| extension host up | 471 ms | 490 ms | 568 ms | 895 ms | 345 ms |
| startup complete | 255 ms | 259 ms | 270 ms | 325 ms | 186 ms |
| to text (black box) | 156 ms | 158 ms | 169 ms | 239 ms | 162 ms |
| to highlight (black box) | 241 ms | 244 ms | 256 ms | 313 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 1 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 24 ms | 12 ms | 8 ms | 7 ms | — | 5 ms | 3 ms |
| `medium` failed | 29 ms | 12 ms | 9 ms | 8 ms | — | 7 ms | 5 ms |
| `large` failed | 35 ms | 20 ms | 16 ms | 22 ms | — | 16 ms | 15 ms |
| `xlarge` failed | 31 ms | 24 ms | 22 ms | 34 ms | — | 13 ms | 61 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
