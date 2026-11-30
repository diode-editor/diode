# File open benchmark

- Recorded: 2026-11-30T03:02:35.044Z, commit `848766974c37`, diode nightly-8487669
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 19 ms; binary floor (`diode --version` over PTY, median): 55 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **129 ms** | 93 ms | 148 ms | 222 ms | 8 ms | 300 MB | 11 |
| `medium` | 126.7 KB | 2000 | **130 ms** | 94 ms | 149 ms | 228 ms | 6 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **144 ms** | 108 ms | 163 ms | 248 ms | 15 ms | 320 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **204 ms** | 169 ms | 224 ms | 291 ms | 12 ms | 376 MB | 5 |
| `log500m` | 497 MB | 5295839 | **141 ms** | 105 ms | 160 ms | — (plaintext) | 5 ms | 328 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 8 ms | 8 ms | 6 ms |
| node ready (bootstrapComplete) | 60 ms | 60 ms | 69 ms | 76 ms | 56 ms |
| bundle executed (main:start) | 60 ms | 60 ms | 69 ms | 76 ms | 56 ms |
| config loaded | 77 ms | 77 ms | 85 ms | 104 ms | 72 ms |
| keybindings loaded | 78 ms | 77 ms | 86 ms | 105 ms | 73 ms |
| session state loaded | 78 ms | 77 ms | 86 ms | 105 ms | 73 ms |
| extensions scanned | 73 ms | 73 ms | 82 ms | 96 ms | 69 ms |
| themes ready | 82 ms | 81 ms | 90 ms | 108 ms | 77 ms |
| DI container created | 85 ms | 84 ms | 94 ms | 111 ms | 80 ms |
| workbench mounted | 115 ms | 117 ms | 123 ms | 141 ms | 113 ms |
| first frame | 115 ms | 117 ms | 123 ms | 141 ms | 113 ms |
| workbench activated | 121 ms | 123 ms | 128 ms | 147 ms | 119 ms |
| grammars preloaded | 128 ms | 131 ms | 135 ms | 150 ms | 126 ms |
| file read from disk | 130 ms | 133 ms | 142 ms | 201 ms | 134 ms |
| file decoded | 130 ms | 133 ms | 142 ms | 201 ms | 134 ms |
| document built | 130 ms | 134 ms | 143 ms | 202 ms | 134 ms |
| tokenizer attached to editor | 146 ms | 150 ms | 163 ms | 226 ms | — |
| tabs opened | 134 ms | 138 ms | 149 ms | 208 ms | 148 ms |
| built-in extensions registered | 249 ms | 258 ms | 273 ms | 314 ms | 201 ms |
| frame with file text | 145 ms | 148 ms | 161 ms | 224 ms | 160 ms |
| frame with highlighting | 221 ms | 228 ms | 248 ms | 291 ms | — |
| extension host up | 429 ms | 472 ms | 511 ms | 870 ms | 341 ms |
| startup complete | 240 ms | 249 ms | 265 ms | 307 ms | 190 ms |
| to text (black box) | 148 ms | 149 ms | 163 ms | 224 ms | 160 ms |
| to highlight (black box) | 222 ms | 228 ms | 248 ms | 291 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 2 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 13 ms | 10 ms | 6 ms | 9 ms | — | 4 ms | 3 ms |
| `medium` failed | 22 ms | 14 ms | 8 ms | 8 ms | — | 5 ms | 4 ms |
| `large` failed | 28 ms | 19 ms | 16 ms | 17 ms | — | 14 ms | 11 ms |
| `xlarge` failed | 27 ms | 24 ms | 13 ms | 23 ms | — | 13 ms | 53 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
