# File open benchmark

- Recorded: 2026-12-27T22:26:01.557Z, commit `2109c1a18b9a`, diode nightly-2109c1a
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 21 ms; binary floor (`diode --version` over PTY, median): 65 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **156 ms** | 111 ms | 176 ms | 269 ms | 7 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **154 ms** | 109 ms | 175 ms | 267 ms | 3 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **173 ms** | 128 ms | 193 ms | 290 ms | 19 ms | 333 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **248 ms** | 204 ms | 269 ms | 346 ms | 5 ms | 382 MB | 5 |
| `log500m` | 497 MB | 5295839 | **163 ms** | 119 ms | 184 ms | — (plaintext) | 2 ms | 369 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 5 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 71 ms | 72 ms | 75 ms | 88 ms | 65 ms |
| bundle executed (main:start) | 71 ms | 72 ms | 75 ms | 89 ms | 65 ms |
| config loaded | 90 ms | 94 ms | 93 ms | 112 ms | 87 ms |
| keybindings loaded | 91 ms | 94 ms | 95 ms | 113 ms | 87 ms |
| session state loaded | 91 ms | 94 ms | 95 ms | 113 ms | 87 ms |
| extensions scanned | 86 ms | 87 ms | 87 ms | 108 ms | 84 ms |
| themes ready | 97 ms | 97 ms | 99 ms | 118 ms | 91 ms |
| DI container created | 100 ms | 100 ms | 102 ms | 122 ms | 94 ms |
| workbench mounted | 144 ms | 139 ms | 147 ms | 161 ms | 134 ms |
| first frame | 144 ms | 139 ms | 147 ms | 161 ms | 134 ms |
| workbench activated | 151 ms | 145 ms | 153 ms | 167 ms | 140 ms |
| grammars preloaded | 156 ms | 149 ms | 160 ms | 171 ms | 142 ms |
| file read from disk | 158 ms | 153 ms | 169 ms | 246 ms | 151 ms |
| file decoded | 158 ms | 153 ms | 169 ms | 246 ms | 151 ms |
| document built | 158 ms | 154 ms | 169 ms | 246 ms | 151 ms |
| tokenizer attached to editor | 175 ms | 175 ms | 191 ms | 270 ms | — |
| tabs opened | 163 ms | 159 ms | 177 ms | 255 ms | 165 ms |
| built-in extensions registered | 301 ms | 298 ms | 316 ms | 376 ms | 230 ms |
| frame with file text | 174 ms | 173 ms | 189 ms | 268 ms | 182 ms |
| frame with highlighting | 269 ms | 267 ms | 287 ms | 346 ms | — |
| extension host up | 529 ms | 560 ms | 646 ms | 1005 ms | 388 ms |
| startup complete | 288 ms | 285 ms | 304 ms | 364 ms | 217 ms |
| to text (black box) | 176 ms | 175 ms | 193 ms | 269 ms | 184 ms |
| to highlight (black box) | 269 ms | 267 ms | 290 ms | 346 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 1 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 29 ms | 19 ms | 15 ms | 12 ms | — | 6 ms | 4 ms |
| `medium` failed | 27 ms | 15 ms | 12 ms | 10 ms | — | 9 ms | 5 ms |
| `large` failed | 27 ms | 30 ms | 22 ms | 22 ms | — | 13 ms | 18 ms |
| `xlarge` failed | 30 ms | 26 ms | 19 ms | 13 ms | — | 11 ms | 61 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
