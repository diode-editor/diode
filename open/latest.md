# File open benchmark

- Recorded: 2026-12-13T05:31:46.332Z, commit `05bc67f78acd`, diode nightly-05bc67f
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 16 ms; binary floor (`diode --version` over PTY, median): 49 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **113 ms** | 80 ms | 129 ms | 204 ms | 3 ms | 302 MB | 11 |
| `medium` | 126.7 KB | 2000 | **122 ms** | 89 ms | 138 ms | 212 ms | 7 ms | 307 MB | 11 |
| `large` | 1.3 MB | 20000 | **134 ms** | 101 ms | 150 ms | 222 ms | 7 ms | 326 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **189 ms** | 157 ms | 206 ms | 266 ms | 7 ms | 378 MB | 5 |
| `log500m` | 497 MB | 5295839 | **134 ms** | 101 ms | 150 ms | — (plaintext) | 6 ms | 357 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 54 ms | 55 ms | 60 ms | 73 ms | 54 ms |
| bundle executed (main:start) | 54 ms | 55 ms | 60 ms | 74 ms | 54 ms |
| config loaded | 70 ms | 72 ms | 76 ms | 94 ms | 69 ms |
| keybindings loaded | 70 ms | 72 ms | 76 ms | 94 ms | 69 ms |
| session state loaded | 70 ms | 73 ms | 76 ms | 94 ms | 69 ms |
| extensions scanned | 64 ms | 67 ms | 70 ms | 91 ms | 64 ms |
| themes ready | 73 ms | 75 ms | 78 ms | 97 ms | 72 ms |
| DI container created | 75 ms | 78 ms | 81 ms | 99 ms | 74 ms |
| workbench mounted | 103 ms | 106 ms | 109 ms | 126 ms | 107 ms |
| first frame | 103 ms | 106 ms | 109 ms | 126 ms | 107 ms |
| workbench activated | 108 ms | 111 ms | 115 ms | 130 ms | 113 ms |
| grammars preloaded | 113 ms | 119 ms | 123 ms | 135 ms | 116 ms |
| file read from disk | 115 ms | 122 ms | 131 ms | 184 ms | 124 ms |
| file decoded | 115 ms | 122 ms | 131 ms | 184 ms | 124 ms |
| document built | 115 ms | 122 ms | 132 ms | 184 ms | 124 ms |
| tokenizer attached to editor | 129 ms | 138 ms | 149 ms | 206 ms | — |
| tabs opened | 118 ms | 127 ms | 137 ms | 193 ms | 137 ms |
| built-in extensions registered | 229 ms | 238 ms | 243 ms | 287 ms | 186 ms |
| frame with file text | 128 ms | 136 ms | 147 ms | 205 ms | 149 ms |
| frame with highlighting | 204 ms | 212 ms | 220 ms | 265 ms | — |
| extension host up | 406 ms | 451 ms | 476 ms | 813 ms | 315 ms |
| startup complete | 221 ms | 229 ms | 236 ms | 280 ms | 177 ms |
| to text (black box) | 129 ms | 138 ms | 150 ms | 206 ms | 150 ms |
| to highlight (black box) | 204 ms | 212 ms | 222 ms | 266 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 3 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 10 ms | 7 ms | 5 ms | 4 ms | — | 3 ms | 2 ms |
| `medium` failed | 25 ms | 14 ms | 8 ms | 7 ms | — | 4 ms | 4 ms |
| `large` failed | 32 ms | 20 ms | 19 ms | 12 ms | — | 12 ms | 15 ms |
| `xlarge` failed | 29 ms | 21 ms | 15 ms | 15 ms | — | 7 ms | 47 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
