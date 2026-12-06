# File open benchmark

- Recorded: 2026-12-06T05:54:41.709Z, commit `935868e827e1`, diode nightly-935868e
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 73 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **177 ms** | 127 ms | 201 ms | 322 ms | 11 ms | 300 MB | 11 |
| `medium` | 126.7 KB | 2000 | **184 ms** | 135 ms | 208 ms | 331 ms | 5 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **195 ms** | 146 ms | 219 ms | 341 ms | 9 ms | 313 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **299 ms** | 250 ms | 324 ms | 420 ms | 27 ms | 364 MB | 5 |
| `log500m` | 497 MB | 5295839 | **192 ms** | 143 ms | 216 ms | — (plaintext) | 4 ms | 326 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 7 ms | 7 ms | 13 ms | 5 ms |
| node ready (bootstrapComplete) | 79 ms | 82 ms | 82 ms | 100 ms | 73 ms |
| bundle executed (main:start) | 79 ms | 82 ms | 82 ms | 100 ms | 73 ms |
| config loaded | 101 ms | 102 ms | 107 ms | 124 ms | 95 ms |
| keybindings loaded | 103 ms | 106 ms | 107 ms | 127 ms | 95 ms |
| session state loaded | 103 ms | 106 ms | 107 ms | 127 ms | 96 ms |
| extensions scanned | 95 ms | 96 ms | 100 ms | 117 ms | 89 ms |
| themes ready | 108 ms | 111 ms | 112 ms | 131 ms | 101 ms |
| DI container created | 113 ms | 115 ms | 116 ms | 135 ms | 106 ms |
| workbench mounted | 160 ms | 164 ms | 162 ms | 181 ms | 155 ms |
| first frame | 160 ms | 164 ms | 161 ms | 181 ms | 155 ms |
| workbench activated | 168 ms | 171 ms | 170 ms | 188 ms | 163 ms |
| grammars preloaded | 173 ms | 176 ms | 175 ms | 194 ms | 165 ms |
| file read from disk | 177 ms | 182 ms | 191 ms | 292 ms | 177 ms |
| file decoded | 177 ms | 182 ms | 191 ms | 292 ms | 177 ms |
| document built | 177 ms | 182 ms | 191 ms | 293 ms | 177 ms |
| tokenizer attached to editor | 199 ms | 207 ms | 221 ms | 326 ms | — |
| tabs opened | 181 ms | 189 ms | 201 ms | 307 ms | 198 ms |
| built-in extensions registered | 358 ms | 366 ms | 373 ms | 453 ms | 271 ms |
| frame with file text | 198 ms | 206 ms | 219 ms | 324 ms | 215 ms |
| frame with highlighting | 322 ms | 330 ms | 339 ms | 420 ms | — |
| extension host up | 632 ms | 699 ms | 772 ms | 1186 ms | 474 ms |
| startup complete | 345 ms | 353 ms | 361 ms | 441 ms | 256 ms |
| to text (black box) | 201 ms | 208 ms | 219 ms | 324 ms | 216 ms |
| to highlight (black box) | 322 ms | 331 ms | 341 ms | 420 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 0 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 36 ms | 16 ms | 13 ms | 12 ms | — | 8 ms | 5 ms |
| `medium` failed | 38 ms | 18 ms | 12 ms | 12 ms | — | 8 ms | 5 ms |
| `large` failed | 37 ms | 30 ms | 23 ms | 26 ms | — | 19 ms | 23 ms |
| `xlarge` failed | 26 ms | 28 ms | 25 ms | 21 ms | — | 19 ms | 95 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
