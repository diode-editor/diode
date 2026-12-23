# File open benchmark

- Recorded: 2026-12-23T12:17:39.500Z, commit `c57ca4cefe72`, diode nightly-c57ca4c
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 64 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **142 ms** | 97 ms | 162 ms | 253 ms | 5 ms | 313 MB | 11 |
| `medium` | 126.7 KB | 2000 | **153 ms** | 108 ms | 173 ms | 265 ms | 8 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **166 ms** | 121 ms | 186 ms | 275 ms | 5 ms | 333 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **247 ms** | 202 ms | 267 ms | 342 ms | 9 ms | 381 MB | 5 |
| `log500m` | 497 MB | 5295839 | **155 ms** | 110 ms | 175 ms | — (plaintext) | 1 ms | 365 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 11 ms | 5 ms |
| node ready (bootstrapComplete) | 68 ms | 70 ms | 74 ms | 87 ms | 66 ms |
| bundle executed (main:start) | 68 ms | 70 ms | 74 ms | 87 ms | 66 ms |
| config loaded | 85 ms | 89 ms | 88 ms | 108 ms | 86 ms |
| keybindings loaded | 87 ms | 89 ms | 88 ms | 108 ms | 86 ms |
| session state loaded | 87 ms | 89 ms | 88 ms | 109 ms | 86 ms |
| extensions scanned | 79 ms | 83 ms | 84 ms | 101 ms | 80 ms |
| themes ready | 90 ms | 93 ms | 93 ms | 113 ms | 89 ms |
| DI container created | 93 ms | 96 ms | 97 ms | 116 ms | 93 ms |
| workbench mounted | 131 ms | 135 ms | 141 ms | 155 ms | 127 ms |
| first frame | 131 ms | 135 ms | 141 ms | 155 ms | 127 ms |
| workbench activated | 135 ms | 143 ms | 148 ms | 167 ms | 133 ms |
| grammars preloaded | 140 ms | 148 ms | 152 ms | 171 ms | 135 ms |
| file read from disk | 142 ms | 151 ms | 163 ms | 240 ms | 143 ms |
| file decoded | 142 ms | 151 ms | 163 ms | 240 ms | 143 ms |
| document built | 142 ms | 151 ms | 163 ms | 240 ms | 143 ms |
| tokenizer attached to editor | 161 ms | 171 ms | 186 ms | 264 ms | — |
| tabs opened | 146 ms | 157 ms | 170 ms | 249 ms | 160 ms |
| built-in extensions registered | 285 ms | 296 ms | 306 ms | 373 ms | 221 ms |
| frame with file text | 160 ms | 169 ms | 184 ms | 263 ms | 173 ms |
| frame with highlighting | 252 ms | 265 ms | 275 ms | 342 ms | — |
| extension host up | 501 ms | 569 ms | 602 ms | 991 ms | 388 ms |
| startup complete | 271 ms | 284 ms | 295 ms | 359 ms | 208 ms |
| to text (black box) | 162 ms | 173 ms | 186 ms | 267 ms | 175 ms |
| to highlight (black box) | 253 ms | 265 ms | 275 ms | 342 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 28 ms | 10 ms | 8 ms | 9 ms | — | 5 ms | 3 ms |
| `medium` failed | 28 ms | 12 ms | 10 ms | 7 ms | — | 5 ms | 5 ms |
| `large` failed | 31 ms | 22 ms | 20 ms | 18 ms | — | 12 ms | 14 ms |
| `xlarge` failed | 39 ms | 21 ms | 23 ms | 24 ms | — | 12 ms | 70 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
