# File open benchmark

- Recorded: 2026-12-05T15:16:48.442Z, commit `b64a67f1f22d`, diode nightly-b64a67f
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 17 ms; binary floor (`diode --version` over PTY, median): 51 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **116 ms** | 82 ms | 133 ms | 208 ms | 9 ms | 303 MB | 11 |
| `medium` | 126.7 KB | 2000 | **124 ms** | 90 ms | 141 ms | 219 ms | 12 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **127 ms** | 92 ms | 144 ms | 224 ms | 8 ms | 323 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **198 ms** | 163 ms | 215 ms | 285 ms | 9 ms | 379 MB | 5 |
| `log500m` | 497 MB | 5295839 | **131 ms** | 97 ms | 148 ms | — (plaintext) | 3 ms | 356 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 55 ms | 58 ms | 57 ms | 75 ms | 54 ms |
| bundle executed (main:start) | 55 ms | 58 ms | 57 ms | 75 ms | 54 ms |
| config loaded | 72 ms | 76 ms | 75 ms | 95 ms | 73 ms |
| keybindings loaded | 72 ms | 76 ms | 75 ms | 97 ms | 73 ms |
| session state loaded | 72 ms | 76 ms | 75 ms | 97 ms | 73 ms |
| extensions scanned | 67 ms | 70 ms | 69 ms | 92 ms | 68 ms |
| themes ready | 75 ms | 79 ms | 78 ms | 102 ms | 76 ms |
| DI container created | 77 ms | 81 ms | 80 ms | 105 ms | 79 ms |
| workbench mounted | 107 ms | 109 ms | 109 ms | 137 ms | 106 ms |
| first frame | 106 ms | 109 ms | 109 ms | 137 ms | 106 ms |
| workbench activated | 111 ms | 114 ms | 114 ms | 141 ms | 111 ms |
| grammars preloaded | 116 ms | 123 ms | 118 ms | 145 ms | 113 ms |
| file read from disk | 118 ms | 125 ms | 125 ms | 193 ms | 121 ms |
| file decoded | 118 ms | 125 ms | 125 ms | 193 ms | 121 ms |
| document built | 118 ms | 125 ms | 125 ms | 193 ms | 121 ms |
| tokenizer attached to editor | 132 ms | 142 ms | 145 ms | 216 ms | — |
| tabs opened | 121 ms | 130 ms | 131 ms | 201 ms | 136 ms |
| built-in extensions registered | 234 ms | 245 ms | 249 ms | 308 ms | 185 ms |
| frame with file text | 131 ms | 140 ms | 143 ms | 214 ms | 147 ms |
| frame with highlighting | 207 ms | 218 ms | 223 ms | 285 ms | — |
| extension host up | 409 ms | 463 ms | 493 ms | 829 ms | 311 ms |
| startup complete | 226 ms | 235 ms | 239 ms | 300 ms | 176 ms |
| to text (black box) | 133 ms | 141 ms | 144 ms | 215 ms | 148 ms |
| to highlight (black box) | 208 ms | 219 ms | 224 ms | 285 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 11 ms | 8 ms | 7 ms | 5 ms | — | 4 ms | 2 ms |
| `medium` failed | 23 ms | 14 ms | 9 ms | 9 ms | — | 5 ms | 4 ms |
| `large` failed | 26 ms | 19 ms | 20 ms | 20 ms | — | 12 ms | 13 ms |
| `xlarge` failed | 20 ms | 20 ms | 12 ms | 21 ms | — | 10 ms | 62 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
