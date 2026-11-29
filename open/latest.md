# File open benchmark

- Recorded: 2026-11-29T16:11:21.551Z, commit `a2984fee03ae`, diode nightly-a2984fe
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 72 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **175 ms** | 127 ms | 199 ms | 323 ms | 7 ms | 299 MB | 11 |
| `medium` | 126.7 KB | 2000 | **180 ms** | 133 ms | 204 ms | 326 ms | 12 ms | 304 MB | 11 |
| `large` | 1.3 MB | 20000 | **190 ms** | 142 ms | 213 ms | 335 ms | 9 ms | 316 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **304 ms** | 256 ms | 327 ms | 423 ms | 5 ms | 363 MB | 5 |
| `log500m` | 497 MB | 5295839 | **194 ms** | 146 ms | 218 ms | — (plaintext) | 9 ms | 339 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 8 ms | 6 ms |
| node ready (bootstrapComplete) | 79 ms | 79 ms | 81 ms | 104 ms | 74 ms |
| bundle executed (main:start) | 79 ms | 79 ms | 81 ms | 104 ms | 74 ms |
| config loaded | 102 ms | 101 ms | 102 ms | 128 ms | 97 ms |
| keybindings loaded | 103 ms | 102 ms | 103 ms | 131 ms | 100 ms |
| session state loaded | 103 ms | 102 ms | 103 ms | 131 ms | 100 ms |
| extensions scanned | 95 ms | 93 ms | 93 ms | 122 ms | 90 ms |
| themes ready | 109 ms | 107 ms | 108 ms | 135 ms | 104 ms |
| DI container created | 113 ms | 112 ms | 113 ms | 139 ms | 108 ms |
| workbench mounted | 159 ms | 160 ms | 160 ms | 184 ms | 154 ms |
| first frame | 159 ms | 160 ms | 160 ms | 184 ms | 154 ms |
| workbench activated | 166 ms | 167 ms | 167 ms | 191 ms | 161 ms |
| grammars preloaded | 172 ms | 172 ms | 172 ms | 197 ms | 164 ms |
| file read from disk | 175 ms | 177 ms | 185 ms | 296 ms | 175 ms |
| file decoded | 175 ms | 177 ms | 185 ms | 296 ms | 175 ms |
| document built | 175 ms | 177 ms | 185 ms | 296 ms | 175 ms |
| tokenizer attached to editor | 198 ms | 204 ms | 213 ms | 329 ms | — |
| tabs opened | 180 ms | 184 ms | 195 ms | 307 ms | 197 ms |
| built-in extensions registered | 358 ms | 363 ms | 371 ms | 456 ms | 271 ms |
| frame with file text | 197 ms | 202 ms | 212 ms | 327 ms | 214 ms |
| frame with highlighting | 323 ms | 325 ms | 335 ms | 423 ms | — |
| extension host up | 610 ms | 670 ms | 726 ms | 1176 ms | 468 ms |
| startup complete | 346 ms | 350 ms | 360 ms | 445 ms | 258 ms |
| to text (black box) | 199 ms | 204 ms | 213 ms | 327 ms | 218 ms |
| to highlight (black box) | 323 ms | 326 ms | 335 ms | 423 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 2 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 37 ms | 14 ms | 12 ms | 11 ms | — | 10 ms | 5 ms |
| `medium` failed | 30 ms | 18 ms | 14 ms | 14 ms | — | 7 ms | 6 ms |
| `large` failed | 43 ms | 28 ms | 28 ms | 18 ms | — | 13 ms | 18 ms |
| `xlarge` failed | 32 ms | 27 ms | 18 ms | 19 ms | — | 14 ms | 89 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
