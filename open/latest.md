# File open benchmark

- Recorded: 2026-12-24T01:14:32.532Z, commit `6370f95e3520`, diode nightly-6370f95
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 76 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **186 ms** | 134 ms | 210 ms | 328 ms | 10 ms | 313 MB | 11 |
| `medium` | 126.7 KB | 2000 | **188 ms** | 136 ms | 212 ms | 335 ms | 8 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **204 ms** | 152 ms | 228 ms | 348 ms | 9 ms | 329 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **308 ms** | 256 ms | 332 ms | 433 ms | 13 ms | 375 MB | 5 |
| `log500m` | 497 MB | 5295839 | **196 ms** | 145 ms | 221 ms | — (plaintext) | 1 ms | 357 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 12 ms | 6 ms |
| node ready (bootstrapComplete) | 81 ms | 81 ms | 84 ms | 97 ms | 76 ms |
| bundle executed (main:start) | 81 ms | 81 ms | 84 ms | 97 ms | 76 ms |
| config loaded | 106 ms | 107 ms | 105 ms | 125 ms | 101 ms |
| keybindings loaded | 106 ms | 108 ms | 108 ms | 125 ms | 102 ms |
| session state loaded | 106 ms | 108 ms | 108 ms | 126 ms | 102 ms |
| extensions scanned | 98 ms | 99 ms | 99 ms | 115 ms | 94 ms |
| themes ready | 111 ms | 113 ms | 113 ms | 130 ms | 106 ms |
| DI container created | 116 ms | 118 ms | 117 ms | 134 ms | 111 ms |
| workbench mounted | 168 ms | 165 ms | 168 ms | 182 ms | 157 ms |
| first frame | 168 ms | 165 ms | 168 ms | 181 ms | 157 ms |
| workbench activated | 176 ms | 173 ms | 175 ms | 188 ms | 164 ms |
| grammars preloaded | 182 ms | 178 ms | 180 ms | 194 ms | 167 ms |
| file read from disk | 186 ms | 183 ms | 199 ms | 302 ms | 179 ms |
| file decoded | 186 ms | 183 ms | 199 ms | 302 ms | 179 ms |
| document built | 187 ms | 183 ms | 199 ms | 302 ms | 179 ms |
| tokenizer attached to editor | 209 ms | 211 ms | 230 ms | 334 ms | — |
| tabs opened | 191 ms | 190 ms | 209 ms | 313 ms | 200 ms |
| built-in extensions registered | 369 ms | 374 ms | 386 ms | 470 ms | 285 ms |
| frame with file text | 208 ms | 209 ms | 228 ms | 332 ms | 220 ms |
| frame with highlighting | 327 ms | 334 ms | 348 ms | 433 ms | — |
| extension host up | 650 ms | 697 ms | 780 ms | 1201 ms | 488 ms |
| startup complete | 352 ms | 357 ms | 371 ms | 455 ms | 266 ms |
| to text (black box) | 210 ms | 212 ms | 228 ms | 332 ms | 221 ms |
| to highlight (black box) | 328 ms | 335 ms | 348 ms | 433 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 1 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 37 ms | 19 ms | 12 ms | 11 ms | — | 9 ms | 4 ms |
| `medium` failed | 40 ms | 19 ms | 11 ms | 10 ms | — | 7 ms | 6 ms |
| `large` failed | 34 ms | 39 ms | 21 ms | 22 ms | — | 18 ms | 27 ms |
| `xlarge` failed | 36 ms | 27 ms | 30 ms | 19 ms | — | 15 ms | 91 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
