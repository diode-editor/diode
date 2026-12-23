# File open benchmark

- Recorded: 2026-12-23T16:28:17.492Z, commit `58c01cbc1abd`, diode nightly-58c01cb
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **178 ms** | 127 ms | 202 ms | 320 ms | 14 ms | 312 MB | 11 |
| `medium` | 126.7 KB | 2000 | **185 ms** | 134 ms | 208 ms | 334 ms | 6 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **196 ms** | 145 ms | 220 ms | 340 ms | 3 ms | 329 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **306 ms** | 255 ms | 330 ms | 425 ms | 21 ms | 378 MB | 5 |
| `log500m` | 497 MB | 5295839 | **200 ms** | 149 ms | 224 ms | — (plaintext) | 1 ms | 345 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 8 ms | 6 ms |
| node ready (bootstrapComplete) | 79 ms | 81 ms | 83 ms | 96 ms | 77 ms |
| bundle executed (main:start) | 79 ms | 81 ms | 83 ms | 96 ms | 77 ms |
| config loaded | 104 ms | 106 ms | 108 ms | 121 ms | 102 ms |
| keybindings loaded | 104 ms | 106 ms | 109 ms | 121 ms | 102 ms |
| session state loaded | 104 ms | 107 ms | 109 ms | 121 ms | 102 ms |
| extensions scanned | 98 ms | 98 ms | 99 ms | 112 ms | 92 ms |
| themes ready | 110 ms | 112 ms | 113 ms | 126 ms | 107 ms |
| DI container created | 114 ms | 116 ms | 117 ms | 131 ms | 111 ms |
| workbench mounted | 160 ms | 165 ms | 162 ms | 188 ms | 157 ms |
| first frame | 160 ms | 165 ms | 162 ms | 188 ms | 157 ms |
| workbench activated | 168 ms | 172 ms | 170 ms | 196 ms | 164 ms |
| grammars preloaded | 174 ms | 177 ms | 175 ms | 203 ms | 166 ms |
| file read from disk | 178 ms | 182 ms | 189 ms | 295 ms | 182 ms |
| file decoded | 178 ms | 182 ms | 189 ms | 296 ms | 182 ms |
| document built | 178 ms | 182 ms | 189 ms | 296 ms | 182 ms |
| tokenizer attached to editor | 201 ms | 209 ms | 220 ms | 331 ms | — |
| tabs opened | 182 ms | 189 ms | 198 ms | 307 ms | 203 ms |
| built-in extensions registered | 361 ms | 372 ms | 379 ms | 461 ms | 286 ms |
| frame with file text | 200 ms | 207 ms | 218 ms | 329 ms | 222 ms |
| frame with highlighting | 319 ms | 333 ms | 340 ms | 425 ms | — |
| extension host up | 636 ms | 712 ms | 766 ms | 1200 ms | 478 ms |
| startup complete | 347 ms | 357 ms | 364 ms | 446 ms | 268 ms |
| to text (black box) | 202 ms | 208 ms | 220 ms | 330 ms | 224 ms |
| to highlight (black box) | 320 ms | 334 ms | 340 ms | 425 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 44 ms | 17 ms | 13 ms | 12 ms | — | 9 ms | 4 ms |
| `medium` failed | 32 ms | 17 ms | 15 ms | 10 ms | — | 7 ms | 5 ms |
| `large` failed | 40 ms | 29 ms | 18 ms | 20 ms | — | 19 ms | 24 ms |
| `xlarge` failed | 26 ms | 29 ms | 22 ms | 19 ms | — | 11 ms | 85 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
