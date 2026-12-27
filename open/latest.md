# File open benchmark

- Recorded: 2026-12-27T22:38:28.792Z, commit `71e6aeb39fb8`, diode nightly-71e6aeb
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 28 ms; binary floor (`diode --version` over PTY, median): 82 ms; for reference `node --version`: 6 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **196 ms** | 143 ms | 225 ms | 348 ms | 17 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **196 ms** | 143 ms | 225 ms | 354 ms | 9 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **216 ms** | 163 ms | 245 ms | 370 ms | 7 ms | 332 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **315 ms** | 262 ms | 344 ms | 443 ms | 20 ms | 379 MB | 5 |
| `log500m` | 497 MB | 5295839 | **213 ms** | 159 ms | 241 ms | — (plaintext) | 3 ms | 345 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 8 ms | 8 ms | 10 ms | 6 ms |
| node ready (bootstrapComplete) | 87 ms | 88 ms | 88 ms | 104 ms | 81 ms |
| bundle executed (main:start) | 88 ms | 88 ms | 88 ms | 104 ms | 81 ms |
| config loaded | 117 ms | 117 ms | 117 ms | 138 ms | 110 ms |
| keybindings loaded | 118 ms | 117 ms | 117 ms | 138 ms | 110 ms |
| session state loaded | 118 ms | 117 ms | 117 ms | 138 ms | 110 ms |
| extensions scanned | 107 ms | 108 ms | 107 ms | 129 ms | 100 ms |
| themes ready | 123 ms | 122 ms | 124 ms | 143 ms | 116 ms |
| DI container created | 128 ms | 127 ms | 128 ms | 147 ms | 120 ms |
| workbench mounted | 180 ms | 177 ms | 178 ms | 197 ms | 173 ms |
| first frame | 180 ms | 177 ms | 178 ms | 197 ms | 173 ms |
| workbench activated | 188 ms | 186 ms | 186 ms | 206 ms | 181 ms |
| grammars preloaded | 196 ms | 191 ms | 193 ms | 211 ms | 183 ms |
| file read from disk | 199 ms | 195 ms | 211 ms | 310 ms | 199 ms |
| file decoded | 199 ms | 195 ms | 211 ms | 310 ms | 199 ms |
| document built | 200 ms | 196 ms | 212 ms | 310 ms | 200 ms |
| tokenizer attached to editor | 224 ms | 226 ms | 245 ms | 345 ms | — |
| tabs opened | 204 ms | 203 ms | 223 ms | 323 ms | 223 ms |
| built-in extensions registered | 392 ms | 393 ms | 409 ms | 481 ms | 310 ms |
| frame with file text | 223 ms | 224 ms | 243 ms | 343 ms | 241 ms |
| frame with highlighting | 348 ms | 354 ms | 370 ms | 442 ms | — |
| extension host up | 684 ms | 739 ms | 841 ms | 1257 ms | 526 ms |
| startup complete | 376 ms | 377 ms | 392 ms | 465 ms | 290 ms |
| to text (black box) | 225 ms | 225 ms | 245 ms | 344 ms | 241 ms |
| to highlight (black box) | 348 ms | 354 ms | 370 ms | 443 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 40 ms | 22 ms | 14 ms | 15 ms | — | 8 ms | 4 ms |
| `medium` failed | 35 ms | 21 ms | 14 ms | 13 ms | — | 9 ms | 10 ms |
| `large` failed | 37 ms | 29 ms | 25 ms | 23 ms | — | 17 ms | 16 ms |
| `xlarge` failed | 31 ms | 27 ms | 29 ms | 35 ms | — | 16 ms | 92 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
