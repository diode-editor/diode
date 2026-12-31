# File open benchmark

- Recorded: 2026-12-31T23:20:45.457Z, commit `a2258f4af58a`, diode nightly-a2258f4
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 63 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **146 ms** | 103 ms | 166 ms | 271 ms | 9 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **151 ms** | 108 ms | 171 ms | 270 ms | 7 ms | 321 MB | 11 |
| `large` | 1.3 MB | 20000 | **165 ms** | 122 ms | 184 ms | 282 ms | 10 ms | 336 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **244 ms** | 200 ms | 263 ms | 343 ms | 17 ms | 383 MB | 5 |
| `log500m` | 497 MB | 5295839 | **158 ms** | 115 ms | 177 ms | — (plaintext) | 4 ms | 374 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 5 ms | 5 ms | 4 ms |
| node ready (bootstrapComplete) | 68 ms | 67 ms | 69 ms | 77 ms | 65 ms |
| bundle executed (main:start) | 68 ms | 67 ms | 69 ms | 77 ms | 65 ms |
| config loaded | 88 ms | 89 ms | 89 ms | 99 ms | 87 ms |
| keybindings loaded | 90 ms | 90 ms | 89 ms | 99 ms | 87 ms |
| session state loaded | 90 ms | 91 ms | 89 ms | 99 ms | 87 ms |
| extensions scanned | 83 ms | 83 ms | 80 ms | 92 ms | 80 ms |
| themes ready | 94 ms | 94 ms | 92 ms | 102 ms | 90 ms |
| DI container created | 96 ms | 97 ms | 95 ms | 106 ms | 94 ms |
| workbench mounted | 133 ms | 133 ms | 137 ms | 142 ms | 130 ms |
| first frame | 133 ms | 133 ms | 137 ms | 142 ms | 130 ms |
| workbench activated | 139 ms | 139 ms | 143 ms | 148 ms | 136 ms |
| grammars preloaded | 144 ms | 144 ms | 148 ms | 152 ms | 138 ms |
| file read from disk | 146 ms | 147 ms | 162 ms | 236 ms | 147 ms |
| file decoded | 146 ms | 147 ms | 163 ms | 236 ms | 147 ms |
| document built | 146 ms | 148 ms | 163 ms | 236 ms | 147 ms |
| tokenizer attached to editor | 164 ms | 170 ms | 185 ms | 261 ms | — |
| tabs opened | 151 ms | 154 ms | 170 ms | 245 ms | 162 ms |
| built-in extensions registered | 298 ms | 297 ms | 309 ms | 370 ms | 219 ms |
| frame with file text | 164 ms | 168 ms | 183 ms | 259 ms | 176 ms |
| frame with highlighting | 271 ms | 270 ms | 281 ms | 343 ms | — |
| extension host up | 510 ms | 562 ms | 626 ms | 989 ms | 379 ms |
| startup complete | 285 ms | 284 ms | 296 ms | 357 ms | 206 ms |
| to text (black box) | 166 ms | 171 ms | 184 ms | 263 ms | 177 ms |
| to highlight (black box) | 271 ms | 270 ms | 282 ms | 343 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 3 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 33 ms | 14 ms | 9 ms | 7 ms | — | 4 ms | 3 ms |
| `medium` failed | 33 ms | 13 ms | 11 ms | 10 ms | — | 7 ms | 5 ms |
| `large` failed | 41 ms | 19 ms | 16 ms | 15 ms | — | 10 ms | 15 ms |
| `xlarge` failed | 54 ms | 29 ms | 25 ms | 26 ms | — | 13 ms | 96 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
