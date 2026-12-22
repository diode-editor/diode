# File open benchmark

- Recorded: 2026-12-22T12:28:37.779Z, commit `21d842c867f3`, diode nightly-21d842c
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 76 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **183 ms** | 132 ms | 208 ms | 329 ms | 9 ms | 313 MB | 11 |
| `medium` | 126.7 KB | 2000 | **196 ms** | 146 ms | 222 ms | 338 ms | 23 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **204 ms** | 153 ms | 229 ms | 347 ms | 4 ms | 325 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **311 ms** | 261 ms | 337 ms | 430 ms | 15 ms | 375 MB | 5 |
| `log500m` | 497 MB | 5295839 | **206 ms** | 156 ms | 232 ms | — (plaintext) | 2 ms | 343 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 8 ms | 6 ms |
| node ready (bootstrapComplete) | 82 ms | 88 ms | 86 ms | 103 ms | 77 ms |
| bundle executed (main:start) | 82 ms | 88 ms | 86 ms | 103 ms | 77 ms |
| config loaded | 106 ms | 115 ms | 111 ms | 128 ms | 101 ms |
| keybindings loaded | 106 ms | 117 ms | 112 ms | 129 ms | 103 ms |
| session state loaded | 106 ms | 117 ms | 112 ms | 129 ms | 103 ms |
| extensions scanned | 99 ms | 107 ms | 103 ms | 121 ms | 95 ms |
| themes ready | 113 ms | 121 ms | 116 ms | 135 ms | 107 ms |
| DI container created | 117 ms | 126 ms | 121 ms | 140 ms | 112 ms |
| workbench mounted | 166 ms | 174 ms | 170 ms | 187 ms | 165 ms |
| first frame | 166 ms | 174 ms | 170 ms | 187 ms | 165 ms |
| workbench activated | 173 ms | 182 ms | 178 ms | 195 ms | 174 ms |
| grammars preloaded | 178 ms | 189 ms | 183 ms | 200 ms | 176 ms |
| file read from disk | 181 ms | 193 ms | 197 ms | 304 ms | 188 ms |
| file decoded | 181 ms | 193 ms | 197 ms | 305 ms | 188 ms |
| document built | 182 ms | 193 ms | 197 ms | 305 ms | 188 ms |
| tokenizer attached to editor | 209 ms | 221 ms | 229 ms | 336 ms | — |
| tabs opened | 189 ms | 201 ms | 207 ms | 315 ms | 211 ms |
| built-in extensions registered | 369 ms | 383 ms | 384 ms | 470 ms | 292 ms |
| frame with file text | 208 ms | 219 ms | 226 ms | 333 ms | 230 ms |
| frame with highlighting | 328 ms | 338 ms | 347 ms | 430 ms | — |
| extension host up | 653 ms | 728 ms | 789 ms | 1220 ms | 495 ms |
| startup complete | 355 ms | 366 ms | 370 ms | 453 ms | 275 ms |
| to text (black box) | 208 ms | 222 ms | 229 ms | 337 ms | 232 ms |
| to highlight (black box) | 329 ms | 338 ms | 347 ms | 430 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 1 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 32 ms | 16 ms | 12 ms | 11 ms | — | 10 ms | 6 ms |
| `medium` failed | 41 ms | 20 ms | 16 ms | 14 ms | — | 12 ms | 8 ms |
| `large` failed | 45 ms | 22 ms | 26 ms | 22 ms | — | 17 ms | 20 ms |
| `xlarge` failed | 28 ms | 27 ms | 26 ms | 20 ms | — | 14 ms | 100 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
