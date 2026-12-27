# File open benchmark

- Recorded: 2026-12-27T04:26:38.026Z, commit `7de37e1c5717`, diode nightly-7de37e1
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 58 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **132 ms** | 94 ms | 153 ms | 237 ms | 7 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **131 ms** | 93 ms | 151 ms | 239 ms | 6 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **145 ms** | 107 ms | 165 ms | 247 ms | 13 ms | 333 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **216 ms** | 177 ms | 236 ms | 307 ms | 9 ms | 387 MB | 5 |
| `log500m` | 497 MB | 5295839 | **144 ms** | 105 ms | 164 ms | — (plaintext) | 5 ms | 339 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 4 ms | 5 ms | 6 ms | 7 ms | 4 ms |
| node ready (bootstrapComplete) | 60 ms | 60 ms | 63 ms | 71 ms | 58 ms |
| bundle executed (main:start) | 60 ms | 60 ms | 63 ms | 71 ms | 58 ms |
| config loaded | 79 ms | 79 ms | 80 ms | 92 ms | 73 ms |
| keybindings loaded | 79 ms | 80 ms | 80 ms | 92 ms | 73 ms |
| session state loaded | 80 ms | 80 ms | 80 ms | 92 ms | 73 ms |
| extensions scanned | 71 ms | 73 ms | 75 ms | 83 ms | 69 ms |
| themes ready | 83 ms | 84 ms | 84 ms | 96 ms | 77 ms |
| DI container created | 86 ms | 86 ms | 87 ms | 99 ms | 80 ms |
| workbench mounted | 120 ms | 118 ms | 122 ms | 129 ms | 117 ms |
| first frame | 120 ms | 118 ms | 122 ms | 129 ms | 117 ms |
| workbench activated | 128 ms | 123 ms | 127 ms | 139 ms | 123 ms |
| grammars preloaded | 132 ms | 127 ms | 136 ms | 143 ms | 130 ms |
| file read from disk | 134 ms | 131 ms | 145 ms | 213 ms | 139 ms |
| file decoded | 134 ms | 131 ms | 145 ms | 213 ms | 139 ms |
| document built | 134 ms | 131 ms | 145 ms | 213 ms | 139 ms |
| tokenizer attached to editor | 152 ms | 151 ms | 164 ms | 236 ms | — |
| tabs opened | 139 ms | 135 ms | 152 ms | 222 ms | 152 ms |
| built-in extensions registered | 265 ms | 266 ms | 271 ms | 331 ms | 207 ms |
| frame with file text | 152 ms | 149 ms | 162 ms | 234 ms | 163 ms |
| frame with highlighting | 235 ms | 239 ms | 247 ms | 307 ms | — |
| extension host up | 461 ms | 490 ms | 528 ms | 899 ms | 348 ms |
| startup complete | 249 ms | 252 ms | 260 ms | 319 ms | 192 ms |
| to text (black box) | 153 ms | 151 ms | 165 ms | 236 ms | 164 ms |
| to highlight (black box) | 237 ms | 239 ms | 247 ms | 307 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 3 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 22 ms | 12 ms | 10 ms | 8 ms | — | 4 ms | 4 ms |
| `medium` failed | 26 ms | 14 ms | 8 ms | 9 ms | — | 6 ms | 5 ms |
| `large` failed | 36 ms | 20 ms | 20 ms | 22 ms | — | 15 ms | 16 ms |
| `xlarge` failed | 24 ms | 31 ms | 28 ms | 27 ms | — | 12 ms | 58 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
