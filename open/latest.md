# File open benchmark

- Recorded: 2026-11-30T21:24:39.514Z, commit `7135dadb2f93`, diode nightly-7135dad
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 19 ms; binary floor (`diode --version` over PTY, median): 55 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **123 ms** | 87 ms | 142 ms | 219 ms | 10 ms | 302 MB | 11 |
| `medium` | 126.7 KB | 2000 | **119 ms** | 84 ms | 139 ms | 214 ms | 11 ms | 304 MB | 11 |
| `large` | 1.3 MB | 20000 | **134 ms** | 99 ms | 154 ms | 231 ms | 8 ms | 324 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **196 ms** | 160 ms | 216 ms | 278 ms | 24 ms | 371 MB | 5 |
| `log500m` | 497 MB | 5295839 | **128 ms** | 92 ms | 147 ms | — (plaintext) | 6 ms | 371 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 7 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 57 ms | 55 ms | 61 ms | 74 ms | 54 ms |
| bundle executed (main:start) | 57 ms | 55 ms | 61 ms | 74 ms | 54 ms |
| config loaded | 75 ms | 70 ms | 78 ms | 90 ms | 74 ms |
| keybindings loaded | 76 ms | 72 ms | 78 ms | 92 ms | 74 ms |
| session state loaded | 76 ms | 72 ms | 78 ms | 92 ms | 74 ms |
| extensions scanned | 72 ms | 66 ms | 74 ms | 84 ms | 71 ms |
| themes ready | 79 ms | 75 ms | 82 ms | 96 ms | 77 ms |
| DI container created | 82 ms | 78 ms | 85 ms | 99 ms | 79 ms |
| workbench mounted | 112 ms | 106 ms | 115 ms | 131 ms | 106 ms |
| first frame | 112 ms | 106 ms | 115 ms | 131 ms | 106 ms |
| workbench activated | 118 ms | 112 ms | 121 ms | 137 ms | 111 ms |
| grammars preloaded | 125 ms | 118 ms | 128 ms | 147 ms | 112 ms |
| file read from disk | 127 ms | 121 ms | 137 ms | 195 ms | 119 ms |
| file decoded | 127 ms | 121 ms | 137 ms | 195 ms | 119 ms |
| document built | 127 ms | 121 ms | 138 ms | 195 ms | 119 ms |
| tokenizer attached to editor | 141 ms | 138 ms | 156 ms | 215 ms | — |
| tabs opened | 130 ms | 126 ms | 143 ms | 201 ms | 133 ms |
| built-in extensions registered | 246 ms | 238 ms | 256 ms | 301 ms | 182 ms |
| frame with file text | 141 ms | 136 ms | 154 ms | 213 ms | 144 ms |
| frame with highlighting | 219 ms | 213 ms | 230 ms | 278 ms | — |
| extension host up | 433 ms | 465 ms | 503 ms | 845 ms | 312 ms |
| startup complete | 237 ms | 230 ms | 247 ms | 293 ms | 173 ms |
| to text (black box) | 142 ms | 139 ms | 154 ms | 216 ms | 147 ms |
| to highlight (black box) | 219 ms | 214 ms | 231 ms | 278 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 1 ms | 3 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 11 ms | 9 ms | 7 ms | 6 ms | — | 4 ms | 3 ms |
| `medium` failed | 22 ms | 13 ms | 8 ms | 6 ms | — | 5 ms | 4 ms |
| `large` failed | 33 ms | 19 ms | 14 ms | 18 ms | — | 15 ms | 14 ms |
| `xlarge` failed | 28 ms | 22 ms | 17 ms | 14 ms | — | 11 ms | 45 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
