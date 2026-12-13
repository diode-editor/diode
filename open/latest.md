# File open benchmark

- Recorded: 2026-12-13T09:52:25.571Z, commit `4ad8564cf425`, diode nightly-4ad8564
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 21 ms; binary floor (`diode --version` over PTY, median): 64 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **150 ms** | 106 ms | 171 ms | 262 ms | 7 ms | 304 MB | 11 |
| `medium` | 126.7 KB | 2000 | **145 ms** | 102 ms | 167 ms | 256 ms | 9 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **158 ms** | 115 ms | 180 ms | 268 ms | 7 ms | 320 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **233 ms** | 190 ms | 254 ms | 327 ms | 10 ms | 372 MB | 5 |
| `log500m` | 497 MB | 5295839 | **154 ms** | 111 ms | 175 ms | — (plaintext) | 4 ms | 346 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 5 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 68 ms | 68 ms | 70 ms | 83 ms | 62 ms |
| bundle executed (main:start) | 68 ms | 68 ms | 70 ms | 83 ms | 62 ms |
| config loaded | 84 ms | 86 ms | 86 ms | 98 ms | 82 ms |
| keybindings loaded | 84 ms | 87 ms | 89 ms | 98 ms | 83 ms |
| session state loaded | 85 ms | 87 ms | 89 ms | 98 ms | 84 ms |
| extensions scanned | 79 ms | 80 ms | 80 ms | 94 ms | 78 ms |
| themes ready | 90 ms | 92 ms | 92 ms | 104 ms | 87 ms |
| DI container created | 93 ms | 94 ms | 95 ms | 107 ms | 90 ms |
| workbench mounted | 137 ms | 131 ms | 132 ms | 147 ms | 125 ms |
| first frame | 137 ms | 131 ms | 132 ms | 147 ms | 125 ms |
| workbench activated | 144 ms | 137 ms | 140 ms | 153 ms | 130 ms |
| grammars preloaded | 149 ms | 141 ms | 144 ms | 156 ms | 133 ms |
| file read from disk | 151 ms | 144 ms | 156 ms | 228 ms | 141 ms |
| file decoded | 151 ms | 144 ms | 157 ms | 228 ms | 141 ms |
| document built | 151 ms | 144 ms | 157 ms | 229 ms | 141 ms |
| tokenizer attached to editor | 167 ms | 165 ms | 178 ms | 254 ms | — |
| tabs opened | 154 ms | 150 ms | 164 ms | 236 ms | 158 ms |
| built-in extensions registered | 287 ms | 282 ms | 296 ms | 354 ms | 214 ms |
| frame with file text | 167 ms | 163 ms | 176 ms | 252 ms | 171 ms |
| frame with highlighting | 259 ms | 256 ms | 268 ms | 327 ms | — |
| extension host up | 506 ms | 552 ms | 614 ms | 965 ms | 368 ms |
| startup complete | 277 ms | 274 ms | 285 ms | 344 ms | 203 ms |
| to text (black box) | 171 ms | 167 ms | 180 ms | 254 ms | 175 ms |
| to highlight (black box) | 262 ms | 256 ms | 268 ms | 327 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 29 ms | 15 ms | 10 ms | 9 ms | — | 5 ms | 3 ms |
| `medium` failed | 23 ms | 12 ms | 9 ms | 10 ms | — | 8 ms | 5 ms |
| `large` failed | 33 ms | 19 ms | 24 ms | 23 ms | — | 20 ms | 15 ms |
| `xlarge` failed | 31 ms | 30 ms | 21 ms | 24 ms | — | 12 ms | 73 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
