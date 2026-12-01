# File open benchmark

- Recorded: 2026-12-01T08:45:45.903Z, commit `e19834dfc19f`, diode nightly-e19834d
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1018-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 17 ms; binary floor (`diode --version` over PTY, median): 55 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **129 ms** | 91 ms | 145 ms | 234 ms | 11 ms | 302 MB | 11 |
| `medium` | 126.7 KB | 2000 | **132 ms** | 94 ms | 148 ms | 233 ms | 7 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **142 ms** | 104 ms | 159 ms | 245 ms | 12 ms | 322 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **213 ms** | 175 ms | 230 ms | 304 ms | 7 ms | 372 MB | 5 |
| `log500m` | 497 MB | 5295839 | **144 ms** | 106 ms | 161 ms | — (plaintext) | 3 ms | 326 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 5 ms | 7 ms | 4 ms |
| node ready (bootstrapComplete) | 59 ms | 59 ms | 59 ms | 69 ms | 55 ms |
| bundle executed (main:start) | 59 ms | 59 ms | 59 ms | 69 ms | 55 ms |
| config loaded | 77 ms | 74 ms | 79 ms | 85 ms | 69 ms |
| keybindings loaded | 77 ms | 77 ms | 80 ms | 86 ms | 69 ms |
| session state loaded | 77 ms | 77 ms | 80 ms | 86 ms | 69 ms |
| extensions scanned | 71 ms | 70 ms | 73 ms | 80 ms | 66 ms |
| themes ready | 81 ms | 80 ms | 83 ms | 89 ms | 74 ms |
| DI container created | 84 ms | 82 ms | 86 ms | 92 ms | 77 ms |
| workbench mounted | 117 ms | 116 ms | 116 ms | 124 ms | 112 ms |
| first frame | 117 ms | 116 ms | 116 ms | 124 ms | 112 ms |
| workbench activated | 122 ms | 122 ms | 123 ms | 131 ms | 119 ms |
| grammars preloaded | 126 ms | 127 ms | 132 ms | 140 ms | 126 ms |
| file read from disk | 128 ms | 129 ms | 141 ms | 210 ms | 134 ms |
| file decoded | 128 ms | 129 ms | 141 ms | 210 ms | 134 ms |
| document built | 128 ms | 130 ms | 141 ms | 210 ms | 134 ms |
| tokenizer attached to editor | 146 ms | 147 ms | 160 ms | 230 ms | — |
| tabs opened | 132 ms | 134 ms | 148 ms | 217 ms | 147 ms |
| built-in extensions registered | 258 ms | 257 ms | 269 ms | 326 ms | 192 ms |
| frame with file text | 145 ms | 145 ms | 158 ms | 228 ms | 157 ms |
| frame with highlighting | 234 ms | 233 ms | 245 ms | 304 ms | — |
| extension host up | 452 ms | 479 ms | 551 ms | 907 ms | 345 ms |
| startup complete | 247 ms | 246 ms | 258 ms | 316 ms | 181 ms |
| to text (black box) | 145 ms | 148 ms | 159 ms | 230 ms | 161 ms |
| to highlight (black box) | 234 ms | 233 ms | 245 ms | 304 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 3 ms | 3 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 26 ms | 12 ms | 9 ms | 6 ms | — | 5 ms | 3 ms |
| `medium` failed | 27 ms | 12 ms | 8 ms | 7 ms | — | 5 ms | 5 ms |
| `large` failed | 31 ms | 18 ms | 19 ms | 20 ms | — | 13 ms | 13 ms |
| `xlarge` failed | 22 ms | 22 ms | 13 ms | 20 ms | — | 11 ms | 80 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
