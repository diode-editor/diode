# File open benchmark

- Recorded: 2026-12-22T18:29:28.384Z, commit `9f92580f7f05`, diode nightly-9f92580
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 59 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **135 ms** | 95 ms | 154 ms | 239 ms | 6 ms | 313 MB | 11 |
| `medium` | 126.7 KB | 2000 | **134 ms** | 94 ms | 153 ms | 241 ms | 6 ms | 316 MB | 11 |
| `large` | 1.3 MB | 20000 | **150 ms** | 111 ms | 170 ms | 254 ms | 8 ms | 334 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **214 ms** | 174 ms | 233 ms | 311 ms | 10 ms | 390 MB | 5 |
| `log500m` | 497 MB | 5295839 | **140 ms** | 100 ms | 159 ms | — (plaintext) | 1 ms | 367 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 5 ms | 7 ms | 4 ms |
| node ready (bootstrapComplete) | 61 ms | 61 ms | 63 ms | 69 ms | 58 ms |
| bundle executed (main:start) | 61 ms | 61 ms | 63 ms | 69 ms | 58 ms |
| config loaded | 82 ms | 82 ms | 79 ms | 87 ms | 78 ms |
| keybindings loaded | 83 ms | 82 ms | 79 ms | 87 ms | 81 ms |
| session state loaded | 83 ms | 82 ms | 79 ms | 87 ms | 81 ms |
| extensions scanned | 75 ms | 75 ms | 74 ms | 79 ms | 74 ms |
| themes ready | 86 ms | 85 ms | 84 ms | 90 ms | 84 ms |
| DI container created | 88 ms | 88 ms | 87 ms | 93 ms | 87 ms |
| workbench mounted | 122 ms | 121 ms | 123 ms | 127 ms | 118 ms |
| first frame | 122 ms | 121 ms | 123 ms | 127 ms | 118 ms |
| workbench activated | 128 ms | 126 ms | 136 ms | 139 ms | 123 ms |
| grammars preloaded | 131 ms | 131 ms | 139 ms | 143 ms | 125 ms |
| file read from disk | 134 ms | 133 ms | 150 ms | 210 ms | 132 ms |
| file decoded | 134 ms | 133 ms | 150 ms | 210 ms | 132 ms |
| document built | 134 ms | 134 ms | 150 ms | 210 ms | 132 ms |
| tokenizer attached to editor | 152 ms | 152 ms | 171 ms | 232 ms | — |
| tabs opened | 139 ms | 139 ms | 158 ms | 218 ms | 146 ms |
| built-in extensions registered | 266 ms | 270 ms | 281 ms | 334 ms | 198 ms |
| frame with file text | 151 ms | 150 ms | 169 ms | 230 ms | 158 ms |
| frame with highlighting | 239 ms | 240 ms | 254 ms | 311 ms | — |
| extension host up | 467 ms | 509 ms | 559 ms | 900 ms | 355 ms |
| startup complete | 254 ms | 256 ms | 268 ms | 323 ms | 184 ms |
| to text (black box) | 154 ms | 153 ms | 170 ms | 233 ms | 159 ms |
| to highlight (black box) | 239 ms | 241 ms | 254 ms | 311 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 1 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 22 ms | 12 ms | 12 ms | 8 ms | — | 5 ms | 3 ms |
| `medium` failed | 25 ms | 14 ms | 8 ms | 8 ms | — | 9 ms | 5 ms |
| `large` failed | 29 ms | 19 ms | 21 ms | 21 ms | — | 12 ms | 16 ms |
| `xlarge` failed | 35 ms | 24 ms | 41 ms | 29 ms | — | 8 ms | 57 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
