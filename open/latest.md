# File open benchmark

- Recorded: 2026-11-30T14:52:54.304Z, commit `76290ae6ae78`, diode nightly-76290ae
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1018-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 57 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **132 ms** | 94 ms | 152 ms | 237 ms | 5 ms | 301 MB | 11 |
| `medium` | 126.7 KB | 2000 | **131 ms** | 93 ms | 151 ms | 242 ms | 8 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **140 ms** | 102 ms | 160 ms | 249 ms | 10 ms | 322 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **213 ms** | 175 ms | 233 ms | 311 ms | 9 ms | 371 MB | 5 |
| `log500m` | 497 MB | 5295839 | **133 ms** | 95 ms | 153 ms | — (plaintext) | 3 ms | 355 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 4 ms | 5 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 61 ms | 58 ms | 61 ms | 68 ms | 59 ms |
| bundle executed (main:start) | 61 ms | 58 ms | 61 ms | 68 ms | 59 ms |
| config loaded | 81 ms | 75 ms | 76 ms | 89 ms | 75 ms |
| keybindings loaded | 83 ms | 75 ms | 78 ms | 89 ms | 77 ms |
| session state loaded | 83 ms | 75 ms | 78 ms | 89 ms | 77 ms |
| extensions scanned | 76 ms | 70 ms | 72 ms | 84 ms | 70 ms |
| themes ready | 86 ms | 80 ms | 81 ms | 93 ms | 81 ms |
| DI container created | 89 ms | 83 ms | 84 ms | 96 ms | 83 ms |
| workbench mounted | 120 ms | 116 ms | 117 ms | 125 ms | 113 ms |
| first frame | 120 ms | 116 ms | 117 ms | 125 ms | 113 ms |
| workbench activated | 129 ms | 122 ms | 123 ms | 131 ms | 118 ms |
| grammars preloaded | 133 ms | 131 ms | 131 ms | 141 ms | 120 ms |
| file read from disk | 135 ms | 134 ms | 140 ms | 209 ms | 127 ms |
| file decoded | 135 ms | 134 ms | 140 ms | 209 ms | 127 ms |
| document built | 136 ms | 134 ms | 140 ms | 210 ms | 127 ms |
| tokenizer attached to editor | 151 ms | 151 ms | 159 ms | 231 ms | — |
| tabs opened | 139 ms | 139 ms | 146 ms | 218 ms | 140 ms |
| built-in extensions registered | 263 ms | 264 ms | 271 ms | 333 ms | 185 ms |
| frame with file text | 151 ms | 149 ms | 157 ms | 230 ms | 150 ms |
| frame with highlighting | 236 ms | 241 ms | 249 ms | 310 ms | — |
| extension host up | 458 ms | 469 ms | 518 ms | 895 ms | 335 ms |
| startup complete | 251 ms | 254 ms | 262 ms | 322 ms | 176 ms |
| to text (black box) | 152 ms | 151 ms | 160 ms | 233 ms | 153 ms |
| to highlight (black box) | 237 ms | 242 ms | 249 ms | 311 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 3 ms | 2 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 25 ms | 11 ms | 10 ms | 13 ms | — | 7 ms | 3 ms |
| `medium` failed | 23 ms | 14 ms | 8 ms | 8 ms | — | 4 ms | 5 ms |
| `large` failed | 32 ms | 20 ms | 16 ms | 14 ms | — | 14 ms | 17 ms |
| `xlarge` failed | 26 ms | 33 ms | 15 ms | 16 ms | — | 14 ms | 70 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
