# File open benchmark

- Recorded: 2027-01-02T13:59:17.685Z, commit `2341803296af`, diode nightly-2341803
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 79 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **192 ms** | 137 ms | 216 ms | 332 ms | 26 ms | 318 MB | 11 |
| `medium` | 126.7 KB | 2000 | **190 ms** | 135 ms | 214 ms | 334 ms | 5 ms | 321 MB | 11 |
| `large` | 1.3 MB | 20000 | **208 ms** | 153 ms | 232 ms | 353 ms | 9 ms | 334 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **318 ms** | 263 ms | 342 ms | 441 ms | 13 ms | 379 MB | 5 |
| `log500m` | 497 MB | 5295839 | **202 ms** | 147 ms | 226 ms | — (plaintext) | 3 ms | 340 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 9 ms | 10 ms | 6 ms |
| node ready (bootstrapComplete) | 85 ms | 84 ms | 90 ms | 103 ms | 78 ms |
| bundle executed (main:start) | 85 ms | 84 ms | 91 ms | 103 ms | 78 ms |
| config loaded | 114 ms | 112 ms | 116 ms | 128 ms | 104 ms |
| keybindings loaded | 114 ms | 112 ms | 119 ms | 131 ms | 104 ms |
| session state loaded | 115 ms | 112 ms | 119 ms | 131 ms | 105 ms |
| extensions scanned | 105 ms | 102 ms | 109 ms | 120 ms | 95 ms |
| themes ready | 119 ms | 116 ms | 123 ms | 136 ms | 109 ms |
| DI container created | 123 ms | 120 ms | 127 ms | 140 ms | 113 ms |
| workbench mounted | 171 ms | 167 ms | 174 ms | 189 ms | 161 ms |
| first frame | 171 ms | 167 ms | 174 ms | 189 ms | 161 ms |
| workbench activated | 178 ms | 175 ms | 182 ms | 196 ms | 168 ms |
| grammars preloaded | 184 ms | 180 ms | 187 ms | 202 ms | 170 ms |
| file read from disk | 188 ms | 186 ms | 200 ms | 306 ms | 183 ms |
| file decoded | 188 ms | 186 ms | 200 ms | 306 ms | 183 ms |
| document built | 188 ms | 186 ms | 200 ms | 307 ms | 183 ms |
| tokenizer attached to editor | 213 ms | 214 ms | 233 ms | 342 ms | — |
| tabs opened | 193 ms | 193 ms | 210 ms | 319 ms | 206 ms |
| built-in extensions registered | 370 ms | 373 ms | 391 ms | 479 ms | 289 ms |
| frame with file text | 212 ms | 212 ms | 230 ms | 340 ms | 226 ms |
| frame with highlighting | 332 ms | 334 ms | 353 ms | 441 ms | — |
| extension host up | 651 ms | 704 ms | 780 ms | 1221 ms | 489 ms |
| startup complete | 355 ms | 359 ms | 375 ms | 464 ms | 273 ms |
| to text (black box) | 216 ms | 214 ms | 232 ms | 342 ms | 226 ms |
| to highlight (black box) | 332 ms | 334 ms | 353 ms | 441 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 43 ms | 16 ms | 13 ms | 14 ms | — | 10 ms | 5 ms |
| `medium` failed | 39 ms | 19 ms | 12 ms | 11 ms | — | 11 ms | 6 ms |
| `large` failed | 43 ms | 36 ms | 31 ms | 26 ms | — | 18 ms | 19 ms |
| `xlarge` failed | 37 ms | 24 ms | 21 ms | 27 ms | — | 15 ms | 84 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
