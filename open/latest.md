# File open benchmark

- Recorded: 2026-12-23T07:11:37.327Z, commit `7db722c05a89`, diode nightly-7db722c
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 76 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **169 ms** | 118 ms | 194 ms | 317 ms | 6 ms | 313 MB | 11 |
| `medium` | 126.7 KB | 2000 | **174 ms** | 123 ms | 199 ms | 327 ms | 10 ms | 316 MB | 11 |
| `large` | 1.3 MB | 20000 | **196 ms** | 144 ms | 220 ms | 340 ms | 10 ms | 332 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **286 ms** | 235 ms | 311 ms | 413 ms | 5 ms | 378 MB | 5 |
| `log500m` | 497 MB | 5295839 | **188 ms** | 137 ms | 213 ms | — (plaintext) | 5 ms | 336 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 79 ms | 79 ms | 78 ms | 89 ms | 74 ms |
| bundle executed (main:start) | 79 ms | 79 ms | 78 ms | 89 ms | 74 ms |
| config loaded | 101 ms | 103 ms | 97 ms | 109 ms | 92 ms |
| keybindings loaded | 103 ms | 104 ms | 97 ms | 112 ms | 92 ms |
| session state loaded | 103 ms | 104 ms | 97 ms | 113 ms | 92 ms |
| extensions scanned | 93 ms | 96 ms | 92 ms | 103 ms | 87 ms |
| themes ready | 107 ms | 109 ms | 104 ms | 117 ms | 98 ms |
| DI container created | 111 ms | 114 ms | 108 ms | 120 ms | 102 ms |
| workbench mounted | 156 ms | 157 ms | 162 ms | 167 ms | 155 ms |
| first frame | 156 ms | 157 ms | 162 ms | 167 ms | 155 ms |
| workbench activated | 163 ms | 164 ms | 169 ms | 174 ms | 162 ms |
| grammars preloaded | 168 ms | 169 ms | 175 ms | 180 ms | 165 ms |
| file read from disk | 171 ms | 174 ms | 191 ms | 280 ms | 178 ms |
| file decoded | 171 ms | 174 ms | 191 ms | 280 ms | 178 ms |
| document built | 171 ms | 174 ms | 192 ms | 281 ms | 178 ms |
| tokenizer attached to editor | 193 ms | 198 ms | 220 ms | 311 ms | — |
| tabs opened | 176 ms | 180 ms | 201 ms | 291 ms | 197 ms |
| built-in extensions registered | 351 ms | 362 ms | 374 ms | 445 ms | 267 ms |
| frame with file text | 192 ms | 196 ms | 218 ms | 309 ms | 211 ms |
| frame with highlighting | 317 ms | 327 ms | 340 ms | 413 ms | — |
| extension host up | 603 ms | 654 ms | 720 ms | 1145 ms | 469 ms |
| startup complete | 335 ms | 346 ms | 358 ms | 429 ms | 250 ms |
| to text (black box) | 194 ms | 199 ms | 220 ms | 311 ms | 213 ms |
| to highlight (black box) | 317 ms | 327 ms | 340 ms | 413 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 3 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 38 ms | 16 ms | 11 ms | 9 ms | — | 8 ms | 4 ms |
| `medium` failed | 33 ms | 20 ms | 11 ms | 10 ms | — | 8 ms | 6 ms |
| `large` failed | 35 ms | 22 ms | 23 ms | 27 ms | — | 18 ms | 25 ms |
| `xlarge` failed | 30 ms | 27 ms | 20 ms | 20 ms | — | 15 ms | 81 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
