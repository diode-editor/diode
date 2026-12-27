# File open benchmark

- Recorded: 2026-12-27T02:46:14.001Z, commit `138d8a267385`, diode nightly-138d8a2
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 23 ms; binary floor (`diode --version` over PTY, median): 76 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **192 ms** | 139 ms | 215 ms | 331 ms | 17 ms | 312 MB | 11 |
| `medium` | 126.7 KB | 2000 | **186 ms** | 134 ms | 210 ms | 331 ms | 8 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **205 ms** | 152 ms | 228 ms | 344 ms | 10 ms | 331 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **307 ms** | 254 ms | 331 ms | 432 ms | 10 ms | 377 MB | 5 |
| `log500m` | 497 MB | 5295839 | **200 ms** | 148 ms | 224 ms | — (plaintext) | 7 ms | 348 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 7 ms | 9 ms | 6 ms |
| node ready (bootstrapComplete) | 81 ms | 80 ms | 84 ms | 106 ms | 77 ms |
| bundle executed (main:start) | 82 ms | 81 ms | 84 ms | 106 ms | 77 ms |
| config loaded | 107 ms | 104 ms | 113 ms | 133 ms | 96 ms |
| keybindings loaded | 107 ms | 105 ms | 113 ms | 134 ms | 97 ms |
| session state loaded | 108 ms | 105 ms | 113 ms | 134 ms | 97 ms |
| extensions scanned | 101 ms | 96 ms | 108 ms | 126 ms | 89 ms |
| themes ready | 113 ms | 111 ms | 117 ms | 138 ms | 102 ms |
| DI container created | 118 ms | 115 ms | 122 ms | 142 ms | 107 ms |
| workbench mounted | 171 ms | 166 ms | 171 ms | 187 ms | 156 ms |
| first frame | 171 ms | 166 ms | 171 ms | 187 ms | 156 ms |
| workbench activated | 180 ms | 174 ms | 179 ms | 194 ms | 164 ms |
| grammars preloaded | 187 ms | 179 ms | 184 ms | 199 ms | 166 ms |
| file read from disk | 190 ms | 184 ms | 198 ms | 297 ms | 182 ms |
| file decoded | 190 ms | 184 ms | 198 ms | 297 ms | 182 ms |
| document built | 190 ms | 185 ms | 198 ms | 297 ms | 182 ms |
| tokenizer attached to editor | 214 ms | 211 ms | 227 ms | 332 ms | — |
| tabs opened | 196 ms | 192 ms | 207 ms | 309 ms | 204 ms |
| built-in extensions registered | 372 ms | 371 ms | 384 ms | 469 ms | 288 ms |
| frame with file text | 213 ms | 209 ms | 225 ms | 330 ms | 224 ms |
| frame with highlighting | 330 ms | 331 ms | 344 ms | 432 ms | — |
| extension host up | 660 ms | 710 ms | 796 ms | 1216 ms | 472 ms |
| startup complete | 357 ms | 357 ms | 368 ms | 454 ms | 269 ms |
| to text (black box) | 215 ms | 210 ms | 228 ms | 331 ms | 224 ms |
| to highlight (black box) | 331 ms | 331 ms | 344 ms | 432 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 1 ms | 0 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 47 ms | 16 ms | 11 ms | 11 ms | — | 8 ms | 6 ms |
| `medium` failed | 33 ms | 17 ms | 14 ms | 10 ms | — | 12 ms | 6 ms |
| `large` failed | 35 ms | 23 ms | 24 ms | 20 ms | — | 13 ms | 22 ms |
| `xlarge` failed | 33 ms | 34 ms | 20 ms | 24 ms | — | 18 ms | 96 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
