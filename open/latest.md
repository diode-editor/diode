# File open benchmark

- Recorded: 2026-12-22T23:13:51.763Z, commit `2b711c887ad9`, diode nightly-2b711c8
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 19 ms; binary floor (`diode --version` over PTY, median): 63 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **150 ms** | 106 ms | 168 ms | 261 ms | 10 ms | 313 MB | 11 |
| `medium` | 126.7 KB | 2000 | **147 ms** | 103 ms | 166 ms | 264 ms | 9 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **160 ms** | 116 ms | 178 ms | 279 ms | 6 ms | 332 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **250 ms** | 207 ms | 269 ms | 349 ms | 6 ms | 379 MB | 5 |
| `log500m` | 497 MB | 5295839 | **156 ms** | 112 ms | 175 ms | — (plaintext) | 9 ms | 355 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 7 ms | 4 ms |
| node ready (bootstrapComplete) | 65 ms | 67 ms | 69 ms | 80 ms | 64 ms |
| bundle executed (main:start) | 65 ms | 67 ms | 69 ms | 80 ms | 64 ms |
| config loaded | 84 ms | 88 ms | 86 ms | 98 ms | 84 ms |
| keybindings loaded | 85 ms | 88 ms | 88 ms | 98 ms | 85 ms |
| session state loaded | 85 ms | 88 ms | 88 ms | 98 ms | 85 ms |
| extensions scanned | 79 ms | 80 ms | 82 ms | 93 ms | 80 ms |
| themes ready | 88 ms | 91 ms | 92 ms | 103 ms | 89 ms |
| DI container created | 92 ms | 94 ms | 95 ms | 107 ms | 93 ms |
| workbench mounted | 132 ms | 131 ms | 131 ms | 149 ms | 129 ms |
| first frame | 132 ms | 131 ms | 131 ms | 149 ms | 129 ms |
| workbench activated | 141 ms | 137 ms | 137 ms | 155 ms | 135 ms |
| grammars preloaded | 147 ms | 141 ms | 142 ms | 159 ms | 137 ms |
| file read from disk | 149 ms | 145 ms | 154 ms | 242 ms | 145 ms |
| file decoded | 149 ms | 145 ms | 154 ms | 242 ms | 145 ms |
| document built | 149 ms | 145 ms | 154 ms | 242 ms | 145 ms |
| tokenizer attached to editor | 166 ms | 165 ms | 178 ms | 268 ms | — |
| tabs opened | 154 ms | 150 ms | 161 ms | 253 ms | 160 ms |
| built-in extensions registered | 292 ms | 293 ms | 305 ms | 376 ms | 216 ms |
| frame with file text | 166 ms | 163 ms | 177 ms | 266 ms | 173 ms |
| frame with highlighting | 261 ms | 264 ms | 279 ms | 349 ms | — |
| extension host up | 498 ms | 537 ms | 620 ms | 1002 ms | 378 ms |
| startup complete | 279 ms | 281 ms | 292 ms | 363 ms | 201 ms |
| to text (black box) | 168 ms | 166 ms | 178 ms | 269 ms | 175 ms |
| to highlight (black box) | 261 ms | 264 ms | 279 ms | 349 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 3 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 31 ms | 13 ms | 9 ms | 11 ms | — | 4 ms | 3 ms |
| `medium` failed | 27 ms | 13 ms | 10 ms | 8 ms | — | 7 ms | 5 ms |
| `large` failed | 37 ms | 25 ms | 18 ms | 12 ms | — | 17 ms | 19 ms |
| `xlarge` failed | 35 ms | 21 ms | 14 ms | 21 ms | — | 11 ms | 72 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
