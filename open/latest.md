# File open benchmark

- Recorded: 2026-12-27T01:34:03.034Z, commit `282a8c0e9716`, diode nightly-282a8c0
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 21 ms; binary floor (`diode --version` over PTY, median): 56 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **137 ms** | 101 ms | 158 ms | 234 ms | 14 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **134 ms** | 98 ms | 155 ms | 229 ms | 8 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **134 ms** | 98 ms | 154 ms | 232 ms | 9 ms | 334 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **214 ms** | 178 ms | 234 ms | 300 ms | 14 ms | 388 MB | 5 |
| `log500m` | 497 MB | 5295839 | **144 ms** | 108 ms | 165 ms | — (plaintext) | 7 ms | 340 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 6 ms | 11 ms | 5 ms |
| node ready (bootstrapComplete) | 62 ms | 60 ms | 65 ms | 82 ms | 58 ms |
| bundle executed (main:start) | 62 ms | 60 ms | 65 ms | 82 ms | 58 ms |
| config loaded | 82 ms | 78 ms | 81 ms | 108 ms | 77 ms |
| keybindings loaded | 82 ms | 78 ms | 81 ms | 108 ms | 78 ms |
| session state loaded | 82 ms | 78 ms | 81 ms | 108 ms | 78 ms |
| extensions scanned | 75 ms | 75 ms | 75 ms | 101 ms | 69 ms |
| themes ready | 86 ms | 84 ms | 84 ms | 110 ms | 82 ms |
| DI container created | 88 ms | 87 ms | 87 ms | 113 ms | 84 ms |
| workbench mounted | 120 ms | 118 ms | 115 ms | 141 ms | 116 ms |
| first frame | 120 ms | 118 ms | 115 ms | 141 ms | 116 ms |
| workbench activated | 131 ms | 123 ms | 121 ms | 146 ms | 123 ms |
| grammars preloaded | 137 ms | 132 ms | 125 ms | 149 ms | 129 ms |
| file read from disk | 139 ms | 135 ms | 134 ms | 209 ms | 137 ms |
| file decoded | 139 ms | 135 ms | 134 ms | 210 ms | 137 ms |
| document built | 139 ms | 135 ms | 135 ms | 210 ms | 138 ms |
| tokenizer attached to editor | 157 ms | 155 ms | 155 ms | 234 ms | — |
| tabs opened | 144 ms | 140 ms | 141 ms | 217 ms | 151 ms |
| built-in extensions registered | 262 ms | 258 ms | 259 ms | 327 ms | 211 ms |
| frame with file text | 156 ms | 153 ms | 153 ms | 231 ms | 164 ms |
| frame with highlighting | 234 ms | 229 ms | 231 ms | 300 ms | — |
| extension host up | 473 ms | 485 ms | 504 ms | 882 ms | 364 ms |
| startup complete | 253 ms | 249 ms | 248 ms | 316 ms | 196 ms |
| to text (black box) | 158 ms | 155 ms | 154 ms | 234 ms | 165 ms |
| to highlight (black box) | 234 ms | 229 ms | 232 ms | 300 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 21 ms | 13 ms | 8 ms | 8 ms | — | 6 ms | 3 ms |
| `medium` failed | 22 ms | 13 ms | 9 ms | 8 ms | — | 6 ms | 4 ms |
| `large` failed | 30 ms | 23 ms | 21 ms | 19 ms | — | 15 ms | 15 ms |
| `xlarge` failed | 26 ms | 34 ms | 21 ms | 21 ms | — | 8 ms | 48 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
