# File open benchmark

- Recorded: 2026-12-20T03:51:01.151Z, commit `7f768413f59d`, diode nightly-7f76841
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 27 ms; binary floor (`diode --version` over PTY, median): 81 ms; for reference `node --version`: 5 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **190 ms** | 136 ms | 217 ms | 334 ms | 16 ms | 311 MB | 11 |
| `medium` | 126.7 KB | 2000 | **196 ms** | 142 ms | 223 ms | 344 ms | 9 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **213 ms** | 159 ms | 239 ms | 360 ms | 13 ms | 328 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **288 ms** | 234 ms | 315 ms | 414 ms | 3 ms | 377 MB | 5 |
| `log500m` | 497 MB | 5295839 | **208 ms** | 154 ms | 235 ms | — (plaintext) | 0 ms | 344 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 8 ms | 8 ms | 9 ms | 9 ms | 7 ms |
| node ready (bootstrapComplete) | 88 ms | 90 ms | 100 ms | 103 ms | 87 ms |
| bundle executed (main:start) | 88 ms | 90 ms | 100 ms | 103 ms | 87 ms |
| config loaded | 115 ms | 118 ms | 126 ms | 132 ms | 116 ms |
| keybindings loaded | 117 ms | 118 ms | 127 ms | 132 ms | 116 ms |
| session state loaded | 118 ms | 119 ms | 127 ms | 132 ms | 116 ms |
| extensions scanned | 107 ms | 109 ms | 119 ms | 122 ms | 107 ms |
| themes ready | 122 ms | 123 ms | 133 ms | 136 ms | 120 ms |
| DI container created | 126 ms | 127 ms | 138 ms | 140 ms | 125 ms |
| workbench mounted | 175 ms | 177 ms | 186 ms | 188 ms | 173 ms |
| first frame | 175 ms | 176 ms | 186 ms | 188 ms | 173 ms |
| workbench activated | 183 ms | 184 ms | 193 ms | 195 ms | 180 ms |
| grammars preloaded | 189 ms | 189 ms | 198 ms | 200 ms | 184 ms |
| file read from disk | 192 ms | 193 ms | 211 ms | 283 ms | 195 ms |
| file decoded | 192 ms | 194 ms | 211 ms | 283 ms | 196 ms |
| document built | 192 ms | 194 ms | 211 ms | 283 ms | 196 ms |
| tokenizer attached to editor | 216 ms | 222 ms | 239 ms | 315 ms | — |
| tabs opened | 197 ms | 202 ms | 220 ms | 293 ms | 216 ms |
| built-in extensions registered | 374 ms | 381 ms | 399 ms | 449 ms | 292 ms |
| frame with file text | 215 ms | 220 ms | 237 ms | 313 ms | 233 ms |
| frame with highlighting | 334 ms | 343 ms | 360 ms | 414 ms | — |
| extension host up | 670 ms | 696 ms | 790 ms | 1188 ms | 509 ms |
| startup complete | 358 ms | 366 ms | 383 ms | 434 ms | 273 ms |
| to text (black box) | 217 ms | 223 ms | 239 ms | 315 ms | 235 ms |
| to highlight (black box) | 334 ms | 344 ms | 360 ms | 414 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 2 ms | 2 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 39 ms | 18 ms | 11 ms | 14 ms | — | 7 ms | 4 ms |
| `medium` failed | 33 ms | 22 ms | 13 ms | 13 ms | — | 11 ms | 5 ms |
| `large` failed | 32 ms | 27 ms | 22 ms | 27 ms | — | 19 ms | 20 ms |
| `xlarge` failed | 28 ms | 28 ms | 22 ms | 16 ms | — | 14 ms | 79 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
