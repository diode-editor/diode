# File open benchmark

- Recorded: 2026-12-29T02:20:40.800Z, commit `8a47b113e90c`, diode nightly-8a47b11
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 67 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **148 ms** | 103 ms | 169 ms | 260 ms | 6 ms | 317 MB | 11 |
| `medium` | 126.7 KB | 2000 | **151 ms** | 106 ms | 173 ms | 266 ms | 6 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **166 ms** | 121 ms | 188 ms | 283 ms | 2 ms | 335 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **240 ms** | 195 ms | 262 ms | 338 ms | 10 ms | 389 MB | 5 |
| `log500m` | 497 MB | 5295839 | **160 ms** | 115 ms | 181 ms | — (plaintext) | 5 ms | 361 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 70 ms | 70 ms | 76 ms | 83 ms | 66 ms |
| bundle executed (main:start) | 70 ms | 70 ms | 76 ms | 83 ms | 67 ms |
| config loaded | 93 ms | 92 ms | 101 ms | 102 ms | 87 ms |
| keybindings loaded | 93 ms | 92 ms | 101 ms | 102 ms | 87 ms |
| session state loaded | 93 ms | 92 ms | 101 ms | 102 ms | 87 ms |
| extensions scanned | 85 ms | 84 ms | 94 ms | 97 ms | 81 ms |
| themes ready | 96 ms | 96 ms | 105 ms | 107 ms | 91 ms |
| DI container created | 99 ms | 99 ms | 108 ms | 111 ms | 94 ms |
| workbench mounted | 136 ms | 137 ms | 145 ms | 152 ms | 131 ms |
| first frame | 136 ms | 137 ms | 145 ms | 152 ms | 131 ms |
| workbench activated | 141 ms | 142 ms | 151 ms | 160 ms | 137 ms |
| grammars preloaded | 145 ms | 147 ms | 155 ms | 165 ms | 138 ms |
| file read from disk | 149 ms | 151 ms | 165 ms | 239 ms | 148 ms |
| file decoded | 149 ms | 151 ms | 165 ms | 239 ms | 148 ms |
| document built | 149 ms | 151 ms | 165 ms | 239 ms | 148 ms |
| tokenizer attached to editor | 168 ms | 173 ms | 188 ms | 264 ms | — |
| tabs opened | 153 ms | 157 ms | 172 ms | 248 ms | 165 ms |
| built-in extensions registered | 291 ms | 298 ms | 313 ms | 367 ms | 223 ms |
| frame with file text | 167 ms | 171 ms | 186 ms | 260 ms | 179 ms |
| frame with highlighting | 260 ms | 265 ms | 283 ms | 338 ms | — |
| extension host up | 509 ms | 551 ms | 628 ms | 984 ms | 378 ms |
| startup complete | 279 ms | 285 ms | 301 ms | 354 ms | 211 ms |
| to text (black box) | 169 ms | 173 ms | 188 ms | 262 ms | 181 ms |
| to highlight (black box) | 260 ms | 266 ms | 283 ms | 338 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 0 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 34 ms | 13 ms | 9 ms | 9 ms | — | 7 ms | 3 ms |
| `medium` failed | 26 ms | 15 ms | 10 ms | 10 ms | — | 8 ms | 5 ms |
| `large` failed | 35 ms | 22 ms | 19 ms | 18 ms | — | 17 ms | 16 ms |
| `xlarge` failed | 31 ms | 25 ms | 21 ms | 18 ms | — | 11 ms | 52 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
