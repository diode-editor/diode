# File open benchmark

- Recorded: 2026-12-23T07:23:15.183Z, commit `859469899306`, diode nightly-8594698
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 56 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **130 ms** | 94 ms | 150 ms | 224 ms | 10 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **121 ms** | 85 ms | 141 ms | 214 ms | 4 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **134 ms** | 98 ms | 154 ms | 225 ms | 21 ms | 334 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **216 ms** | 181 ms | 237 ms | 301 ms | 15 ms | 391 MB | 5 |
| `log500m` | 497 MB | 5295839 | **138 ms** | 102 ms | 158 ms | — (plaintext) | 6 ms | 370 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 6 ms | 6 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 59 ms | 59 ms | 62 ms | 85 ms | 58 ms |
| bundle executed (main:start) | 59 ms | 59 ms | 62 ms | 85 ms | 58 ms |
| config loaded | 75 ms | 75 ms | 78 ms | 109 ms | 75 ms |
| keybindings loaded | 75 ms | 76 ms | 79 ms | 109 ms | 75 ms |
| session state loaded | 75 ms | 76 ms | 79 ms | 109 ms | 76 ms |
| extensions scanned | 71 ms | 70 ms | 75 ms | 106 ms | 71 ms |
| themes ready | 80 ms | 80 ms | 83 ms | 112 ms | 80 ms |
| DI container created | 82 ms | 82 ms | 85 ms | 115 ms | 83 ms |
| workbench mounted | 115 ms | 111 ms | 115 ms | 146 ms | 113 ms |
| first frame | 115 ms | 111 ms | 115 ms | 146 ms | 113 ms |
| workbench activated | 122 ms | 116 ms | 121 ms | 152 ms | 118 ms |
| grammars preloaded | 131 ms | 120 ms | 129 ms | 159 ms | 120 ms |
| file read from disk | 133 ms | 122 ms | 136 ms | 214 ms | 126 ms |
| file decoded | 133 ms | 122 ms | 136 ms | 215 ms | 127 ms |
| document built | 133 ms | 123 ms | 136 ms | 215 ms | 127 ms |
| tokenizer attached to editor | 148 ms | 141 ms | 155 ms | 238 ms | — |
| tabs opened | 136 ms | 128 ms | 142 ms | 223 ms | 142 ms |
| built-in extensions registered | 252 ms | 242 ms | 254 ms | 328 ms | 199 ms |
| frame with file text | 147 ms | 139 ms | 153 ms | 237 ms | 154 ms |
| frame with highlighting | 224 ms | 214 ms | 224 ms | 301 ms | — |
| extension host up | 442 ms | 456 ms | 495 ms | 889 ms | 348 ms |
| startup complete | 242 ms | 232 ms | 243 ms | 317 ms | 187 ms |
| to text (black box) | 150 ms | 141 ms | 154 ms | 237 ms | 158 ms |
| to highlight (black box) | 224 ms | 214 ms | 225 ms | 301 ms | — |
| gap black − white (text) | 3 ms | 3 ms | 2 ms | 0 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 12 ms | 9 ms | 5 ms | 6 ms | — | 4 ms | 3 ms |
| `medium` failed | 20 ms | 11 ms | 9 ms | 7 ms | — | 8 ms | 4 ms |
| `large` failed | 33 ms | 28 ms | 21 ms | 25 ms | — | 13 ms | 15 ms |
| `xlarge` failed | 27 ms | 19 ms | 23 ms | 21 ms | — | 12 ms | 54 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
