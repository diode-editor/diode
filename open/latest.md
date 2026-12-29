# File open benchmark

- Recorded: 2026-12-29T03:54:56.811Z, commit `682bab2ea4ce`, diode nightly-682bab2
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 62 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **148 ms** | 106 ms | 168 ms | 261 ms | 13 ms | 317 MB | 11 |
| `medium` | 126.7 KB | 2000 | **144 ms** | 102 ms | 165 ms | 253 ms | 5 ms | 322 MB | 11 |
| `large` | 1.3 MB | 20000 | **154 ms** | 112 ms | 174 ms | 264 ms | 6 ms | 337 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **224 ms** | 181 ms | 244 ms | 315 ms | 7 ms | 392 MB | 5 |
| `log500m` | 497 MB | 5295839 | **148 ms** | 106 ms | 168 ms | — (plaintext) | 6 ms | 338 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 9 ms | 4 ms |
| node ready (bootstrapComplete) | 64 ms | 63 ms | 65 ms | 70 ms | 60 ms |
| bundle executed (main:start) | 64 ms | 63 ms | 65 ms | 70 ms | 60 ms |
| config loaded | 84 ms | 82 ms | 81 ms | 89 ms | 80 ms |
| keybindings loaded | 86 ms | 85 ms | 85 ms | 90 ms | 80 ms |
| session state loaded | 86 ms | 85 ms | 86 ms | 90 ms | 80 ms |
| extensions scanned | 78 ms | 78 ms | 77 ms | 84 ms | 76 ms |
| themes ready | 90 ms | 89 ms | 89 ms | 94 ms | 85 ms |
| DI container created | 93 ms | 91 ms | 92 ms | 97 ms | 88 ms |
| workbench mounted | 129 ms | 126 ms | 126 ms | 132 ms | 122 ms |
| first frame | 129 ms | 126 ms | 126 ms | 132 ms | 122 ms |
| workbench activated | 138 ms | 136 ms | 139 ms | 144 ms | 133 ms |
| grammars preloaded | 143 ms | 139 ms | 142 ms | 148 ms | 135 ms |
| file read from disk | 146 ms | 143 ms | 152 ms | 219 ms | 142 ms |
| file decoded | 146 ms | 143 ms | 152 ms | 219 ms | 142 ms |
| document built | 146 ms | 143 ms | 153 ms | 219 ms | 142 ms |
| tokenizer attached to editor | 167 ms | 162 ms | 174 ms | 243 ms | — |
| tabs opened | 151 ms | 149 ms | 160 ms | 228 ms | 155 ms |
| built-in extensions registered | 289 ms | 280 ms | 290 ms | 340 ms | 204 ms |
| frame with file text | 166 ms | 161 ms | 172 ms | 241 ms | 166 ms |
| frame with highlighting | 261 ms | 252 ms | 264 ms | 314 ms | — |
| extension host up | 488 ms | 524 ms | 575 ms | 912 ms | 360 ms |
| startup complete | 276 ms | 267 ms | 278 ms | 327 ms | 192 ms |
| to text (black box) | 168 ms | 165 ms | 174 ms | 244 ms | 168 ms |
| to highlight (black box) | 261 ms | 253 ms | 264 ms | 315 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 2 ms | 3 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 29 ms | 13 ms | 9 ms | 8 ms | — | 4 ms | 3 ms |
| `medium` failed | 34 ms | 18 ms | 9 ms | 10 ms | — | 6 ms | 5 ms |
| `large` failed | 29 ms | 26 ms | 24 ms | 21 ms | — | 17 ms | 15 ms |
| `xlarge` failed | 36 ms | 27 ms | 25 ms | 37 ms | — | 18 ms | 63 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
