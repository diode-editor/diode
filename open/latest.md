# File open benchmark

- Recorded: 2026-12-26T20:05:06.508Z, commit `bba68895e20e`, diode nightly-bba6889
- Machine: Intel(R) Xeon(R) Platinum 8370C CPU @ 2.80GHz (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 23 ms; binary floor (`diode --version` over PTY, median): 72 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **174 ms** | 125 ms | 197 ms | 321 ms | 13 ms | 313 MB | 11 |
| `medium` | 126.7 KB | 2000 | **177 ms** | 128 ms | 200 ms | 324 ms | 6 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **201 ms** | 152 ms | 224 ms | 347 ms | 10 ms | 330 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **286 ms** | 236 ms | 309 ms | 405 ms | 21 ms | 376 MB | 5 |
| `log500m` | 497 MB | 5295839 | **192 ms** | 142 ms | 215 ms | — (plaintext) | 4 ms | 350 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 76 ms | 76 ms | 78 ms | 91 ms | 76 ms |
| bundle executed (main:start) | 76 ms | 76 ms | 78 ms | 92 ms | 76 ms |
| config loaded | 98 ms | 102 ms | 102 ms | 115 ms | 99 ms |
| keybindings loaded | 100 ms | 104 ms | 105 ms | 115 ms | 103 ms |
| session state loaded | 100 ms | 104 ms | 105 ms | 115 ms | 103 ms |
| extensions scanned | 91 ms | 94 ms | 95 ms | 108 ms | 92 ms |
| themes ready | 106 ms | 109 ms | 110 ms | 121 ms | 108 ms |
| DI container created | 109 ms | 112 ms | 113 ms | 125 ms | 111 ms |
| workbench mounted | 160 ms | 158 ms | 165 ms | 172 ms | 154 ms |
| first frame | 160 ms | 157 ms | 165 ms | 172 ms | 154 ms |
| workbench activated | 167 ms | 164 ms | 173 ms | 180 ms | 161 ms |
| grammars preloaded | 173 ms | 170 ms | 179 ms | 186 ms | 164 ms |
| file read from disk | 176 ms | 174 ms | 196 ms | 281 ms | 177 ms |
| file decoded | 176 ms | 174 ms | 196 ms | 281 ms | 177 ms |
| document built | 176 ms | 175 ms | 196 ms | 281 ms | 177 ms |
| tokenizer attached to editor | 197 ms | 200 ms | 226 ms | 309 ms | — |
| tabs opened | 181 ms | 181 ms | 205 ms | 291 ms | 197 ms |
| built-in extensions registered | 357 ms | 360 ms | 380 ms | 436 ms | 272 ms |
| frame with file text | 196 ms | 198 ms | 224 ms | 308 ms | 214 ms |
| frame with highlighting | 321 ms | 324 ms | 347 ms | 404 ms | — |
| extension host up | 609 ms | 670 ms | 756 ms | 1160 ms | 475 ms |
| startup complete | 338 ms | 345 ms | 365 ms | 422 ms | 256 ms |
| to text (black box) | 197 ms | 200 ms | 224 ms | 309 ms | 215 ms |
| to highlight (black box) | 321 ms | 324 ms | 347 ms | 405 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 2 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 34 ms | 17 ms | 14 ms | 11 ms | — | 7 ms | 4 ms |
| `medium` failed | 34 ms | 16 ms | 14 ms | 10 ms | — | 9 ms | 6 ms |
| `large` failed | 35 ms | 23 ms | 19 ms | 26 ms | — | 17 ms | 20 ms |
| `xlarge` failed | 35 ms | 37 ms | 31 ms | 30 ms | — | 17 ms | 90 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
