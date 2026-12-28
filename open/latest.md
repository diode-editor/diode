# File open benchmark

- Recorded: 2026-12-28T21:48:27.343Z, commit `d920fffaf721`, diode nightly-d920fff
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 68 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **158 ms** | 111 ms | 179 ms | 276 ms | 13 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **160 ms** | 114 ms | 182 ms | 277 ms | 5 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **173 ms** | 127 ms | 195 ms | 290 ms | 7 ms | 334 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **252 ms** | 206 ms | 274 ms | 363 ms | 10 ms | 381 MB | 5 |
| `log500m` | 497 MB | 5295839 | **166 ms** | 120 ms | 188 ms | — (plaintext) | 8 ms | 357 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 7 ms | 7 ms | 8 ms | 6 ms |
| node ready (bootstrapComplete) | 73 ms | 75 ms | 75 ms | 92 ms | 67 ms |
| bundle executed (main:start) | 73 ms | 75 ms | 75 ms | 92 ms | 67 ms |
| config loaded | 95 ms | 95 ms | 96 ms | 108 ms | 88 ms |
| keybindings loaded | 96 ms | 97 ms | 98 ms | 108 ms | 88 ms |
| session state loaded | 96 ms | 97 ms | 98 ms | 108 ms | 88 ms |
| extensions scanned | 89 ms | 90 ms | 90 ms | 102 ms | 82 ms |
| themes ready | 101 ms | 101 ms | 102 ms | 114 ms | 92 ms |
| DI container created | 105 ms | 105 ms | 105 ms | 118 ms | 95 ms |
| workbench mounted | 145 ms | 144 ms | 145 ms | 167 ms | 136 ms |
| first frame | 145 ms | 144 ms | 145 ms | 167 ms | 136 ms |
| workbench activated | 151 ms | 150 ms | 152 ms | 174 ms | 142 ms |
| grammars preloaded | 156 ms | 155 ms | 157 ms | 178 ms | 143 ms |
| file read from disk | 158 ms | 159 ms | 167 ms | 252 ms | 153 ms |
| file decoded | 158 ms | 159 ms | 167 ms | 252 ms | 153 ms |
| document built | 159 ms | 159 ms | 167 ms | 252 ms | 153 ms |
| tokenizer attached to editor | 177 ms | 182 ms | 195 ms | 276 ms | — |
| tabs opened | 164 ms | 166 ms | 175 ms | 261 ms | 171 ms |
| built-in extensions registered | 306 ms | 308 ms | 321 ms | 393 ms | 235 ms |
| frame with file text | 176 ms | 181 ms | 192 ms | 274 ms | 185 ms |
| frame with highlighting | 275 ms | 277 ms | 290 ms | 363 ms | — |
| extension host up | 541 ms | 581 ms | 652 ms | 1031 ms | 390 ms |
| startup complete | 295 ms | 296 ms | 310 ms | 381 ms | 219 ms |
| to text (black box) | 179 ms | 182 ms | 195 ms | 274 ms | 188 ms |
| to highlight (black box) | 276 ms | 277 ms | 290 ms | 363 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 3 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 33 ms | 17 ms | 11 ms | 11 ms | — | 7 ms | 3 ms |
| `medium` failed | 28 ms | 16 ms | 10 ms | 12 ms | — | 7 ms | 5 ms |
| `large` failed | 27 ms | 28 ms | 18 ms | 27 ms | — | 17 ms | 16 ms |
| `xlarge` failed | 31 ms | 36 ms | 28 ms | 28 ms | — | 18 ms | 65 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
