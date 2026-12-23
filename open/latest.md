# File open benchmark

- Recorded: 2026-12-23T08:09:44.278Z, commit `23cc7e417724`, diode nightly-23cc7e4
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 59 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **139 ms** | 100 ms | 159 ms | 245 ms | 14 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **134 ms** | 95 ms | 154 ms | 247 ms | 10 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **143 ms** | 104 ms | 163 ms | 251 ms | 8 ms | 330 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **223 ms** | 183 ms | 243 ms | 317 ms | 14 ms | 387 MB | 5 |
| `log500m` | 497 MB | 5295839 | **145 ms** | 106 ms | 165 ms | — (plaintext) | 10 ms | 331 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 5 ms | 7 ms | 4 ms |
| node ready (bootstrapComplete) | 63 ms | 62 ms | 62 ms | 79 ms | 59 ms |
| bundle executed (main:start) | 63 ms | 62 ms | 62 ms | 79 ms | 59 ms |
| config loaded | 82 ms | 82 ms | 76 ms | 97 ms | 78 ms |
| keybindings loaded | 82 ms | 82 ms | 79 ms | 97 ms | 78 ms |
| session state loaded | 82 ms | 82 ms | 79 ms | 97 ms | 78 ms |
| extensions scanned | 76 ms | 76 ms | 72 ms | 92 ms | 70 ms |
| themes ready | 87 ms | 87 ms | 82 ms | 102 ms | 81 ms |
| DI container created | 90 ms | 90 ms | 85 ms | 105 ms | 84 ms |
| workbench mounted | 123 ms | 123 ms | 119 ms | 140 ms | 118 ms |
| first frame | 123 ms | 123 ms | 119 ms | 140 ms | 118 ms |
| workbench activated | 129 ms | 129 ms | 130 ms | 146 ms | 130 ms |
| grammars preloaded | 138 ms | 133 ms | 134 ms | 150 ms | 132 ms |
| file read from disk | 139 ms | 137 ms | 144 ms | 219 ms | 139 ms |
| file decoded | 139 ms | 137 ms | 144 ms | 219 ms | 139 ms |
| document built | 140 ms | 137 ms | 144 ms | 219 ms | 139 ms |
| tokenizer attached to editor | 156 ms | 156 ms | 164 ms | 243 ms | — |
| tabs opened | 144 ms | 142 ms | 151 ms | 227 ms | 153 ms |
| built-in extensions registered | 272 ms | 273 ms | 278 ms | 342 ms | 206 ms |
| frame with file text | 156 ms | 154 ms | 161 ms | 241 ms | 165 ms |
| frame with highlighting | 245 ms | 246 ms | 250 ms | 317 ms | — |
| extension host up | 470 ms | 516 ms | 560 ms | 925 ms | 360 ms |
| startup complete | 259 ms | 261 ms | 266 ms | 330 ms | 194 ms |
| to text (black box) | 159 ms | 154 ms | 163 ms | 243 ms | 165 ms |
| to highlight (black box) | 245 ms | 247 ms | 251 ms | 317 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 2 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 25 ms | 14 ms | 9 ms | 9 ms | — | 4 ms | 3 ms |
| `medium` failed | 26 ms | 12 ms | 8 ms | 8 ms | — | 5 ms | 5 ms |
| `large` failed | 27 ms | 21 ms | 19 ms | 19 ms | — | 16 ms | 17 ms |
| `xlarge` failed | 29 ms | 21 ms | 14 ms | 18 ms | — | 14 ms | 64 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
