# File open benchmark

- Recorded: 2026-12-27T16:33:03.990Z, commit `c1f19ad091df`, diode nightly-c1f19ad
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 17 ms; binary floor (`diode --version` over PTY, median): 51 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **132 ms** | 98 ms | 149 ms | 230 ms | 12 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **127 ms** | 93 ms | 144 ms | 232 ms | 11 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **147 ms** | 113 ms | 164 ms | 253 ms | 4 ms | 335 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **212 ms** | 178 ms | 229 ms | 299 ms | 3 ms | 389 MB | 5 |
| `log500m` | 497 MB | 5295839 | **141 ms** | 106 ms | 157 ms | — (plaintext) | 5 ms | 339 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 4 ms | 5 ms | 5 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 58 ms | 59 ms | 62 ms | 69 ms | 56 ms |
| bundle executed (main:start) | 58 ms | 59 ms | 62 ms | 69 ms | 56 ms |
| config loaded | 74 ms | 74 ms | 78 ms | 84 ms | 73 ms |
| keybindings loaded | 76 ms | 76 ms | 79 ms | 88 ms | 74 ms |
| session state loaded | 76 ms | 76 ms | 79 ms | 88 ms | 74 ms |
| extensions scanned | 70 ms | 70 ms | 74 ms | 81 ms | 68 ms |
| themes ready | 79 ms | 80 ms | 84 ms | 91 ms | 78 ms |
| DI container created | 82 ms | 83 ms | 86 ms | 94 ms | 82 ms |
| workbench mounted | 116 ms | 113 ms | 121 ms | 124 ms | 112 ms |
| first frame | 116 ms | 113 ms | 121 ms | 124 ms | 112 ms |
| workbench activated | 123 ms | 121 ms | 128 ms | 129 ms | 119 ms |
| grammars preloaded | 128 ms | 124 ms | 134 ms | 134 ms | 126 ms |
| file read from disk | 130 ms | 127 ms | 145 ms | 208 ms | 133 ms |
| file decoded | 130 ms | 127 ms | 145 ms | 208 ms | 133 ms |
| document built | 130 ms | 127 ms | 145 ms | 208 ms | 133 ms |
| tokenizer attached to editor | 146 ms | 145 ms | 165 ms | 229 ms | — |
| tabs opened | 134 ms | 132 ms | 151 ms | 215 ms | 144 ms |
| built-in extensions registered | 255 ms | 255 ms | 275 ms | 322 ms | 196 ms |
| frame with file text | 145 ms | 143 ms | 163 ms | 227 ms | 157 ms |
| frame with highlighting | 230 ms | 232 ms | 253 ms | 299 ms | — |
| extension host up | 443 ms | 467 ms | 538 ms | 895 ms | 322 ms |
| startup complete | 241 ms | 244 ms | 265 ms | 311 ms | 182 ms |
| to text (black box) | 149 ms | 144 ms | 164 ms | 229 ms | 157 ms |
| to highlight (black box) | 230 ms | 232 ms | 253 ms | 299 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 3 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 21 ms | 13 ms | 9 ms | 6 ms | — | 4 ms | 2 ms |
| `medium` failed | 27 ms | 11 ms | 8 ms | 6 ms | — | 6 ms | 4 ms |
| `large` failed | 39 ms | 25 ms | 16 ms | 23 ms | — | 12 ms | 13 ms |
| `xlarge` failed | 29 ms | 33 ms | 27 ms | 28 ms | — | 17 ms | 65 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
