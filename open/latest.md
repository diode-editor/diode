# File open benchmark

- Recorded: 2026-12-01T09:59:58.573Z, commit `4a6d0633ea54`, diode nightly-4a6d063
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 73 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **178 ms** | 129 ms | 202 ms | 322 ms | 8 ms | 301 MB | 11 |
| `medium` | 126.7 KB | 2000 | **176 ms** | 126 ms | 200 ms | 323 ms | 3 ms | 305 MB | 11 |
| `large` | 1.3 MB | 20000 | **193 ms** | 144 ms | 217 ms | 339 ms | 4 ms | 319 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **313 ms** | 264 ms | 337 ms | 451 ms | 28 ms | 364 MB | 5 |
| `log500m` | 497 MB | 5295839 | **198 ms** | 149 ms | 222 ms | — (plaintext) | 4 ms | 339 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 10 ms | 6 ms |
| node ready (bootstrapComplete) | 79 ms | 79 ms | 81 ms | 101 ms | 76 ms |
| bundle executed (main:start) | 79 ms | 79 ms | 81 ms | 101 ms | 76 ms |
| config loaded | 101 ms | 100 ms | 108 ms | 127 ms | 101 ms |
| keybindings loaded | 102 ms | 103 ms | 110 ms | 127 ms | 102 ms |
| session state loaded | 102 ms | 103 ms | 110 ms | 127 ms | 102 ms |
| extensions scanned | 94 ms | 93 ms | 101 ms | 117 ms | 94 ms |
| themes ready | 108 ms | 107 ms | 114 ms | 131 ms | 109 ms |
| DI container created | 112 ms | 110 ms | 118 ms | 135 ms | 112 ms |
| workbench mounted | 161 ms | 157 ms | 163 ms | 181 ms | 156 ms |
| first frame | 161 ms | 157 ms | 163 ms | 181 ms | 156 ms |
| workbench activated | 169 ms | 164 ms | 171 ms | 189 ms | 163 ms |
| grammars preloaded | 175 ms | 170 ms | 177 ms | 195 ms | 166 ms |
| file read from disk | 178 ms | 174 ms | 189 ms | 305 ms | 181 ms |
| file decoded | 178 ms | 174 ms | 189 ms | 305 ms | 181 ms |
| document built | 178 ms | 175 ms | 189 ms | 306 ms | 181 ms |
| tokenizer attached to editor | 201 ms | 201 ms | 218 ms | 339 ms | — |
| tabs opened | 183 ms | 182 ms | 198 ms | 318 ms | 203 ms |
| built-in extensions registered | 358 ms | 358 ms | 372 ms | 485 ms | 276 ms |
| frame with file text | 200 ms | 199 ms | 216 ms | 337 ms | 221 ms |
| frame with highlighting | 322 ms | 323 ms | 338 ms | 450 ms | — |
| extension host up | 636 ms | 686 ms | 760 ms | 1236 ms | 474 ms |
| startup complete | 347 ms | 346 ms | 360 ms | 472 ms | 263 ms |
| to text (black box) | 202 ms | 200 ms | 217 ms | 337 ms | 222 ms |
| to highlight (black box) | 322 ms | 323 ms | 339 ms | 451 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 2 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 38 ms | 18 ms | 12 ms | 13 ms | — | 8 ms | 4 ms |
| `medium` failed | 33 ms | 16 ms | 16 ms | 14 ms | — | 12 ms | 5 ms |
| `large` failed | 40 ms | 22 ms | 21 ms | 29 ms | — | 15 ms | 18 ms |
| `xlarge` failed | 32 ms | 24 ms | 20 ms | 17 ms | — | 15 ms | 96 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
