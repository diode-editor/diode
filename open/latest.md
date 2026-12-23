# File open benchmark

- Recorded: 2026-12-23T01:39:02.661Z, commit `6392164a9c1f`, diode nightly-6392164
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 19 ms; binary floor (`diode --version` over PTY, median): 57 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **133 ms** | 96 ms | 152 ms | 239 ms | 11 ms | 312 MB | 11 |
| `medium` | 126.7 KB | 2000 | **130 ms** | 93 ms | 150 ms | 237 ms | 7 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **145 ms** | 108 ms | 164 ms | 252 ms | 6 ms | 333 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **208 ms** | 170 ms | 227 ms | 299 ms | 8 ms | 386 MB | 5 |
| `log500m` | 497 MB | 5295839 | **140 ms** | 103 ms | 160 ms | — (plaintext) | 9 ms | 370 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 4 ms | 5 ms | 5 ms | 4 ms |
| node ready (bootstrapComplete) | 60 ms | 59 ms | 64 ms | 63 ms | 59 ms |
| bundle executed (main:start) | 60 ms | 59 ms | 64 ms | 63 ms | 59 ms |
| config loaded | 77 ms | 77 ms | 81 ms | 83 ms | 81 ms |
| keybindings loaded | 78 ms | 77 ms | 83 ms | 83 ms | 82 ms |
| session state loaded | 78 ms | 78 ms | 84 ms | 83 ms | 82 ms |
| extensions scanned | 71 ms | 71 ms | 76 ms | 76 ms | 74 ms |
| themes ready | 82 ms | 81 ms | 87 ms | 87 ms | 85 ms |
| DI container created | 84 ms | 84 ms | 89 ms | 90 ms | 87 ms |
| workbench mounted | 118 ms | 118 ms | 122 ms | 122 ms | 119 ms |
| first frame | 118 ms | 118 ms | 122 ms | 122 ms | 119 ms |
| workbench activated | 131 ms | 124 ms | 128 ms | 127 ms | 124 ms |
| grammars preloaded | 134 ms | 129 ms | 132 ms | 130 ms | 126 ms |
| file read from disk | 136 ms | 132 ms | 141 ms | 208 ms | 133 ms |
| file decoded | 136 ms | 132 ms | 141 ms | 208 ms | 134 ms |
| document built | 136 ms | 133 ms | 142 ms | 208 ms | 134 ms |
| tokenizer attached to editor | 152 ms | 151 ms | 161 ms | 229 ms | — |
| tabs opened | 140 ms | 137 ms | 147 ms | 215 ms | 146 ms |
| built-in extensions registered | 266 ms | 261 ms | 277 ms | 323 ms | 200 ms |
| frame with file text | 151 ms | 149 ms | 159 ms | 227 ms | 159 ms |
| frame with highlighting | 239 ms | 237 ms | 252 ms | 299 ms | — |
| extension host up | 459 ms | 482 ms | 558 ms | 906 ms | 342 ms |
| startup complete | 252 ms | 250 ms | 265 ms | 311 ms | 185 ms |
| to text (black box) | 152 ms | 150 ms | 164 ms | 227 ms | 160 ms |
| to highlight (black box) | 239 ms | 237 ms | 252 ms | 299 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 3 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 22 ms | 12 ms | 9 ms | 9 ms | — | 6 ms | 3 ms |
| `medium` failed | 27 ms | 12 ms | 8 ms | 9 ms | — | 7 ms | 5 ms |
| `large` failed | 35 ms | 25 ms | 20 ms | 16 ms | — | 12 ms | 13 ms |
| `xlarge` failed | 24 ms | 25 ms | 20 ms | 22 ms | — | 11 ms | 65 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
