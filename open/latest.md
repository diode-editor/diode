# File open benchmark

- Recorded: 2027-01-01T05:01:17.425Z, commit `7bf3b2b33355`, diode nightly-7bf3b2b
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 27 ms; binary floor (`diode --version` over PTY, median): 78 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **177 ms** | 125 ms | 204 ms | 322 ms | 8 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **179 ms** | 128 ms | 206 ms | 326 ms | 8 ms | 321 MB | 11 |
| `large` | 1.3 MB | 20000 | **198 ms** | 147 ms | 225 ms | 346 ms | 12 ms | 334 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **286 ms** | 235 ms | 313 ms | 415 ms | 4 ms | 381 MB | 5 |
| `log500m` | 497 MB | 5295839 | **190 ms** | 138 ms | 217 ms | — (plaintext) | 5 ms | 363 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 78 ms | 80 ms | 84 ms | 89 ms | 78 ms |
| bundle executed (main:start) | 78 ms | 80 ms | 84 ms | 89 ms | 78 ms |
| config loaded | 102 ms | 105 ms | 109 ms | 115 ms | 100 ms |
| keybindings loaded | 103 ms | 107 ms | 111 ms | 115 ms | 102 ms |
| session state loaded | 103 ms | 107 ms | 111 ms | 115 ms | 102 ms |
| extensions scanned | 95 ms | 98 ms | 101 ms | 103 ms | 94 ms |
| themes ready | 109 ms | 112 ms | 115 ms | 119 ms | 107 ms |
| DI container created | 112 ms | 116 ms | 119 ms | 123 ms | 112 ms |
| workbench mounted | 163 ms | 161 ms | 166 ms | 172 ms | 157 ms |
| first frame | 163 ms | 161 ms | 166 ms | 172 ms | 157 ms |
| workbench activated | 171 ms | 169 ms | 173 ms | 180 ms | 165 ms |
| grammars preloaded | 177 ms | 174 ms | 178 ms | 186 ms | 168 ms |
| file read from disk | 179 ms | 179 ms | 193 ms | 285 ms | 178 ms |
| file decoded | 179 ms | 179 ms | 193 ms | 285 ms | 178 ms |
| document built | 180 ms | 179 ms | 193 ms | 285 ms | 178 ms |
| tokenizer attached to editor | 204 ms | 205 ms | 224 ms | 314 ms | — |
| tabs opened | 185 ms | 186 ms | 202 ms | 296 ms | 199 ms |
| built-in extensions registered | 355 ms | 362 ms | 382 ms | 449 ms | 274 ms |
| frame with file text | 203 ms | 203 ms | 222 ms | 312 ms | 217 ms |
| frame with highlighting | 322 ms | 326 ms | 346 ms | 415 ms | — |
| extension host up | 618 ms | 652 ms | 746 ms | 1147 ms | 479 ms |
| startup complete | 338 ms | 345 ms | 365 ms | 432 ms | 254 ms |
| to text (black box) | 204 ms | 206 ms | 225 ms | 313 ms | 217 ms |
| to highlight (black box) | 322 ms | 326 ms | 346 ms | 415 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 3 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 37 ms | 16 ms | 13 ms | 11 ms | — | 8 ms | 4 ms |
| `medium` failed | 38 ms | 15 ms | 13 ms | 12 ms | — | 7 ms | 9 ms |
| `large` failed | 36 ms | 27 ms | 25 ms | 22 ms | — | 19 ms | 19 ms |
| `xlarge` failed | 36 ms | 33 ms | 25 ms | 27 ms | — | 15 ms | 76 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
