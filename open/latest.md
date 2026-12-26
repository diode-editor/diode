# File open benchmark

- Recorded: 2026-12-26T17:17:01.209Z, commit `688cae15ac81`, diode nightly-688cae1
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 19 ms; binary floor (`diode --version` over PTY, median): 54 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **116 ms** | 81 ms | 135 ms | 207 ms | 8 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **122 ms** | 87 ms | 141 ms | 217 ms | 11 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **133 ms** | 98 ms | 152 ms | 228 ms | 4 ms | 334 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **216 ms** | 181 ms | 235 ms | 301 ms | 9 ms | 392 MB | 5 |
| `log500m` | 497 MB | 5295839 | **130 ms** | 95 ms | 149 ms | — (plaintext) | 3 ms | 373 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 5 ms | 6 ms | 13 ms | 5 ms |
| node ready (bootstrapComplete) | 55 ms | 57 ms | 62 ms | 82 ms | 56 ms |
| bundle executed (main:start) | 55 ms | 57 ms | 62 ms | 82 ms | 56 ms |
| config loaded | 70 ms | 72 ms | 79 ms | 100 ms | 71 ms |
| keybindings loaded | 70 ms | 74 ms | 81 ms | 100 ms | 72 ms |
| session state loaded | 70 ms | 74 ms | 81 ms | 100 ms | 72 ms |
| extensions scanned | 65 ms | 68 ms | 73 ms | 96 ms | 67 ms |
| themes ready | 73 ms | 77 ms | 84 ms | 105 ms | 75 ms |
| DI container created | 76 ms | 79 ms | 86 ms | 108 ms | 78 ms |
| workbench mounted | 107 ms | 108 ms | 114 ms | 141 ms | 109 ms |
| first frame | 107 ms | 108 ms | 114 ms | 141 ms | 109 ms |
| workbench activated | 113 ms | 114 ms | 119 ms | 147 ms | 114 ms |
| grammars preloaded | 118 ms | 118 ms | 123 ms | 158 ms | 116 ms |
| file read from disk | 119 ms | 120 ms | 132 ms | 212 ms | 123 ms |
| file decoded | 119 ms | 120 ms | 132 ms | 212 ms | 123 ms |
| document built | 120 ms | 121 ms | 132 ms | 212 ms | 124 ms |
| tokenizer attached to editor | 134 ms | 138 ms | 151 ms | 234 ms | — |
| tabs opened | 123 ms | 125 ms | 138 ms | 220 ms | 138 ms |
| built-in extensions registered | 235 ms | 244 ms | 255 ms | 328 ms | 192 ms |
| frame with file text | 133 ms | 136 ms | 149 ms | 233 ms | 149 ms |
| frame with highlighting | 207 ms | 217 ms | 227 ms | 301 ms | — |
| extension host up | 413 ms | 465 ms | 511 ms | 847 ms | 323 ms |
| startup complete | 225 ms | 234 ms | 245 ms | 317 ms | 179 ms |
| to text (black box) | 135 ms | 141 ms | 152 ms | 235 ms | 149 ms |
| to highlight (black box) | 207 ms | 217 ms | 228 ms | 301 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 3 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 10 ms | 8 ms | 6 ms | 5 ms | — | 4 ms | 2 ms |
| `medium` failed | 20 ms | 14 ms | 9 ms | 7 ms | — | 4 ms | 4 ms |
| `large` failed | 32 ms | 17 ms | 18 ms | 17 ms | — | 15 ms | 14 ms |
| `xlarge` failed | 23 ms | 15 ms | 25 ms | 14 ms | — | 12 ms | 47 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
