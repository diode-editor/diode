# File open benchmark

- Recorded: 2026-12-15T11:19:47.356Z, commit `f6edbdb75429`, diode nightly-f6edbdb
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1018-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 18 ms; binary floor (`diode --version` over PTY, median): 57 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **132 ms** | 92 ms | 149 ms | 239 ms | 6 ms | 307 MB | 11 |
| `medium` | 126.7 KB | 2000 | **126 ms** | 87 ms | 144 ms | 232 ms | 6 ms | 312 MB | 11 |
| `large` | 1.3 MB | 20000 | **144 ms** | 105 ms | 162 ms | 247 ms | 8 ms | 325 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **225 ms** | 186 ms | 243 ms | 315 ms | 18 ms | 377 MB | 5 |
| `log500m` | 497 MB | 5295839 | **138 ms** | 98 ms | 155 ms | — (plaintext) | 3 ms | 359 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 5 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 60 ms | 58 ms | 61 ms | 75 ms | 58 ms |
| bundle executed (main:start) | 60 ms | 58 ms | 61 ms | 75 ms | 58 ms |
| config loaded | 80 ms | 76 ms | 80 ms | 91 ms | 72 ms |
| keybindings loaded | 81 ms | 78 ms | 80 ms | 92 ms | 74 ms |
| session state loaded | 81 ms | 78 ms | 81 ms | 92 ms | 74 ms |
| extensions scanned | 73 ms | 72 ms | 73 ms | 87 ms | 69 ms |
| themes ready | 85 ms | 81 ms | 84 ms | 96 ms | 78 ms |
| DI container created | 87 ms | 83 ms | 86 ms | 99 ms | 80 ms |
| workbench mounted | 117 ms | 115 ms | 120 ms | 135 ms | 112 ms |
| first frame | 117 ms | 115 ms | 120 ms | 135 ms | 112 ms |
| workbench activated | 124 ms | 120 ms | 127 ms | 141 ms | 117 ms |
| grammars preloaded | 132 ms | 123 ms | 136 ms | 151 ms | 120 ms |
| file read from disk | 134 ms | 126 ms | 145 ms | 220 ms | 128 ms |
| file decoded | 134 ms | 126 ms | 145 ms | 220 ms | 128 ms |
| document built | 134 ms | 127 ms | 145 ms | 220 ms | 128 ms |
| tokenizer attached to editor | 150 ms | 144 ms | 164 ms | 242 ms | — |
| tabs opened | 139 ms | 131 ms | 151 ms | 228 ms | 142 ms |
| built-in extensions registered | 266 ms | 258 ms | 274 ms | 338 ms | 188 ms |
| frame with file text | 149 ms | 142 ms | 162 ms | 240 ms | 153 ms |
| frame with highlighting | 239 ms | 231 ms | 246 ms | 315 ms | — |
| extension host up | 450 ms | 482 ms | 545 ms | 895 ms | 337 ms |
| startup complete | 254 ms | 245 ms | 260 ms | 327 ms | 177 ms |
| to text (black box) | 149 ms | 144 ms | 162 ms | 243 ms | 155 ms |
| to highlight (black box) | 239 ms | 232 ms | 247 ms | 315 ms | — |
| gap black − white (text) | 3 ms | 1 ms | 1 ms | 3 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 23 ms | 16 ms | 8 ms | 8 ms | — | 4 ms | 3 ms |
| `medium` failed | 25 ms | 11 ms | 8 ms | 8 ms | — | 5 ms | 5 ms |
| `large` failed | 36 ms | 21 ms | 20 ms | 20 ms | — | 17 ms | 18 ms |
| `xlarge` failed | 40 ms | 23 ms | 19 ms | 17 ms | — | 16 ms | 69 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
