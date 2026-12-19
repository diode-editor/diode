# File open benchmark

- Recorded: 2026-12-19T20:40:27.837Z, commit `f26235009291`, diode nightly-f262350
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 23 ms; binary floor (`diode --version` over PTY, median): 65 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **151 ms** | 109 ms | 174 ms | 266 ms | 6 ms | 305 MB | 11 |
| `medium` | 126.7 KB | 2000 | **151 ms** | 109 ms | 174 ms | 267 ms | 7 ms | 311 MB | 11 |
| `large` | 1.3 MB | 20000 | **157 ms** | 115 ms | 180 ms | 277 ms | 13 ms | 321 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **230 ms** | 188 ms | 253 ms | 332 ms | 11 ms | 375 MB | 5 |
| `log500m` | 497 MB | 5295839 | **158 ms** | 115 ms | 181 ms | — (plaintext) | 8 ms | 347 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 71 ms | 70 ms | 69 ms | 83 ms | 65 ms |
| bundle executed (main:start) | 71 ms | 70 ms | 69 ms | 83 ms | 65 ms |
| config loaded | 92 ms | 93 ms | 91 ms | 104 ms | 85 ms |
| keybindings loaded | 92 ms | 93 ms | 91 ms | 104 ms | 85 ms |
| session state loaded | 92 ms | 93 ms | 91 ms | 104 ms | 86 ms |
| extensions scanned | 85 ms | 86 ms | 87 ms | 97 ms | 78 ms |
| themes ready | 96 ms | 96 ms | 95 ms | 108 ms | 89 ms |
| DI container created | 99 ms | 100 ms | 98 ms | 111 ms | 93 ms |
| workbench mounted | 139 ms | 140 ms | 133 ms | 147 ms | 131 ms |
| first frame | 139 ms | 140 ms | 133 ms | 147 ms | 131 ms |
| workbench activated | 147 ms | 145 ms | 139 ms | 153 ms | 137 ms |
| grammars preloaded | 151 ms | 150 ms | 144 ms | 157 ms | 139 ms |
| file read from disk | 153 ms | 153 ms | 157 ms | 226 ms | 148 ms |
| file decoded | 153 ms | 153 ms | 157 ms | 226 ms | 148 ms |
| document built | 154 ms | 154 ms | 157 ms | 226 ms | 148 ms |
| tokenizer attached to editor | 173 ms | 174 ms | 181 ms | 255 ms | — |
| tabs opened | 159 ms | 159 ms | 164 ms | 235 ms | 164 ms |
| built-in extensions registered | 298 ms | 301 ms | 307 ms | 361 ms | 226 ms |
| frame with file text | 172 ms | 172 ms | 178 ms | 253 ms | 177 ms |
| frame with highlighting | 266 ms | 267 ms | 277 ms | 332 ms | — |
| extension host up | 515 ms | 570 ms | 622 ms | 971 ms | 390 ms |
| startup complete | 285 ms | 289 ms | 296 ms | 349 ms | 214 ms |
| to text (black box) | 174 ms | 174 ms | 180 ms | 253 ms | 181 ms |
| to highlight (black box) | 266 ms | 267 ms | 277 ms | 332 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 2 ms | 1 ms | 3 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 30 ms | 16 ms | 12 ms | 9 ms | — | 6 ms | 3 ms |
| `medium` failed | 32 ms | 16 ms | 10 ms | 9 ms | — | 10 ms | 5 ms |
| `large` failed | 31 ms | 19 ms | 17 ms | 21 ms | — | 18 ms | 16 ms |
| `xlarge` failed | 32 ms | 24 ms | 20 ms | 22 ms | — | 12 ms | 71 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
