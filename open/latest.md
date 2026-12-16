# File open benchmark

- Recorded: 2026-12-16T21:38:09.649Z, commit `16f6e8a987f7`, diode nightly-16f6e8a
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 18 ms; binary floor (`diode --version` over PTY, median): 54 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **127 ms** | 92 ms | 146 ms | 220 ms | 9 ms | 306 MB | 11 |
| `medium` | 126.7 KB | 2000 | **133 ms** | 98 ms | 152 ms | 228 ms | 10 ms | 312 MB | 11 |
| `large` | 1.3 MB | 20000 | **149 ms** | 113 ms | 167 ms | 247 ms | 11 ms | 327 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **209 ms** | 174 ms | 227 ms | 294 ms | 17 ms | 379 MB | 5 |
| `log500m` | 497 MB | 5295839 | **135 ms** | 100 ms | 153 ms | — (plaintext) | 2 ms | 368 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 59 ms | 62 ms | 67 ms | 82 ms | 55 ms |
| bundle executed (main:start) | 59 ms | 62 ms | 67 ms | 82 ms | 55 ms |
| config loaded | 76 ms | 79 ms | 90 ms | 101 ms | 75 ms |
| keybindings loaded | 76 ms | 79 ms | 90 ms | 103 ms | 77 ms |
| session state loaded | 76 ms | 79 ms | 90 ms | 103 ms | 77 ms |
| extensions scanned | 72 ms | 74 ms | 81 ms | 98 ms | 70 ms |
| themes ready | 80 ms | 83 ms | 93 ms | 106 ms | 80 ms |
| DI container created | 83 ms | 85 ms | 96 ms | 109 ms | 83 ms |
| workbench mounted | 115 ms | 117 ms | 127 ms | 139 ms | 111 ms |
| first frame | 115 ms | 117 ms | 127 ms | 139 ms | 111 ms |
| workbench activated | 121 ms | 123 ms | 134 ms | 145 ms | 116 ms |
| grammars preloaded | 128 ms | 131 ms | 138 ms | 148 ms | 120 ms |
| file read from disk | 130 ms | 134 ms | 146 ms | 203 ms | 128 ms |
| file decoded | 130 ms | 134 ms | 146 ms | 203 ms | 128 ms |
| document built | 130 ms | 135 ms | 146 ms | 204 ms | 128 ms |
| tokenizer attached to editor | 145 ms | 152 ms | 167 ms | 228 ms | — |
| tabs opened | 133 ms | 139 ms | 152 ms | 212 ms | 143 ms |
| built-in extensions registered | 250 ms | 256 ms | 276 ms | 320 ms | 195 ms |
| frame with file text | 144 ms | 150 ms | 165 ms | 225 ms | 152 ms |
| frame with highlighting | 219 ms | 228 ms | 246 ms | 294 ms | — |
| extension host up | 433 ms | 483 ms | 556 ms | 871 ms | 339 ms |
| startup complete | 240 ms | 247 ms | 264 ms | 310 ms | 184 ms |
| to text (black box) | 146 ms | 152 ms | 167 ms | 227 ms | 153 ms |
| to highlight (black box) | 220 ms | 228 ms | 247 ms | 294 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 13 ms | 8 ms | 7 ms | 6 ms | — | 4 ms | 3 ms |
| `medium` failed | 28 ms | 13 ms | 12 ms | 7 ms | — | 6 ms | 4 ms |
| `large` failed | 30 ms | 20 ms | 15 ms | 22 ms | — | 14 ms | 17 ms |
| `xlarge` failed | 28 ms | 21 ms | 14 ms | 13 ms | — | 15 ms | 47 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
