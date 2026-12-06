# File open benchmark

- Recorded: 2026-12-06T17:58:32.289Z, commit `e4b0c9715881`, diode nightly-e4b0c97
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 80 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **177 ms** | 121 ms | 201 ms | 319 ms | 7 ms | 302 MB | 11 |
| `medium` | 126.7 KB | 2000 | **184 ms** | 128 ms | 208 ms | 325 ms | 8 ms | 307 MB | 11 |
| `large` | 1.3 MB | 20000 | **199 ms** | 143 ms | 223 ms | 344 ms | 10 ms | 320 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **282 ms** | 227 ms | 306 ms | 409 ms | 6 ms | 362 MB | 5 |
| `log500m` | 497 MB | 5295839 | **194 ms** | 139 ms | 218 ms | — (plaintext) | 6 ms | 337 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 8 ms | 6 ms | 7 ms | 10 ms | 6 ms |
| node ready (bootstrapComplete) | 84 ms | 84 ms | 89 ms | 98 ms | 79 ms |
| bundle executed (main:start) | 84 ms | 84 ms | 89 ms | 98 ms | 79 ms |
| config loaded | 109 ms | 107 ms | 112 ms | 117 ms | 106 ms |
| keybindings loaded | 110 ms | 107 ms | 112 ms | 117 ms | 106 ms |
| session state loaded | 110 ms | 107 ms | 113 ms | 117 ms | 106 ms |
| extensions scanned | 100 ms | 99 ms | 104 ms | 111 ms | 97 ms |
| themes ready | 115 ms | 113 ms | 118 ms | 123 ms | 112 ms |
| DI container created | 119 ms | 117 ms | 121 ms | 128 ms | 116 ms |
| workbench mounted | 161 ms | 163 ms | 173 ms | 183 ms | 160 ms |
| first frame | 161 ms | 163 ms | 173 ms | 183 ms | 160 ms |
| workbench activated | 168 ms | 171 ms | 180 ms | 190 ms | 168 ms |
| grammars preloaded | 174 ms | 176 ms | 185 ms | 195 ms | 170 ms |
| file read from disk | 176 ms | 180 ms | 198 ms | 277 ms | 180 ms |
| file decoded | 176 ms | 180 ms | 199 ms | 277 ms | 180 ms |
| document built | 177 ms | 181 ms | 199 ms | 277 ms | 180 ms |
| tokenizer attached to editor | 200 ms | 207 ms | 225 ms | 308 ms | — |
| tabs opened | 181 ms | 188 ms | 207 ms | 287 ms | 201 ms |
| built-in extensions registered | 354 ms | 362 ms | 376 ms | 443 ms | 270 ms |
| frame with file text | 199 ms | 205 ms | 223 ms | 305 ms | 218 ms |
| frame with highlighting | 319 ms | 325 ms | 344 ms | 409 ms | — |
| extension host up | 630 ms | 683 ms | 762 ms | 1169 ms | 465 ms |
| startup complete | 342 ms | 350 ms | 365 ms | 429 ms | 255 ms |
| to text (black box) | 201 ms | 208 ms | 223 ms | 306 ms | 218 ms |
| to highlight (black box) | 319 ms | 325 ms | 344 ms | 409 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 2 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 33 ms | 16 ms | 13 ms | 10 ms | — | 8 ms | 4 ms |
| `medium` failed | 34 ms | 20 ms | 11 ms | 11 ms | — | 11 ms | 6 ms |
| `large` failed | 41 ms | 34 ms | 23 ms | 27 ms | — | 23 ms | 20 ms |
| `xlarge` failed | 28 ms | 25 ms | 21 ms | 16 ms | — | 17 ms | 82 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
