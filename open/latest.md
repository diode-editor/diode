# File open benchmark

- Recorded: 2026-12-27T06:50:01.153Z, commit `42e76c4c1ebf`, diode nightly-42e76c4
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 64 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **147 ms** | 105 ms | 169 ms | 258 ms | 9 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **145 ms** | 103 ms | 167 ms | 259 ms | 4 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **158 ms** | 115 ms | 180 ms | 268 ms | 6 ms | 330 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **237 ms** | 195 ms | 259 ms | 331 ms | 13 ms | 383 MB | 5 |
| `log500m` | 497 MB | 5295839 | **156 ms** | 114 ms | 178 ms | — (plaintext) | 5 ms | 360 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 68 ms | 69 ms | 73 ms | 80 ms | 65 ms |
| bundle executed (main:start) | 68 ms | 69 ms | 73 ms | 80 ms | 65 ms |
| config loaded | 86 ms | 89 ms | 87 ms | 102 ms | 88 ms |
| keybindings loaded | 87 ms | 90 ms | 88 ms | 102 ms | 88 ms |
| session state loaded | 87 ms | 90 ms | 88 ms | 102 ms | 88 ms |
| extensions scanned | 82 ms | 83 ms | 83 ms | 97 ms | 81 ms |
| themes ready | 92 ms | 93 ms | 93 ms | 108 ms | 92 ms |
| DI container created | 96 ms | 96 ms | 96 ms | 111 ms | 94 ms |
| workbench mounted | 135 ms | 132 ms | 136 ms | 149 ms | 128 ms |
| first frame | 135 ms | 132 ms | 136 ms | 149 ms | 128 ms |
| workbench activated | 144 ms | 138 ms | 143 ms | 155 ms | 134 ms |
| grammars preloaded | 148 ms | 141 ms | 147 ms | 159 ms | 135 ms |
| file read from disk | 151 ms | 145 ms | 157 ms | 236 ms | 146 ms |
| file decoded | 151 ms | 145 ms | 157 ms | 236 ms | 146 ms |
| document built | 151 ms | 145 ms | 157 ms | 236 ms | 146 ms |
| tokenizer attached to editor | 170 ms | 166 ms | 179 ms | 261 ms | — |
| tabs opened | 155 ms | 151 ms | 164 ms | 244 ms | 162 ms |
| built-in extensions registered | 289 ms | 288 ms | 299 ms | 360 ms | 224 ms |
| frame with file text | 168 ms | 165 ms | 178 ms | 259 ms | 178 ms |
| frame with highlighting | 258 ms | 258 ms | 268 ms | 331 ms | — |
| extension host up | 505 ms | 555 ms | 604 ms | 972 ms | 395 ms |
| startup complete | 277 ms | 276 ms | 287 ms | 348 ms | 211 ms |
| to text (black box) | 169 ms | 167 ms | 180 ms | 259 ms | 178 ms |
| to highlight (black box) | 258 ms | 259 ms | 268 ms | 331 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 3 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 27 ms | 13 ms | 9 ms | 9 ms | — | 6 ms | 3 ms |
| `medium` failed | 27 ms | 13 ms | 10 ms | 9 ms | — | 6 ms | 5 ms |
| `large` failed | 33 ms | 24 ms | 17 ms | 21 ms | — | 13 ms | 14 ms |
| `xlarge` failed | 26 ms | 34 ms | 21 ms | 14 ms | — | 16 ms | 60 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
