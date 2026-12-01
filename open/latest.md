# File open benchmark

- Recorded: 2026-12-01T11:07:14.809Z, commit `79cf69276d79`, diode nightly-79cf692
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 74 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **178 ms** | 130 ms | 204 ms | 323 ms | 10 ms | 299 MB | 11 |
| `medium` | 126.7 KB | 2000 | **185 ms** | 137 ms | 211 ms | 336 ms | 17 ms | 305 MB | 11 |
| `large` | 1.3 MB | 20000 | **196 ms** | 148 ms | 222 ms | 342 ms | 8 ms | 317 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **292 ms** | 244 ms | 318 ms | 421 ms | 14 ms | 364 MB | 5 |
| `log500m` | 497 MB | 5295839 | **192 ms** | 144 ms | 218 ms | — (plaintext) | 3 ms | 343 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 7 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 78 ms | 79 ms | 81 ms | 94 ms | 73 ms |
| bundle executed (main:start) | 78 ms | 79 ms | 81 ms | 94 ms | 73 ms |
| config loaded | 102 ms | 106 ms | 103 ms | 119 ms | 96 ms |
| keybindings loaded | 102 ms | 106 ms | 103 ms | 119 ms | 97 ms |
| session state loaded | 103 ms | 106 ms | 103 ms | 119 ms | 97 ms |
| extensions scanned | 95 ms | 99 ms | 96 ms | 114 ms | 90 ms |
| themes ready | 109 ms | 111 ms | 109 ms | 124 ms | 103 ms |
| DI container created | 113 ms | 115 ms | 114 ms | 127 ms | 108 ms |
| workbench mounted | 163 ms | 166 ms | 165 ms | 175 ms | 155 ms |
| first frame | 163 ms | 165 ms | 165 ms | 175 ms | 155 ms |
| workbench activated | 171 ms | 174 ms | 173 ms | 182 ms | 162 ms |
| grammars preloaded | 177 ms | 179 ms | 179 ms | 188 ms | 165 ms |
| file read from disk | 180 ms | 184 ms | 194 ms | 288 ms | 177 ms |
| file decoded | 180 ms | 184 ms | 194 ms | 288 ms | 177 ms |
| document built | 181 ms | 185 ms | 194 ms | 288 ms | 178 ms |
| tokenizer attached to editor | 203 ms | 212 ms | 222 ms | 320 ms | — |
| tabs opened | 185 ms | 193 ms | 204 ms | 300 ms | 200 ms |
| built-in extensions registered | 358 ms | 374 ms | 379 ms | 455 ms | 275 ms |
| frame with file text | 202 ms | 210 ms | 220 ms | 318 ms | 217 ms |
| frame with highlighting | 323 ms | 336 ms | 342 ms | 421 ms | — |
| extension host up | 635 ms | 702 ms | 768 ms | 1184 ms | 478 ms |
| startup complete | 345 ms | 361 ms | 367 ms | 442 ms | 261 ms |
| to text (black box) | 204 ms | 211 ms | 222 ms | 318 ms | 218 ms |
| to highlight (black box) | 323 ms | 336 ms | 342 ms | 421 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 2 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 32 ms | 16 ms | 14 ms | 12 ms | — | 10 ms | 4 ms |
| `medium` failed | 35 ms | 19 ms | 12 ms | 18 ms | — | 13 ms | 7 ms |
| `large` failed | 38 ms | 24 ms | 22 ms | 21 ms | — | 17 ms | 19 ms |
| `xlarge` failed | 33 ms | 48 ms | 26 ms | 22 ms | — | 18 ms | 95 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
