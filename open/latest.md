# File open benchmark

- Recorded: 2027-01-02T02:14:09.162Z, commit `1ba4c687cef0`, diode nightly-1ba4c68
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 65 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **146 ms** | 102 ms | 168 ms | 265 ms | 9 ms | 319 MB | 11 |
| `medium` | 126.7 KB | 2000 | **153 ms** | 109 ms | 175 ms | 267 ms | 6 ms | 322 MB | 11 |
| `large` | 1.3 MB | 20000 | **168 ms** | 124 ms | 189 ms | 278 ms | 11 ms | 336 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **251 ms** | 207 ms | 273 ms | 348 ms | 19 ms | 381 MB | 5 |
| `log500m` | 497 MB | 5295839 | **161 ms** | 117 ms | 183 ms | — (plaintext) | 5 ms | 340 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 70 ms | 71 ms | 74 ms | 80 ms | 67 ms |
| bundle executed (main:start) | 70 ms | 71 ms | 74 ms | 80 ms | 67 ms |
| config loaded | 90 ms | 90 ms | 93 ms | 100 ms | 82 ms |
| keybindings loaded | 91 ms | 91 ms | 94 ms | 102 ms | 83 ms |
| session state loaded | 91 ms | 91 ms | 94 ms | 102 ms | 83 ms |
| extensions scanned | 83 ms | 84 ms | 86 ms | 95 ms | 77 ms |
| themes ready | 94 ms | 95 ms | 97 ms | 106 ms | 88 ms |
| DI container created | 97 ms | 98 ms | 101 ms | 110 ms | 92 ms |
| workbench mounted | 134 ms | 138 ms | 141 ms | 148 ms | 138 ms |
| first frame | 134 ms | 138 ms | 140 ms | 148 ms | 138 ms |
| workbench activated | 140 ms | 144 ms | 152 ms | 154 ms | 144 ms |
| grammars preloaded | 144 ms | 148 ms | 156 ms | 158 ms | 146 ms |
| file read from disk | 147 ms | 151 ms | 166 ms | 249 ms | 155 ms |
| file decoded | 147 ms | 151 ms | 166 ms | 249 ms | 155 ms |
| document built | 147 ms | 151 ms | 166 ms | 249 ms | 155 ms |
| tokenizer attached to editor | 165 ms | 175 ms | 190 ms | 274 ms | — |
| tabs opened | 151 ms | 157 ms | 173 ms | 257 ms | 170 ms |
| built-in extensions registered | 294 ms | 298 ms | 307 ms | 377 ms | 229 ms |
| frame with file text | 164 ms | 173 ms | 189 ms | 271 ms | 183 ms |
| frame with highlighting | 265 ms | 267 ms | 278 ms | 348 ms | — |
| extension host up | 508 ms | 551 ms | 621 ms | 979 ms | 394 ms |
| startup complete | 282 ms | 287 ms | 295 ms | 365 ms | 214 ms |
| to text (black box) | 168 ms | 175 ms | 189 ms | 273 ms | 183 ms |
| to highlight (black box) | 265 ms | 267 ms | 278 ms | 348 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 34 ms | 16 ms | 9 ms | 8 ms | — | 7 ms | 3 ms |
| `medium` failed | 32 ms | 16 ms | 10 ms | 9 ms | — | 7 ms | 5 ms |
| `large` failed | 34 ms | 24 ms | 23 ms | 19 ms | — | 13 ms | 13 ms |
| `xlarge` failed | 27 ms | 23 ms | 16 ms | 15 ms | — | 14 ms | 61 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
