# File open benchmark

- Recorded: 2026-12-22T18:17:23.257Z, commit `b5d190d0af65`, diode nightly-b5d190d
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 77 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **179 ms** | 127 ms | 203 ms | 326 ms | 14 ms | 312 MB | 11 |
| `medium` | 126.7 KB | 2000 | **188 ms** | 136 ms | 212 ms | 331 ms | 7 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **203 ms** | 151 ms | 228 ms | 351 ms | 11 ms | 327 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **306 ms** | 254 ms | 331 ms | 431 ms | 15 ms | 376 MB | 5 |
| `log500m` | 497 MB | 5295839 | **207 ms** | 155 ms | 232 ms | — (plaintext) | 2 ms | 349 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 82 ms | 83 ms | 86 ms | 101 ms | 75 ms |
| bundle executed (main:start) | 82 ms | 83 ms | 86 ms | 101 ms | 75 ms |
| config loaded | 106 ms | 108 ms | 113 ms | 128 ms | 104 ms |
| keybindings loaded | 107 ms | 109 ms | 113 ms | 128 ms | 104 ms |
| session state loaded | 107 ms | 109 ms | 114 ms | 129 ms | 104 ms |
| extensions scanned | 97 ms | 99 ms | 109 ms | 118 ms | 95 ms |
| themes ready | 111 ms | 114 ms | 118 ms | 133 ms | 108 ms |
| DI container created | 115 ms | 117 ms | 122 ms | 138 ms | 113 ms |
| workbench mounted | 162 ms | 164 ms | 169 ms | 184 ms | 163 ms |
| first frame | 162 ms | 164 ms | 169 ms | 184 ms | 163 ms |
| workbench activated | 170 ms | 172 ms | 177 ms | 191 ms | 170 ms |
| grammars preloaded | 175 ms | 179 ms | 183 ms | 196 ms | 172 ms |
| file read from disk | 178 ms | 183 ms | 195 ms | 297 ms | 188 ms |
| file decoded | 178 ms | 183 ms | 195 ms | 297 ms | 188 ms |
| document built | 179 ms | 183 ms | 195 ms | 298 ms | 188 ms |
| tokenizer attached to editor | 203 ms | 211 ms | 227 ms | 330 ms | — |
| tabs opened | 184 ms | 191 ms | 204 ms | 309 ms | 209 ms |
| built-in extensions registered | 369 ms | 369 ms | 388 ms | 469 ms | 290 ms |
| frame with file text | 202 ms | 209 ms | 224 ms | 328 ms | 229 ms |
| frame with highlighting | 325 ms | 330 ms | 351 ms | 431 ms | — |
| extension host up | 637 ms | 703 ms | 780 ms | 1196 ms | 494 ms |
| startup complete | 353 ms | 356 ms | 373 ms | 454 ms | 273 ms |
| to text (black box) | 203 ms | 212 ms | 228 ms | 331 ms | 232 ms |
| to highlight (black box) | 326 ms | 331 ms | 351 ms | 431 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 37 ms | 18 ms | 15 ms | 12 ms | — | 10 ms | 5 ms |
| `medium` failed | 36 ms | 18 ms | 15 ms | 12 ms | — | 8 ms | 5 ms |
| `large` failed | 31 ms | 22 ms | 24 ms | 17 ms | — | 16 ms | 17 ms |
| `xlarge` failed | 31 ms | 26 ms | 22 ms | 27 ms | — | 15 ms | 89 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
