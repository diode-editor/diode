# File open benchmark

- Recorded: 2026-12-01T06:46:33.679Z, commit `b5306b728a09`, diode nightly-b5306b7
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 62 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **146 ms** | 104 ms | 166 ms | 257 ms | 9 ms | 301 MB | 11 |
| `medium` | 126.7 KB | 2000 | **145 ms** | 103 ms | 165 ms | 257 ms | 9 ms | 305 MB | 11 |
| `large` | 1.3 MB | 20000 | **158 ms** | 115 ms | 177 ms | 271 ms | 9 ms | 317 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **229 ms** | 187 ms | 248 ms | 326 ms | 10 ms | 371 MB | 5 |
| `log500m` | 497 MB | 5295839 | **152 ms** | 110 ms | 172 ms | — (plaintext) | 3 ms | 350 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 68 ms | 67 ms | 68 ms | 84 ms | 62 ms |
| bundle executed (main:start) | 68 ms | 67 ms | 68 ms | 84 ms | 62 ms |
| config loaded | 87 ms | 88 ms | 87 ms | 106 ms | 81 ms |
| keybindings loaded | 87 ms | 88 ms | 88 ms | 106 ms | 81 ms |
| session state loaded | 87 ms | 88 ms | 88 ms | 106 ms | 81 ms |
| extensions scanned | 80 ms | 82 ms | 84 ms | 99 ms | 75 ms |
| themes ready | 91 ms | 92 ms | 92 ms | 109 ms | 85 ms |
| DI container created | 94 ms | 95 ms | 96 ms | 112 ms | 88 ms |
| workbench mounted | 132 ms | 131 ms | 133 ms | 145 ms | 121 ms |
| first frame | 132 ms | 131 ms | 133 ms | 145 ms | 121 ms |
| workbench activated | 143 ms | 136 ms | 143 ms | 151 ms | 128 ms |
| grammars preloaded | 148 ms | 141 ms | 146 ms | 155 ms | 130 ms |
| file read from disk | 150 ms | 145 ms | 157 ms | 224 ms | 138 ms |
| file decoded | 150 ms | 145 ms | 157 ms | 224 ms | 138 ms |
| document built | 150 ms | 145 ms | 157 ms | 224 ms | 138 ms |
| tokenizer attached to editor | 166 ms | 166 ms | 178 ms | 250 ms | — |
| tabs opened | 153 ms | 150 ms | 164 ms | 233 ms | 155 ms |
| built-in extensions registered | 285 ms | 285 ms | 297 ms | 352 ms | 214 ms |
| frame with file text | 165 ms | 164 ms | 176 ms | 248 ms | 169 ms |
| frame with highlighting | 255 ms | 256 ms | 270 ms | 326 ms | — |
| extension host up | 501 ms | 552 ms | 610 ms | 978 ms | 370 ms |
| startup complete | 275 ms | 275 ms | 287 ms | 342 ms | 201 ms |
| to text (black box) | 166 ms | 165 ms | 177 ms | 248 ms | 172 ms |
| to highlight (black box) | 257 ms | 257 ms | 271 ms | 326 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 2 ms | 1 ms | 3 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 28 ms | 13 ms | 9 ms | 9 ms | — | 5 ms | 4 ms |
| `medium` failed | 27 ms | 14 ms | 9 ms | 9 ms | — | 7 ms | 5 ms |
| `large` failed | 30 ms | 24 ms | 14 ms | 25 ms | — | 13 ms | 14 ms |
| `xlarge` failed | 27 ms | 38 ms | 20 ms | 22 ms | — | 12 ms | 96 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
