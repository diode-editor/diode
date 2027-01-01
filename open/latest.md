# File open benchmark

- Recorded: 2027-01-01T19:46:34.670Z, commit `cc81e0dd0865`, diode nightly-cc81e0d
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 26 ms; binary floor (`diode --version` over PTY, median): 78 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **202 ms** | 150 ms | 227 ms | 352 ms | 14 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **201 ms** | 149 ms | 227 ms | 345 ms | 7 ms | 322 MB | 11 |
| `large` | 1.3 MB | 20000 | **214 ms** | 162 ms | 240 ms | 366 ms | 6 ms | 334 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **309 ms** | 258 ms | 335 ms | 433 ms | 12 ms | 379 MB | 5 |
| `log500m` | 497 MB | 5295839 | **204 ms** | 152 ms | 230 ms | — (plaintext) | 7 ms | 348 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 8 ms | 10 ms | 6 ms |
| node ready (bootstrapComplete) | 86 ms | 86 ms | 89 ms | 107 ms | 80 ms |
| bundle executed (main:start) | 86 ms | 86 ms | 89 ms | 107 ms | 80 ms |
| config loaded | 113 ms | 114 ms | 119 ms | 130 ms | 103 ms |
| keybindings loaded | 113 ms | 114 ms | 120 ms | 133 ms | 105 ms |
| session state loaded | 113 ms | 115 ms | 120 ms | 133 ms | 105 ms |
| extensions scanned | 104 ms | 106 ms | 110 ms | 126 ms | 95 ms |
| themes ready | 122 ms | 119 ms | 124 ms | 137 ms | 109 ms |
| DI container created | 126 ms | 123 ms | 129 ms | 141 ms | 113 ms |
| workbench mounted | 180 ms | 177 ms | 181 ms | 188 ms | 162 ms |
| first frame | 180 ms | 177 ms | 181 ms | 188 ms | 162 ms |
| workbench activated | 189 ms | 184 ms | 189 ms | 195 ms | 171 ms |
| grammars preloaded | 196 ms | 190 ms | 195 ms | 200 ms | 173 ms |
| file read from disk | 199 ms | 195 ms | 209 ms | 304 ms | 186 ms |
| file decoded | 199 ms | 195 ms | 209 ms | 304 ms | 186 ms |
| document built | 199 ms | 196 ms | 209 ms | 304 ms | 186 ms |
| tokenizer attached to editor | 226 ms | 225 ms | 242 ms | 336 ms | — |
| tabs opened | 205 ms | 203 ms | 219 ms | 315 ms | 210 ms |
| built-in extensions registered | 393 ms | 391 ms | 404 ms | 472 ms | 297 ms |
| frame with file text | 225 ms | 222 ms | 239 ms | 334 ms | 229 ms |
| frame with highlighting | 352 ms | 345 ms | 366 ms | 433 ms | — |
| extension host up | 682 ms | 738 ms | 819 ms | 1219 ms | 502 ms |
| startup complete | 379 ms | 375 ms | 388 ms | 455 ms | 277 ms |
| to text (black box) | 227 ms | 227 ms | 240 ms | 335 ms | 230 ms |
| to highlight (black box) | 352 ms | 345 ms | 366 ms | 433 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 1 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 35 ms | 21 ms | 17 ms | 13 ms | — | 10 ms | 6 ms |
| `medium` failed | 39 ms | 21 ms | 14 ms | 12 ms | — | 10 ms | 13 ms |
| `large` failed | 44 ms | 22 ms | 28 ms | 22 ms | — | 16 ms | 22 ms |
| `xlarge` failed | 28 ms | 28 ms | 32 ms | 29 ms | — | 16 ms | 90 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
