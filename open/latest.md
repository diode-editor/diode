# File open benchmark

- Recorded: 2026-12-29T10:16:52.567Z, commit `34e7fcda3667`, diode nightly-34e7fcd
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 21 ms; binary floor (`diode --version` over PTY, median): 59 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **143 ms** | 105 ms | 164 ms | 265 ms | 10 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **146 ms** | 108 ms | 168 ms | 264 ms | 5 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **159 ms** | 121 ms | 181 ms | 282 ms | 5 ms | 334 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **245 ms** | 207 ms | 266 ms | 350 ms | 9 ms | 383 MB | 5 |
| `log500m` | 497 MB | 5295839 | **154 ms** | 117 ms | 176 ms | — (plaintext) | 3 ms | 355 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 5 ms | 4 ms |
| node ready (bootstrapComplete) | 69 ms | 68 ms | 68 ms | 74 ms | 63 ms |
| bundle executed (main:start) | 69 ms | 68 ms | 68 ms | 74 ms | 63 ms |
| config loaded | 90 ms | 86 ms | 87 ms | 92 ms | 82 ms |
| keybindings loaded | 91 ms | 88 ms | 88 ms | 92 ms | 82 ms |
| session state loaded | 91 ms | 88 ms | 88 ms | 92 ms | 83 ms |
| extensions scanned | 84 ms | 81 ms | 80 ms | 85 ms | 76 ms |
| themes ready | 94 ms | 92 ms | 91 ms | 95 ms | 86 ms |
| DI container created | 97 ms | 95 ms | 94 ms | 98 ms | 89 ms |
| workbench mounted | 132 ms | 130 ms | 132 ms | 143 ms | 130 ms |
| first frame | 132 ms | 130 ms | 132 ms | 143 ms | 130 ms |
| workbench activated | 139 ms | 137 ms | 138 ms | 150 ms | 136 ms |
| grammars preloaded | 143 ms | 142 ms | 142 ms | 155 ms | 138 ms |
| file read from disk | 145 ms | 145 ms | 156 ms | 244 ms | 146 ms |
| file decoded | 145 ms | 145 ms | 156 ms | 244 ms | 146 ms |
| document built | 146 ms | 145 ms | 156 ms | 244 ms | 146 ms |
| tokenizer attached to editor | 164 ms | 167 ms | 181 ms | 267 ms | — |
| tabs opened | 150 ms | 151 ms | 164 ms | 252 ms | 161 ms |
| built-in extensions registered | 292 ms | 293 ms | 309 ms | 376 ms | 226 ms |
| frame with file text | 163 ms | 165 ms | 179 ms | 265 ms | 176 ms |
| frame with highlighting | 265 ms | 264 ms | 282 ms | 350 ms | — |
| extension host up | 495 ms | 556 ms | 622 ms | 986 ms | 379 ms |
| startup complete | 279 ms | 279 ms | 296 ms | 362 ms | 209 ms |
| to text (black box) | 164 ms | 168 ms | 181 ms | 266 ms | 176 ms |
| to highlight (black box) | 265 ms | 264 ms | 282 ms | 350 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 3 ms | 3 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 30 ms | 13 ms | 12 ms | 9 ms | — | 4 ms | 3 ms |
| `medium` failed | 30 ms | 16 ms | 9 ms | 7 ms | — | 8 ms | 5 ms |
| `large` failed | 42 ms | 21 ms | 25 ms | 21 ms | — | 11 ms | 15 ms |
| `xlarge` failed | 41 ms | 38 ms | 31 ms | 37 ms | — | 13 ms | 68 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
