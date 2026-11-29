# File open benchmark

- Recorded: 2026-11-29T03:38:20.420Z, commit `0cc2d0ae5ba7`, diode nightly-0cc2d0a
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 57 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **134 ms** | 96 ms | 153 ms | 235 ms | 18 ms | 300 MB | 11 |
| `medium` | 126.7 KB | 2000 | **118 ms** | 81 ms | 138 ms | 214 ms | 14 ms | 305 MB | 11 |
| `large` | 1.3 MB | 20000 | **124 ms** | 87 ms | 144 ms | 221 ms | 5 ms | 320 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **187 ms** | 150 ms | 207 ms | 270 ms | 10 ms | 376 MB | 5 |
| `log500m` | 497 MB | 5295839 | **121 ms** | 83 ms | 140 ms | — (plaintext) | 10 ms | 369 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 63 ms | 57 ms | 60 ms | 73 ms | 51 ms |
| bundle executed (main:start) | 63 ms | 57 ms | 60 ms | 73 ms | 51 ms |
| config loaded | 81 ms | 73 ms | 77 ms | 93 ms | 66 ms |
| keybindings loaded | 81 ms | 73 ms | 78 ms | 93 ms | 66 ms |
| session state loaded | 81 ms | 73 ms | 78 ms | 93 ms | 66 ms |
| extensions scanned | 74 ms | 68 ms | 72 ms | 87 ms | 61 ms |
| themes ready | 84 ms | 78 ms | 81 ms | 97 ms | 69 ms |
| DI container created | 87 ms | 80 ms | 83 ms | 100 ms | 71 ms |
| workbench mounted | 118 ms | 108 ms | 109 ms | 127 ms | 100 ms |
| first frame | 118 ms | 108 ms | 109 ms | 127 ms | 100 ms |
| workbench activated | 125 ms | 112 ms | 114 ms | 131 ms | 106 ms |
| grammars preloaded | 133 ms | 118 ms | 117 ms | 135 ms | 111 ms |
| file read from disk | 135 ms | 120 ms | 125 ms | 185 ms | 118 ms |
| file decoded | 135 ms | 120 ms | 125 ms | 185 ms | 118 ms |
| document built | 135 ms | 121 ms | 125 ms | 186 ms | 118 ms |
| tokenizer attached to editor | 153 ms | 139 ms | 142 ms | 208 ms | — |
| tabs opened | 139 ms | 125 ms | 130 ms | 193 ms | 130 ms |
| built-in extensions registered | 263 ms | 242 ms | 246 ms | 298 ms | 179 ms |
| frame with file text | 152 ms | 137 ms | 140 ms | 206 ms | 138 ms |
| frame with highlighting | 233 ms | 215 ms | 221 ms | 270 ms | — |
| extension host up | 441 ms | 435 ms | 460 ms | 817 ms | 320 ms |
| startup complete | 253 ms | 232 ms | 237 ms | 287 ms | 169 ms |
| to text (black box) | 153 ms | 138 ms | 144 ms | 207 ms | 140 ms |
| to highlight (black box) | 235 ms | 214 ms | 221 ms | 270 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 2 ms | 2 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 22 ms | 13 ms | 7 ms | 8 ms | — | 4 ms | 3 ms |
| `medium` failed | 20 ms | 13 ms | 8 ms | 7 ms | — | 4 ms | 4 ms |
| `large` failed | 34 ms | 19 ms | 18 ms | 19 ms | — | 15 ms | 13 ms |
| `xlarge` failed | 25 ms | 22 ms | 13 ms | 19 ms | — | 11 ms | 58 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
