# File open benchmark

- Recorded: 2026-12-14T00:54:53.480Z, commit `681558963acd`, diode nightly-6815589
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 19 ms; binary floor (`diode --version` over PTY, median): 64 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **152 ms** | 108 ms | 172 ms | 261 ms | 8 ms | 303 MB | 11 |
| `medium` | 126.7 KB | 2000 | **152 ms** | 108 ms | 172 ms | 264 ms | 4 ms | 307 MB | 11 |
| `large` | 1.3 MB | 20000 | **156 ms** | 112 ms | 176 ms | 270 ms | 4 ms | 319 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **241 ms** | 197 ms | 260 ms | 338 ms | 7 ms | 373 MB | 5 |
| `log500m` | 497 MB | 5295839 | **154 ms** | 110 ms | 173 ms | — (plaintext) | 7 ms | 346 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 7 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 70 ms | 70 ms | 72 ms | 86 ms | 65 ms |
| bundle executed (main:start) | 71 ms | 70 ms | 72 ms | 86 ms | 65 ms |
| config loaded | 90 ms | 88 ms | 93 ms | 103 ms | 85 ms |
| keybindings loaded | 90 ms | 88 ms | 94 ms | 106 ms | 85 ms |
| session state loaded | 90 ms | 88 ms | 94 ms | 106 ms | 85 ms |
| extensions scanned | 83 ms | 82 ms | 85 ms | 100 ms | 80 ms |
| themes ready | 95 ms | 95 ms | 97 ms | 109 ms | 90 ms |
| DI container created | 98 ms | 99 ms | 100 ms | 112 ms | 92 ms |
| workbench mounted | 141 ms | 136 ms | 135 ms | 151 ms | 128 ms |
| first frame | 141 ms | 136 ms | 135 ms | 151 ms | 128 ms |
| workbench activated | 146 ms | 143 ms | 140 ms | 157 ms | 134 ms |
| grammars preloaded | 151 ms | 147 ms | 144 ms | 161 ms | 136 ms |
| file read from disk | 153 ms | 151 ms | 155 ms | 234 ms | 144 ms |
| file decoded | 153 ms | 151 ms | 156 ms | 234 ms | 145 ms |
| document built | 153 ms | 151 ms | 156 ms | 234 ms | 145 ms |
| tokenizer attached to editor | 171 ms | 172 ms | 177 ms | 261 ms | — |
| tabs opened | 158 ms | 156 ms | 162 ms | 243 ms | 161 ms |
| built-in extensions registered | 288 ms | 291 ms | 298 ms | 364 ms | 216 ms |
| frame with file text | 170 ms | 170 ms | 175 ms | 259 ms | 173 ms |
| frame with highlighting | 261 ms | 264 ms | 270 ms | 338 ms | — |
| extension host up | 506 ms | 553 ms | 615 ms | 974 ms | 379 ms |
| startup complete | 279 ms | 282 ms | 290 ms | 354 ms | 205 ms |
| to text (black box) | 172 ms | 172 ms | 176 ms | 260 ms | 173 ms |
| to highlight (black box) | 261 ms | 264 ms | 270 ms | 338 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 2 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 33 ms | 12 ms | 11 ms | 8 ms | — | 7 ms | 3 ms |
| `medium` failed | 30 ms | 13 ms | 11 ms | 10 ms | — | 6 ms | 5 ms |
| `large` failed | 30 ms | 27 ms | 23 ms | 22 ms | — | 16 ms | 14 ms |
| `xlarge` failed | 34 ms | 26 ms | 17 ms | 18 ms | — | 12 ms | 64 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
