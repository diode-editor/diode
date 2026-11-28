# File open benchmark

- Recorded: 2026-11-28T22:14:50.628Z, commit `e753290781b8`, diode nightly-e753290
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 21 ms; binary floor (`diode --version` over PTY, median): 62 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **143 ms** | 102 ms | 164 ms | 259 ms | 1 ms | 298 MB | 11 |
| `medium` | 126.7 KB | 2000 | **149 ms** | 108 ms | 170 ms | 264 ms | 10 ms | 304 MB | 11 |
| `large` | 1.3 MB | 20000 | **163 ms** | 121 ms | 184 ms | 276 ms | 12 ms | 317 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **223 ms** | 182 ms | 244 ms | 321 ms | 11 ms | 369 MB | 5 |
| `log500m` | 497 MB | 5295839 | **145 ms** | 104 ms | 166 ms | — (plaintext) | 7 ms | 351 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 64 ms | 68 ms | 73 ms | 81 ms | 62 ms |
| bundle executed (main:start) | 65 ms | 68 ms | 74 ms | 81 ms | 62 ms |
| config loaded | 81 ms | 83 ms | 89 ms | 100 ms | 80 ms |
| keybindings loaded | 81 ms | 84 ms | 89 ms | 102 ms | 80 ms |
| session state loaded | 81 ms | 84 ms | 90 ms | 102 ms | 80 ms |
| extensions scanned | 77 ms | 79 ms | 84 ms | 93 ms | 74 ms |
| themes ready | 87 ms | 89 ms | 95 ms | 105 ms | 84 ms |
| DI container created | 90 ms | 93 ms | 98 ms | 109 ms | 87 ms |
| workbench mounted | 129 ms | 133 ms | 137 ms | 143 ms | 121 ms |
| first frame | 129 ms | 133 ms | 137 ms | 143 ms | 121 ms |
| workbench activated | 140 ms | 144 ms | 147 ms | 149 ms | 126 ms |
| grammars preloaded | 145 ms | 149 ms | 152 ms | 153 ms | 129 ms |
| file read from disk | 147 ms | 152 ms | 164 ms | 218 ms | 137 ms |
| file decoded | 147 ms | 152 ms | 164 ms | 218 ms | 137 ms |
| document built | 147 ms | 152 ms | 164 ms | 218 ms | 137 ms |
| tokenizer attached to editor | 165 ms | 171 ms | 184 ms | 245 ms | — |
| tabs opened | 151 ms | 158 ms | 171 ms | 226 ms | 153 ms |
| built-in extensions registered | 287 ms | 292 ms | 301 ms | 349 ms | 210 ms |
| frame with file text | 164 ms | 169 ms | 182 ms | 242 ms | 165 ms |
| frame with highlighting | 259 ms | 262 ms | 274 ms | 321 ms | — |
| extension host up | 489 ms | 540 ms | 575 ms | 961 ms | 371 ms |
| startup complete | 278 ms | 281 ms | 292 ms | 339 ms | 199 ms |
| to text (black box) | 164 ms | 170 ms | 184 ms | 244 ms | 166 ms |
| to highlight (black box) | 259 ms | 264 ms | 276 ms | 321 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 1 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 29 ms | 18 ms | 11 ms | 8 ms | — | 5 ms | 4 ms |
| `medium` failed | 29 ms | 17 ms | 11 ms | 10 ms | — | 6 ms | 5 ms |
| `large` failed | 45 ms | 17 ms | 17 ms | 19 ms | — | 14 ms | 14 ms |
| `xlarge` failed | 31 ms | 31 ms | 16 ms | 22 ms | — | 11 ms | 60 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
