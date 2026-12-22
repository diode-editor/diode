# File open benchmark

- Recorded: 2026-12-22T07:49:05.915Z, commit `441935b74076`, diode nightly-441935b
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 23 ms; binary floor (`diode --version` over PTY, median): 74 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **173 ms** | 122 ms | 196 ms | 314 ms | 8 ms | 311 MB | 11 |
| `medium` | 126.7 KB | 2000 | **179 ms** | 128 ms | 202 ms | 320 ms | 7 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **194 ms** | 143 ms | 217 ms | 335 ms | 16 ms | 330 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **280 ms** | 229 ms | 304 ms | 402 ms | 7 ms | 378 MB | 5 |
| `log500m` | 497 MB | 5295839 | **191 ms** | 140 ms | 215 ms | — (plaintext) | 2 ms | 354 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 6 ms | 7 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 77 ms | 77 ms | 79 ms | 87 ms | 76 ms |
| bundle executed (main:start) | 77 ms | 77 ms | 79 ms | 87 ms | 76 ms |
| config loaded | 100 ms | 101 ms | 105 ms | 107 ms | 100 ms |
| keybindings loaded | 102 ms | 103 ms | 105 ms | 110 ms | 103 ms |
| session state loaded | 103 ms | 103 ms | 105 ms | 111 ms | 104 ms |
| extensions scanned | 95 ms | 94 ms | 95 ms | 102 ms | 95 ms |
| themes ready | 108 ms | 107 ms | 109 ms | 115 ms | 108 ms |
| DI container created | 111 ms | 111 ms | 113 ms | 118 ms | 111 ms |
| workbench mounted | 157 ms | 158 ms | 158 ms | 163 ms | 156 ms |
| first frame | 156 ms | 158 ms | 158 ms | 163 ms | 156 ms |
| workbench activated | 164 ms | 165 ms | 166 ms | 171 ms | 163 ms |
| grammars preloaded | 169 ms | 172 ms | 171 ms | 177 ms | 166 ms |
| file read from disk | 171 ms | 175 ms | 184 ms | 273 ms | 177 ms |
| file decoded | 171 ms | 175 ms | 184 ms | 273 ms | 177 ms |
| document built | 171 ms | 175 ms | 185 ms | 273 ms | 177 ms |
| tokenizer attached to editor | 194 ms | 202 ms | 214 ms | 304 ms | — |
| tabs opened | 177 ms | 183 ms | 194 ms | 283 ms | 199 ms |
| built-in extensions registered | 348 ms | 351 ms | 370 ms | 433 ms | 270 ms |
| frame with file text | 193 ms | 200 ms | 212 ms | 302 ms | 214 ms |
| frame with highlighting | 314 ms | 320 ms | 335 ms | 402 ms | — |
| extension host up | 602 ms | 633 ms | 728 ms | 1148 ms | 465 ms |
| startup complete | 334 ms | 336 ms | 353 ms | 418 ms | 252 ms |
| to text (black box) | 196 ms | 202 ms | 217 ms | 304 ms | 215 ms |
| to highlight (black box) | 314 ms | 320 ms | 335 ms | 402 ms | — |
| gap black − white (text) | 3 ms | 2 ms | 1 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 37 ms | 13 ms | 13 ms | 13 ms | — | 11 ms | 4 ms |
| `medium` failed | 32 ms | 21 ms | 12 ms | 10 ms | — | 9 ms | 7 ms |
| `large` failed | 30 ms | 23 ms | 19 ms | 27 ms | — | 17 ms | 16 ms |
| `xlarge` failed | 33 ms | 38 ms | 22 ms | 16 ms | — | 16 ms | 88 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
