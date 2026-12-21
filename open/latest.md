# File open benchmark

- Recorded: 2026-12-21T21:31:47.357Z, commit `1a04d8f8e8ec`, diode nightly-1a04d8f
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 29 ms; binary floor (`diode --version` over PTY, median): 84 ms; for reference `node --version`: 6 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **179 ms** | 123 ms | 208 ms | 317 ms | 7 ms | 310 MB | 11 |
| `medium` | 126.7 KB | 2000 | **183 ms** | 127 ms | 212 ms | 329 ms | 15 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **196 ms** | 140 ms | 225 ms | 346 ms | 5 ms | 331 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **277 ms** | 221 ms | 306 ms | 395 ms | 14 ms | 378 MB | 5 |
| `log500m` | 497 MB | 5295839 | **180 ms** | 125 ms | 209 ms | — (plaintext) | 4 ms | 359 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 8 ms | 8 ms | 9 ms | 9 ms | 6 ms |
| node ready (bootstrapComplete) | 85 ms | 87 ms | 92 ms | 105 ms | 76 ms |
| bundle executed (main:start) | 85 ms | 87 ms | 92 ms | 105 ms | 76 ms |
| config loaded | 114 ms | 112 ms | 120 ms | 127 ms | 98 ms |
| keybindings loaded | 115 ms | 115 ms | 121 ms | 129 ms | 101 ms |
| session state loaded | 115 ms | 115 ms | 121 ms | 129 ms | 101 ms |
| extensions scanned | 102 ms | 104 ms | 112 ms | 121 ms | 90 ms |
| themes ready | 119 ms | 120 ms | 125 ms | 134 ms | 105 ms |
| DI container created | 123 ms | 123 ms | 129 ms | 138 ms | 108 ms |
| workbench mounted | 168 ms | 168 ms | 172 ms | 178 ms | 153 ms |
| first frame | 168 ms | 168 ms | 172 ms | 178 ms | 153 ms |
| workbench activated | 175 ms | 175 ms | 179 ms | 185 ms | 160 ms |
| grammars preloaded | 180 ms | 182 ms | 184 ms | 191 ms | 162 ms |
| file read from disk | 182 ms | 186 ms | 196 ms | 272 ms | 174 ms |
| file decoded | 182 ms | 186 ms | 196 ms | 273 ms | 174 ms |
| document built | 182 ms | 186 ms | 197 ms | 273 ms | 174 ms |
| tokenizer attached to editor | 206 ms | 212 ms | 224 ms | 305 ms | — |
| tabs opened | 188 ms | 193 ms | 206 ms | 283 ms | 192 ms |
| built-in extensions registered | 357 ms | 369 ms | 384 ms | 431 ms | 270 ms |
| frame with file text | 205 ms | 210 ms | 222 ms | 303 ms | 209 ms |
| frame with highlighting | 317 ms | 329 ms | 345 ms | 395 ms | — |
| extension host up | 616 ms | 683 ms | 780 ms | 1102 ms | 469 ms |
| startup complete | 342 ms | 355 ms | 369 ms | 417 ms | 253 ms |
| to text (black box) | 208 ms | 212 ms | 225 ms | 306 ms | 209 ms |
| to highlight (black box) | 317 ms | 329 ms | 346 ms | 395 ms | — |
| gap black − white (text) | 3 ms | 2 ms | 2 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 37 ms | 16 ms | 14 ms | 13 ms | — | 10 ms | 4 ms |
| `medium` failed | 32 ms | 25 ms | 13 ms | 12 ms | — | 9 ms | 6 ms |
| `large` failed | 35 ms | 28 ms | 27 ms | 23 ms | — | 27 ms | 18 ms |
| `xlarge` failed | 35 ms | 27 ms | 35 ms | 17 ms | — | 13 ms | 80 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
