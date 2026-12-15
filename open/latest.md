# File open benchmark

- Recorded: 2026-12-15T02:24:41.977Z, commit `6c521d916353`, diode nightly-6c521d9
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 70 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **169 ms** | 123 ms | 194 ms | 313 ms | 6 ms | 303 MB | 11 |
| `medium` | 126.7 KB | 2000 | **167 ms** | 121 ms | 192 ms | 304 ms | 13 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **182 ms** | 136 ms | 206 ms | 327 ms | 10 ms | 321 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **269 ms** | 223 ms | 293 ms | 392 ms | 7 ms | 370 MB | 5 |
| `log500m` | 497 MB | 5295839 | **177 ms** | 131 ms | 202 ms | — (plaintext) | 10 ms | 338 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 5 ms | 7 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 76 ms | 76 ms | 80 ms | 86 ms | 73 ms |
| bundle executed (main:start) | 76 ms | 76 ms | 80 ms | 86 ms | 73 ms |
| config loaded | 96 ms | 97 ms | 101 ms | 112 ms | 91 ms |
| keybindings loaded | 96 ms | 97 ms | 101 ms | 112 ms | 92 ms |
| session state loaded | 96 ms | 97 ms | 102 ms | 112 ms | 92 ms |
| extensions scanned | 89 ms | 91 ms | 93 ms | 103 ms | 86 ms |
| themes ready | 102 ms | 102 ms | 108 ms | 116 ms | 97 ms |
| DI container created | 106 ms | 106 ms | 112 ms | 119 ms | 101 ms |
| workbench mounted | 155 ms | 152 ms | 153 ms | 159 ms | 149 ms |
| first frame | 155 ms | 152 ms | 153 ms | 159 ms | 149 ms |
| workbench activated | 162 ms | 159 ms | 159 ms | 165 ms | 155 ms |
| grammars preloaded | 168 ms | 164 ms | 165 ms | 170 ms | 157 ms |
| file read from disk | 170 ms | 167 ms | 181 ms | 266 ms | 168 ms |
| file decoded | 170 ms | 167 ms | 181 ms | 266 ms | 168 ms |
| document built | 171 ms | 167 ms | 181 ms | 266 ms | 168 ms |
| tokenizer attached to editor | 193 ms | 191 ms | 208 ms | 296 ms | — |
| tabs opened | 175 ms | 174 ms | 189 ms | 275 ms | 186 ms |
| built-in extensions registered | 343 ms | 336 ms | 356 ms | 419 ms | 244 ms |
| frame with file text | 192 ms | 189 ms | 206 ms | 293 ms | 200 ms |
| frame with highlighting | 313 ms | 302 ms | 326 ms | 392 ms | — |
| extension host up | 590 ms | 643 ms | 707 ms | 1117 ms | 422 ms |
| startup complete | 332 ms | 321 ms | 344 ms | 408 ms | 231 ms |
| to text (black box) | 194 ms | 192 ms | 206 ms | 293 ms | 202 ms |
| to highlight (black box) | 313 ms | 304 ms | 327 ms | 392 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 34 ms | 15 ms | 11 ms | 10 ms | — | 6 ms | 4 ms |
| `medium` failed | 32 ms | 16 ms | 11 ms | 10 ms | — | 8 ms | 6 ms |
| `large` failed | 43 ms | 25 ms | 16 ms | 27 ms | — | 18 ms | 24 ms |
| `xlarge` failed | 38 ms | 44 ms | 29 ms | 30 ms | — | 13 ms | 77 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
