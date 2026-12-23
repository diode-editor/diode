# File open benchmark

- Recorded: 2026-12-23T21:23:04.637Z, commit `2a706a7f8b62`, diode nightly-2a706a7
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 23 ms; binary floor (`diode --version` over PTY, median): 66 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **156 ms** | 113 ms | 179 ms | 270 ms | 4 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **158 ms** | 115 ms | 181 ms | 274 ms | 7 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **170 ms** | 127 ms | 193 ms | 287 ms | 10 ms | 330 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **239 ms** | 196 ms | 262 ms | 338 ms | 10 ms | 383 MB | 5 |
| `log500m` | 497 MB | 5295839 | **159 ms** | 116 ms | 182 ms | — (plaintext) | 2 ms | 354 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 71 ms | 72 ms | 76 ms | 88 ms | 66 ms |
| bundle executed (main:start) | 71 ms | 72 ms | 76 ms | 88 ms | 66 ms |
| config loaded | 88 ms | 95 ms | 96 ms | 109 ms | 85 ms |
| keybindings loaded | 89 ms | 96 ms | 96 ms | 111 ms | 85 ms |
| session state loaded | 89 ms | 96 ms | 96 ms | 111 ms | 85 ms |
| extensions scanned | 84 ms | 88 ms | 91 ms | 101 ms | 78 ms |
| themes ready | 94 ms | 99 ms | 101 ms | 114 ms | 89 ms |
| DI container created | 98 ms | 102 ms | 106 ms | 118 ms | 94 ms |
| workbench mounted | 144 ms | 142 ms | 146 ms | 154 ms | 134 ms |
| first frame | 144 ms | 142 ms | 146 ms | 154 ms | 134 ms |
| workbench activated | 150 ms | 149 ms | 152 ms | 160 ms | 139 ms |
| grammars preloaded | 155 ms | 153 ms | 157 ms | 164 ms | 142 ms |
| file read from disk | 159 ms | 157 ms | 169 ms | 237 ms | 151 ms |
| file decoded | 159 ms | 157 ms | 169 ms | 237 ms | 151 ms |
| document built | 159 ms | 157 ms | 169 ms | 237 ms | 151 ms |
| tokenizer attached to editor | 177 ms | 179 ms | 195 ms | 264 ms | — |
| tabs opened | 164 ms | 163 ms | 177 ms | 245 ms | 168 ms |
| built-in extensions registered | 302 ms | 308 ms | 318 ms | 366 ms | 230 ms |
| frame with file text | 176 ms | 177 ms | 192 ms | 262 ms | 182 ms |
| frame with highlighting | 270 ms | 274 ms | 287 ms | 338 ms | — |
| extension host up | 528 ms | 564 ms | 638 ms | 981 ms | 385 ms |
| startup complete | 290 ms | 295 ms | 307 ms | 355 ms | 215 ms |
| to text (black box) | 179 ms | 181 ms | 193 ms | 262 ms | 182 ms |
| to highlight (black box) | 270 ms | 274 ms | 287 ms | 338 ms | — |
| gap black − white (text) | 2 ms | 4 ms | 1 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 30 ms | 21 ms | 12 ms | 11 ms | — | 6 ms | 3 ms |
| `medium` failed | 31 ms | 14 ms | 11 ms | 9 ms | — | 9 ms | 5 ms |
| `large` failed | 28 ms | 20 ms | 17 ms | 16 ms | — | 15 ms | 17 ms |
| `xlarge` failed | 38 ms | 41 ms | 17 ms | 26 ms | — | 15 ms | 63 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
