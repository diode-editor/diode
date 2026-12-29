# File open benchmark

- Recorded: 2026-12-29T23:04:36.846Z, commit `350b84fe5fea`, diode nightly-350b84f
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 64 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **146 ms** | 102 ms | 166 ms | 255 ms | 7 ms | 317 MB | 11 |
| `medium` | 126.7 KB | 2000 | **147 ms** | 103 ms | 166 ms | 260 ms | 5 ms | 321 MB | 11 |
| `large` | 1.3 MB | 20000 | **162 ms** | 119 ms | 182 ms | 275 ms | 8 ms | 334 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **243 ms** | 199 ms | 263 ms | 340 ms | 15 ms | 382 MB | 5 |
| `log500m` | 497 MB | 5295839 | **156 ms** | 112 ms | 175 ms | — (plaintext) | 3 ms | 374 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 68 ms | 70 ms | 76 ms | 87 ms | 64 ms |
| bundle executed (main:start) | 68 ms | 70 ms | 76 ms | 87 ms | 64 ms |
| config loaded | 88 ms | 90 ms | 95 ms | 107 ms | 83 ms |
| keybindings loaded | 89 ms | 90 ms | 96 ms | 107 ms | 85 ms |
| session state loaded | 89 ms | 90 ms | 96 ms | 107 ms | 85 ms |
| extensions scanned | 83 ms | 84 ms | 91 ms | 102 ms | 76 ms |
| themes ready | 93 ms | 94 ms | 101 ms | 116 ms | 89 ms |
| DI container created | 97 ms | 96 ms | 104 ms | 119 ms | 92 ms |
| workbench mounted | 133 ms | 131 ms | 139 ms | 155 ms | 125 ms |
| first frame | 133 ms | 131 ms | 139 ms | 155 ms | 125 ms |
| workbench activated | 138 ms | 137 ms | 144 ms | 160 ms | 130 ms |
| grammars preloaded | 142 ms | 141 ms | 148 ms | 164 ms | 132 ms |
| file read from disk | 145 ms | 144 ms | 158 ms | 235 ms | 142 ms |
| file decoded | 145 ms | 144 ms | 158 ms | 235 ms | 142 ms |
| document built | 145 ms | 144 ms | 158 ms | 236 ms | 142 ms |
| tokenizer attached to editor | 164 ms | 166 ms | 182 ms | 264 ms | — |
| tabs opened | 150 ms | 150 ms | 165 ms | 245 ms | 160 ms |
| built-in extensions registered | 287 ms | 290 ms | 304 ms | 368 ms | 219 ms |
| frame with file text | 164 ms | 165 ms | 179 ms | 263 ms | 174 ms |
| frame with highlighting | 255 ms | 260 ms | 274 ms | 340 ms | — |
| extension host up | 498 ms | 550 ms | 628 ms | 968 ms | 374 ms |
| startup complete | 276 ms | 278 ms | 291 ms | 356 ms | 207 ms |
| to text (black box) | 166 ms | 166 ms | 182 ms | 263 ms | 175 ms |
| to highlight (black box) | 255 ms | 260 ms | 275 ms | 340 ms | — |
| gap black − white (text) | 3 ms | 2 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 28 ms | 15 ms | 10 ms | 8 ms | — | 5 ms | 3 ms |
| `medium` failed | 27 ms | 13 ms | 11 ms | 10 ms | — | 6 ms | 5 ms |
| `large` failed | 28 ms | 25 ms | 19 ms | 22 ms | — | 14 ms | 12 ms |
| `xlarge` failed | 34 ms | 26 ms | 19 ms | 14 ms | — | 11 ms | 55 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
