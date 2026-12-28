# File open benchmark

- Recorded: 2026-12-28T12:25:44.355Z, commit `015addc5ee43`, diode nightly-015addc
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 80 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **179 ms** | 123 ms | 203 ms | 321 ms | 13 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **176 ms** | 120 ms | 200 ms | 319 ms | 11 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **196 ms** | 140 ms | 220 ms | 334 ms | 10 ms | 332 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **285 ms** | 228 ms | 308 ms | 402 ms | 2 ms | 380 MB | 5 |
| `log500m` | 497 MB | 5295839 | **182 ms** | 126 ms | 206 ms | — (plaintext) | 15 ms | 354 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 8 ms | 7 ms | 7 ms | 10 ms | 6 ms |
| node ready (bootstrapComplete) | 85 ms | 83 ms | 86 ms | 90 ms | 79 ms |
| bundle executed (main:start) | 85 ms | 83 ms | 86 ms | 90 ms | 79 ms |
| config loaded | 108 ms | 104 ms | 109 ms | 117 ms | 97 ms |
| keybindings loaded | 109 ms | 106 ms | 111 ms | 118 ms | 100 ms |
| session state loaded | 109 ms | 106 ms | 111 ms | 118 ms | 100 ms |
| extensions scanned | 101 ms | 97 ms | 102 ms | 108 ms | 93 ms |
| themes ready | 114 ms | 110 ms | 115 ms | 122 ms | 106 ms |
| DI container created | 119 ms | 113 ms | 119 ms | 126 ms | 109 ms |
| workbench mounted | 164 ms | 158 ms | 163 ms | 168 ms | 150 ms |
| first frame | 164 ms | 158 ms | 163 ms | 168 ms | 150 ms |
| workbench activated | 172 ms | 167 ms | 171 ms | 175 ms | 159 ms |
| grammars preloaded | 177 ms | 172 ms | 176 ms | 181 ms | 161 ms |
| file read from disk | 181 ms | 176 ms | 192 ms | 276 ms | 171 ms |
| file decoded | 181 ms | 176 ms | 192 ms | 276 ms | 171 ms |
| document built | 181 ms | 176 ms | 192 ms | 277 ms | 172 ms |
| tokenizer attached to editor | 202 ms | 201 ms | 221 ms | 309 ms | — |
| tabs opened | 185 ms | 182 ms | 201 ms | 289 ms | 190 ms |
| built-in extensions registered | 357 ms | 358 ms | 372 ms | 435 ms | 261 ms |
| frame with file text | 201 ms | 199 ms | 219 ms | 307 ms | 206 ms |
| frame with highlighting | 320 ms | 319 ms | 334 ms | 402 ms | — |
| extension host up | 622 ms | 662 ms | 709 ms | 1119 ms | 476 ms |
| startup complete | 339 ms | 340 ms | 354 ms | 419 ms | 244 ms |
| to text (black box) | 203 ms | 200 ms | 220 ms | 308 ms | 206 ms |
| to highlight (black box) | 321 ms | 319 ms | 334 ms | 402 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 3 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 37 ms | 17 ms | 14 ms | 11 ms | — | 8 ms | 4 ms |
| `medium` failed | 34 ms | 17 ms | 13 ms | 11 ms | — | 12 ms | 7 ms |
| `large` failed | 52 ms | 31 ms | 23 ms | 24 ms | — | 15 ms | 17 ms |
| `xlarge` failed | 31 ms | 44 ms | 27 ms | 31 ms | — | 17 ms | 73 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
