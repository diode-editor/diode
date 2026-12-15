# File open benchmark

- Recorded: 2026-12-15T05:15:04.316Z, commit `fbbd4b9347ab`, diode nightly-fbbd4b9
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 66 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **153 ms** | 109 ms | 175 ms | 272 ms | 7 ms | 304 MB | 11 |
| `medium` | 126.7 KB | 2000 | **165 ms** | 120 ms | 186 ms | 282 ms | 11 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **178 ms** | 133 ms | 200 ms | 296 ms | 5 ms | 321 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **252 ms** | 207 ms | 273 ms | 357 ms | 19 ms | 370 MB | 5 |
| `log500m` | 497 MB | 5295839 | **161 ms** | 116 ms | 183 ms | — (plaintext) | 2 ms | 347 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 11 ms | 5 ms |
| node ready (bootstrapComplete) | 71 ms | 75 ms | 76 ms | 94 ms | 66 ms |
| bundle executed (main:start) | 71 ms | 75 ms | 76 ms | 94 ms | 66 ms |
| config loaded | 93 ms | 96 ms | 92 ms | 110 ms | 87 ms |
| keybindings loaded | 95 ms | 97 ms | 92 ms | 111 ms | 87 ms |
| session state loaded | 95 ms | 97 ms | 92 ms | 111 ms | 87 ms |
| extensions scanned | 87 ms | 89 ms | 87 ms | 104 ms | 84 ms |
| themes ready | 99 ms | 101 ms | 101 ms | 116 ms | 91 ms |
| DI container created | 102 ms | 105 ms | 105 ms | 119 ms | 94 ms |
| workbench mounted | 140 ms | 150 ms | 151 ms | 163 ms | 131 ms |
| first frame | 140 ms | 150 ms | 151 ms | 163 ms | 131 ms |
| workbench activated | 146 ms | 156 ms | 158 ms | 168 ms | 137 ms |
| grammars preloaded | 152 ms | 162 ms | 163 ms | 173 ms | 138 ms |
| file read from disk | 154 ms | 165 ms | 176 ms | 246 ms | 149 ms |
| file decoded | 154 ms | 165 ms | 176 ms | 246 ms | 149 ms |
| document built | 154 ms | 165 ms | 177 ms | 246 ms | 149 ms |
| tokenizer attached to editor | 174 ms | 187 ms | 200 ms | 275 ms | — |
| tabs opened | 158 ms | 171 ms | 184 ms | 254 ms | 168 ms |
| built-in extensions registered | 300 ms | 314 ms | 324 ms | 384 ms | 226 ms |
| frame with file text | 173 ms | 185 ms | 198 ms | 273 ms | 182 ms |
| frame with highlighting | 271 ms | 282 ms | 295 ms | 357 ms | — |
| extension host up | 529 ms | 606 ms | 652 ms | 1028 ms | 391 ms |
| startup complete | 290 ms | 304 ms | 314 ms | 374 ms | 214 ms |
| to text (black box) | 175 ms | 186 ms | 200 ms | 273 ms | 183 ms |
| to highlight (black box) | 272 ms | 282 ms | 296 ms | 357 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 28 ms | 13 ms | 12 ms | 11 ms | — | 6 ms | 3 ms |
| `medium` failed | 32 ms | 18 ms | 11 ms | 11 ms | — | 10 ms | 5 ms |
| `large` failed | 30 ms | 32 ms | 24 ms | 21 ms | — | 14 ms | 14 ms |
| `xlarge` failed | 36 ms | 36 ms | 25 ms | 22 ms | — | 16 ms | 69 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
