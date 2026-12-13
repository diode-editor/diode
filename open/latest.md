# File open benchmark

- Recorded: 2026-12-13T12:20:28.437Z, commit `ce1f57549249`, diode nightly-ce1f575
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1018-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 16 ms; binary floor (`diode --version` over PTY, median): 51 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **129 ms** | 95 ms | 146 ms | 238 ms | 11 ms | 302 MB | 11 |
| `medium` | 126.7 KB | 2000 | **129 ms** | 94 ms | 145 ms | 231 ms | 5 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **138 ms** | 103 ms | 154 ms | 244 ms | 9 ms | 322 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **207 ms** | 173 ms | 224 ms | 295 ms | 11 ms | 373 MB | 5 |
| `log500m` | 497 MB | 5295839 | **148 ms** | 114 ms | 165 ms | — (plaintext) | 8 ms | 327 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 5 ms | 7 ms | 4 ms |
| node ready (bootstrapComplete) | 57 ms | 59 ms | 60 ms | 67 ms | 58 ms |
| bundle executed (main:start) | 57 ms | 59 ms | 60 ms | 67 ms | 58 ms |
| config loaded | 76 ms | 76 ms | 76 ms | 86 ms | 76 ms |
| keybindings loaded | 77 ms | 78 ms | 77 ms | 86 ms | 76 ms |
| session state loaded | 77 ms | 78 ms | 77 ms | 86 ms | 76 ms |
| extensions scanned | 71 ms | 71 ms | 72 ms | 80 ms | 70 ms |
| themes ready | 81 ms | 81 ms | 81 ms | 89 ms | 79 ms |
| DI container created | 84 ms | 84 ms | 84 ms | 91 ms | 82 ms |
| workbench mounted | 115 ms | 115 ms | 117 ms | 123 ms | 117 ms |
| first frame | 115 ms | 115 ms | 117 ms | 123 ms | 117 ms |
| workbench activated | 120 ms | 120 ms | 123 ms | 128 ms | 124 ms |
| grammars preloaded | 124 ms | 125 ms | 128 ms | 132 ms | 131 ms |
| file read from disk | 125 ms | 128 ms | 136 ms | 198 ms | 139 ms |
| file decoded | 126 ms | 128 ms | 136 ms | 198 ms | 139 ms |
| document built | 126 ms | 128 ms | 136 ms | 198 ms | 139 ms |
| tokenizer attached to editor | 145 ms | 144 ms | 154 ms | 223 ms | — |
| tabs opened | 131 ms | 133 ms | 142 ms | 207 ms | 152 ms |
| built-in extensions registered | 261 ms | 255 ms | 264 ms | 315 ms | 200 ms |
| frame with file text | 144 ms | 143 ms | 152 ms | 221 ms | 163 ms |
| frame with highlighting | 238 ms | 231 ms | 243 ms | 295 ms | — |
| extension host up | 449 ms | 478 ms | 540 ms | 895 ms | 338 ms |
| startup complete | 250 ms | 244 ms | 255 ms | 307 ms | 190 ms |
| to text (black box) | 146 ms | 145 ms | 154 ms | 224 ms | 165 ms |
| to highlight (black box) | 238 ms | 231 ms | 244 ms | 295 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 3 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 16 ms | 10 ms | 6 ms | 6 ms | — | 4 ms | 2 ms |
| `medium` failed | 26 ms | 13 ms | 7 ms | 6 ms | — | 3 ms | 4 ms |
| `large` failed | 33 ms | 19 ms | 17 ms | 17 ms | — | 14 ms | 15 ms |
| `xlarge` failed | 24 ms | 23 ms | 13 ms | 20 ms | — | 9 ms | 59 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
