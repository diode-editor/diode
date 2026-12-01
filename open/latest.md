# File open benchmark

- Recorded: 2026-12-01T00:29:31.508Z, commit `2ac24345430f`, diode nightly-2ac2434
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 26 ms; binary floor (`diode --version` over PTY, median): 78 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **173 ms** | 121 ms | 199 ms | 317 ms | 7 ms | 299 MB | 11 |
| `medium` | 126.7 KB | 2000 | **179 ms** | 127 ms | 205 ms | 325 ms | 11 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **190 ms** | 138 ms | 216 ms | 329 ms | 18 ms | 318 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **289 ms** | 237 ms | 315 ms | 414 ms | 4 ms | 364 MB | 5 |
| `log500m` | 497 MB | 5295839 | **189 ms** | 137 ms | 215 ms | — (plaintext) | 6 ms | 325 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 8 ms | 7 ms | 10 ms | 6 ms |
| node ready (bootstrapComplete) | 83 ms | 83 ms | 88 ms | 102 ms | 77 ms |
| bundle executed (main:start) | 83 ms | 83 ms | 88 ms | 102 ms | 77 ms |
| config loaded | 106 ms | 106 ms | 108 ms | 124 ms | 99 ms |
| keybindings loaded | 107 ms | 107 ms | 111 ms | 124 ms | 99 ms |
| session state loaded | 107 ms | 108 ms | 111 ms | 124 ms | 99 ms |
| extensions scanned | 99 ms | 99 ms | 101 ms | 118 ms | 92 ms |
| themes ready | 111 ms | 113 ms | 118 ms | 131 ms | 105 ms |
| DI container created | 115 ms | 117 ms | 121 ms | 135 ms | 109 ms |
| workbench mounted | 161 ms | 164 ms | 165 ms | 179 ms | 160 ms |
| first frame | 161 ms | 164 ms | 165 ms | 179 ms | 160 ms |
| workbench activated | 168 ms | 171 ms | 171 ms | 186 ms | 168 ms |
| grammars preloaded | 173 ms | 176 ms | 177 ms | 192 ms | 170 ms |
| file read from disk | 176 ms | 180 ms | 188 ms | 285 ms | 181 ms |
| file decoded | 176 ms | 180 ms | 188 ms | 285 ms | 181 ms |
| document built | 176 ms | 181 ms | 189 ms | 285 ms | 181 ms |
| tokenizer attached to editor | 197 ms | 205 ms | 215 ms | 317 ms | — |
| tabs opened | 181 ms | 187 ms | 197 ms | 296 ms | 200 ms |
| built-in extensions registered | 353 ms | 360 ms | 364 ms | 449 ms | 272 ms |
| frame with file text | 196 ms | 203 ms | 213 ms | 315 ms | 215 ms |
| frame with highlighting | 317 ms | 324 ms | 327 ms | 414 ms | — |
| extension host up | 624 ms | 677 ms | 745 ms | 1169 ms | 469 ms |
| startup complete | 341 ms | 346 ms | 351 ms | 435 ms | 257 ms |
| to text (black box) | 199 ms | 205 ms | 216 ms | 315 ms | 215 ms |
| to highlight (black box) | 317 ms | 325 ms | 329 ms | 414 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 33 ms | 13 ms | 11 ms | 11 ms | — | 8 ms | 3 ms |
| `medium` failed | 33 ms | 19 ms | 13 ms | 14 ms | — | 6 ms | 11 ms |
| `large` failed | 36 ms | 27 ms | 28 ms | 26 ms | — | 14 ms | 20 ms |
| `xlarge` failed | 31 ms | 31 ms | 25 ms | 22 ms | — | 22 ms | 87 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
