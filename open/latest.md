# File open benchmark

- Recorded: 2026-12-28T06:25:20.965Z, commit `cc02cefef24c`, diode nightly-cc02cef
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 21 ms; binary floor (`diode --version` over PTY, median): 60 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **133 ms** | 94 ms | 154 ms | 243 ms | 4 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **139 ms** | 100 ms | 160 ms | 252 ms | 8 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **154 ms** | 114 ms | 175 ms | 278 ms | 11 ms | 335 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **228 ms** | 189 ms | 249 ms | 324 ms | 20 ms | 389 MB | 5 |
| `log500m` | 497 MB | 5295839 | **141 ms** | 101 ms | 161 ms | — (plaintext) | 7 ms | 361 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 62 ms | 63 ms | 65 ms | 80 ms | 60 ms |
| bundle executed (main:start) | 62 ms | 63 ms | 65 ms | 80 ms | 60 ms |
| config loaded | 80 ms | 79 ms | 90 ms | 106 ms | 77 ms |
| keybindings loaded | 83 ms | 81 ms | 90 ms | 106 ms | 79 ms |
| session state loaded | 83 ms | 81 ms | 90 ms | 106 ms | 80 ms |
| extensions scanned | 74 ms | 74 ms | 82 ms | 101 ms | 73 ms |
| themes ready | 86 ms | 85 ms | 93 ms | 111 ms | 83 ms |
| DI container created | 89 ms | 88 ms | 96 ms | 114 ms | 86 ms |
| workbench mounted | 123 ms | 124 ms | 128 ms | 146 ms | 119 ms |
| first frame | 123 ms | 124 ms | 128 ms | 146 ms | 119 ms |
| workbench activated | 129 ms | 133 ms | 137 ms | 152 ms | 124 ms |
| grammars preloaded | 133 ms | 137 ms | 140 ms | 156 ms | 126 ms |
| file read from disk | 136 ms | 140 ms | 153 ms | 223 ms | 134 ms |
| file decoded | 136 ms | 140 ms | 153 ms | 223 ms | 134 ms |
| document built | 136 ms | 140 ms | 153 ms | 224 ms | 134 ms |
| tokenizer attached to editor | 153 ms | 160 ms | 173 ms | 247 ms | — |
| tabs opened | 140 ms | 146 ms | 160 ms | 232 ms | 149 ms |
| built-in extensions registered | 268 ms | 278 ms | 305 ms | 349 ms | 199 ms |
| frame with file text | 153 ms | 157 ms | 171 ms | 245 ms | 161 ms |
| frame with highlighting | 243 ms | 252 ms | 278 ms | 324 ms | — |
| extension host up | 467 ms | 496 ms | 617 ms | 925 ms | 349 ms |
| startup complete | 256 ms | 266 ms | 292 ms | 337 ms | 187 ms |
| to text (black box) | 154 ms | 160 ms | 175 ms | 249 ms | 161 ms |
| to highlight (black box) | 243 ms | 252 ms | 278 ms | 324 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 4 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 26 ms | 12 ms | 8 ms | 8 ms | — | 4 ms | 3 ms |
| `medium` failed | 27 ms | 14 ms | 9 ms | 7 ms | — | 5 ms | 5 ms |
| `large` failed | 35 ms | 25 ms | 25 ms | 21 ms | — | 15 ms | 16 ms |
| `xlarge` failed | 30 ms | 42 ms | 23 ms | 24 ms | — | 10 ms | 61 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
