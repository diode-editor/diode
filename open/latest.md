# File open benchmark

- Recorded: 2026-12-20T01:48:31.467Z, commit `b6ee14eced4e`, diode nightly-b6ee14e
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 28 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **163 ms** | 115 ms | 191 ms | 310 ms | 22 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **170 ms** | 122 ms | 198 ms | 322 ms | 11 ms | 316 MB | 11 |
| `large` | 1.3 MB | 20000 | **183 ms** | 135 ms | 210 ms | 335 ms | 4 ms | 330 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **278 ms** | 231 ms | 306 ms | 405 ms | 10 ms | 378 MB | 5 |
| `log500m` | 497 MB | 5295839 | **186 ms** | 139 ms | 214 ms | — (plaintext) | 1 ms | 345 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 6 ms | 5 ms |
| node ready (bootstrapComplete) | 78 ms | 80 ms | 79 ms | 80 ms | 75 ms |
| bundle executed (main:start) | 78 ms | 80 ms | 80 ms | 80 ms | 75 ms |
| config loaded | 103 ms | 105 ms | 104 ms | 99 ms | 101 ms |
| keybindings loaded | 103 ms | 106 ms | 106 ms | 103 ms | 103 ms |
| session state loaded | 103 ms | 106 ms | 106 ms | 104 ms | 103 ms |
| extensions scanned | 94 ms | 96 ms | 96 ms | 94 ms | 94 ms |
| themes ready | 108 ms | 110 ms | 110 ms | 108 ms | 107 ms |
| DI container created | 111 ms | 114 ms | 114 ms | 111 ms | 111 ms |
| workbench mounted | 154 ms | 157 ms | 157 ms | 164 ms | 157 ms |
| first frame | 154 ms | 157 ms | 157 ms | 164 ms | 157 ms |
| workbench activated | 161 ms | 164 ms | 165 ms | 171 ms | 163 ms |
| grammars preloaded | 166 ms | 169 ms | 169 ms | 177 ms | 167 ms |
| file read from disk | 168 ms | 173 ms | 184 ms | 277 ms | 177 ms |
| file decoded | 168 ms | 173 ms | 184 ms | 278 ms | 177 ms |
| document built | 168 ms | 173 ms | 184 ms | 278 ms | 178 ms |
| tokenizer attached to editor | 190 ms | 198 ms | 210 ms | 306 ms | — |
| tabs opened | 174 ms | 180 ms | 192 ms | 288 ms | 198 ms |
| built-in extensions registered | 347 ms | 355 ms | 366 ms | 437 ms | 269 ms |
| frame with file text | 189 ms | 196 ms | 208 ms | 304 ms | 213 ms |
| frame with highlighting | 310 ms | 322 ms | 335 ms | 405 ms | — |
| extension host up | 605 ms | 643 ms | 725 ms | 1145 ms | 465 ms |
| startup complete | 330 ms | 340 ms | 352 ms | 422 ms | 250 ms |
| to text (black box) | 191 ms | 198 ms | 210 ms | 306 ms | 214 ms |
| to highlight (black box) | 310 ms | 322 ms | 335 ms | 405 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 3 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 34 ms | 17 ms | 10 ms | 13 ms | — | 11 ms | 4 ms |
| `medium` failed | 31 ms | 24 ms | 14 ms | 13 ms | — | 8 ms | 6 ms |
| `large` failed | 31 ms | 20 ms | 23 ms | 24 ms | — | 16 ms | 20 ms |
| `xlarge` failed | 29 ms | 25 ms | 36 ms | 23 ms | — | 17 ms | 84 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
