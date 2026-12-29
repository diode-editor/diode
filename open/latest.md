# File open benchmark

- Recorded: 2026-12-29T06:38:29.763Z, commit `454c1a0508ee`, diode nightly-454c1a0
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 26 ms; binary floor (`diode --version` over PTY, median): 73 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **168 ms** | 121 ms | 194 ms | 314 ms | 12 ms | 317 MB | 11 |
| `medium` | 126.7 KB | 2000 | **170 ms** | 123 ms | 196 ms | 319 ms | 10 ms | 321 MB | 11 |
| `large` | 1.3 MB | 20000 | **198 ms** | 150 ms | 223 ms | 336 ms | 11 ms | 332 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **277 ms** | 229 ms | 302 ms | 402 ms | 15 ms | 379 MB | 5 |
| `log500m` | 497 MB | 5295839 | **192 ms** | 144 ms | 218 ms | — (plaintext) | 1 ms | 339 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 79 ms | 77 ms | 80 ms | 88 ms | 76 ms |
| bundle executed (main:start) | 79 ms | 77 ms | 80 ms | 88 ms | 76 ms |
| config loaded | 105 ms | 100 ms | 102 ms | 111 ms | 96 ms |
| keybindings loaded | 105 ms | 102 ms | 103 ms | 111 ms | 96 ms |
| session state loaded | 105 ms | 102 ms | 103 ms | 111 ms | 96 ms |
| extensions scanned | 96 ms | 94 ms | 94 ms | 102 ms | 90 ms |
| themes ready | 110 ms | 106 ms | 108 ms | 116 ms | 102 ms |
| DI container created | 114 ms | 110 ms | 113 ms | 120 ms | 107 ms |
| workbench mounted | 157 ms | 153 ms | 159 ms | 163 ms | 161 ms |
| first frame | 157 ms | 153 ms | 159 ms | 163 ms | 161 ms |
| workbench activated | 164 ms | 162 ms | 168 ms | 171 ms | 168 ms |
| grammars preloaded | 169 ms | 168 ms | 173 ms | 178 ms | 173 ms |
| file read from disk | 173 ms | 171 ms | 191 ms | 273 ms | 183 ms |
| file decoded | 173 ms | 171 ms | 191 ms | 273 ms | 183 ms |
| document built | 173 ms | 171 ms | 191 ms | 273 ms | 183 ms |
| tokenizer attached to editor | 194 ms | 196 ms | 224 ms | 303 ms | — |
| tabs opened | 178 ms | 178 ms | 200 ms | 284 ms | 201 ms |
| built-in extensions registered | 347 ms | 352 ms | 370 ms | 434 ms | 265 ms |
| frame with file text | 193 ms | 194 ms | 222 ms | 301 ms | 218 ms |
| frame with highlighting | 314 ms | 318 ms | 336 ms | 402 ms | — |
| extension host up | 594 ms | 646 ms | 725 ms | 1126 ms | 467 ms |
| startup complete | 332 ms | 335 ms | 354 ms | 418 ms | 246 ms |
| to text (black box) | 194 ms | 196 ms | 223 ms | 302 ms | 218 ms |
| to highlight (black box) | 314 ms | 319 ms | 336 ms | 402 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 43 ms | 17 ms | 10 ms | 11 ms | — | 7 ms | 4 ms |
| `medium` failed | 36 ms | 17 ms | 11 ms | 12 ms | — | 13 ms | 7 ms |
| `large` failed | 46 ms | 23 ms | 15 ms | 23 ms | — | 18 ms | 26 ms |
| `xlarge` failed | 30 ms | 26 ms | 28 ms | 18 ms | — | 15 ms | 88 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
