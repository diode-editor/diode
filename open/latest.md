# File open benchmark

- Recorded: 2026-12-28T14:45:28.327Z, commit `7e4361fad72b`, diode nightly-7e4361f
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **179 ms** | 128 ms | 203 ms | 322 ms | 8 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **189 ms** | 138 ms | 213 ms | 331 ms | 12 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **203 ms** | 152 ms | 227 ms | 356 ms | 8 ms | 332 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **287 ms** | 236 ms | 311 ms | 413 ms | 8 ms | 378 MB | 5 |
| `log500m` | 497 MB | 5295839 | **198 ms** | 147 ms | 221 ms | — (plaintext) | 3 ms | 351 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 10 ms | 8 ms | 6 ms |
| node ready (bootstrapComplete) | 79 ms | 83 ms | 86 ms | 91 ms | 75 ms |
| bundle executed (main:start) | 79 ms | 83 ms | 86 ms | 91 ms | 75 ms |
| config loaded | 103 ms | 107 ms | 113 ms | 117 ms | 100 ms |
| keybindings loaded | 104 ms | 107 ms | 113 ms | 117 ms | 103 ms |
| session state loaded | 104 ms | 107 ms | 113 ms | 117 ms | 103 ms |
| extensions scanned | 95 ms | 99 ms | 104 ms | 108 ms | 94 ms |
| themes ready | 109 ms | 112 ms | 118 ms | 121 ms | 107 ms |
| DI container created | 113 ms | 116 ms | 122 ms | 125 ms | 112 ms |
| workbench mounted | 160 ms | 167 ms | 171 ms | 178 ms | 158 ms |
| first frame | 160 ms | 166 ms | 171 ms | 178 ms | 158 ms |
| workbench activated | 169 ms | 174 ms | 178 ms | 186 ms | 166 ms |
| grammars preloaded | 174 ms | 179 ms | 184 ms | 191 ms | 169 ms |
| file read from disk | 177 ms | 185 ms | 197 ms | 281 ms | 180 ms |
| file decoded | 177 ms | 185 ms | 197 ms | 281 ms | 180 ms |
| document built | 177 ms | 185 ms | 197 ms | 282 ms | 180 ms |
| tokenizer attached to editor | 202 ms | 214 ms | 227 ms | 311 ms | — |
| tabs opened | 182 ms | 193 ms | 206 ms | 292 ms | 203 ms |
| built-in extensions registered | 362 ms | 368 ms | 393 ms | 450 ms | 283 ms |
| frame with file text | 201 ms | 212 ms | 225 ms | 309 ms | 221 ms |
| frame with highlighting | 322 ms | 329 ms | 356 ms | 413 ms | — |
| extension host up | 647 ms | 694 ms | 780 ms | 1183 ms | 484 ms |
| startup complete | 348 ms | 354 ms | 378 ms | 436 ms | 264 ms |
| to text (black box) | 203 ms | 213 ms | 227 ms | 311 ms | 221 ms |
| to highlight (black box) | 322 ms | 331 ms | 356 ms | 413 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 2 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 41 ms | 17 ms | 13 ms | 15 ms | — | 10 ms | 5 ms |
| `medium` failed | 40 ms | 18 ms | 13 ms | 12 ms | — | 13 ms | 6 ms |
| `large` failed | 36 ms | 24 ms | 24 ms | 27 ms | — | 18 ms | 18 ms |
| `xlarge` failed | 30 ms | 27 ms | 25 ms | 24 ms | — | 15 ms | 87 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
