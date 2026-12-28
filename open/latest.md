# File open benchmark

- Recorded: 2026-12-28T04:33:55.080Z, commit `ea07792d438d`, diode nightly-ea07792
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 66 ms; for reference `node --version`: 5 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **142 ms** | 98 ms | 164 ms | 246 ms | 13 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **148 ms** | 104 ms | 170 ms | 251 ms | 8 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **159 ms** | 115 ms | 181 ms | 270 ms | 9 ms | 336 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **225 ms** | 181 ms | 247 ms | 311 ms | 14 ms | 388 MB | 5 |
| `log500m` | 497 MB | 5295839 | **153 ms** | 109 ms | 175 ms | — (plaintext) | 2 ms | 359 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 7 ms | 11 ms | 5 ms |
| node ready (bootstrapComplete) | 68 ms | 69 ms | 70 ms | 88 ms | 62 ms |
| bundle executed (main:start) | 68 ms | 69 ms | 70 ms | 88 ms | 62 ms |
| config loaded | 88 ms | 88 ms | 91 ms | 113 ms | 86 ms |
| keybindings loaded | 89 ms | 91 ms | 92 ms | 113 ms | 86 ms |
| session state loaded | 89 ms | 91 ms | 92 ms | 113 ms | 86 ms |
| extensions scanned | 82 ms | 83 ms | 86 ms | 105 ms | 79 ms |
| themes ready | 94 ms | 94 ms | 95 ms | 116 ms | 89 ms |
| DI container created | 97 ms | 96 ms | 97 ms | 119 ms | 92 ms |
| workbench mounted | 131 ms | 133 ms | 135 ms | 152 ms | 129 ms |
| first frame | 131 ms | 133 ms | 135 ms | 152 ms | 128 ms |
| workbench activated | 140 ms | 141 ms | 142 ms | 163 ms | 135 ms |
| grammars preloaded | 144 ms | 145 ms | 151 ms | 167 ms | 137 ms |
| file read from disk | 146 ms | 149 ms | 160 ms | 223 ms | 145 ms |
| file decoded | 147 ms | 149 ms | 160 ms | 223 ms | 145 ms |
| document built | 147 ms | 149 ms | 160 ms | 223 ms | 145 ms |
| tokenizer attached to editor | 163 ms | 169 ms | 181 ms | 246 ms | — |
| tabs opened | 151 ms | 155 ms | 168 ms | 232 ms | 161 ms |
| built-in extensions registered | 274 ms | 283 ms | 298 ms | 338 ms | 220 ms |
| frame with file text | 163 ms | 167 ms | 179 ms | 244 ms | 175 ms |
| frame with highlighting | 246 ms | 251 ms | 270 ms | 311 ms | — |
| extension host up | 479 ms | 523 ms | 575 ms | 894 ms | 374 ms |
| startup complete | 264 ms | 271 ms | 287 ms | 327 ms | 207 ms |
| to text (black box) | 164 ms | 170 ms | 181 ms | 247 ms | 175 ms |
| to highlight (black box) | 246 ms | 251 ms | 270 ms | 311 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 0 ms | 3 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 27 ms | 16 ms | 11 ms | 9 ms | — | 4 ms | 3 ms |
| `medium` failed | 25 ms | 16 ms | 12 ms | 9 ms | — | 8 ms | 5 ms |
| `large` failed | 28 ms | 23 ms | 23 ms | 22 ms | — | 11 ms | 16 ms |
| `xlarge` failed | 32 ms | 31 ms | 15 ms | 26 ms | — | 12 ms | 81 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
