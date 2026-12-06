# File open benchmark

- Recorded: 2026-12-06T12:44:25.824Z, commit `f38b5ca66c14`, diode nightly-f38b5ca
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 23 ms; binary floor (`diode --version` over PTY, median): 73 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **182 ms** | 132 ms | 205 ms | 322 ms | 15 ms | 298 MB | 11 |
| `medium` | 126.7 KB | 2000 | **182 ms** | 132 ms | 205 ms | 328 ms | 10 ms | 307 MB | 11 |
| `large` | 1.3 MB | 20000 | **197 ms** | 147 ms | 220 ms | 342 ms | 7 ms | 318 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **294 ms** | 244 ms | 317 ms | 413 ms | 1 ms | 364 MB | 5 |
| `log500m` | 497 MB | 5295839 | **191 ms** | 141 ms | 214 ms | — (plaintext) | 4 ms | 323 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 8 ms | 6 ms |
| node ready (bootstrapComplete) | 78 ms | 80 ms | 83 ms | 88 ms | 73 ms |
| bundle executed (main:start) | 78 ms | 80 ms | 83 ms | 88 ms | 73 ms |
| config loaded | 100 ms | 103 ms | 103 ms | 110 ms | 94 ms |
| keybindings loaded | 100 ms | 103 ms | 105 ms | 112 ms | 96 ms |
| session state loaded | 101 ms | 103 ms | 105 ms | 112 ms | 96 ms |
| extensions scanned | 92 ms | 95 ms | 96 ms | 104 ms | 87 ms |
| themes ready | 107 ms | 108 ms | 109 ms | 116 ms | 102 ms |
| DI container created | 111 ms | 112 ms | 113 ms | 120 ms | 105 ms |
| workbench mounted | 163 ms | 162 ms | 165 ms | 168 ms | 154 ms |
| first frame | 163 ms | 162 ms | 165 ms | 168 ms | 154 ms |
| workbench activated | 170 ms | 170 ms | 173 ms | 176 ms | 160 ms |
| grammars preloaded | 176 ms | 175 ms | 178 ms | 181 ms | 163 ms |
| file read from disk | 180 ms | 179 ms | 191 ms | 289 ms | 178 ms |
| file decoded | 180 ms | 179 ms | 191 ms | 289 ms | 178 ms |
| document built | 180 ms | 179 ms | 191 ms | 289 ms | 178 ms |
| tokenizer attached to editor | 203 ms | 206 ms | 221 ms | 318 ms | — |
| tabs opened | 185 ms | 187 ms | 200 ms | 300 ms | 198 ms |
| built-in extensions registered | 357 ms | 361 ms | 378 ms | 447 ms | 270 ms |
| frame with file text | 202 ms | 204 ms | 218 ms | 317 ms | 214 ms |
| frame with highlighting | 322 ms | 327 ms | 342 ms | 413 ms | — |
| extension host up | 636 ms | 688 ms | 763 ms | 1188 ms | 461 ms |
| startup complete | 344 ms | 349 ms | 366 ms | 435 ms | 254 ms |
| to text (black box) | 205 ms | 205 ms | 220 ms | 317 ms | 214 ms |
| to highlight (black box) | 322 ms | 328 ms | 342 ms | 413 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 2 ms | 0 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 34 ms | 14 ms | 13 ms | 10 ms | — | 7 ms | 5 ms |
| `medium` failed | 42 ms | 15 ms | 12 ms | 11 ms | — | 9 ms | 5 ms |
| `large` failed | 31 ms | 26 ms | 17 ms | 28 ms | — | 18 ms | 19 ms |
| `xlarge` failed | 29 ms | 25 ms | 19 ms | 16 ms | — | 15 ms | 93 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
