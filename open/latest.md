# File open benchmark

- Recorded: 2026-11-30T17:27:11.032Z, commit `f3f739f7fdc9`, diode nightly-f3f739f
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 73 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **170 ms** | 120 ms | 193 ms | 314 ms | 13 ms | 299 MB | 11 |
| `medium` | 126.7 KB | 2000 | **176 ms** | 126 ms | 199 ms | 318 ms | 5 ms | 305 MB | 11 |
| `large` | 1.3 MB | 20000 | **192 ms** | 141 ms | 214 ms | 335 ms | 12 ms | 318 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **311 ms** | 260 ms | 333 ms | 435 ms | 21 ms | 363 MB | 5 |
| `log500m` | 497 MB | 5295839 | **189 ms** | 138 ms | 211 ms | — (plaintext) | 1 ms | 337 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 7 ms | 9 ms | 6 ms |
| node ready (bootstrapComplete) | 78 ms | 79 ms | 77 ms | 103 ms | 71 ms |
| bundle executed (main:start) | 78 ms | 79 ms | 77 ms | 103 ms | 71 ms |
| config loaded | 100 ms | 100 ms | 100 ms | 126 ms | 98 ms |
| keybindings loaded | 100 ms | 102 ms | 100 ms | 126 ms | 98 ms |
| session state loaded | 100 ms | 102 ms | 100 ms | 126 ms | 98 ms |
| extensions scanned | 92 ms | 95 ms | 94 ms | 118 ms | 90 ms |
| themes ready | 105 ms | 107 ms | 106 ms | 130 ms | 102 ms |
| DI container created | 109 ms | 111 ms | 111 ms | 134 ms | 106 ms |
| workbench mounted | 154 ms | 154 ms | 162 ms | 177 ms | 150 ms |
| first frame | 154 ms | 154 ms | 162 ms | 177 ms | 150 ms |
| workbench activated | 161 ms | 161 ms | 169 ms | 184 ms | 157 ms |
| grammars preloaded | 168 ms | 168 ms | 175 ms | 190 ms | 161 ms |
| file read from disk | 170 ms | 173 ms | 188 ms | 304 ms | 173 ms |
| file decoded | 170 ms | 173 ms | 188 ms | 304 ms | 173 ms |
| document built | 170 ms | 173 ms | 188 ms | 304 ms | 173 ms |
| tokenizer attached to editor | 192 ms | 199 ms | 216 ms | 335 ms | — |
| tabs opened | 175 ms | 180 ms | 198 ms | 316 ms | 195 ms |
| built-in extensions registered | 352 ms | 352 ms | 371 ms | 469 ms | 267 ms |
| frame with file text | 191 ms | 197 ms | 213 ms | 333 ms | 211 ms |
| frame with highlighting | 314 ms | 317 ms | 335 ms | 435 ms | — |
| extension host up | 625 ms | 681 ms | 738 ms | 1179 ms | 451 ms |
| startup complete | 340 ms | 340 ms | 359 ms | 457 ms | 251 ms |
| to text (black box) | 193 ms | 199 ms | 214 ms | 333 ms | 211 ms |
| to highlight (black box) | 314 ms | 318 ms | 335 ms | 435 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 1 ms | 0 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 35 ms | 20 ms | 12 ms | 12 ms | — | 9 ms | 5 ms |
| `medium` failed | 36 ms | 16 ms | 14 ms | 13 ms | — | 8 ms | 6 ms |
| `large` failed | 35 ms | 32 ms | 16 ms | 29 ms | — | 16 ms | 24 ms |
| `xlarge` failed | 28 ms | 23 ms | 23 ms | 20 ms | — | 13 ms | 116 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
