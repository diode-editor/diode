# File open benchmark

- Recorded: 2026-11-30T22:27:23.370Z, commit `5f5d3e153e6f`, diode nightly-5f5d3e1
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 81 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **179 ms** | 123 ms | 204 ms | 322 ms | 9 ms | 303 MB | 11 |
| `medium` | 126.7 KB | 2000 | **180 ms** | 124 ms | 204 ms | 323 ms | 9 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **196 ms** | 140 ms | 220 ms | 342 ms | 8 ms | 317 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **289 ms** | 233 ms | 313 ms | 416 ms | 8 ms | 366 MB | 5 |
| `log500m` | 497 MB | 5295839 | **184 ms** | 128 ms | 209 ms | — (plaintext) | 9 ms | 336 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 8 ms | 8 ms | 10 ms | 5 ms |
| node ready (bootstrapComplete) | 85 ms | 85 ms | 89 ms | 100 ms | 77 ms |
| bundle executed (main:start) | 85 ms | 85 ms | 89 ms | 100 ms | 77 ms |
| config loaded | 108 ms | 109 ms | 112 ms | 122 ms | 100 ms |
| keybindings loaded | 110 ms | 109 ms | 112 ms | 123 ms | 101 ms |
| session state loaded | 110 ms | 110 ms | 112 ms | 123 ms | 101 ms |
| extensions scanned | 101 ms | 102 ms | 107 ms | 116 ms | 93 ms |
| themes ready | 114 ms | 114 ms | 116 ms | 129 ms | 107 ms |
| DI container created | 119 ms | 117 ms | 120 ms | 133 ms | 111 ms |
| workbench mounted | 166 ms | 162 ms | 168 ms | 176 ms | 153 ms |
| first frame | 166 ms | 162 ms | 168 ms | 176 ms | 153 ms |
| workbench activated | 173 ms | 169 ms | 175 ms | 183 ms | 160 ms |
| grammars preloaded | 179 ms | 175 ms | 179 ms | 188 ms | 163 ms |
| file read from disk | 181 ms | 178 ms | 192 ms | 286 ms | 174 ms |
| file decoded | 181 ms | 178 ms | 192 ms | 286 ms | 174 ms |
| document built | 182 ms | 179 ms | 192 ms | 287 ms | 174 ms |
| tokenizer attached to editor | 202 ms | 204 ms | 220 ms | 316 ms | — |
| tabs opened | 187 ms | 185 ms | 201 ms | 297 ms | 193 ms |
| built-in extensions registered | 357 ms | 357 ms | 376 ms | 449 ms | 263 ms |
| frame with file text | 202 ms | 203 ms | 218 ms | 313 ms | 208 ms |
| frame with highlighting | 322 ms | 321 ms | 342 ms | 416 ms | — |
| extension host up | 628 ms | 680 ms | 754 ms | 1166 ms | 456 ms |
| startup complete | 345 ms | 345 ms | 365 ms | 436 ms | 249 ms |
| to text (black box) | 204 ms | 204 ms | 220 ms | 313 ms | 209 ms |
| to highlight (black box) | 322 ms | 323 ms | 342 ms | 416 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 36 ms | 17 ms | 15 ms | 14 ms | — | 10 ms | 4 ms |
| `medium` failed | 32 ms | 21 ms | 12 ms | 10 ms | — | 9 ms | 6 ms |
| `large` failed | 36 ms | 27 ms | 19 ms | 23 ms | — | 16 ms | 18 ms |
| `xlarge` failed | 31 ms | 37 ms | 18 ms | 19 ms | — | 16 ms | 88 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
