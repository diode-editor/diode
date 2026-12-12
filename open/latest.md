# File open benchmark

- Recorded: 2026-12-12T18:10:11.406Z, commit `ccb001740cd4`, diode nightly-ccb0017
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 74 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **183 ms** | 133 ms | 207 ms | 326 ms | 16 ms | 301 MB | 11 |
| `medium` | 126.7 KB | 2000 | **186 ms** | 136 ms | 210 ms | 330 ms | 9 ms | 307 MB | 11 |
| `large` | 1.3 MB | 20000 | **197 ms** | 147 ms | 221 ms | 346 ms | 13 ms | 317 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **306 ms** | 256 ms | 330 ms | 425 ms | 21 ms | 367 MB | 5 |
| `log500m` | 497 MB | 5295839 | **197 ms** | 147 ms | 221 ms | — (plaintext) | 7 ms | 345 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 7 ms | 9 ms | 6 ms |
| node ready (bootstrapComplete) | 80 ms | 79 ms | 80 ms | 104 ms | 77 ms |
| bundle executed (main:start) | 80 ms | 80 ms | 80 ms | 104 ms | 77 ms |
| config loaded | 104 ms | 103 ms | 107 ms | 129 ms | 98 ms |
| keybindings loaded | 104 ms | 104 ms | 107 ms | 131 ms | 100 ms |
| session state loaded | 104 ms | 104 ms | 107 ms | 131 ms | 101 ms |
| extensions scanned | 96 ms | 96 ms | 101 ms | 122 ms | 91 ms |
| themes ready | 110 ms | 109 ms | 113 ms | 136 ms | 105 ms |
| DI container created | 114 ms | 114 ms | 118 ms | 140 ms | 109 ms |
| workbench mounted | 163 ms | 165 ms | 165 ms | 186 ms | 158 ms |
| first frame | 163 ms | 165 ms | 165 ms | 186 ms | 158 ms |
| workbench activated | 172 ms | 172 ms | 173 ms | 193 ms | 166 ms |
| grammars preloaded | 178 ms | 178 ms | 179 ms | 198 ms | 168 ms |
| file read from disk | 180 ms | 183 ms | 193 ms | 294 ms | 181 ms |
| file decoded | 180 ms | 183 ms | 193 ms | 294 ms | 181 ms |
| document built | 180 ms | 183 ms | 193 ms | 295 ms | 181 ms |
| tokenizer attached to editor | 206 ms | 209 ms | 222 ms | 328 ms | — |
| tabs opened | 185 ms | 189 ms | 202 ms | 305 ms | 201 ms |
| built-in extensions registered | 364 ms | 366 ms | 380 ms | 457 ms | 281 ms |
| frame with file text | 205 ms | 207 ms | 220 ms | 326 ms | 221 ms |
| frame with highlighting | 326 ms | 330 ms | 346 ms | 425 ms | — |
| extension host up | 639 ms | 696 ms | 768 ms | 1211 ms | 461 ms |
| startup complete | 351 ms | 354 ms | 368 ms | 445 ms | 265 ms |
| to text (black box) | 207 ms | 210 ms | 221 ms | 330 ms | 221 ms |
| to highlight (black box) | 326 ms | 330 ms | 346 ms | 425 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 1 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 38 ms | 16 ms | 16 ms | 13 ms | — | 10 ms | 7 ms |
| `medium` failed | 31 ms | 16 ms | 14 ms | 16 ms | — | 8 ms | 5 ms |
| `large` failed | 45 ms | 22 ms | 20 ms | 29 ms | — | 15 ms | 21 ms |
| `xlarge` failed | 29 ms | 28 ms | 30 ms | 23 ms | — | 14 ms | 85 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
