# File open benchmark

- Recorded: 2026-12-15T22:52:10.570Z, commit `fb9cd97da607`, diode nightly-fb9cd97
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 66 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **150 ms** | 104 ms | 171 ms | 261 ms | 6 ms | 306 MB | 11 |
| `medium` | 126.7 KB | 2000 | **155 ms** | 109 ms | 176 ms | 272 ms | 4 ms | 311 MB | 11 |
| `large` | 1.3 MB | 20000 | **167 ms** | 120 ms | 187 ms | 282 ms | 7 ms | 325 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **243 ms** | 196 ms | 263 ms | 343 ms | 10 ms | 375 MB | 5 |
| `log500m` | 497 MB | 5295839 | **177 ms** | 131 ms | 198 ms | — (plaintext) | 13 ms | 347 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 70 ms | 73 ms | 71 ms | 91 ms | 69 ms |
| bundle executed (main:start) | 70 ms | 73 ms | 71 ms | 91 ms | 69 ms |
| config loaded | 92 ms | 93 ms | 93 ms | 110 ms | 86 ms |
| keybindings loaded | 92 ms | 94 ms | 93 ms | 110 ms | 88 ms |
| session state loaded | 92 ms | 94 ms | 94 ms | 110 ms | 88 ms |
| extensions scanned | 85 ms | 86 ms | 90 ms | 103 ms | 82 ms |
| themes ready | 95 ms | 98 ms | 97 ms | 115 ms | 95 ms |
| DI container created | 98 ms | 101 ms | 100 ms | 118 ms | 98 ms |
| workbench mounted | 139 ms | 139 ms | 144 ms | 163 ms | 144 ms |
| first frame | 139 ms | 139 ms | 144 ms | 163 ms | 144 ms |
| workbench activated | 146 ms | 145 ms | 151 ms | 168 ms | 153 ms |
| grammars preloaded | 150 ms | 150 ms | 155 ms | 172 ms | 155 ms |
| file read from disk | 153 ms | 153 ms | 165 ms | 237 ms | 166 ms |
| file decoded | 153 ms | 153 ms | 165 ms | 237 ms | 166 ms |
| document built | 153 ms | 153 ms | 165 ms | 238 ms | 166 ms |
| tokenizer attached to editor | 170 ms | 175 ms | 188 ms | 262 ms | — |
| tabs opened | 157 ms | 159 ms | 173 ms | 246 ms | 182 ms |
| built-in extensions registered | 293 ms | 302 ms | 313 ms | 372 ms | 248 ms |
| frame with file text | 170 ms | 174 ms | 185 ms | 261 ms | 196 ms |
| frame with highlighting | 261 ms | 272 ms | 281 ms | 342 ms | — |
| extension host up | 514 ms | 566 ms | 634 ms | 1000 ms | 406 ms |
| startup complete | 281 ms | 291 ms | 301 ms | 360 ms | 232 ms |
| to text (black box) | 171 ms | 176 ms | 187 ms | 263 ms | 198 ms |
| to highlight (black box) | 261 ms | 272 ms | 282 ms | 343 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 1 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 30 ms | 14 ms | 12 ms | 10 ms | — | 5 ms | 3 ms |
| `medium` failed | 28 ms | 20 ms | 10 ms | 8 ms | — | 6 ms | 5 ms |
| `large` failed | 29 ms | 16 ms | 22 ms | 28 ms | — | 16 ms | 16 ms |
| `xlarge` failed | 23 ms | 30 ms | 26 ms | 21 ms | — | 14 ms | 57 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
