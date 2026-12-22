# File open benchmark

- Recorded: 2026-12-22T04:20:21.536Z, commit `2a67c0354e3b`, diode nightly-2a67c03
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 23 ms; binary floor (`diode --version` over PTY, median): 74 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **176 ms** | 125 ms | 199 ms | 317 ms | 4 ms | 312 MB | 11 |
| `medium` | 126.7 KB | 2000 | **182 ms** | 131 ms | 205 ms | 327 ms | 3 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **199 ms** | 148 ms | 222 ms | 342 ms | 8 ms | 329 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **302 ms** | 251 ms | 325 ms | 421 ms | 12 ms | 376 MB | 5 |
| `log500m` | 497 MB | 5295839 | **197 ms** | 146 ms | 220 ms | — (plaintext) | 4 ms | 359 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 8 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 79 ms | 80 ms | 83 ms | 97 ms | 75 ms |
| bundle executed (main:start) | 79 ms | 81 ms | 83 ms | 97 ms | 75 ms |
| config loaded | 102 ms | 105 ms | 108 ms | 122 ms | 99 ms |
| keybindings loaded | 104 ms | 106 ms | 108 ms | 122 ms | 102 ms |
| session state loaded | 104 ms | 106 ms | 108 ms | 122 ms | 102 ms |
| extensions scanned | 95 ms | 96 ms | 100 ms | 111 ms | 92 ms |
| themes ready | 109 ms | 110 ms | 112 ms | 127 ms | 106 ms |
| DI container created | 112 ms | 114 ms | 116 ms | 131 ms | 110 ms |
| workbench mounted | 158 ms | 159 ms | 166 ms | 176 ms | 155 ms |
| first frame | 158 ms | 159 ms | 166 ms | 176 ms | 155 ms |
| workbench activated | 166 ms | 166 ms | 175 ms | 183 ms | 163 ms |
| grammars preloaded | 171 ms | 171 ms | 180 ms | 187 ms | 166 ms |
| file read from disk | 174 ms | 176 ms | 192 ms | 297 ms | 178 ms |
| file decoded | 174 ms | 176 ms | 193 ms | 297 ms | 178 ms |
| document built | 174 ms | 176 ms | 193 ms | 297 ms | 179 ms |
| tokenizer attached to editor | 200 ms | 204 ms | 223 ms | 327 ms | — |
| tabs opened | 179 ms | 184 ms | 202 ms | 308 ms | 200 ms |
| built-in extensions registered | 358 ms | 365 ms | 379 ms | 458 ms | 277 ms |
| frame with file text | 199 ms | 202 ms | 221 ms | 325 ms | 220 ms |
| frame with highlighting | 316 ms | 327 ms | 342 ms | 421 ms | — |
| extension host up | 628 ms | 693 ms | 754 ms | 1178 ms | 480 ms |
| startup complete | 341 ms | 351 ms | 364 ms | 443 ms | 262 ms |
| to text (black box) | 199 ms | 205 ms | 222 ms | 325 ms | 220 ms |
| to highlight (black box) | 317 ms | 327 ms | 342 ms | 421 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 2 ms | 0 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 39 ms | 15 ms | 14 ms | 11 ms | — | 8 ms | 4 ms |
| `medium` failed | 31 ms | 22 ms | 12 ms | 11 ms | — | 8 ms | 6 ms |
| `large` failed | 40 ms | 22 ms | 17 ms | 26 ms | — | 24 ms | 19 ms |
| `xlarge` failed | 31 ms | 30 ms | 33 ms | 34 ms | — | 15 ms | 93 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
