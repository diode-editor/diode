# File open benchmark

- Recorded: 2027-01-01T09:26:48.028Z, commit `6290d6eb6e6c`, diode nightly-6290d6e
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 18 ms; binary floor (`diode --version` over PTY, median): 58 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **138 ms** | 98 ms | 157 ms | 240 ms | 15 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **142 ms** | 102 ms | 160 ms | 243 ms | 9 ms | 325 MB | 11 |
| `large` | 1.3 MB | 20000 | **144 ms** | 104 ms | 162 ms | 252 ms | 7 ms | 335 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **211 ms** | 170 ms | 229 ms | 302 ms | 11 ms | 388 MB | 5 |
| `log500m` | 497 MB | 5295839 | **142 ms** | 101 ms | 160 ms | — (plaintext) | 6 ms | 370 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 4 ms | 5 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 62 ms | 62 ms | 64 ms | 73 ms | 59 ms |
| bundle executed (main:start) | 62 ms | 62 ms | 64 ms | 73 ms | 59 ms |
| config loaded | 81 ms | 78 ms | 85 ms | 89 ms | 78 ms |
| keybindings loaded | 82 ms | 79 ms | 86 ms | 89 ms | 80 ms |
| session state loaded | 82 ms | 79 ms | 86 ms | 89 ms | 80 ms |
| extensions scanned | 77 ms | 74 ms | 78 ms | 83 ms | 70 ms |
| themes ready | 86 ms | 84 ms | 89 ms | 94 ms | 83 ms |
| DI container created | 88 ms | 87 ms | 91 ms | 97 ms | 85 ms |
| workbench mounted | 123 ms | 123 ms | 124 ms | 133 ms | 118 ms |
| first frame | 123 ms | 123 ms | 124 ms | 133 ms | 118 ms |
| workbench activated | 134 ms | 132 ms | 130 ms | 138 ms | 123 ms |
| grammars preloaded | 139 ms | 136 ms | 133 ms | 142 ms | 124 ms |
| file read from disk | 141 ms | 139 ms | 145 ms | 203 ms | 132 ms |
| file decoded | 141 ms | 139 ms | 145 ms | 203 ms | 132 ms |
| document built | 141 ms | 139 ms | 145 ms | 203 ms | 132 ms |
| tokenizer attached to editor | 156 ms | 160 ms | 164 ms | 227 ms | — |
| tabs opened | 145 ms | 144 ms | 151 ms | 211 ms | 145 ms |
| built-in extensions registered | 269 ms | 269 ms | 277 ms | 326 ms | 197 ms |
| frame with file text | 156 ms | 156 ms | 162 ms | 225 ms | 159 ms |
| frame with highlighting | 240 ms | 243 ms | 252 ms | 302 ms | — |
| extension host up | 473 ms | 504 ms | 560 ms | 892 ms | 361 ms |
| startup complete | 255 ms | 256 ms | 266 ms | 314 ms | 184 ms |
| to text (black box) | 157 ms | 160 ms | 162 ms | 229 ms | 160 ms |
| to highlight (black box) | 240 ms | 243 ms | 252 ms | 302 ms | — |
| gap black − white (text) | 1 ms | 4 ms | 2 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 25 ms | 14 ms | 9 ms | 8 ms | — | 4 ms | 3 ms |
| `medium` failed | 29 ms | 14 ms | 8 ms | 10 ms | — | 6 ms | 5 ms |
| `large` failed | 35 ms | 27 ms | 23 ms | 23 ms | — | 13 ms | 12 ms |
| `xlarge` failed | 34 ms | 20 ms | 15 ms | 20 ms | — | 12 ms | 60 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
