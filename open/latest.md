# File open benchmark

- Recorded: 2026-12-23T00:31:27.232Z, commit `bbb1451d0e3b`, diode nightly-bbb1451
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 27 ms; binary floor (`diode --version` over PTY, median): 81 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **204 ms** | 149 ms | 230 ms | 355 ms | 16 ms | 310 MB | 11 |
| `medium` | 126.7 KB | 2000 | **209 ms** | 155 ms | 236 ms | 353 ms | 10 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **217 ms** | 162 ms | 243 ms | 370 ms | 8 ms | 330 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **324 ms** | 270 ms | 351 ms | 446 ms | 21 ms | 377 MB | 5 |
| `log500m` | 497 MB | 5295839 | **207 ms** | 152 ms | 234 ms | — (plaintext) | 10 ms | 350 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 9 ms | 8 ms | 9 ms | 10 ms | 6 ms |
| node ready (bootstrapComplete) | 91 ms | 92 ms | 95 ms | 107 ms | 84 ms |
| bundle executed (main:start) | 91 ms | 92 ms | 95 ms | 107 ms | 84 ms |
| config loaded | 119 ms | 118 ms | 120 ms | 133 ms | 111 ms |
| keybindings loaded | 120 ms | 119 ms | 122 ms | 133 ms | 111 ms |
| session state loaded | 120 ms | 119 ms | 122 ms | 133 ms | 111 ms |
| extensions scanned | 111 ms | 110 ms | 113 ms | 126 ms | 101 ms |
| themes ready | 126 ms | 124 ms | 127 ms | 140 ms | 116 ms |
| DI container created | 131 ms | 128 ms | 131 ms | 145 ms | 120 ms |
| workbench mounted | 184 ms | 187 ms | 184 ms | 199 ms | 169 ms |
| first frame | 184 ms | 187 ms | 184 ms | 199 ms | 169 ms |
| workbench activated | 192 ms | 194 ms | 192 ms | 208 ms | 176 ms |
| grammars preloaded | 200 ms | 202 ms | 198 ms | 216 ms | 178 ms |
| file read from disk | 203 ms | 206 ms | 212 ms | 315 ms | 192 ms |
| file decoded | 203 ms | 206 ms | 212 ms | 315 ms | 192 ms |
| document built | 203 ms | 206 ms | 212 ms | 315 ms | 192 ms |
| tokenizer attached to editor | 229 ms | 235 ms | 242 ms | 352 ms | — |
| tabs opened | 210 ms | 214 ms | 223 ms | 326 ms | 214 ms |
| built-in extensions registered | 401 ms | 396 ms | 414 ms | 488 ms | 300 ms |
| frame with file text | 227 ms | 233 ms | 240 ms | 349 ms | 232 ms |
| frame with highlighting | 355 ms | 353 ms | 370 ms | 446 ms | — |
| extension host up | 695 ms | 744 ms | 817 ms | 1271 ms | 508 ms |
| startup complete | 384 ms | 380 ms | 398 ms | 472 ms | 277 ms |
| to text (black box) | 230 ms | 236 ms | 243 ms | 351 ms | 234 ms |
| to highlight (black box) | 355 ms | 353 ms | 370 ms | 446 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 3 ms | 2 ms | 3 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 41 ms | 17 ms | 13 ms | 13 ms | — | 9 ms | 7 ms |
| `medium` failed | 41 ms | 23 ms | 17 ms | 15 ms | — | 9 ms | 11 ms |
| `large` failed | 44 ms | 24 ms | 22 ms | 23 ms | — | 16 ms | 20 ms |
| `xlarge` failed | 38 ms | 33 ms | 31 ms | 34 ms | — | 16 ms | 100 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
