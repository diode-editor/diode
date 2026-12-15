# File open benchmark

- Recorded: 2026-12-15T18:32:32.632Z, commit `4c6e7c72d2c0`, diode nightly-4c6e7c7
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 26 ms; binary floor (`diode --version` over PTY, median): 76 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **192 ms** | 142 ms | 218 ms | 340 ms | 12 ms | 305 MB | 11 |
| `medium` | 126.7 KB | 2000 | **185 ms** | 135 ms | 211 ms | 336 ms | 4 ms | 310 MB | 11 |
| `large` | 1.3 MB | 20000 | **211 ms** | 161 ms | 237 ms | 360 ms | 10 ms | 323 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **304 ms** | 253 ms | 330 ms | 435 ms | 10 ms | 373 MB | 5 |
| `log500m` | 497 MB | 5295839 | **203 ms** | 153 ms | 229 ms | — (plaintext) | 6 ms | 338 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 8 ms | 11 ms | 6 ms |
| node ready (bootstrapComplete) | 85 ms | 83 ms | 91 ms | 98 ms | 78 ms |
| bundle executed (main:start) | 85 ms | 83 ms | 92 ms | 98 ms | 78 ms |
| config loaded | 116 ms | 107 ms | 113 ms | 126 ms | 104 ms |
| keybindings loaded | 116 ms | 109 ms | 116 ms | 127 ms | 104 ms |
| session state loaded | 116 ms | 109 ms | 116 ms | 127 ms | 105 ms |
| extensions scanned | 106 ms | 99 ms | 107 ms | 118 ms | 95 ms |
| themes ready | 120 ms | 116 ms | 120 ms | 131 ms | 109 ms |
| DI container created | 124 ms | 119 ms | 124 ms | 135 ms | 114 ms |
| workbench mounted | 175 ms | 165 ms | 181 ms | 182 ms | 163 ms |
| first frame | 175 ms | 165 ms | 181 ms | 182 ms | 163 ms |
| workbench activated | 183 ms | 173 ms | 189 ms | 189 ms | 170 ms |
| grammars preloaded | 188 ms | 179 ms | 194 ms | 196 ms | 173 ms |
| file read from disk | 192 ms | 183 ms | 209 ms | 297 ms | 186 ms |
| file decoded | 192 ms | 183 ms | 209 ms | 297 ms | 186 ms |
| document built | 192 ms | 183 ms | 209 ms | 297 ms | 186 ms |
| tokenizer attached to editor | 219 ms | 212 ms | 237 ms | 328 ms | — |
| tabs opened | 199 ms | 191 ms | 218 ms | 309 ms | 207 ms |
| built-in extensions registered | 382 ms | 375 ms | 401 ms | 470 ms | 297 ms |
| frame with file text | 218 ms | 210 ms | 235 ms | 326 ms | 226 ms |
| frame with highlighting | 339 ms | 335 ms | 360 ms | 435 ms | — |
| extension host up | 677 ms | 708 ms | 791 ms | 1207 ms | 498 ms |
| startup complete | 366 ms | 358 ms | 385 ms | 457 ms | 276 ms |
| to text (black box) | 218 ms | 211 ms | 237 ms | 330 ms | 229 ms |
| to highlight (black box) | 340 ms | 336 ms | 360 ms | 435 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 3 ms | 0 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 33 ms | 15 ms | 15 ms | 11 ms | — | 10 ms | 4 ms |
| `medium` failed | 34 ms | 19 ms | 13 ms | 14 ms | — | 11 ms | 5 ms |
| `large` failed | 40 ms | 33 ms | 26 ms | 22 ms | — | 21 ms | 18 ms |
| `xlarge` failed | 38 ms | 35 ms | 36 ms | 35 ms | — | 16 ms | 92 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
