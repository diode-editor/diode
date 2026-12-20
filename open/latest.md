# File open benchmark

- Recorded: 2026-12-20T17:23:28.974Z, commit `ef1519680c77`, diode nightly-ef15196
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 21 ms; binary floor (`diode --version` over PTY, median): 66 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **150 ms** | 104 ms | 171 ms | 267 ms | 7 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **155 ms** | 109 ms | 175 ms | 269 ms | 6 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **164 ms** | 119 ms | 185 ms | 280 ms | 4 ms | 331 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **252 ms** | 207 ms | 273 ms | 354 ms | 2 ms | 379 MB | 5 |
| `log500m` | 497 MB | 5295839 | **166 ms** | 121 ms | 187 ms | — (plaintext) | 6 ms | 367 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 69 ms | 72 ms | 75 ms | 92 ms | 66 ms |
| bundle executed (main:start) | 69 ms | 72 ms | 75 ms | 92 ms | 66 ms |
| config loaded | 93 ms | 94 ms | 95 ms | 114 ms | 89 ms |
| keybindings loaded | 93 ms | 95 ms | 97 ms | 117 ms | 89 ms |
| session state loaded | 93 ms | 95 ms | 97 ms | 117 ms | 89 ms |
| extensions scanned | 87 ms | 86 ms | 91 ms | 108 ms | 86 ms |
| themes ready | 96 ms | 99 ms | 100 ms | 121 ms | 93 ms |
| DI container created | 100 ms | 102 ms | 103 ms | 124 ms | 96 ms |
| workbench mounted | 138 ms | 139 ms | 139 ms | 161 ms | 136 ms |
| first frame | 138 ms | 139 ms | 139 ms | 161 ms | 136 ms |
| workbench activated | 144 ms | 145 ms | 145 ms | 166 ms | 143 ms |
| grammars preloaded | 148 ms | 150 ms | 149 ms | 171 ms | 144 ms |
| file read from disk | 150 ms | 154 ms | 162 ms | 250 ms | 153 ms |
| file decoded | 150 ms | 154 ms | 162 ms | 250 ms | 153 ms |
| document built | 151 ms | 154 ms | 162 ms | 250 ms | 153 ms |
| tokenizer attached to editor | 171 ms | 175 ms | 185 ms | 276 ms | — |
| tabs opened | 155 ms | 159 ms | 169 ms | 259 ms | 171 ms |
| built-in extensions registered | 300 ms | 302 ms | 310 ms | 384 ms | 233 ms |
| frame with file text | 170 ms | 173 ms | 183 ms | 272 ms | 184 ms |
| frame with highlighting | 267 ms | 268 ms | 279 ms | 354 ms | — |
| extension host up | 520 ms | 570 ms | 635 ms | 998 ms | 395 ms |
| startup complete | 289 ms | 288 ms | 299 ms | 372 ms | 220 ms |
| to text (black box) | 171 ms | 175 ms | 185 ms | 273 ms | 187 ms |
| to highlight (black box) | 267 ms | 269 ms | 280 ms | 354 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 2 ms | 1 ms | 3 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 32 ms | 15 ms | 10 ms | 9 ms | — | 7 ms | 3 ms |
| `medium` failed | 31 ms | 16 ms | 10 ms | 11 ms | — | 7 ms | 5 ms |
| `large` failed | 28 ms | 21 ms | 20 ms | 21 ms | — | 14 ms | 14 ms |
| `xlarge` failed | 49 ms | 39 ms | 23 ms | 24 ms | — | 15 ms | 63 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
