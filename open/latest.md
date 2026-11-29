# File open benchmark

- Recorded: 2026-11-29T02:15:14.892Z, commit `41e954cb850f`, diode nightly-41e954c
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 18 ms; binary floor (`diode --version` over PTY, median): 51 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **105 ms** | 72 ms | 123 ms | 192 ms | 3 ms | 301 MB | 11 |
| `medium` | 126.7 KB | 2000 | **106 ms** | 73 ms | 124 ms | 195 ms | 7 ms | 304 MB | 11 |
| `large` | 1.3 MB | 20000 | **120 ms** | 87 ms | 138 ms | 212 ms | 13 ms | 321 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **185 ms** | 152 ms | 203 ms | 263 ms | 21 ms | 371 MB | 5 |
| `log500m` | 497 MB | 5295839 | **114 ms** | 81 ms | 132 ms | — (plaintext) | 3 ms | 356 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 10 ms | 5 ms |
| node ready (bootstrapComplete) | 53 ms | 52 ms | 54 ms | 74 ms | 49 ms |
| bundle executed (main:start) | 53 ms | 52 ms | 54 ms | 74 ms | 49 ms |
| config loaded | 68 ms | 66 ms | 71 ms | 89 ms | 67 ms |
| keybindings loaded | 69 ms | 67 ms | 71 ms | 89 ms | 67 ms |
| session state loaded | 69 ms | 67 ms | 71 ms | 89 ms | 67 ms |
| extensions scanned | 65 ms | 61 ms | 66 ms | 83 ms | 65 ms |
| themes ready | 71 ms | 71 ms | 73 ms | 94 ms | 70 ms |
| DI container created | 74 ms | 73 ms | 75 ms | 96 ms | 72 ms |
| workbench mounted | 98 ms | 98 ms | 101 ms | 125 ms | 97 ms |
| first frame | 98 ms | 98 ms | 101 ms | 125 ms | 97 ms |
| workbench activated | 103 ms | 102 ms | 108 ms | 130 ms | 101 ms |
| grammars preloaded | 106 ms | 105 ms | 111 ms | 139 ms | 102 ms |
| file read from disk | 108 ms | 108 ms | 120 ms | 184 ms | 109 ms |
| file decoded | 108 ms | 108 ms | 120 ms | 184 ms | 109 ms |
| document built | 108 ms | 108 ms | 120 ms | 184 ms | 109 ms |
| tokenizer attached to editor | 122 ms | 124 ms | 137 ms | 203 ms | — |
| tabs opened | 111 ms | 112 ms | 126 ms | 191 ms | 122 ms |
| built-in extensions registered | 217 ms | 219 ms | 236 ms | 285 ms | 172 ms |
| frame with file text | 121 ms | 122 ms | 135 ms | 201 ms | 132 ms |
| frame with highlighting | 192 ms | 195 ms | 211 ms | 263 ms | — |
| extension host up | 369 ms | 410 ms | 454 ms | 781 ms | 302 ms |
| startup complete | 209 ms | 211 ms | 227 ms | 277 ms | 161 ms |
| to text (black box) | 123 ms | 124 ms | 138 ms | 203 ms | 132 ms |
| to highlight (black box) | 192 ms | 195 ms | 212 ms | 263 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 3 ms | 1 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 9 ms | 6 ms | 5 ms | 5 ms | — | 3 ms | 2 ms |
| `medium` failed | 18 ms | 9 ms | 6 ms | 8 ms | — | 4 ms | 3 ms |
| `large` failed | 24 ms | 18 ms | 17 ms | 17 ms | — | 14 ms | 10 ms |
| `xlarge` failed | 29 ms | 23 ms | 18 ms | 10 ms | — | 9 ms | 53 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
