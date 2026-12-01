# File open benchmark

- Recorded: 2026-12-01T20:01:24.685Z, commit `54c9b6780c03`, diode nightly-54c9b67
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 64 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **143 ms** | 100 ms | 164 ms | 258 ms | 8 ms | 302 MB | 11 |
| `medium` | 126.7 KB | 2000 | **147 ms** | 105 ms | 169 ms | 263 ms | 14 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **159 ms** | 117 ms | 180 ms | 270 ms | 11 ms | 320 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **233 ms** | 191 ms | 255 ms | 335 ms | 3 ms | 371 MB | 5 |
| `log500m` | 497 MB | 5295839 | **155 ms** | 113 ms | 177 ms | — (plaintext) | 2 ms | 349 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 68 ms | 69 ms | 73 ms | 88 ms | 64 ms |
| bundle executed (main:start) | 68 ms | 69 ms | 73 ms | 88 ms | 64 ms |
| config loaded | 88 ms | 89 ms | 95 ms | 109 ms | 85 ms |
| keybindings loaded | 89 ms | 89 ms | 96 ms | 109 ms | 86 ms |
| session state loaded | 89 ms | 89 ms | 96 ms | 109 ms | 86 ms |
| extensions scanned | 82 ms | 82 ms | 90 ms | 103 ms | 81 ms |
| themes ready | 93 ms | 93 ms | 99 ms | 113 ms | 90 ms |
| DI container created | 96 ms | 96 ms | 102 ms | 116 ms | 92 ms |
| workbench mounted | 134 ms | 133 ms | 139 ms | 150 ms | 129 ms |
| first frame | 134 ms | 133 ms | 139 ms | 150 ms | 128 ms |
| workbench activated | 140 ms | 140 ms | 144 ms | 156 ms | 135 ms |
| grammars preloaded | 143 ms | 145 ms | 149 ms | 160 ms | 138 ms |
| file read from disk | 146 ms | 148 ms | 158 ms | 230 ms | 146 ms |
| file decoded | 146 ms | 148 ms | 158 ms | 230 ms | 146 ms |
| document built | 146 ms | 148 ms | 158 ms | 231 ms | 146 ms |
| tokenizer attached to editor | 164 ms | 169 ms | 180 ms | 257 ms | — |
| tabs opened | 150 ms | 153 ms | 165 ms | 239 ms | 162 ms |
| built-in extensions registered | 286 ms | 291 ms | 298 ms | 360 ms | 219 ms |
| frame with file text | 163 ms | 167 ms | 178 ms | 254 ms | 175 ms |
| frame with highlighting | 258 ms | 262 ms | 270 ms | 334 ms | — |
| extension host up | 508 ms | 558 ms | 617 ms | 993 ms | 377 ms |
| startup complete | 276 ms | 281 ms | 287 ms | 351 ms | 206 ms |
| to text (black box) | 164 ms | 169 ms | 180 ms | 255 ms | 177 ms |
| to highlight (black box) | 258 ms | 263 ms | 270 ms | 335 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 1 ms | 0 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 27 ms | 11 ms | 8 ms | 10 ms | — | 6 ms | 3 ms |
| `medium` failed | 31 ms | 18 ms | 10 ms | 9 ms | — | 6 ms | 5 ms |
| `large` failed | 37 ms | 25 ms | 22 ms | 23 ms | — | 15 ms | 16 ms |
| `xlarge` failed | 33 ms | 22 ms | 19 ms | 19 ms | — | 12 ms | 62 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
