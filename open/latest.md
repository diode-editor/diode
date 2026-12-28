# File open benchmark

- Recorded: 2026-12-28T19:02:32.194Z, commit `096145f44251`, diode nightly-096145f
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 26 ms; binary floor (`diode --version` over PTY, median): 78 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **190 ms** | 137 ms | 215 ms | 332 ms | 11 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **195 ms** | 142 ms | 221 ms | 342 ms | 12 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **213 ms** | 160 ms | 239 ms | 352 ms | 15 ms | 331 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **312 ms** | 260 ms | 338 ms | 436 ms | 10 ms | 376 MB | 5 |
| `log500m` | 497 MB | 5295839 | **209 ms** | 156 ms | 235 ms | — (plaintext) | 6 ms | 335 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 8 ms | 6 ms |
| node ready (bootstrapComplete) | 83 ms | 84 ms | 90 ms | 101 ms | 79 ms |
| bundle executed (main:start) | 83 ms | 84 ms | 90 ms | 101 ms | 79 ms |
| config loaded | 110 ms | 108 ms | 116 ms | 130 ms | 105 ms |
| keybindings loaded | 112 ms | 108 ms | 116 ms | 130 ms | 105 ms |
| session state loaded | 112 ms | 108 ms | 117 ms | 130 ms | 105 ms |
| extensions scanned | 102 ms | 99 ms | 111 ms | 120 ms | 97 ms |
| themes ready | 116 ms | 115 ms | 124 ms | 135 ms | 112 ms |
| DI container created | 121 ms | 120 ms | 128 ms | 139 ms | 116 ms |
| workbench mounted | 170 ms | 175 ms | 174 ms | 189 ms | 166 ms |
| first frame | 170 ms | 175 ms | 174 ms | 189 ms | 166 ms |
| workbench activated | 178 ms | 182 ms | 181 ms | 196 ms | 173 ms |
| grammars preloaded | 183 ms | 188 ms | 187 ms | 202 ms | 177 ms |
| file read from disk | 187 ms | 192 ms | 205 ms | 308 ms | 189 ms |
| file decoded | 187 ms | 192 ms | 205 ms | 308 ms | 189 ms |
| document built | 187 ms | 193 ms | 206 ms | 308 ms | 189 ms |
| tokenizer attached to editor | 213 ms | 220 ms | 239 ms | 339 ms | — |
| tabs opened | 193 ms | 200 ms | 216 ms | 320 ms | 214 ms |
| built-in extensions registered | 374 ms | 383 ms | 392 ms | 474 ms | 293 ms |
| frame with file text | 212 ms | 218 ms | 236 ms | 337 ms | 234 ms |
| frame with highlighting | 332 ms | 342 ms | 352 ms | 436 ms | — |
| extension host up | 653 ms | 724 ms | 793 ms | 1213 ms | 503 ms |
| startup complete | 359 ms | 368 ms | 378 ms | 459 ms | 276 ms |
| to text (black box) | 215 ms | 221 ms | 239 ms | 338 ms | 235 ms |
| to highlight (black box) | 332 ms | 342 ms | 352 ms | 436 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 44 ms | 19 ms | 13 ms | 14 ms | — | 9 ms | 5 ms |
| `medium` failed | 35 ms | 20 ms | 14 ms | 13 ms | — | 13 ms | 6 ms |
| `large` failed | 40 ms | 32 ms | 26 ms | 31 ms | — | 16 ms | 21 ms |
| `xlarge` failed | 29 ms | 32 ms | 29 ms | 31 ms | — | 23 ms | 87 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
