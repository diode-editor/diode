# File open benchmark

- Recorded: 2026-12-13T06:36:33.262Z, commit `09933cd7f1fb`, diode nightly-09933cd
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1018-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 16 ms; binary floor (`diode --version` over PTY, median): 55 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **128 ms** | 89 ms | 144 ms | 230 ms | 9 ms | 304 MB | 11 |
| `medium` | 126.7 KB | 2000 | **131 ms** | 92 ms | 147 ms | 234 ms | 6 ms | 309 MB | 11 |
| `large` | 1.3 MB | 20000 | **137 ms** | 98 ms | 153 ms | 237 ms | 7 ms | 323 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **203 ms** | 164 ms | 219 ms | 292 ms | 2 ms | 372 MB | 5 |
| `log500m` | 497 MB | 5295839 | **140 ms** | 101 ms | 156 ms | — (plaintext) | 3 ms | 329 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 4 ms | 5 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 58 ms | 57 ms | 60 ms | 67 ms | 56 ms |
| bundle executed (main:start) | 58 ms | 57 ms | 60 ms | 67 ms | 56 ms |
| config loaded | 78 ms | 73 ms | 78 ms | 89 ms | 69 ms |
| keybindings loaded | 79 ms | 73 ms | 78 ms | 89 ms | 69 ms |
| session state loaded | 79 ms | 73 ms | 78 ms | 89 ms | 69 ms |
| extensions scanned | 71 ms | 68 ms | 71 ms | 83 ms | 64 ms |
| themes ready | 81 ms | 76 ms | 81 ms | 92 ms | 74 ms |
| DI container created | 84 ms | 79 ms | 83 ms | 95 ms | 77 ms |
| workbench mounted | 115 ms | 113 ms | 114 ms | 124 ms | 111 ms |
| first frame | 115 ms | 113 ms | 114 ms | 124 ms | 111 ms |
| workbench activated | 120 ms | 119 ms | 120 ms | 130 ms | 117 ms |
| grammars preloaded | 124 ms | 128 ms | 124 ms | 134 ms | 122 ms |
| file read from disk | 126 ms | 130 ms | 133 ms | 198 ms | 130 ms |
| file decoded | 126 ms | 130 ms | 133 ms | 198 ms | 130 ms |
| document built | 126 ms | 131 ms | 134 ms | 198 ms | 131 ms |
| tokenizer attached to editor | 142 ms | 147 ms | 153 ms | 219 ms | — |
| tabs opened | 130 ms | 135 ms | 139 ms | 205 ms | 144 ms |
| built-in extensions registered | 250 ms | 256 ms | 260 ms | 313 ms | 191 ms |
| frame with file text | 142 ms | 145 ms | 151 ms | 217 ms | 154 ms |
| frame with highlighting | 228 ms | 234 ms | 237 ms | 292 ms | — |
| extension host up | 437 ms | 473 ms | 534 ms | 888 ms | 331 ms |
| startup complete | 240 ms | 246 ms | 250 ms | 303 ms | 181 ms |
| to text (black box) | 144 ms | 147 ms | 153 ms | 219 ms | 156 ms |
| to highlight (black box) | 230 ms | 234 ms | 237 ms | 292 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 2 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 14 ms | 10 ms | 7 ms | 6 ms | — | 5 ms | 2 ms |
| `medium` failed | 27 ms | 11 ms | 7 ms | 8 ms | — | 5 ms | 4 ms |
| `large` failed | 34 ms | 22 ms | 15 ms | 16 ms | — | 10 ms | 13 ms |
| `xlarge` failed | 28 ms | 25 ms | 15 ms | 20 ms | — | 11 ms | 64 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
