# File open benchmark

- Recorded: 2026-11-29T17:36:19.356Z, commit `f87b3f166626`, diode nightly-f87b3f1
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 63 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **142 ms** | 99 ms | 161 ms | 255 ms | 14 ms | 299 MB | 11 |
| `medium` | 126.7 KB | 2000 | **144 ms** | 101 ms | 164 ms | 255 ms | 4 ms | 305 MB | 11 |
| `large` | 1.3 MB | 20000 | **156 ms** | 113 ms | 176 ms | 272 ms | 4 ms | 315 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **244 ms** | 201 ms | 264 ms | 341 ms | 23 ms | 368 MB | 5 |
| `log500m` | 497 MB | 5295839 | **158 ms** | 115 ms | 178 ms | — (plaintext) | 3 ms | 340 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 68 ms | 68 ms | 73 ms | 87 ms | 64 ms |
| bundle executed (main:start) | 68 ms | 68 ms | 73 ms | 87 ms | 64 ms |
| config loaded | 85 ms | 87 ms | 92 ms | 106 ms | 83 ms |
| keybindings loaded | 85 ms | 88 ms | 92 ms | 106 ms | 83 ms |
| session state loaded | 85 ms | 88 ms | 92 ms | 106 ms | 83 ms |
| extensions scanned | 79 ms | 81 ms | 86 ms | 101 ms | 77 ms |
| themes ready | 89 ms | 93 ms | 95 ms | 111 ms | 90 ms |
| DI container created | 93 ms | 95 ms | 98 ms | 115 ms | 93 ms |
| workbench mounted | 129 ms | 130 ms | 135 ms | 153 ms | 127 ms |
| first frame | 129 ms | 130 ms | 135 ms | 153 ms | 127 ms |
| workbench activated | 138 ms | 136 ms | 140 ms | 159 ms | 133 ms |
| grammars preloaded | 143 ms | 141 ms | 144 ms | 162 ms | 135 ms |
| file read from disk | 144 ms | 143 ms | 154 ms | 242 ms | 145 ms |
| file decoded | 144 ms | 143 ms | 154 ms | 242 ms | 145 ms |
| document built | 145 ms | 144 ms | 154 ms | 242 ms | 145 ms |
| tokenizer attached to editor | 160 ms | 163 ms | 177 ms | 265 ms | — |
| tabs opened | 148 ms | 149 ms | 161 ms | 250 ms | 162 ms |
| built-in extensions registered | 282 ms | 285 ms | 300 ms | 369 ms | 217 ms |
| frame with file text | 160 ms | 161 ms | 175 ms | 263 ms | 175 ms |
| frame with highlighting | 255 ms | 254 ms | 271 ms | 341 ms | — |
| extension host up | 488 ms | 537 ms | 588 ms | 976 ms | 375 ms |
| startup complete | 273 ms | 272 ms | 290 ms | 357 ms | 205 ms |
| to text (black box) | 161 ms | 164 ms | 176 ms | 264 ms | 178 ms |
| to highlight (black box) | 255 ms | 255 ms | 272 ms | 341 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 0 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 35 ms | 14 ms | 9 ms | 8 ms | — | 5 ms | 3 ms |
| `medium` failed | 27 ms | 15 ms | 11 ms | 11 ms | — | 5 ms | 5 ms |
| `large` failed | 34 ms | 28 ms | 22 ms | 18 ms | — | 17 ms | 14 ms |
| `xlarge` failed | 38 ms | 27 ms | 13 ms | 22 ms | — | 13 ms | 66 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
