# File open benchmark

- Recorded: 2026-12-01T21:50:22.609Z, commit `3a1b67e586ce`, diode nightly-3a1b67e
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 17 ms; binary floor (`diode --version` over PTY, median): 49 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **115 ms** | 83 ms | 132 ms | 198 ms | 7 ms | 301 MB | 11 |
| `medium` | 126.7 KB | 2000 | **113 ms** | 81 ms | 130 ms | 203 ms | 8 ms | 307 MB | 11 |
| `large` | 1.3 MB | 20000 | **124 ms** | 92 ms | 141 ms | 212 ms | 6 ms | 324 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **201 ms** | 169 ms | 218 ms | 282 ms | 12 ms | 371 MB | 5 |
| `log500m` | 497 MB | 5295839 | **134 ms** | 101 ms | 151 ms | — (plaintext) | 2 ms | 326 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 53 ms | 53 ms | 57 ms | 72 ms | 54 ms |
| bundle executed (main:start) | 53 ms | 53 ms | 57 ms | 72 ms | 54 ms |
| config loaded | 67 ms | 68 ms | 74 ms | 91 ms | 66 ms |
| keybindings loaded | 67 ms | 69 ms | 75 ms | 92 ms | 66 ms |
| session state loaded | 67 ms | 69 ms | 75 ms | 92 ms | 67 ms |
| extensions scanned | 64 ms | 65 ms | 69 ms | 85 ms | 63 ms |
| themes ready | 72 ms | 72 ms | 78 ms | 95 ms | 71 ms |
| DI container created | 74 ms | 74 ms | 80 ms | 98 ms | 73 ms |
| workbench mounted | 102 ms | 102 ms | 106 ms | 128 ms | 106 ms |
| first frame | 102 ms | 102 ms | 106 ms | 128 ms | 106 ms |
| workbench activated | 108 ms | 108 ms | 110 ms | 134 ms | 112 ms |
| grammars preloaded | 115 ms | 113 ms | 115 ms | 142 ms | 118 ms |
| file read from disk | 117 ms | 115 ms | 123 ms | 198 ms | 125 ms |
| file decoded | 117 ms | 115 ms | 123 ms | 198 ms | 125 ms |
| document built | 117 ms | 116 ms | 124 ms | 199 ms | 126 ms |
| tokenizer attached to editor | 130 ms | 132 ms | 142 ms | 219 ms | — |
| tabs opened | 119 ms | 120 ms | 129 ms | 206 ms | 138 ms |
| built-in extensions registered | 223 ms | 227 ms | 236 ms | 305 ms | 191 ms |
| frame with file text | 129 ms | 129 ms | 139 ms | 217 ms | 148 ms |
| frame with highlighting | 198 ms | 204 ms | 211 ms | 282 ms | — |
| extension host up | 401 ms | 438 ms | 461 ms | 817 ms | 321 ms |
| startup complete | 215 ms | 220 ms | 227 ms | 297 ms | 179 ms |
| to text (black box) | 132 ms | 130 ms | 141 ms | 218 ms | 151 ms |
| to highlight (black box) | 198 ms | 203 ms | 212 ms | 282 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 1 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 10 ms | 7 ms | 6 ms | 7 ms | — | 3 ms | 2 ms |
| `medium` failed | 14 ms | 8 ms | 5 ms | 6 ms | — | 4 ms | 4 ms |
| `large` failed | 23 ms | 20 ms | 19 ms | 19 ms | — | 12 ms | 23 ms |
| `xlarge` failed | 28 ms | 19 ms | 14 ms | 18 ms | — | 10 ms | 50 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
