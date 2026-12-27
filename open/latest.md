# File open benchmark

- Recorded: 2026-12-27T17:50:01.488Z, commit `73394d4597b1`, diode nightly-73394d4
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 18 ms; binary floor (`diode --version` over PTY, median): 53 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **126 ms** | 90 ms | 143 ms | 222 ms | 11 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **125 ms** | 90 ms | 143 ms | 220 ms | 19 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **139 ms** | 104 ms | 157 ms | 232 ms | 26 ms | 334 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **218 ms** | 183 ms | 236 ms | 293 ms | 44 ms | 392 MB | 5 |
| `log500m` | 497 MB | 5295839 | **127 ms** | 92 ms | 145 ms | — (plaintext) | 16 ms | 372 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 6 ms | 8 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 58 ms | 58 ms | 64 ms | 73 ms | 55 ms |
| bundle executed (main:start) | 58 ms | 58 ms | 64 ms | 73 ms | 55 ms |
| config loaded | 76 ms | 74 ms | 81 ms | 94 ms | 70 ms |
| keybindings loaded | 76 ms | 74 ms | 82 ms | 94 ms | 71 ms |
| session state loaded | 76 ms | 74 ms | 82 ms | 94 ms | 71 ms |
| extensions scanned | 73 ms | 67 ms | 76 ms | 88 ms | 65 ms |
| themes ready | 79 ms | 77 ms | 85 ms | 97 ms | 74 ms |
| DI container created | 82 ms | 79 ms | 87 ms | 99 ms | 76 ms |
| workbench mounted | 113 ms | 108 ms | 114 ms | 144 ms | 102 ms |
| first frame | 113 ms | 108 ms | 114 ms | 144 ms | 102 ms |
| workbench activated | 117 ms | 114 ms | 120 ms | 151 ms | 108 ms |
| grammars preloaded | 125 ms | 122 ms | 128 ms | 159 ms | 110 ms |
| file read from disk | 127 ms | 124 ms | 138 ms | 214 ms | 117 ms |
| file decoded | 127 ms | 124 ms | 138 ms | 214 ms | 117 ms |
| document built | 127 ms | 125 ms | 138 ms | 214 ms | 117 ms |
| tokenizer attached to editor | 142 ms | 141 ms | 156 ms | 233 ms | — |
| tabs opened | 131 ms | 129 ms | 144 ms | 221 ms | 132 ms |
| built-in extensions registered | 250 ms | 246 ms | 258 ms | 317 ms | 182 ms |
| frame with file text | 142 ms | 139 ms | 155 ms | 231 ms | 144 ms |
| frame with highlighting | 222 ms | 219 ms | 231 ms | 293 ms | — |
| extension host up | 435 ms | 469 ms | 534 ms | 823 ms | 316 ms |
| startup complete | 240 ms | 236 ms | 248 ms | 308 ms | 172 ms |
| to text (black box) | 143 ms | 143 ms | 157 ms | 236 ms | 145 ms |
| to highlight (black box) | 222 ms | 220 ms | 232 ms | 293 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 3 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 13 ms | 8 ms | 7 ms | 6 ms | — | 5 ms | 3 ms |
| `medium` failed | 22 ms | 12 ms | 10 ms | 8 ms | — | 5 ms | 4 ms |
| `large` failed | 30 ms | 20 ms | 18 ms | 18 ms | — | 9 ms | 13 ms |
| `xlarge` failed | 25 ms | 30 ms | 17 ms | 24 ms | — | 8 ms | 53 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
