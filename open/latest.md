# File open benchmark

- Recorded: 2026-12-16T02:17:19.933Z, commit `8c85857dfbd5`, diode nightly-8c85857
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 65 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **150 ms** | 107 ms | 172 ms | 262 ms | 7 ms | 306 MB | 11 |
| `medium` | 126.7 KB | 2000 | **149 ms** | 106 ms | 171 ms | 262 ms | 4 ms | 311 MB | 11 |
| `large` | 1.3 MB | 20000 | **160 ms** | 117 ms | 182 ms | 269 ms | 7 ms | 322 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **228 ms** | 185 ms | 250 ms | 329 ms | 8 ms | 373 MB | 5 |
| `log500m` | 497 MB | 5295839 | **158 ms** | 115 ms | 180 ms | — (plaintext) | 2 ms | 333 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 69 ms | 69 ms | 71 ms | 79 ms | 65 ms |
| bundle executed (main:start) | 69 ms | 69 ms | 71 ms | 79 ms | 65 ms |
| config loaded | 86 ms | 87 ms | 91 ms | 101 ms | 82 ms |
| keybindings loaded | 88 ms | 87 ms | 93 ms | 101 ms | 82 ms |
| session state loaded | 88 ms | 87 ms | 93 ms | 101 ms | 83 ms |
| extensions scanned | 81 ms | 81 ms | 87 ms | 98 ms | 78 ms |
| themes ready | 92 ms | 92 ms | 96 ms | 104 ms | 87 ms |
| DI container created | 95 ms | 96 ms | 99 ms | 107 ms | 91 ms |
| workbench mounted | 139 ms | 135 ms | 134 ms | 142 ms | 129 ms |
| first frame | 139 ms | 135 ms | 134 ms | 142 ms | 129 ms |
| workbench activated | 146 ms | 143 ms | 140 ms | 149 ms | 140 ms |
| grammars preloaded | 151 ms | 147 ms | 145 ms | 154 ms | 142 ms |
| file read from disk | 153 ms | 150 ms | 157 ms | 226 ms | 150 ms |
| file decoded | 153 ms | 151 ms | 157 ms | 226 ms | 150 ms |
| document built | 153 ms | 151 ms | 157 ms | 227 ms | 150 ms |
| tokenizer attached to editor | 170 ms | 172 ms | 181 ms | 250 ms | — |
| tabs opened | 158 ms | 157 ms | 164 ms | 234 ms | 166 ms |
| built-in extensions registered | 294 ms | 293 ms | 300 ms | 357 ms | 225 ms |
| frame with file text | 170 ms | 170 ms | 179 ms | 249 ms | 179 ms |
| frame with highlighting | 262 ms | 261 ms | 269 ms | 329 ms | — |
| extension host up | 515 ms | 548 ms | 614 ms | 971 ms | 387 ms |
| startup complete | 282 ms | 281 ms | 287 ms | 346 ms | 211 ms |
| to text (black box) | 172 ms | 171 ms | 182 ms | 250 ms | 180 ms |
| to highlight (black box) | 262 ms | 262 ms | 269 ms | 329 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 3 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 30 ms | 15 ms | 12 ms | 10 ms | — | 7 ms | 3 ms |
| `medium` failed | 27 ms | 14 ms | 9 ms | 11 ms | — | 7 ms | 5 ms |
| `large` failed | 28 ms | 19 ms | 18 ms | 25 ms | — | 20 ms | 17 ms |
| `xlarge` failed | 41 ms | 32 ms | 15 ms | 15 ms | — | 16 ms | 60 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
