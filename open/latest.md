# File open benchmark

- Recorded: 2026-12-29T00:49:51.846Z, commit `54b3ce0e8d15`, diode nightly-54b3ce0
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 21 ms; binary floor (`diode --version` over PTY, median): 64 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **146 ms** | 103 ms | 167 ms | 261 ms | 11 ms | 317 MB | 11 |
| `medium` | 126.7 KB | 2000 | **153 ms** | 109 ms | 174 ms | 266 ms | 5 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **166 ms** | 122 ms | 186 ms | 284 ms | 12 ms | 333 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **237 ms** | 193 ms | 257 ms | 335 ms | 14 ms | 385 MB | 5 |
| `log500m` | 497 MB | 5295839 | **168 ms** | 124 ms | 189 ms | — (plaintext) | 2 ms | 353 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 69 ms | 72 ms | 75 ms | 77 ms | 67 ms |
| bundle executed (main:start) | 69 ms | 73 ms | 75 ms | 77 ms | 67 ms |
| config loaded | 89 ms | 92 ms | 94 ms | 100 ms | 89 ms |
| keybindings loaded | 92 ms | 93 ms | 96 ms | 100 ms | 89 ms |
| session state loaded | 92 ms | 93 ms | 96 ms | 100 ms | 89 ms |
| extensions scanned | 84 ms | 85 ms | 87 ms | 93 ms | 81 ms |
| themes ready | 96 ms | 97 ms | 100 ms | 104 ms | 93 ms |
| DI container created | 99 ms | 100 ms | 103 ms | 107 ms | 98 ms |
| workbench mounted | 134 ms | 138 ms | 141 ms | 152 ms | 136 ms |
| first frame | 134 ms | 138 ms | 141 ms | 151 ms | 136 ms |
| workbench activated | 140 ms | 144 ms | 147 ms | 159 ms | 142 ms |
| grammars preloaded | 145 ms | 148 ms | 151 ms | 163 ms | 145 ms |
| file read from disk | 147 ms | 151 ms | 162 ms | 233 ms | 154 ms |
| file decoded | 147 ms | 151 ms | 162 ms | 233 ms | 154 ms |
| document built | 147 ms | 152 ms | 162 ms | 233 ms | 154 ms |
| tokenizer attached to editor | 166 ms | 172 ms | 187 ms | 259 ms | — |
| tabs opened | 151 ms | 158 ms | 169 ms | 244 ms | 174 ms |
| built-in extensions registered | 291 ms | 299 ms | 315 ms | 365 ms | 235 ms |
| frame with file text | 165 ms | 170 ms | 185 ms | 257 ms | 188 ms |
| frame with highlighting | 261 ms | 267 ms | 284 ms | 335 ms | — |
| extension host up | 518 ms | 567 ms | 642 ms | 984 ms | 404 ms |
| startup complete | 279 ms | 285 ms | 302 ms | 352 ms | 222 ms |
| to text (black box) | 167 ms | 174 ms | 186 ms | 257 ms | 189 ms |
| to highlight (black box) | 261 ms | 266 ms | 284 ms | 335 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 2 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 30 ms | 19 ms | 10 ms | 9 ms | — | 5 ms | 3 ms |
| `medium` failed | 33 ms | 14 ms | 12 ms | 8 ms | — | 6 ms | 5 ms |
| `large` failed | 38 ms | 27 ms | 19 ms | 23 ms | — | 20 ms | 14 ms |
| `xlarge` failed | 33 ms | 23 ms | 29 ms | 20 ms | — | 15 ms | 66 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
