# File open benchmark

- Recorded: 2026-12-05T16:13:03.652Z, commit `13081fae9cd9`, diode nightly-13081fa
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 74 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **184 ms** | 134 ms | 208 ms | 326 ms | 12 ms | 299 MB | 11 |
| `medium` | 126.7 KB | 2000 | **182 ms** | 133 ms | 206 ms | 331 ms | 6 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **199 ms** | 149 ms | 223 ms | 343 ms | 10 ms | 318 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **291 ms** | 241 ms | 315 ms | 417 ms | 63 ms | 364 MB | 5 |
| `log500m` | 497 MB | 5295839 | **193 ms** | 143 ms | 217 ms | — (plaintext) | 6 ms | 331 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 9 ms | 6 ms |
| node ready (bootstrapComplete) | 78 ms | 81 ms | 82 ms | 87 ms | 74 ms |
| bundle executed (main:start) | 78 ms | 81 ms | 82 ms | 87 ms | 74 ms |
| config loaded | 102 ms | 107 ms | 104 ms | 111 ms | 98 ms |
| keybindings loaded | 103 ms | 107 ms | 104 ms | 111 ms | 99 ms |
| session state loaded | 103 ms | 107 ms | 105 ms | 111 ms | 99 ms |
| extensions scanned | 95 ms | 98 ms | 96 ms | 102 ms | 89 ms |
| themes ready | 110 ms | 111 ms | 110 ms | 116 ms | 103 ms |
| DI container created | 114 ms | 116 ms | 114 ms | 120 ms | 107 ms |
| workbench mounted | 163 ms | 164 ms | 166 ms | 166 ms | 153 ms |
| first frame | 163 ms | 164 ms | 166 ms | 166 ms | 153 ms |
| workbench activated | 171 ms | 171 ms | 173 ms | 174 ms | 160 ms |
| grammars preloaded | 177 ms | 177 ms | 179 ms | 180 ms | 163 ms |
| file read from disk | 181 ms | 181 ms | 193 ms | 285 ms | 176 ms |
| file decoded | 181 ms | 181 ms | 193 ms | 285 ms | 176 ms |
| document built | 181 ms | 181 ms | 193 ms | 286 ms | 176 ms |
| tokenizer attached to editor | 207 ms | 208 ms | 222 ms | 316 ms | — |
| tabs opened | 186 ms | 189 ms | 202 ms | 297 ms | 197 ms |
| built-in extensions registered | 362 ms | 368 ms | 377 ms | 450 ms | 270 ms |
| frame with file text | 206 ms | 206 ms | 220 ms | 314 ms | 214 ms |
| frame with highlighting | 325 ms | 330 ms | 342 ms | 417 ms | — |
| extension host up | 646 ms | 698 ms | 772 ms | 1213 ms | 472 ms |
| startup complete | 349 ms | 356 ms | 365 ms | 438 ms | 256 ms |
| to text (black box) | 208 ms | 206 ms | 223 ms | 315 ms | 217 ms |
| to highlight (black box) | 326 ms | 331 ms | 343 ms | 417 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 1 ms | 0 ms | 3 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 38 ms | 13 ms | 13 ms | 12 ms | — | 8 ms | 5 ms |
| `medium` failed | 29 ms | 20 ms | 11 ms | 12 ms | — | 9 ms | 6 ms |
| `large` failed | 32 ms | 27 ms | 21 ms | 25 ms | — | 16 ms | 21 ms |
| `xlarge` failed | 26 ms | 24 ms | 19 ms | 17 ms | — | 12 ms | 91 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
