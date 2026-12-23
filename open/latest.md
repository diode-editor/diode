# File open benchmark

- Recorded: 2026-12-23T18:40:26.201Z, commit `5ca686e86d7c`, diode nightly-5ca686e
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **189 ms** | 138 ms | 213 ms | 335 ms | 28 ms | 312 MB | 11 |
| `medium` | 126.7 KB | 2000 | **190 ms** | 139 ms | 214 ms | 335 ms | 6 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **206 ms** | 155 ms | 229 ms | 349 ms | 6 ms | 330 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **305 ms** | 254 ms | 328 ms | 427 ms | 5 ms | 376 MB | 5 |
| `log500m` | 497 MB | 5295839 | **202 ms** | 151 ms | 226 ms | — (plaintext) | 6 ms | 352 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 8 ms | 7 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 85 ms | 84 ms | 88 ms | 101 ms | 76 ms |
| bundle executed (main:start) | 85 ms | 84 ms | 88 ms | 101 ms | 76 ms |
| config loaded | 113 ms | 111 ms | 109 ms | 129 ms | 103 ms |
| keybindings loaded | 113 ms | 111 ms | 111 ms | 130 ms | 104 ms |
| session state loaded | 113 ms | 111 ms | 111 ms | 130 ms | 104 ms |
| extensions scanned | 102 ms | 102 ms | 101 ms | 120 ms | 96 ms |
| themes ready | 117 ms | 116 ms | 116 ms | 134 ms | 108 ms |
| DI container created | 121 ms | 120 ms | 119 ms | 138 ms | 112 ms |
| workbench mounted | 172 ms | 166 ms | 172 ms | 185 ms | 159 ms |
| first frame | 172 ms | 166 ms | 172 ms | 185 ms | 159 ms |
| workbench activated | 180 ms | 173 ms | 179 ms | 193 ms | 166 ms |
| grammars preloaded | 185 ms | 178 ms | 184 ms | 198 ms | 168 ms |
| file read from disk | 188 ms | 184 ms | 198 ms | 296 ms | 183 ms |
| file decoded | 188 ms | 184 ms | 198 ms | 296 ms | 183 ms |
| document built | 188 ms | 184 ms | 198 ms | 296 ms | 183 ms |
| tokenizer attached to editor | 211 ms | 212 ms | 229 ms | 330 ms | — |
| tabs opened | 194 ms | 192 ms | 208 ms | 307 ms | 208 ms |
| built-in extensions registered | 373 ms | 374 ms | 387 ms | 464 ms | 290 ms |
| frame with file text | 210 ms | 210 ms | 227 ms | 328 ms | 225 ms |
| frame with highlighting | 333 ms | 335 ms | 349 ms | 427 ms | — |
| extension host up | 658 ms | 705 ms | 777 ms | 1211 ms | 472 ms |
| startup complete | 359 ms | 360 ms | 373 ms | 449 ms | 272 ms |
| to text (black box) | 213 ms | 214 ms | 229 ms | 328 ms | 226 ms |
| to highlight (black box) | 335 ms | 335 ms | 349 ms | 427 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 2 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 37 ms | 16 ms | 13 ms | 9 ms | — | 9 ms | 6 ms |
| `medium` failed | 33 ms | 18 ms | 12 ms | 11 ms | — | 8 ms | 6 ms |
| `large` failed | 45 ms | 26 ms | 21 ms | 24 ms | — | 22 ms | 21 ms |
| `xlarge` failed | 30 ms | 25 ms | 21 ms | 20 ms | — | 13 ms | 100 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
