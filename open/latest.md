# File open benchmark

- Recorded: 2026-12-28T22:44:07.671Z, commit `63309689715b`, diode nightly-6330968
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 18 ms; binary floor (`diode --version` over PTY, median): 55 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **128 ms** | 91 ms | 146 ms | 227 ms | 9 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **129 ms** | 92 ms | 147 ms | 233 ms | 7 ms | 321 MB | 11 |
| `large` | 1.3 MB | 20000 | **141 ms** | 104 ms | 159 ms | 242 ms | 8 ms | 336 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **205 ms** | 169 ms | 223 ms | 296 ms | 5 ms | 391 MB | 5 |
| `log500m` | 497 MB | 5295839 | **141 ms** | 104 ms | 158 ms | — (plaintext) | 4 ms | 367 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 4 ms | 4 ms | 6 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 59 ms | 60 ms | 62 ms | 61 ms | 58 ms |
| bundle executed (main:start) | 59 ms | 60 ms | 62 ms | 61 ms | 58 ms |
| config loaded | 75 ms | 77 ms | 79 ms | 79 ms | 76 ms |
| keybindings loaded | 77 ms | 77 ms | 80 ms | 79 ms | 78 ms |
| session state loaded | 77 ms | 77 ms | 80 ms | 79 ms | 78 ms |
| extensions scanned | 70 ms | 73 ms | 75 ms | 75 ms | 71 ms |
| themes ready | 80 ms | 81 ms | 84 ms | 83 ms | 81 ms |
| DI container created | 83 ms | 84 ms | 87 ms | 86 ms | 84 ms |
| workbench mounted | 114 ms | 117 ms | 118 ms | 122 ms | 114 ms |
| first frame | 114 ms | 117 ms | 118 ms | 122 ms | 114 ms |
| workbench activated | 121 ms | 123 ms | 123 ms | 128 ms | 120 ms |
| grammars preloaded | 127 ms | 127 ms | 128 ms | 138 ms | 122 ms |
| file read from disk | 129 ms | 130 ms | 137 ms | 200 ms | 130 ms |
| file decoded | 129 ms | 130 ms | 137 ms | 200 ms | 130 ms |
| document built | 129 ms | 130 ms | 137 ms | 200 ms | 131 ms |
| tokenizer attached to editor | 143 ms | 147 ms | 157 ms | 221 ms | — |
| tabs opened | 132 ms | 134 ms | 143 ms | 207 ms | 144 ms |
| built-in extensions registered | 252 ms | 257 ms | 268 ms | 319 ms | 195 ms |
| frame with file text | 143 ms | 145 ms | 155 ms | 219 ms | 158 ms |
| frame with highlighting | 227 ms | 232 ms | 242 ms | 296 ms | — |
| extension host up | 437 ms | 487 ms | 542 ms | 863 ms | 339 ms |
| startup complete | 241 ms | 245 ms | 255 ms | 308 ms | 184 ms |
| to text (black box) | 146 ms | 147 ms | 159 ms | 223 ms | 158 ms |
| to highlight (black box) | 227 ms | 233 ms | 242 ms | 296 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 3 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 22 ms | 10 ms | 5 ms | 8 ms | — | 4 ms | 2 ms |
| `medium` failed | 28 ms | 12 ms | 8 ms | 7 ms | — | 5 ms | 4 ms |
| `large` failed | 31 ms | 20 ms | 15 ms | 18 ms | — | 13 ms | 15 ms |
| `xlarge` failed | 30 ms | 28 ms | 23 ms | 25 ms | — | 9 ms | 61 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
