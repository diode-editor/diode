# File open benchmark

- Recorded: 2026-11-30T22:39:12.122Z, commit `6a9ef6517c65`, diode nightly-6a9ef65
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 66 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **154 ms** | 110 ms | 176 ms | 276 ms | 11 ms | 301 MB | 11 |
| `medium` | 126.7 KB | 2000 | **152 ms** | 108 ms | 174 ms | 265 ms | 12 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **163 ms** | 120 ms | 186 ms | 280 ms | 8 ms | 320 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **241 ms** | 197 ms | 263 ms | 344 ms | 8 ms | 368 MB | 5 |
| `log500m` | 497 MB | 5295839 | **155 ms** | 111 ms | 177 ms | — (plaintext) | 6 ms | 355 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 7 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 72 ms | 70 ms | 72 ms | 88 ms | 66 ms |
| bundle executed (main:start) | 72 ms | 70 ms | 72 ms | 88 ms | 66 ms |
| config loaded | 94 ms | 89 ms | 95 ms | 104 ms | 90 ms |
| keybindings loaded | 95 ms | 89 ms | 95 ms | 107 ms | 90 ms |
| session state loaded | 95 ms | 89 ms | 95 ms | 107 ms | 90 ms |
| extensions scanned | 89 ms | 82 ms | 90 ms | 98 ms | 82 ms |
| themes ready | 99 ms | 94 ms | 100 ms | 113 ms | 94 ms |
| DI container created | 102 ms | 96 ms | 103 ms | 116 ms | 97 ms |
| workbench mounted | 141 ms | 136 ms | 138 ms | 152 ms | 130 ms |
| first frame | 141 ms | 136 ms | 138 ms | 151 ms | 130 ms |
| workbench activated | 148 ms | 145 ms | 145 ms | 157 ms | 136 ms |
| grammars preloaded | 153 ms | 151 ms | 149 ms | 162 ms | 138 ms |
| file read from disk | 155 ms | 153 ms | 160 ms | 234 ms | 146 ms |
| file decoded | 155 ms | 153 ms | 160 ms | 234 ms | 146 ms |
| document built | 155 ms | 153 ms | 160 ms | 234 ms | 147 ms |
| tokenizer attached to editor | 175 ms | 174 ms | 182 ms | 263 ms | — |
| tabs opened | 159 ms | 159 ms | 168 ms | 243 ms | 163 ms |
| built-in extensions registered | 304 ms | 295 ms | 307 ms | 371 ms | 224 ms |
| frame with file text | 174 ms | 172 ms | 180 ms | 260 ms | 176 ms |
| frame with highlighting | 276 ms | 263 ms | 280 ms | 344 ms | — |
| extension host up | 538 ms | 564 ms | 626 ms | 994 ms | 382 ms |
| startup complete | 294 ms | 283 ms | 298 ms | 361 ms | 212 ms |
| to text (black box) | 176 ms | 174 ms | 186 ms | 263 ms | 177 ms |
| to highlight (black box) | 276 ms | 265 ms | 280 ms | 344 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 24 ms | 18 ms | 10 ms | 10 ms | — | 7 ms | 3 ms |
| `medium` failed | 29 ms | 16 ms | 9 ms | 9 ms | — | 6 ms | 5 ms |
| `large` failed | 30 ms | 24 ms | 20 ms | 24 ms | — | 15 ms | 17 ms |
| `xlarge` failed | 28 ms | 24 ms | 16 ms | 21 ms | — | 15 ms | 66 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
