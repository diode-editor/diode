# File open benchmark

- Recorded: 2026-12-19T21:21:55.017Z, commit `5c844b6af574`, diode nightly-5c844b6
- Machine: Intel(R) Xeon(R) 6973P-C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 17 ms; binary floor (`diode --version` over PTY, median): 57 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **131 ms** | 92 ms | 149 ms | 230 ms | 8 ms | 310 MB | 11 |
| `medium` | 126.7 KB | 2000 | **130 ms** | 91 ms | 148 ms | 225 ms | 8 ms | 313 MB | 11 |
| `large` | 1.3 MB | 20000 | **144 ms** | 104 ms | 161 ms | 244 ms | 10 ms | 326 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **205 ms** | 165 ms | 222 ms | 289 ms | 5 ms | 381 MB | 5 |
| `log500m` | 497 MB | 5295839 | **142 ms** | 102 ms | 159 ms | — (plaintext) | 1 ms | 333 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 5 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 60 ms | 60 ms | 61 ms | 69 ms | 57 ms |
| bundle executed (main:start) | 60 ms | 60 ms | 61 ms | 69 ms | 57 ms |
| config loaded | 75 ms | 77 ms | 77 ms | 86 ms | 70 ms |
| keybindings loaded | 75 ms | 78 ms | 77 ms | 87 ms | 70 ms |
| session state loaded | 76 ms | 79 ms | 77 ms | 87 ms | 70 ms |
| extensions scanned | 70 ms | 73 ms | 74 ms | 81 ms | 67 ms |
| themes ready | 80 ms | 82 ms | 81 ms | 89 ms | 75 ms |
| DI container created | 83 ms | 85 ms | 84 ms | 92 ms | 78 ms |
| workbench mounted | 115 ms | 115 ms | 118 ms | 122 ms | 112 ms |
| first frame | 115 ms | 115 ms | 118 ms | 122 ms | 112 ms |
| workbench activated | 122 ms | 121 ms | 125 ms | 129 ms | 118 ms |
| grammars preloaded | 131 ms | 126 ms | 135 ms | 133 ms | 125 ms |
| file read from disk | 133 ms | 128 ms | 144 ms | 200 ms | 134 ms |
| file decoded | 133 ms | 128 ms | 144 ms | 200 ms | 134 ms |
| document built | 133 ms | 129 ms | 144 ms | 200 ms | 134 ms |
| tokenizer attached to editor | 147 ms | 146 ms | 161 ms | 220 ms | — |
| tabs opened | 136 ms | 133 ms | 149 ms | 207 ms | 146 ms |
| built-in extensions registered | 254 ms | 251 ms | 268 ms | 314 ms | 197 ms |
| frame with file text | 146 ms | 145 ms | 159 ms | 219 ms | 157 ms |
| frame with highlighting | 229 ms | 224 ms | 244 ms | 289 ms | — |
| extension host up | 440 ms | 476 ms | 525 ms | 872 ms | 333 ms |
| startup complete | 242 ms | 240 ms | 256 ms | 302 ms | 184 ms |
| to text (black box) | 149 ms | 148 ms | 161 ms | 222 ms | 159 ms |
| to highlight (black box) | 230 ms | 225 ms | 244 ms | 289 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 2 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 13 ms | 9 ms | 6 ms | 5 ms | — | 3 ms | 2 ms |
| `medium` failed | 22 ms | 14 ms | 9 ms | 6 ms | — | 6 ms | 4 ms |
| `large` failed | 31 ms | 23 ms | 17 ms | 20 ms | — | 17 ms | 14 ms |
| `xlarge` failed | 20 ms | 30 ms | 16 ms | 19 ms | — | 12 ms | 49 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
