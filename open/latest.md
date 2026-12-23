# File open benchmark

- Recorded: 2026-12-23T06:17:07.654Z, commit `181128133dac`, diode nightly-1811281
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **181 ms** | 130 ms | 204 ms | 331 ms | 16 ms | 312 MB | 11 |
| `medium` | 126.7 KB | 2000 | **184 ms** | 133 ms | 208 ms | 332 ms | 7 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **202 ms** | 151 ms | 226 ms | 347 ms | 6 ms | 330 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **303 ms** | 252 ms | 327 ms | 420 ms | 10 ms | 376 MB | 5 |
| `log500m` | 497 MB | 5295839 | **196 ms** | 145 ms | 220 ms | — (plaintext) | 7 ms | 350 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 6 ms | 8 ms | 6 ms |
| node ready (bootstrapComplete) | 80 ms | 82 ms | 83 ms | 95 ms | 76 ms |
| bundle executed (main:start) | 80 ms | 82 ms | 83 ms | 95 ms | 76 ms |
| config loaded | 105 ms | 107 ms | 107 ms | 118 ms | 98 ms |
| keybindings loaded | 106 ms | 109 ms | 110 ms | 119 ms | 101 ms |
| session state loaded | 106 ms | 109 ms | 110 ms | 119 ms | 101 ms |
| extensions scanned | 98 ms | 99 ms | 100 ms | 111 ms | 93 ms |
| themes ready | 110 ms | 113 ms | 114 ms | 126 ms | 106 ms |
| DI container created | 114 ms | 117 ms | 118 ms | 130 ms | 109 ms |
| workbench mounted | 161 ms | 164 ms | 168 ms | 187 ms | 156 ms |
| first frame | 161 ms | 164 ms | 168 ms | 187 ms | 156 ms |
| workbench activated | 168 ms | 171 ms | 176 ms | 195 ms | 163 ms |
| grammars preloaded | 174 ms | 177 ms | 182 ms | 201 ms | 166 ms |
| file read from disk | 177 ms | 181 ms | 195 ms | 294 ms | 178 ms |
| file decoded | 177 ms | 181 ms | 195 ms | 294 ms | 178 ms |
| document built | 177 ms | 181 ms | 196 ms | 295 ms | 178 ms |
| tokenizer attached to editor | 202 ms | 208 ms | 225 ms | 326 ms | — |
| tabs opened | 184 ms | 189 ms | 206 ms | 306 ms | 200 ms |
| built-in extensions registered | 371 ms | 373 ms | 384 ms | 457 ms | 286 ms |
| frame with file text | 201 ms | 206 ms | 223 ms | 324 ms | 220 ms |
| frame with highlighting | 328 ms | 332 ms | 347 ms | 420 ms | — |
| extension host up | 641 ms | 702 ms | 770 ms | 1207 ms | 485 ms |
| startup complete | 356 ms | 359 ms | 369 ms | 442 ms | 265 ms |
| to text (black box) | 204 ms | 208 ms | 226 ms | 327 ms | 220 ms |
| to highlight (black box) | 331 ms | 332 ms | 347 ms | 420 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 3 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 39 ms | 15 ms | 13 ms | 13 ms | — | 8 ms | 4 ms |
| `medium` failed | 31 ms | 15 ms | 13 ms | 13 ms | — | 9 ms | 6 ms |
| `large` failed | 36 ms | 31 ms | 21 ms | 27 ms | — | 18 ms | 20 ms |
| `xlarge` failed | 33 ms | 23 ms | 21 ms | 22 ms | — | 17 ms | 91 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
