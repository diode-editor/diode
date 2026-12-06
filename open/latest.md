# File open benchmark

- Recorded: 2026-12-06T10:15:55.157Z, commit `2af4518c8385`, diode nightly-2af4518
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **174 ms** | 124 ms | 199 ms | 317 ms | 13 ms | 300 MB | 11 |
| `medium` | 126.7 KB | 2000 | **177 ms** | 127 ms | 202 ms | 322 ms | 5 ms | 307 MB | 11 |
| `large` | 1.3 MB | 20000 | **193 ms** | 143 ms | 218 ms | 338 ms | 16 ms | 319 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **287 ms** | 237 ms | 312 ms | 411 ms | 19 ms | 366 MB | 5 |
| `log500m` | 497 MB | 5295839 | **185 ms** | 135 ms | 210 ms | — (plaintext) | 3 ms | 344 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 8 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 78 ms | 79 ms | 80 ms | 85 ms | 74 ms |
| bundle executed (main:start) | 78 ms | 79 ms | 80 ms | 85 ms | 74 ms |
| config loaded | 100 ms | 102 ms | 103 ms | 105 ms | 97 ms |
| keybindings loaded | 103 ms | 104 ms | 105 ms | 108 ms | 97 ms |
| session state loaded | 103 ms | 104 ms | 105 ms | 108 ms | 97 ms |
| extensions scanned | 94 ms | 96 ms | 97 ms | 100 ms | 89 ms |
| themes ready | 108 ms | 108 ms | 110 ms | 112 ms | 101 ms |
| DI container created | 112 ms | 112 ms | 113 ms | 116 ms | 105 ms |
| workbench mounted | 161 ms | 158 ms | 164 ms | 164 ms | 152 ms |
| first frame | 160 ms | 158 ms | 164 ms | 164 ms | 152 ms |
| workbench activated | 168 ms | 166 ms | 172 ms | 171 ms | 160 ms |
| grammars preloaded | 174 ms | 172 ms | 178 ms | 176 ms | 163 ms |
| file read from disk | 177 ms | 176 ms | 191 ms | 283 ms | 173 ms |
| file decoded | 177 ms | 176 ms | 191 ms | 283 ms | 173 ms |
| document built | 177 ms | 176 ms | 192 ms | 283 ms | 173 ms |
| tokenizer attached to editor | 200 ms | 202 ms | 219 ms | 314 ms | — |
| tabs opened | 181 ms | 184 ms | 201 ms | 296 ms | 191 ms |
| built-in extensions registered | 350 ms | 359 ms | 369 ms | 439 ms | 257 ms |
| frame with file text | 199 ms | 200 ms | 216 ms | 312 ms | 209 ms |
| frame with highlighting | 317 ms | 322 ms | 337 ms | 411 ms | — |
| extension host up | 615 ms | 643 ms | 730 ms | 1148 ms | 456 ms |
| startup complete | 336 ms | 343 ms | 356 ms | 427 ms | 242 ms |
| to text (black box) | 199 ms | 202 ms | 218 ms | 312 ms | 210 ms |
| to highlight (black box) | 317 ms | 322 ms | 338 ms | 411 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 4 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 32 ms | 15 ms | 15 ms | 12 ms | — | 8 ms | 4 ms |
| `medium` failed | 33 ms | 20 ms | 15 ms | 11 ms | — | 9 ms | 6 ms |
| `large` failed | 44 ms | 23 ms | 19 ms | 29 ms | — | 15 ms | 17 ms |
| `xlarge` failed | 27 ms | 27 ms | 20 ms | 20 ms | — | 18 ms | 86 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
