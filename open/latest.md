# File open benchmark

- Recorded: 2026-12-01T02:56:21.983Z, commit `9d2f0b3a8bad`, diode nightly-9d2f0b3
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 64 ms; for reference `node --version`: 5 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **148 ms** | 106 ms | 170 ms | 257 ms | 5 ms | 299 MB | 11 |
| `medium` | 126.7 KB | 2000 | **147 ms** | 105 ms | 169 ms | 255 ms | 13 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **157 ms** | 115 ms | 179 ms | 273 ms | 10 ms | 321 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **222 ms** | 180 ms | 244 ms | 322 ms | 11 ms | 374 MB | 5 |
| `log500m` | 497 MB | 5295839 | **157 ms** | 114 ms | 179 ms | — (plaintext) | 4 ms | 326 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 12 ms | 6 ms |
| node ready (bootstrapComplete) | 69 ms | 68 ms | 72 ms | 81 ms | 63 ms |
| bundle executed (main:start) | 69 ms | 68 ms | 72 ms | 81 ms | 63 ms |
| config loaded | 90 ms | 87 ms | 92 ms | 108 ms | 81 ms |
| keybindings loaded | 90 ms | 87 ms | 93 ms | 108 ms | 81 ms |
| session state loaded | 91 ms | 87 ms | 93 ms | 108 ms | 81 ms |
| extensions scanned | 85 ms | 81 ms | 86 ms | 98 ms | 76 ms |
| themes ready | 94 ms | 92 ms | 96 ms | 114 ms | 85 ms |
| DI container created | 97 ms | 96 ms | 99 ms | 117 ms | 89 ms |
| workbench mounted | 134 ms | 132 ms | 136 ms | 148 ms | 127 ms |
| first frame | 134 ms | 132 ms | 136 ms | 148 ms | 127 ms |
| workbench activated | 144 ms | 138 ms | 143 ms | 155 ms | 140 ms |
| grammars preloaded | 148 ms | 143 ms | 147 ms | 159 ms | 141 ms |
| file read from disk | 151 ms | 146 ms | 156 ms | 219 ms | 150 ms |
| file decoded | 151 ms | 146 ms | 156 ms | 219 ms | 150 ms |
| document built | 151 ms | 146 ms | 156 ms | 219 ms | 150 ms |
| tokenizer attached to editor | 169 ms | 167 ms | 183 ms | 245 ms | — |
| tabs opened | 155 ms | 152 ms | 163 ms | 227 ms | 165 ms |
| built-in extensions registered | 288 ms | 283 ms | 302 ms | 349 ms | 223 ms |
| frame with file text | 168 ms | 165 ms | 179 ms | 242 ms | 177 ms |
| frame with highlighting | 256 ms | 254 ms | 272 ms | 322 ms | — |
| extension host up | 508 ms | 540 ms | 600 ms | 954 ms | 387 ms |
| startup complete | 276 ms | 275 ms | 292 ms | 340 ms | 211 ms |
| to text (black box) | 170 ms | 169 ms | 179 ms | 244 ms | 179 ms |
| to highlight (black box) | 257 ms | 255 ms | 273 ms | 322 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 2 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 34 ms | 19 ms | 11 ms | 10 ms | — | 6 ms | 3 ms |
| `medium` failed | 29 ms | 11 ms | 11 ms | 11 ms | — | 7 ms | 5 ms |
| `large` failed | 38 ms | 23 ms | 24 ms | 20 ms | — | 16 ms | 13 ms |
| `xlarge` failed | 34 ms | 25 ms | 23 ms | 28 ms | — | 13 ms | 99 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
