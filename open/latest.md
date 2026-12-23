# File open benchmark

- Recorded: 2026-12-23T04:59:40.149Z, commit `56f14ed035c0`, diode nightly-56f14ed
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 78 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **190 ms** | 138 ms | 216 ms | 334 ms | 19 ms | 312 MB | 11 |
| `medium` | 126.7 KB | 2000 | **193 ms** | 140 ms | 218 ms | 337 ms | 8 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **208 ms** | 155 ms | 233 ms | 350 ms | 6 ms | 330 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **308 ms** | 255 ms | 333 ms | 432 ms | 5 ms | 376 MB | 5 |
| `log500m` | 497 MB | 5295839 | **207 ms** | 155 ms | 233 ms | — (plaintext) | 5 ms | 344 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 8 ms | 13 ms | 6 ms |
| node ready (bootstrapComplete) | 86 ms | 84 ms | 88 ms | 108 ms | 79 ms |
| bundle executed (main:start) | 86 ms | 84 ms | 88 ms | 108 ms | 80 ms |
| config loaded | 112 ms | 111 ms | 117 ms | 135 ms | 107 ms |
| keybindings loaded | 112 ms | 112 ms | 117 ms | 135 ms | 108 ms |
| session state loaded | 112 ms | 112 ms | 117 ms | 135 ms | 108 ms |
| extensions scanned | 105 ms | 101 ms | 108 ms | 126 ms | 98 ms |
| themes ready | 118 ms | 116 ms | 122 ms | 140 ms | 112 ms |
| DI container created | 123 ms | 120 ms | 126 ms | 145 ms | 116 ms |
| workbench mounted | 172 ms | 170 ms | 177 ms | 192 ms | 166 ms |
| first frame | 172 ms | 170 ms | 176 ms | 192 ms | 166 ms |
| workbench activated | 180 ms | 178 ms | 184 ms | 201 ms | 173 ms |
| grammars preloaded | 185 ms | 183 ms | 189 ms | 206 ms | 176 ms |
| file read from disk | 188 ms | 189 ms | 203 ms | 301 ms | 189 ms |
| file decoded | 188 ms | 189 ms | 203 ms | 301 ms | 189 ms |
| document built | 188 ms | 189 ms | 203 ms | 301 ms | 189 ms |
| tokenizer attached to editor | 215 ms | 216 ms | 233 ms | 331 ms | — |
| tabs opened | 195 ms | 197 ms | 213 ms | 312 ms | 212 ms |
| built-in extensions registered | 374 ms | 379 ms | 387 ms | 469 ms | 296 ms |
| frame with file text | 214 ms | 214 ms | 231 ms | 330 ms | 232 ms |
| frame with highlighting | 334 ms | 337 ms | 350 ms | 432 ms | — |
| extension host up | 659 ms | 718 ms | 786 ms | 1222 ms | 511 ms |
| startup complete | 358 ms | 363 ms | 372 ms | 454 ms | 277 ms |
| to text (black box) | 216 ms | 218 ms | 233 ms | 333 ms | 233 ms |
| to highlight (black box) | 334 ms | 337 ms | 350 ms | 432 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 3 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 36 ms | 16 ms | 12 ms | 11 ms | — | 11 ms | 5 ms |
| `medium` failed | 39 ms | 16 ms | 11 ms | 13 ms | — | 13 ms | 6 ms |
| `large` failed | 36 ms | 26 ms | 32 ms | 21 ms | — | 17 ms | 18 ms |
| `xlarge` failed | 28 ms | 29 ms | 32 ms | 26 ms | — | 20 ms | 91 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
