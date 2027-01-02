# File open benchmark

- Recorded: 2027-01-02T10:08:54.088Z, commit `63a8c10f2c7d`, diode nightly-63a8c10
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 23 ms; binary floor (`diode --version` over PTY, median): 77 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **182 ms** | 128 ms | 205 ms | 323 ms | 4 ms | 319 MB | 11 |
| `medium` | 126.7 KB | 2000 | **187 ms** | 132 ms | 210 ms | 334 ms | 5 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **200 ms** | 146 ms | 223 ms | 342 ms | 5 ms | 333 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **289 ms** | 235 ms | 312 ms | 410 ms | 6 ms | 381 MB | 5 |
| `log500m` | 497 MB | 5295839 | **204 ms** | 150 ms | 228 ms | — (plaintext) | 3 ms | 347 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 7 ms | 6 ms |
| node ready (bootstrapComplete) | 81 ms | 82 ms | 84 ms | 87 ms | 78 ms |
| bundle executed (main:start) | 81 ms | 82 ms | 84 ms | 87 ms | 78 ms |
| config loaded | 106 ms | 108 ms | 107 ms | 114 ms | 108 ms |
| keybindings loaded | 106 ms | 108 ms | 109 ms | 115 ms | 108 ms |
| session state loaded | 106 ms | 108 ms | 110 ms | 115 ms | 108 ms |
| extensions scanned | 100 ms | 98 ms | 99 ms | 106 ms | 97 ms |
| themes ready | 112 ms | 113 ms | 114 ms | 119 ms | 113 ms |
| DI container created | 116 ms | 117 ms | 117 ms | 123 ms | 117 ms |
| workbench mounted | 163 ms | 164 ms | 162 ms | 171 ms | 164 ms |
| first frame | 163 ms | 164 ms | 162 ms | 171 ms | 164 ms |
| workbench activated | 171 ms | 171 ms | 171 ms | 177 ms | 171 ms |
| grammars preloaded | 176 ms | 177 ms | 176 ms | 182 ms | 173 ms |
| file read from disk | 180 ms | 182 ms | 191 ms | 279 ms | 186 ms |
| file decoded | 180 ms | 182 ms | 191 ms | 279 ms | 186 ms |
| document built | 180 ms | 182 ms | 192 ms | 279 ms | 186 ms |
| tokenizer attached to editor | 205 ms | 210 ms | 224 ms | 313 ms | — |
| tabs opened | 186 ms | 190 ms | 201 ms | 292 ms | 208 ms |
| built-in extensions registered | 361 ms | 374 ms | 382 ms | 448 ms | 282 ms |
| frame with file text | 204 ms | 208 ms | 222 ms | 311 ms | 226 ms |
| frame with highlighting | 323 ms | 333 ms | 342 ms | 410 ms | — |
| extension host up | 651 ms | 704 ms | 769 ms | 1184 ms | 488 ms |
| startup complete | 347 ms | 358 ms | 366 ms | 432 ms | 265 ms |
| to text (black box) | 205 ms | 210 ms | 223 ms | 312 ms | 228 ms |
| to highlight (black box) | 323 ms | 334 ms | 342 ms | 410 ms | — |
| gap black − white (text) | 3 ms | 1 ms | 1 ms | 1 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 41 ms | 15 ms | 11 ms | 11 ms | — | 7 ms | 5 ms |
| `medium` failed | 34 ms | 15 ms | 12 ms | 12 ms | — | 10 ms | 6 ms |
| `large` failed | 40 ms | 31 ms | 28 ms | 31 ms | — | 15 ms | 19 ms |
| `xlarge` failed | 27 ms | 30 ms | 17 ms | 21 ms | — | 14 ms | 82 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
