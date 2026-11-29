# File open benchmark

- Recorded: 2026-11-29T21:15:24.869Z, commit `c0122b4facb8`, diode nightly-c0122b4
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 61 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **141 ms** | 100 ms | 161 ms | 252 ms | 7 ms | 299 MB | 11 |
| `medium` | 126.7 KB | 2000 | **139 ms** | 98 ms | 159 ms | 250 ms | 5 ms | 305 MB | 11 |
| `large` | 1.3 MB | 20000 | **152 ms** | 111 ms | 172 ms | 265 ms | 5 ms | 315 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **221 ms** | 180 ms | 241 ms | 316 ms | 2 ms | 369 MB | 5 |
| `log500m` | 497 MB | 5295839 | **152 ms** | 111 ms | 172 ms | — (plaintext) | 3 ms | 352 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 5 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 65 ms | 66 ms | 68 ms | 73 ms | 61 ms |
| bundle executed (main:start) | 65 ms | 66 ms | 68 ms | 73 ms | 61 ms |
| config loaded | 86 ms | 86 ms | 86 ms | 91 ms | 79 ms |
| keybindings loaded | 86 ms | 86 ms | 87 ms | 91 ms | 81 ms |
| session state loaded | 86 ms | 86 ms | 87 ms | 92 ms | 81 ms |
| extensions scanned | 78 ms | 79 ms | 82 ms | 88 ms | 76 ms |
| themes ready | 90 ms | 89 ms | 90 ms | 97 ms | 85 ms |
| DI container created | 92 ms | 93 ms | 93 ms | 100 ms | 87 ms |
| workbench mounted | 127 ms | 127 ms | 127 ms | 135 ms | 122 ms |
| first frame | 127 ms | 127 ms | 126 ms | 135 ms | 122 ms |
| workbench activated | 139 ms | 132 ms | 132 ms | 145 ms | 127 ms |
| grammars preloaded | 143 ms | 136 ms | 136 ms | 150 ms | 129 ms |
| file read from disk | 145 ms | 140 ms | 148 ms | 215 ms | 139 ms |
| file decoded | 145 ms | 140 ms | 148 ms | 215 ms | 139 ms |
| document built | 145 ms | 140 ms | 149 ms | 215 ms | 139 ms |
| tokenizer attached to editor | 161 ms | 159 ms | 173 ms | 240 ms | — |
| tabs opened | 148 ms | 145 ms | 155 ms | 223 ms | 156 ms |
| built-in extensions registered | 279 ms | 278 ms | 292 ms | 342 ms | 216 ms |
| frame with file text | 160 ms | 158 ms | 170 ms | 239 ms | 170 ms |
| frame with highlighting | 251 ms | 250 ms | 264 ms | 316 ms | — |
| extension host up | 477 ms | 525 ms | 565 ms | 932 ms | 371 ms |
| startup complete | 269 ms | 269 ms | 283 ms | 333 ms | 205 ms |
| to text (black box) | 161 ms | 159 ms | 172 ms | 241 ms | 172 ms |
| to highlight (black box) | 252 ms | 250 ms | 265 ms | 316 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 3 ms | 1 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 27 ms | 13 ms | 8 ms | 7 ms | — | 5 ms | 3 ms |
| `medium` failed | 25 ms | 13 ms | 10 ms | 10 ms | — | 5 ms | 5 ms |
| `large` failed | 23 ms | 20 ms | 19 ms | 15 ms | — | 12 ms | 14 ms |
| `xlarge` failed | 28 ms | 24 ms | 15 ms | 26 ms | — | 15 ms | 78 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
