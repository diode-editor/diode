# File open benchmark

- Recorded: 2026-12-22T21:01:41.899Z, commit `ca8b5ca094f8`, diode nightly-ca8b5ca
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 58 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **125 ms** | 86 ms | 144 ms | 218 ms | 7 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **126 ms** | 87 ms | 145 ms | 222 ms | 13 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **150 ms** | 111 ms | 169 ms | 251 ms | 4 ms | 333 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **223 ms** | 185 ms | 243 ms | 304 ms | 20 ms | 387 MB | 5 |
| `log500m` | 497 MB | 5295839 | **140 ms** | 101 ms | 159 ms | — (plaintext) | 6 ms | 339 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 10 ms | 5 ms |
| node ready (bootstrapComplete) | 60 ms | 58 ms | 66 ms | 80 ms | 56 ms |
| bundle executed (main:start) | 60 ms | 58 ms | 66 ms | 80 ms | 56 ms |
| config loaded | 75 ms | 74 ms | 84 ms | 103 ms | 73 ms |
| keybindings loaded | 75 ms | 75 ms | 84 ms | 103 ms | 73 ms |
| session state loaded | 75 ms | 75 ms | 84 ms | 103 ms | 73 ms |
| extensions scanned | 69 ms | 71 ms | 78 ms | 97 ms | 67 ms |
| themes ready | 79 ms | 80 ms | 88 ms | 106 ms | 77 ms |
| DI container created | 82 ms | 83 ms | 91 ms | 108 ms | 80 ms |
| workbench mounted | 116 ms | 114 ms | 126 ms | 138 ms | 114 ms |
| first frame | 116 ms | 114 ms | 126 ms | 138 ms | 114 ms |
| workbench activated | 121 ms | 119 ms | 133 ms | 143 ms | 121 ms |
| grammars preloaded | 125 ms | 125 ms | 138 ms | 153 ms | 128 ms |
| file read from disk | 127 ms | 128 ms | 146 ms | 221 ms | 135 ms |
| file decoded | 127 ms | 128 ms | 146 ms | 221 ms | 135 ms |
| document built | 127 ms | 128 ms | 146 ms | 222 ms | 135 ms |
| tokenizer attached to editor | 142 ms | 145 ms | 170 ms | 244 ms | — |
| tabs opened | 130 ms | 133 ms | 153 ms | 229 ms | 148 ms |
| built-in extensions registered | 251 ms | 252 ms | 280 ms | 330 ms | 205 ms |
| frame with file text | 141 ms | 143 ms | 167 ms | 243 ms | 159 ms |
| frame with highlighting | 217 ms | 222 ms | 251 ms | 304 ms | — |
| extension host up | 438 ms | 471 ms | 552 ms | 850 ms | 349 ms |
| startup complete | 238 ms | 242 ms | 269 ms | 320 ms | 191 ms |
| to text (black box) | 144 ms | 145 ms | 169 ms | 243 ms | 159 ms |
| to highlight (black box) | 218 ms | 222 ms | 251 ms | 304 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 2 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 12 ms | 9 ms | 7 ms | 6 ms | — | 4 ms | 3 ms |
| `medium` failed | 22 ms | 13 ms | 10 ms | 8 ms | — | 5 ms | 4 ms |
| `large` failed | 34 ms | 19 ms | 19 ms | 17 ms | — | 17 ms | 13 ms |
| `xlarge` failed | 23 ms | 22 ms | 19 ms | 23 ms | — | 12 ms | 57 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
