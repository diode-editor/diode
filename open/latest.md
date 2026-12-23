# File open benchmark

- Recorded: 2026-12-23T16:01:40.004Z, commit `eec95991cb76`, diode nightly-eec9599
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 64 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **143 ms** | 99 ms | 162 ms | 256 ms | 7 ms | 313 MB | 11 |
| `medium` | 126.7 KB | 2000 | **151 ms** | 107 ms | 170 ms | 257 ms | 10 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **163 ms** | 119 ms | 182 ms | 271 ms | 8 ms | 332 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **231 ms** | 187 ms | 251 ms | 331 ms | 9 ms | 378 MB | 5 |
| `log500m` | 497 MB | 5295839 | **152 ms** | 109 ms | 172 ms | — (plaintext) | 1 ms | 361 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 7 ms | 4 ms |
| node ready (bootstrapComplete) | 69 ms | 69 ms | 72 ms | 78 ms | 63 ms |
| bundle executed (main:start) | 69 ms | 69 ms | 72 ms | 78 ms | 63 ms |
| config loaded | 90 ms | 88 ms | 87 ms | 98 ms | 84 ms |
| keybindings loaded | 90 ms | 89 ms | 87 ms | 98 ms | 84 ms |
| session state loaded | 90 ms | 89 ms | 87 ms | 98 ms | 84 ms |
| extensions scanned | 83 ms | 82 ms | 81 ms | 92 ms | 76 ms |
| themes ready | 93 ms | 93 ms | 93 ms | 101 ms | 88 ms |
| DI container created | 97 ms | 96 ms | 97 ms | 104 ms | 91 ms |
| workbench mounted | 133 ms | 135 ms | 140 ms | 149 ms | 124 ms |
| first frame | 132 ms | 135 ms | 140 ms | 149 ms | 124 ms |
| workbench activated | 138 ms | 140 ms | 147 ms | 155 ms | 129 ms |
| grammars preloaded | 143 ms | 144 ms | 151 ms | 159 ms | 131 ms |
| file read from disk | 145 ms | 148 ms | 162 ms | 227 ms | 141 ms |
| file decoded | 145 ms | 148 ms | 162 ms | 227 ms | 141 ms |
| document built | 145 ms | 148 ms | 162 ms | 227 ms | 141 ms |
| tokenizer attached to editor | 164 ms | 170 ms | 182 ms | 250 ms | — |
| tabs opened | 149 ms | 154 ms | 169 ms | 236 ms | 156 ms |
| built-in extensions registered | 286 ms | 289 ms | 301 ms | 360 ms | 217 ms |
| frame with file text | 162 ms | 169 ms | 181 ms | 249 ms | 169 ms |
| frame with highlighting | 256 ms | 257 ms | 271 ms | 331 ms | — |
| extension host up | 497 ms | 551 ms | 596 ms | 984 ms | 365 ms |
| startup complete | 274 ms | 276 ms | 289 ms | 348 ms | 202 ms |
| to text (black box) | 162 ms | 170 ms | 182 ms | 251 ms | 172 ms |
| to highlight (black box) | 256 ms | 257 ms | 271 ms | 331 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 2 ms | 1 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 30 ms | 11 ms | 9 ms | 9 ms | — | 5 ms | 3 ms |
| `medium` failed | 24 ms | 13 ms | 11 ms | 9 ms | — | 8 ms | 5 ms |
| `large` failed | 26 ms | 24 ms | 18 ms | 22 ms | — | 14 ms | 15 ms |
| `xlarge` failed | 29 ms | 23 ms | 22 ms | 17 ms | — | 14 ms | 64 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
