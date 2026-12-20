# File open benchmark

- Recorded: 2026-12-20T20:00:59.408Z, commit `77abddd25320`, diode nightly-77abddd
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 17 ms; binary floor (`diode --version` over PTY, median): 50 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **122 ms** | 89 ms | 139 ms | 210 ms | 10 ms | 313 MB | 11 |
| `medium` | 126.7 KB | 2000 | **123 ms** | 90 ms | 140 ms | 214 ms | 8 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **135 ms** | 102 ms | 153 ms | 224 ms | 9 ms | 335 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **200 ms** | 167 ms | 218 ms | 281 ms | 13 ms | 392 MB | 5 |
| `log500m` | 497 MB | 5295839 | **127 ms** | 94 ms | 145 ms | — (plaintext) | 6 ms | 369 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 10 ms | 5 ms |
| node ready (bootstrapComplete) | 57 ms | 56 ms | 60 ms | 75 ms | 55 ms |
| bundle executed (main:start) | 57 ms | 56 ms | 60 ms | 75 ms | 55 ms |
| config loaded | 71 ms | 71 ms | 75 ms | 90 ms | 72 ms |
| keybindings loaded | 71 ms | 72 ms | 75 ms | 91 ms | 72 ms |
| session state loaded | 71 ms | 72 ms | 75 ms | 91 ms | 72 ms |
| extensions scanned | 67 ms | 68 ms | 71 ms | 87 ms | 63 ms |
| themes ready | 74 ms | 75 ms | 79 ms | 95 ms | 74 ms |
| DI container created | 77 ms | 78 ms | 81 ms | 98 ms | 77 ms |
| workbench mounted | 108 ms | 109 ms | 112 ms | 132 ms | 103 ms |
| first frame | 108 ms | 109 ms | 112 ms | 132 ms | 103 ms |
| workbench activated | 115 ms | 114 ms | 118 ms | 138 ms | 107 ms |
| grammars preloaded | 120 ms | 123 ms | 126 ms | 146 ms | 113 ms |
| file read from disk | 122 ms | 125 ms | 134 ms | 199 ms | 121 ms |
| file decoded | 122 ms | 125 ms | 134 ms | 199 ms | 121 ms |
| document built | 122 ms | 125 ms | 134 ms | 199 ms | 121 ms |
| tokenizer attached to editor | 137 ms | 141 ms | 152 ms | 220 ms | — |
| tabs opened | 126 ms | 130 ms | 139 ms | 206 ms | 133 ms |
| built-in extensions registered | 239 ms | 240 ms | 251 ms | 306 ms | 183 ms |
| frame with file text | 136 ms | 140 ms | 150 ms | 217 ms | 144 ms |
| frame with highlighting | 209 ms | 214 ms | 224 ms | 280 ms | — |
| extension host up | 413 ms | 448 ms | 478 ms | 803 ms | 310 ms |
| startup complete | 228 ms | 230 ms | 240 ms | 296 ms | 172 ms |
| to text (black box) | 139 ms | 140 ms | 153 ms | 218 ms | 145 ms |
| to highlight (black box) | 210 ms | 214 ms | 224 ms | 281 ms | — |
| gap black − white (text) | 3 ms | 2 ms | 2 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 10 ms | 7 ms | 6 ms | 5 ms | — | 3 ms | 3 ms |
| `medium` failed | 20 ms | 12 ms | 9 ms | 9 ms | — | 5 ms | 4 ms |
| `large` failed | 32 ms | 19 ms | 21 ms | 15 ms | — | 20 ms | 13 ms |
| `xlarge` failed | 30 ms | 19 ms | 20 ms | 21 ms | — | 11 ms | 47 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
