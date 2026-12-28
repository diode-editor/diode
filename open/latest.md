# File open benchmark

- Recorded: 2026-12-28T12:50:06.107Z, commit `f54f93447f41`, diode nightly-f54f934
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 19 ms; binary floor (`diode --version` over PTY, median): 56 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **131 ms** | 94 ms | 150 ms | 235 ms | 6 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **134 ms** | 97 ms | 153 ms | 238 ms | 9 ms | 322 MB | 11 |
| `large` | 1.3 MB | 20000 | **142 ms** | 106 ms | 161 ms | 245 ms | 9 ms | 336 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **210 ms** | 173 ms | 228 ms | 299 ms | 1 ms | 391 MB | 5 |
| `log500m` | 497 MB | 5295839 | **143 ms** | 106 ms | 162 ms | — (plaintext) | 6 ms | 341 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 61 ms | 60 ms | 65 ms | 75 ms | 57 ms |
| bundle executed (main:start) | 61 ms | 60 ms | 65 ms | 75 ms | 57 ms |
| config loaded | 76 ms | 76 ms | 82 ms | 89 ms | 72 ms |
| keybindings loaded | 77 ms | 80 ms | 83 ms | 92 ms | 73 ms |
| session state loaded | 77 ms | 80 ms | 83 ms | 92 ms | 73 ms |
| extensions scanned | 71 ms | 73 ms | 77 ms | 86 ms | 69 ms |
| themes ready | 81 ms | 83 ms | 87 ms | 96 ms | 77 ms |
| DI container created | 84 ms | 86 ms | 90 ms | 98 ms | 80 ms |
| workbench mounted | 117 ms | 117 ms | 121 ms | 128 ms | 115 ms |
| first frame | 117 ms | 117 ms | 121 ms | 128 ms | 115 ms |
| workbench activated | 124 ms | 126 ms | 127 ms | 136 ms | 122 ms |
| grammars preloaded | 133 ms | 130 ms | 131 ms | 141 ms | 129 ms |
| file read from disk | 135 ms | 133 ms | 140 ms | 208 ms | 137 ms |
| file decoded | 135 ms | 133 ms | 140 ms | 208 ms | 137 ms |
| document built | 135 ms | 134 ms | 140 ms | 209 ms | 137 ms |
| tokenizer attached to editor | 149 ms | 152 ms | 160 ms | 230 ms | — |
| tabs opened | 138 ms | 138 ms | 146 ms | 215 ms | 150 ms |
| built-in extensions registered | 259 ms | 262 ms | 272 ms | 322 ms | 197 ms |
| frame with file text | 149 ms | 150 ms | 158 ms | 227 ms | 160 ms |
| frame with highlighting | 234 ms | 238 ms | 245 ms | 299 ms | — |
| extension host up | 447 ms | 493 ms | 535 ms | 893 ms | 337 ms |
| startup complete | 247 ms | 251 ms | 260 ms | 311 ms | 186 ms |
| to text (black box) | 150 ms | 153 ms | 161 ms | 228 ms | 162 ms |
| to highlight (black box) | 235 ms | 238 ms | 245 ms | 299 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 3 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 21 ms | 13 ms | 7 ms | 8 ms | — | 5 ms | 3 ms |
| `medium` failed | 31 ms | 13 ms | 9 ms | 9 ms | — | 6 ms | 5 ms |
| `large` failed | 29 ms | 21 ms | 22 ms | 18 ms | — | 13 ms | 13 ms |
| `xlarge` failed | 33 ms | 22 ms | 28 ms | 24 ms | — | 9 ms | 60 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
