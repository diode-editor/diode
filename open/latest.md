# File open benchmark

- Recorded: 2026-12-26T16:53:47.823Z, commit `0e50769b0d57`, diode nightly-0e50769
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **176 ms** | 126 ms | 200 ms | 317 ms | 12 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **176 ms** | 126 ms | 200 ms | 318 ms | 6 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **197 ms** | 147 ms | 222 ms | 339 ms | 5 ms | 331 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **283 ms** | 233 ms | 307 ms | 407 ms | 5 ms | 377 MB | 5 |
| `log500m` | 497 MB | 5295839 | **184 ms** | 134 ms | 209 ms | — (plaintext) | 4 ms | 354 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 78 ms | 78 ms | 81 ms | 83 ms | 75 ms |
| bundle executed (main:start) | 78 ms | 78 ms | 81 ms | 83 ms | 75 ms |
| config loaded | 103 ms | 99 ms | 101 ms | 107 ms | 97 ms |
| keybindings loaded | 104 ms | 102 ms | 101 ms | 107 ms | 99 ms |
| session state loaded | 104 ms | 102 ms | 101 ms | 108 ms | 99 ms |
| extensions scanned | 95 ms | 93 ms | 95 ms | 100 ms | 90 ms |
| themes ready | 108 ms | 107 ms | 108 ms | 113 ms | 103 ms |
| DI container created | 112 ms | 110 ms | 112 ms | 118 ms | 107 ms |
| workbench mounted | 159 ms | 157 ms | 167 ms | 166 ms | 152 ms |
| first frame | 159 ms | 157 ms | 167 ms | 166 ms | 152 ms |
| workbench activated | 167 ms | 165 ms | 175 ms | 174 ms | 159 ms |
| grammars preloaded | 173 ms | 170 ms | 181 ms | 179 ms | 162 ms |
| file read from disk | 176 ms | 175 ms | 193 ms | 279 ms | 172 ms |
| file decoded | 176 ms | 175 ms | 193 ms | 279 ms | 172 ms |
| document built | 176 ms | 175 ms | 194 ms | 279 ms | 172 ms |
| tokenizer attached to editor | 199 ms | 201 ms | 220 ms | 307 ms | — |
| tabs opened | 181 ms | 181 ms | 203 ms | 290 ms | 191 ms |
| built-in extensions registered | 351 ms | 355 ms | 373 ms | 442 ms | 263 ms |
| frame with file text | 199 ms | 199 ms | 218 ms | 305 ms | 208 ms |
| frame with highlighting | 317 ms | 318 ms | 338 ms | 407 ms | — |
| extension host up | 605 ms | 642 ms | 732 ms | 1137 ms | 457 ms |
| startup complete | 335 ms | 338 ms | 356 ms | 423 ms | 245 ms |
| to text (black box) | 200 ms | 200 ms | 222 ms | 307 ms | 209 ms |
| to highlight (black box) | 317 ms | 318 ms | 339 ms | 407 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 3 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 34 ms | 18 ms | 12 ms | 10 ms | — | 9 ms | 4 ms |
| `medium` failed | 32 ms | 15 ms | 11 ms | 12 ms | — | 7 ms | 6 ms |
| `large` failed | 32 ms | 27 ms | 18 ms | 17 ms | — | 20 ms | 17 ms |
| `xlarge` failed | 27 ms | 29 ms | 21 ms | 33 ms | — | 13 ms | 83 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
