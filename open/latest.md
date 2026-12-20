# File open benchmark

- Recorded: 2026-12-20T10:47:54.822Z, commit `d5b88059e0a2`, diode nightly-d5b8805
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 17 ms; binary floor (`diode --version` over PTY, median): 55 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **130 ms** | 92 ms | 147 ms | 229 ms | 4 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **129 ms** | 91 ms | 146 ms | 232 ms | 7 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **145 ms** | 107 ms | 162 ms | 244 ms | 10 ms | 332 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **203 ms** | 165 ms | 220 ms | 296 ms | 9 ms | 385 MB | 5 |
| `log500m` | 497 MB | 5295839 | **140 ms** | 102 ms | 157 ms | — (plaintext) | 5 ms | 340 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 4 ms | 5 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 58 ms | 60 ms | 61 ms | 63 ms | 57 ms |
| bundle executed (main:start) | 58 ms | 60 ms | 61 ms | 63 ms | 57 ms |
| config loaded | 72 ms | 77 ms | 78 ms | 81 ms | 74 ms |
| keybindings loaded | 73 ms | 77 ms | 79 ms | 81 ms | 74 ms |
| session state loaded | 73 ms | 78 ms | 79 ms | 81 ms | 74 ms |
| extensions scanned | 69 ms | 72 ms | 74 ms | 74 ms | 70 ms |
| themes ready | 77 ms | 81 ms | 83 ms | 84 ms | 78 ms |
| DI container created | 80 ms | 83 ms | 85 ms | 87 ms | 81 ms |
| workbench mounted | 115 ms | 115 ms | 120 ms | 119 ms | 114 ms |
| first frame | 115 ms | 115 ms | 120 ms | 119 ms | 114 ms |
| workbench activated | 121 ms | 121 ms | 125 ms | 126 ms | 120 ms |
| grammars preloaded | 130 ms | 126 ms | 132 ms | 136 ms | 127 ms |
| file read from disk | 132 ms | 129 ms | 143 ms | 198 ms | 134 ms |
| file decoded | 132 ms | 129 ms | 143 ms | 198 ms | 134 ms |
| document built | 132 ms | 129 ms | 143 ms | 198 ms | 134 ms |
| tokenizer attached to editor | 146 ms | 148 ms | 162 ms | 220 ms | — |
| tabs opened | 135 ms | 134 ms | 149 ms | 205 ms | 146 ms |
| built-in extensions registered | 254 ms | 258 ms | 268 ms | 319 ms | 191 ms |
| frame with file text | 146 ms | 145 ms | 160 ms | 219 ms | 156 ms |
| frame with highlighting | 228 ms | 232 ms | 243 ms | 295 ms | — |
| extension host up | 450 ms | 463 ms | 532 ms | 885 ms | 336 ms |
| startup complete | 242 ms | 247 ms | 256 ms | 308 ms | 180 ms |
| to text (black box) | 147 ms | 146 ms | 162 ms | 220 ms | 157 ms |
| to highlight (black box) | 229 ms | 232 ms | 244 ms | 296 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 3 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 19 ms | 10 ms | 11 ms | 6 ms | — | 4 ms | 3 ms |
| `medium` failed | 23 ms | 10 ms | 9 ms | 8 ms | — | 5 ms | 4 ms |
| `large` failed | 35 ms | 20 ms | 18 ms | 14 ms | — | 13 ms | 16 ms |
| `xlarge` failed | 24 ms | 31 ms | 19 ms | 23 ms | — | 12 ms | 68 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
