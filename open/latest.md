# File open benchmark

- Recorded: 2026-11-30T17:13:09.505Z, commit `578981b1b11e`, diode nightly-578981b
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 29 ms; binary floor (`diode --version` over PTY, median): 81 ms; for reference `node --version`: 6 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **187 ms** | 135 ms | 216 ms | 342 ms | 7 ms | 298 MB | 11 |
| `medium` | 126.7 KB | 2000 | **198 ms** | 146 ms | 227 ms | 356 ms | 8 ms | 305 MB | 11 |
| `large` | 1.3 MB | 20000 | **220 ms** | 168 ms | 249 ms | 367 ms | 15 ms | 318 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **289 ms** | 237 ms | 317 ms | 420 ms | 3 ms | 364 MB | 5 |
| `log500m` | 497 MB | 5295839 | **201 ms** | 150 ms | 230 ms | — (plaintext) | 4 ms | 341 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 8 ms | 8 ms | 11 ms | 10 ms | 7 ms |
| node ready (bootstrapComplete) | 91 ms | 91 ms | 99 ms | 100 ms | 86 ms |
| bundle executed (main:start) | 91 ms | 91 ms | 99 ms | 100 ms | 86 ms |
| config loaded | 116 ms | 118 ms | 125 ms | 119 ms | 108 ms |
| keybindings loaded | 118 ms | 121 ms | 125 ms | 120 ms | 109 ms |
| session state loaded | 118 ms | 121 ms | 125 ms | 120 ms | 109 ms |
| extensions scanned | 109 ms | 107 ms | 118 ms | 113 ms | 100 ms |
| themes ready | 123 ms | 126 ms | 132 ms | 129 ms | 116 ms |
| DI container created | 127 ms | 130 ms | 137 ms | 134 ms | 120 ms |
| workbench mounted | 175 ms | 177 ms | 192 ms | 190 ms | 167 ms |
| first frame | 175 ms | 177 ms | 192 ms | 190 ms | 167 ms |
| workbench activated | 183 ms | 186 ms | 200 ms | 198 ms | 175 ms |
| grammars preloaded | 188 ms | 192 ms | 206 ms | 204 ms | 178 ms |
| file read from disk | 191 ms | 196 ms | 218 ms | 286 ms | 189 ms |
| file decoded | 191 ms | 196 ms | 218 ms | 286 ms | 189 ms |
| document built | 191 ms | 197 ms | 218 ms | 287 ms | 189 ms |
| tokenizer attached to editor | 215 ms | 226 ms | 246 ms | 318 ms | — |
| tabs opened | 196 ms | 205 ms | 227 ms | 298 ms | 211 ms |
| built-in extensions registered | 377 ms | 391 ms | 404 ms | 456 ms | 291 ms |
| frame with file text | 214 ms | 224 ms | 244 ms | 316 ms | 229 ms |
| frame with highlighting | 342 ms | 357 ms | 367 ms | 419 ms | — |
| extension host up | 649 ms | 710 ms | 753 ms | 1190 ms | 498 ms |
| startup complete | 365 ms | 379 ms | 392 ms | 442 ms | 274 ms |
| to text (black box) | 216 ms | 227 ms | 249 ms | 317 ms | 230 ms |
| to highlight (black box) | 342 ms | 356 ms | 367 ms | 420 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 3 ms | 3 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 44 ms | 16 ms | 14 ms | 12 ms | — | 11 ms | 5 ms |
| `medium` failed | 33 ms | 20 ms | 15 ms | 17 ms | — | 9 ms | 6 ms |
| `large` failed | 33 ms | 34 ms | 35 ms | 26 ms | — | 19 ms | 16 ms |
| `xlarge` failed | 28 ms | 30 ms | 15 ms | 21 ms | — | 14 ms | 101 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
