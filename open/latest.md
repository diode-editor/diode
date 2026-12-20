# File open benchmark

- Recorded: 2026-12-20T02:57:13.359Z, commit `336ad2c2807b`, diode nightly-336ad2c
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 19 ms; binary floor (`diode --version` over PTY, median): 53 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **124 ms** | 90 ms | 143 ms | 218 ms | 8 ms | 313 MB | 11 |
| `medium` | 126.7 KB | 2000 | **126 ms** | 92 ms | 145 ms | 224 ms | 10 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **143 ms** | 109 ms | 162 ms | 242 ms | 13 ms | 335 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **204 ms** | 170 ms | 223 ms | 285 ms | 8 ms | 390 MB | 5 |
| `log500m` | 497 MB | 5295839 | **131 ms** | 97 ms | 150 ms | — (plaintext) | 0 ms | 338 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 12 ms | 5 ms |
| node ready (bootstrapComplete) | 59 ms | 60 ms | 67 ms | 74 ms | 54 ms |
| bundle executed (main:start) | 59 ms | 60 ms | 67 ms | 74 ms | 54 ms |
| config loaded | 76 ms | 75 ms | 83 ms | 102 ms | 69 ms |
| keybindings loaded | 76 ms | 75 ms | 84 ms | 103 ms | 69 ms |
| session state loaded | 76 ms | 75 ms | 84 ms | 104 ms | 69 ms |
| extensions scanned | 71 ms | 70 ms | 78 ms | 96 ms | 65 ms |
| themes ready | 81 ms | 79 ms | 88 ms | 107 ms | 72 ms |
| DI container created | 83 ms | 83 ms | 91 ms | 109 ms | 75 ms |
| workbench mounted | 114 ms | 115 ms | 123 ms | 138 ms | 108 ms |
| first frame | 114 ms | 115 ms | 123 ms | 138 ms | 108 ms |
| workbench activated | 120 ms | 120 ms | 129 ms | 143 ms | 113 ms |
| grammars preloaded | 125 ms | 127 ms | 136 ms | 146 ms | 117 ms |
| file read from disk | 126 ms | 130 ms | 144 ms | 200 ms | 125 ms |
| file decoded | 126 ms | 130 ms | 144 ms | 200 ms | 125 ms |
| document built | 127 ms | 130 ms | 145 ms | 200 ms | 126 ms |
| tokenizer attached to editor | 142 ms | 147 ms | 164 ms | 223 ms | — |
| tabs opened | 131 ms | 135 ms | 151 ms | 208 ms | 139 ms |
| built-in extensions registered | 246 ms | 254 ms | 269 ms | 310 ms | 189 ms |
| frame with file text | 142 ms | 145 ms | 162 ms | 222 ms | 149 ms |
| frame with highlighting | 217 ms | 223 ms | 241 ms | 284 ms | — |
| extension host up | 424 ms | 462 ms | 539 ms | 855 ms | 332 ms |
| startup complete | 235 ms | 243 ms | 259 ms | 300 ms | 178 ms |
| to text (black box) | 143 ms | 145 ms | 162 ms | 223 ms | 150 ms |
| to highlight (black box) | 218 ms | 224 ms | 242 ms | 285 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 2 ms | 1 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 12 ms | 9 ms | 6 ms | 7 ms | — | 4 ms | 2 ms |
| `medium` failed | 24 ms | 14 ms | 7 ms | 6 ms | — | 5 ms | 5 ms |
| `large` failed | 22 ms | 23 ms | 16 ms | 22 ms | — | 14 ms | 13 ms |
| `xlarge` failed | 27 ms | 21 ms | 11 ms | 15 ms | — | 10 ms | 50 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
