# File open benchmark

- Recorded: 2026-12-29T17:31:16.263Z, commit `1145ddc44779`, diode nightly-1145ddc
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 18 ms; binary floor (`diode --version` over PTY, median): 57 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **134 ms** | 95 ms | 152 ms | 240 ms | 6 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **138 ms** | 98 ms | 156 ms | 240 ms | 7 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **155 ms** | 115 ms | 173 ms | 265 ms | 11 ms | 335 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **218 ms** | 178 ms | 236 ms | 312 ms | 23 ms | 391 MB | 5 |
| `log500m` | 497 MB | 5295839 | **154 ms** | 115 ms | 172 ms | — (plaintext) | 8 ms | 374 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 7 ms | 4 ms |
| node ready (bootstrapComplete) | 61 ms | 62 ms | 64 ms | 70 ms | 60 ms |
| bundle executed (main:start) | 62 ms | 62 ms | 64 ms | 70 ms | 60 ms |
| config loaded | 81 ms | 83 ms | 85 ms | 89 ms | 80 ms |
| keybindings loaded | 82 ms | 83 ms | 85 ms | 90 ms | 82 ms |
| session state loaded | 82 ms | 83 ms | 86 ms | 90 ms | 82 ms |
| extensions scanned | 75 ms | 76 ms | 78 ms | 83 ms | 76 ms |
| themes ready | 85 ms | 87 ms | 89 ms | 94 ms | 87 ms |
| DI container created | 88 ms | 89 ms | 91 ms | 97 ms | 90 ms |
| workbench mounted | 121 ms | 123 ms | 126 ms | 130 ms | 122 ms |
| first frame | 121 ms | 123 ms | 126 ms | 130 ms | 122 ms |
| workbench activated | 127 ms | 129 ms | 139 ms | 143 ms | 128 ms |
| grammars preloaded | 131 ms | 133 ms | 142 ms | 147 ms | 133 ms |
| file read from disk | 134 ms | 136 ms | 153 ms | 211 ms | 142 ms |
| file decoded | 134 ms | 136 ms | 153 ms | 211 ms | 142 ms |
| document built | 134 ms | 136 ms | 153 ms | 211 ms | 142 ms |
| tokenizer attached to editor | 151 ms | 156 ms | 175 ms | 236 ms | — |
| tabs opened | 138 ms | 142 ms | 160 ms | 221 ms | 156 ms |
| built-in extensions registered | 268 ms | 267 ms | 288 ms | 338 ms | 213 ms |
| frame with file text | 150 ms | 155 ms | 171 ms | 234 ms | 171 ms |
| frame with highlighting | 240 ms | 240 ms | 262 ms | 312 ms | — |
| extension host up | 460 ms | 505 ms | 579 ms | 906 ms | 352 ms |
| startup complete | 255 ms | 253 ms | 275 ms | 325 ms | 199 ms |
| to text (black box) | 152 ms | 156 ms | 173 ms | 236 ms | 172 ms |
| to highlight (black box) | 240 ms | 240 ms | 265 ms | 312 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 25 ms | 13 ms | 9 ms | 7 ms | — | 4 ms | 3 ms |
| `medium` failed | 29 ms | 14 ms | 7 ms | 8 ms | — | 4 ms | 5 ms |
| `large` failed | 36 ms | 19 ms | 21 ms | 17 ms | — | 13 ms | 14 ms |
| `xlarge` failed | 33 ms | 23 ms | 29 ms | 23 ms | — | 14 ms | 64 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
