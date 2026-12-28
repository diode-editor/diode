# File open benchmark

- Recorded: 2026-12-28T01:40:28.842Z, commit `46838825e2f2`, diode nightly-4683882
- Machine: Intel(R) Xeon(R) 6973P-C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 23 ms; binary floor (`diode --version` over PTY, median): 61 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **142 ms** | 104 ms | 165 ms | 259 ms | 9 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **145 ms** | 107 ms | 168 ms | 262 ms | 10 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **159 ms** | 121 ms | 182 ms | 279 ms | 4 ms | 333 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **235 ms** | 197 ms | 259 ms | 337 ms | 0 ms | 386 MB | 5 |
| `log500m` | 497 MB | 5295839 | **161 ms** | 123 ms | 184 ms | — (plaintext) | 4 ms | 341 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 66 ms | 67 ms | 70 ms | 77 ms | 65 ms |
| bundle executed (main:start) | 66 ms | 67 ms | 70 ms | 77 ms | 65 ms |
| config loaded | 87 ms | 86 ms | 88 ms | 96 ms | 85 ms |
| keybindings loaded | 87 ms | 87 ms | 92 ms | 97 ms | 85 ms |
| session state loaded | 87 ms | 87 ms | 92 ms | 97 ms | 85 ms |
| extensions scanned | 80 ms | 81 ms | 83 ms | 90 ms | 80 ms |
| themes ready | 91 ms | 91 ms | 96 ms | 102 ms | 91 ms |
| DI container created | 94 ms | 94 ms | 99 ms | 106 ms | 94 ms |
| workbench mounted | 132 ms | 133 ms | 134 ms | 143 ms | 131 ms |
| first frame | 132 ms | 133 ms | 134 ms | 143 ms | 131 ms |
| workbench activated | 138 ms | 140 ms | 142 ms | 154 ms | 144 ms |
| grammars preloaded | 142 ms | 144 ms | 146 ms | 159 ms | 146 ms |
| file read from disk | 145 ms | 148 ms | 158 ms | 229 ms | 155 ms |
| file decoded | 145 ms | 148 ms | 158 ms | 229 ms | 155 ms |
| document built | 145 ms | 148 ms | 159 ms | 229 ms | 155 ms |
| tokenizer attached to editor | 164 ms | 169 ms | 181 ms | 258 ms | — |
| tabs opened | 149 ms | 154 ms | 166 ms | 240 ms | 169 ms |
| built-in extensions registered | 287 ms | 292 ms | 308 ms | 366 ms | 229 ms |
| frame with file text | 163 ms | 167 ms | 179 ms | 256 ms | 184 ms |
| frame with highlighting | 259 ms | 260 ms | 278 ms | 336 ms | — |
| extension host up | 509 ms | 536 ms | 620 ms | 981 ms | 407 ms |
| startup complete | 275 ms | 276 ms | 294 ms | 351 ms | 215 ms |
| to text (black box) | 165 ms | 168 ms | 182 ms | 259 ms | 184 ms |
| to highlight (black box) | 259 ms | 262 ms | 279 ms | 337 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 2 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 32 ms | 12 ms | 10 ms | 8 ms | — | 4 ms | 3 ms |
| `medium` failed | 29 ms | 17 ms | 12 ms | 12 ms | — | 9 ms | 5 ms |
| `large` failed | 32 ms | 29 ms | 20 ms | 18 ms | — | 16 ms | 15 ms |
| `xlarge` failed | 41 ms | 27 ms | 19 ms | 19 ms | — | 17 ms | 66 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
