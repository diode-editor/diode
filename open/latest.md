# File open benchmark

- Recorded: 2026-12-28T05:00:35.160Z, commit `10e5888ef1f9`, diode nightly-10e5888
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 21 ms; binary floor (`diode --version` over PTY, median): 64 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **148 ms** | 105 ms | 168 ms | 261 ms | 9 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **149 ms** | 106 ms | 170 ms | 262 ms | 7 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **161 ms** | 118 ms | 182 ms | 276 ms | 7 ms | 333 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **243 ms** | 200 ms | 263 ms | 343 ms | 10 ms | 382 MB | 5 |
| `log500m` | 497 MB | 5295839 | **157 ms** | 114 ms | 178 ms | — (plaintext) | 3 ms | 358 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 70 ms | 69 ms | 73 ms | 86 ms | 66 ms |
| bundle executed (main:start) | 70 ms | 69 ms | 73 ms | 86 ms | 66 ms |
| config loaded | 88 ms | 90 ms | 93 ms | 101 ms | 87 ms |
| keybindings loaded | 90 ms | 90 ms | 95 ms | 103 ms | 88 ms |
| session state loaded | 90 ms | 90 ms | 96 ms | 103 ms | 88 ms |
| extensions scanned | 84 ms | 84 ms | 87 ms | 97 ms | 79 ms |
| themes ready | 95 ms | 95 ms | 99 ms | 108 ms | 91 ms |
| DI container created | 98 ms | 98 ms | 102 ms | 111 ms | 95 ms |
| workbench mounted | 135 ms | 134 ms | 137 ms | 159 ms | 131 ms |
| first frame | 135 ms | 134 ms | 137 ms | 159 ms | 131 ms |
| workbench activated | 140 ms | 140 ms | 143 ms | 165 ms | 136 ms |
| grammars preloaded | 144 ms | 144 ms | 147 ms | 170 ms | 138 ms |
| file read from disk | 147 ms | 147 ms | 160 ms | 241 ms | 146 ms |
| file decoded | 147 ms | 147 ms | 160 ms | 241 ms | 146 ms |
| document built | 147 ms | 147 ms | 160 ms | 242 ms | 147 ms |
| tokenizer attached to editor | 167 ms | 169 ms | 183 ms | 264 ms | — |
| tabs opened | 152 ms | 153 ms | 167 ms | 250 ms | 163 ms |
| built-in extensions registered | 291 ms | 295 ms | 307 ms | 375 ms | 225 ms |
| frame with file text | 166 ms | 167 ms | 182 ms | 262 ms | 178 ms |
| frame with highlighting | 261 ms | 262 ms | 276 ms | 343 ms | — |
| extension host up | 509 ms | 570 ms | 638 ms | 1005 ms | 383 ms |
| startup complete | 280 ms | 281 ms | 294 ms | 362 ms | 212 ms |
| to text (black box) | 168 ms | 170 ms | 182 ms | 263 ms | 178 ms |
| to highlight (black box) | 261 ms | 262 ms | 276 ms | 343 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 1 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 33 ms | 15 ms | 11 ms | 8 ms | — | 5 ms | 3 ms |
| `medium` failed | 31 ms | 14 ms | 9 ms | 8 ms | — | 8 ms | 5 ms |
| `large` failed | 34 ms | 24 ms | 21 ms | 19 ms | — | 15 ms | 16 ms |
| `xlarge` failed | 37 ms | 30 ms | 28 ms | 25 ms | — | 11 ms | 54 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
