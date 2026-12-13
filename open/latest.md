# File open benchmark

- Recorded: 2026-12-13T23:50:43.335Z, commit `c13e8b1690aa`, diode nightly-c13e8b1
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 67 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **149 ms** | 105 ms | 171 ms | 264 ms | 12 ms | 301 MB | 11 |
| `medium` | 126.7 KB | 2000 | **153 ms** | 108 ms | 175 ms | 268 ms | 8 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **163 ms** | 119 ms | 185 ms | 280 ms | 14 ms | 319 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **246 ms** | 201 ms | 268 ms | 343 ms | 23 ms | 374 MB | 5 |
| `log500m` | 497 MB | 5295839 | **156 ms** | 111 ms | 178 ms | — (plaintext) | 2 ms | 342 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 70 ms | 72 ms | 74 ms | 88 ms | 65 ms |
| bundle executed (main:start) | 70 ms | 73 ms | 74 ms | 88 ms | 65 ms |
| config loaded | 89 ms | 94 ms | 91 ms | 106 ms | 84 ms |
| keybindings loaded | 89 ms | 95 ms | 91 ms | 109 ms | 86 ms |
| session state loaded | 89 ms | 95 ms | 91 ms | 109 ms | 86 ms |
| extensions scanned | 85 ms | 88 ms | 86 ms | 102 ms | 80 ms |
| themes ready | 93 ms | 99 ms | 97 ms | 115 ms | 90 ms |
| DI container created | 97 ms | 101 ms | 100 ms | 118 ms | 93 ms |
| workbench mounted | 137 ms | 139 ms | 142 ms | 152 ms | 131 ms |
| first frame | 137 ms | 139 ms | 142 ms | 152 ms | 131 ms |
| workbench activated | 145 ms | 145 ms | 147 ms | 159 ms | 136 ms |
| grammars preloaded | 150 ms | 149 ms | 151 ms | 162 ms | 139 ms |
| file read from disk | 151 ms | 152 ms | 161 ms | 242 ms | 147 ms |
| file decoded | 151 ms | 152 ms | 161 ms | 242 ms | 147 ms |
| document built | 152 ms | 153 ms | 161 ms | 243 ms | 148 ms |
| tokenizer attached to editor | 171 ms | 174 ms | 186 ms | 266 ms | — |
| tabs opened | 156 ms | 158 ms | 169 ms | 250 ms | 164 ms |
| built-in extensions registered | 293 ms | 296 ms | 307 ms | 368 ms | 221 ms |
| frame with file text | 170 ms | 172 ms | 184 ms | 264 ms | 178 ms |
| frame with highlighting | 264 ms | 267 ms | 279 ms | 342 ms | — |
| extension host up | 509 ms | 564 ms | 631 ms | 992 ms | 382 ms |
| startup complete | 283 ms | 287 ms | 298 ms | 359 ms | 209 ms |
| to text (black box) | 171 ms | 175 ms | 185 ms | 268 ms | 178 ms |
| to highlight (black box) | 264 ms | 268 ms | 280 ms | 343 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 3 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 28 ms | 16 ms | 11 ms | 10 ms | — | 6 ms | 3 ms |
| `medium` failed | 29 ms | 14 ms | 11 ms | 9 ms | — | 10 ms | 5 ms |
| `large` failed | 32 ms | 21 ms | 20 ms | 24 ms | — | 14 ms | 12 ms |
| `xlarge` failed | 24 ms | 28 ms | 20 ms | 21 ms | — | 16 ms | 60 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
