# File open benchmark

- Recorded: 2026-12-20T15:30:41.733Z, commit `378a705978ec`, diode nightly-378a705
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 74 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **182 ms** | 133 ms | 207 ms | 324 ms | 12 ms | 312 MB | 11 |
| `medium` | 126.7 KB | 2000 | **187 ms** | 139 ms | 213 ms | 329 ms | 16 ms | 316 MB | 11 |
| `large` | 1.3 MB | 20000 | **198 ms** | 150 ms | 224 ms | 346 ms | 8 ms | 328 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **306 ms** | 258 ms | 331 ms | 429 ms | 17 ms | 375 MB | 5 |
| `log500m` | 497 MB | 5295839 | **191 ms** | 142 ms | 216 ms | — (plaintext) | 0 ms | 346 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 8 ms | 10 ms | 5 ms |
| node ready (bootstrapComplete) | 81 ms | 82 ms | 87 ms | 102 ms | 75 ms |
| bundle executed (main:start) | 81 ms | 82 ms | 87 ms | 102 ms | 75 ms |
| config loaded | 103 ms | 105 ms | 112 ms | 127 ms | 100 ms |
| keybindings loaded | 105 ms | 105 ms | 112 ms | 127 ms | 100 ms |
| session state loaded | 105 ms | 105 ms | 112 ms | 127 ms | 100 ms |
| extensions scanned | 99 ms | 100 ms | 102 ms | 117 ms | 91 ms |
| themes ready | 109 ms | 110 ms | 116 ms | 132 ms | 104 ms |
| DI container created | 113 ms | 115 ms | 120 ms | 135 ms | 108 ms |
| workbench mounted | 165 ms | 168 ms | 169 ms | 180 ms | 153 ms |
| first frame | 165 ms | 168 ms | 169 ms | 180 ms | 153 ms |
| workbench activated | 173 ms | 176 ms | 176 ms | 186 ms | 161 ms |
| grammars preloaded | 178 ms | 182 ms | 181 ms | 192 ms | 163 ms |
| file read from disk | 181 ms | 187 ms | 194 ms | 301 ms | 177 ms |
| file decoded | 181 ms | 187 ms | 194 ms | 301 ms | 177 ms |
| document built | 181 ms | 187 ms | 195 ms | 301 ms | 177 ms |
| tokenizer attached to editor | 206 ms | 213 ms | 224 ms | 332 ms | — |
| tabs opened | 187 ms | 194 ms | 204 ms | 312 ms | 198 ms |
| built-in extensions registered | 367 ms | 368 ms | 384 ms | 466 ms | 277 ms |
| frame with file text | 205 ms | 211 ms | 222 ms | 330 ms | 215 ms |
| frame with highlighting | 322 ms | 329 ms | 346 ms | 429 ms | — |
| extension host up | 639 ms | 697 ms | 768 ms | 1189 ms | 471 ms |
| startup complete | 351 ms | 353 ms | 369 ms | 451 ms | 259 ms |
| to text (black box) | 207 ms | 213 ms | 224 ms | 331 ms | 216 ms |
| to highlight (black box) | 324 ms | 329 ms | 346 ms | 429 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 37 ms | 14 ms | 12 ms | 9 ms | — | 7 ms | 4 ms |
| `medium` failed | 37 ms | 19 ms | 13 ms | 13 ms | — | 8 ms | 9 ms |
| `large` failed | 34 ms | 23 ms | 26 ms | 30 ms | — | 17 ms | 26 ms |
| `xlarge` failed | 28 ms | 28 ms | 29 ms | 18 ms | — | 14 ms | 89 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
