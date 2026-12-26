# File open benchmark

- Recorded: 2026-12-26T23:16:52.970Z, commit `9ab882c16965`, diode nightly-9ab882c
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 72 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **162 ms** | 114 ms | 186 ms | 305 ms | 11 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **169 ms** | 121 ms | 193 ms | 308 ms | 7 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **183 ms** | 135 ms | 207 ms | 321 ms | 9 ms | 328 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **276 ms** | 228 ms | 300 ms | 394 ms | 26 ms | 380 MB | 5 |
| `log500m` | 497 MB | 5295839 | **183 ms** | 135 ms | 207 ms | — (plaintext) | 9 ms | 336 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 5 ms | 7 ms | 7 ms | 4 ms |
| node ready (bootstrapComplete) | 75 ms | 75 ms | 80 ms | 87 ms | 74 ms |
| bundle executed (main:start) | 75 ms | 75 ms | 80 ms | 87 ms | 74 ms |
| config loaded | 96 ms | 98 ms | 102 ms | 108 ms | 97 ms |
| keybindings loaded | 99 ms | 100 ms | 105 ms | 108 ms | 98 ms |
| session state loaded | 99 ms | 100 ms | 105 ms | 108 ms | 98 ms |
| extensions scanned | 90 ms | 91 ms | 96 ms | 102 ms | 91 ms |
| themes ready | 104 ms | 104 ms | 110 ms | 114 ms | 103 ms |
| DI container created | 107 ms | 107 ms | 113 ms | 119 ms | 107 ms |
| workbench mounted | 149 ms | 148 ms | 155 ms | 161 ms | 155 ms |
| first frame | 149 ms | 148 ms | 155 ms | 161 ms | 155 ms |
| workbench activated | 157 ms | 155 ms | 162 ms | 169 ms | 162 ms |
| grammars preloaded | 163 ms | 160 ms | 167 ms | 174 ms | 165 ms |
| file read from disk | 165 ms | 165 ms | 181 ms | 269 ms | 174 ms |
| file decoded | 165 ms | 165 ms | 181 ms | 269 ms | 174 ms |
| document built | 166 ms | 165 ms | 181 ms | 269 ms | 174 ms |
| tokenizer attached to editor | 186 ms | 190 ms | 207 ms | 299 ms | — |
| tabs opened | 170 ms | 172 ms | 189 ms | 279 ms | 190 ms |
| built-in extensions registered | 339 ms | 342 ms | 354 ms | 426 ms | 263 ms |
| frame with file text | 185 ms | 188 ms | 205 ms | 297 ms | 207 ms |
| frame with highlighting | 304 ms | 308 ms | 322 ms | 394 ms | — |
| extension host up | 588 ms | 624 ms | 713 ms | 1138 ms | 449 ms |
| startup complete | 323 ms | 326 ms | 338 ms | 410 ms | 247 ms |
| to text (black box) | 186 ms | 193 ms | 207 ms | 300 ms | 207 ms |
| to highlight (black box) | 305 ms | 308 ms | 321 ms | 394 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 1 ms | 3 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 35 ms | 16 ms | 13 ms | 14 ms | — | 5 ms | 4 ms |
| `medium` failed | 35 ms | 16 ms | 11 ms | 11 ms | — | 6 ms | 6 ms |
| `large` failed | 34 ms | 21 ms | 27 ms | 21 ms | — | 13 ms | 20 ms |
| `xlarge` failed | 36 ms | 29 ms | 27 ms | 26 ms | — | 18 ms | 76 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
