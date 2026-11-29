# File open benchmark

- Recorded: 2026-11-29T21:18:34.985Z, commit `add578bf32ec`, diode nightly-add578b
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1018-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 18 ms; binary floor (`diode --version` over PTY, median): 55 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **130 ms** | 93 ms | 148 ms | 236 ms | 15 ms | 301 MB | 11 |
| `medium` | 126.7 KB | 2000 | **134 ms** | 97 ms | 152 ms | 238 ms | 4 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **139 ms** | 102 ms | 158 ms | 244 ms | 6 ms | 319 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **203 ms** | 166 ms | 222 ms | 298 ms | 15 ms | 365 MB | 5 |
| `log500m` | 497 MB | 5295839 | **139 ms** | 102 ms | 157 ms | — (plaintext) | 5 ms | 343 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 5 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 58 ms | 59 ms | 60 ms | 66 ms | 57 ms |
| bundle executed (main:start) | 58 ms | 59 ms | 60 ms | 66 ms | 57 ms |
| config loaded | 75 ms | 75 ms | 81 ms | 85 ms | 77 ms |
| keybindings loaded | 78 ms | 77 ms | 81 ms | 88 ms | 77 ms |
| session state loaded | 78 ms | 77 ms | 81 ms | 88 ms | 77 ms |
| extensions scanned | 72 ms | 70 ms | 74 ms | 80 ms | 69 ms |
| themes ready | 81 ms | 81 ms | 84 ms | 91 ms | 80 ms |
| DI container created | 84 ms | 83 ms | 87 ms | 94 ms | 83 ms |
| workbench mounted | 116 ms | 117 ms | 117 ms | 124 ms | 115 ms |
| first frame | 116 ms | 117 ms | 117 ms | 124 ms | 115 ms |
| workbench activated | 125 ms | 123 ms | 123 ms | 130 ms | 121 ms |
| grammars preloaded | 128 ms | 130 ms | 127 ms | 136 ms | 123 ms |
| file read from disk | 130 ms | 133 ms | 137 ms | 199 ms | 132 ms |
| file decoded | 130 ms | 133 ms | 137 ms | 199 ms | 132 ms |
| document built | 130 ms | 134 ms | 137 ms | 199 ms | 132 ms |
| tokenizer attached to editor | 147 ms | 151 ms | 156 ms | 223 ms | — |
| tabs opened | 133 ms | 139 ms | 143 ms | 207 ms | 145 ms |
| built-in extensions registered | 259 ms | 261 ms | 268 ms | 321 ms | 192 ms |
| frame with file text | 147 ms | 149 ms | 154 ms | 219 ms | 157 ms |
| frame with highlighting | 236 ms | 237 ms | 244 ms | 298 ms | — |
| extension host up | 447 ms | 474 ms | 527 ms | 908 ms | 346 ms |
| startup complete | 249 ms | 250 ms | 257 ms | 310 ms | 182 ms |
| to text (black box) | 148 ms | 152 ms | 158 ms | 222 ms | 157 ms |
| to highlight (black box) | 236 ms | 238 ms | 244 ms | 298 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 3 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 24 ms | 10 ms | 8 ms | 8 ms | — | 5 ms | 3 ms |
| `medium` failed | 29 ms | 13 ms | 8 ms | 9 ms | — | 5 ms | 5 ms |
| `large` failed | 36 ms | 22 ms | 17 ms | 19 ms | — | 9 ms | 13 ms |
| `xlarge` failed | 30 ms | 32 ms | 15 ms | 18 ms | — | 12 ms | 71 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
