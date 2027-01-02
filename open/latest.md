# File open benchmark

- Recorded: 2027-01-02T02:10:43.313Z, commit `11e54d97289a`, diode nightly-11e54d9
- Machine: Intel(R) Xeon(R) 6973P-C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 17 ms; binary floor (`diode --version` over PTY, median): 53 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **136 ms** | 99 ms | 153 ms | 234 ms | 10 ms | 318 MB | 11 |
| `medium` | 126.7 KB | 2000 | **131 ms** | 95 ms | 148 ms | 230 ms | 6 ms | 321 MB | 11 |
| `large` | 1.3 MB | 20000 | **145 ms** | 109 ms | 162 ms | 251 ms | 9 ms | 337 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **218 ms** | 182 ms | 235 ms | 301 ms | 12 ms | 394 MB | 5 |
| `log500m` | 497 MB | 5295839 | **146 ms** | 109 ms | 162 ms | — (plaintext) | 2 ms | 339 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 9 ms | 4 ms |
| node ready (bootstrapComplete) | 61 ms | 62 ms | 63 ms | 69 ms | 59 ms |
| bundle executed (main:start) | 61 ms | 62 ms | 63 ms | 69 ms | 59 ms |
| config loaded | 79 ms | 81 ms | 84 ms | 87 ms | 72 ms |
| keybindings loaded | 82 ms | 81 ms | 84 ms | 90 ms | 73 ms |
| session state loaded | 82 ms | 81 ms | 84 ms | 90 ms | 73 ms |
| extensions scanned | 74 ms | 73 ms | 76 ms | 83 ms | 68 ms |
| themes ready | 85 ms | 84 ms | 87 ms | 93 ms | 78 ms |
| DI container created | 87 ms | 87 ms | 90 ms | 95 ms | 81 ms |
| workbench mounted | 120 ms | 118 ms | 121 ms | 125 ms | 116 ms |
| first frame | 120 ms | 118 ms | 121 ms | 125 ms | 116 ms |
| workbench activated | 126 ms | 124 ms | 127 ms | 135 ms | 123 ms |
| grammars preloaded | 132 ms | 128 ms | 134 ms | 139 ms | 129 ms |
| file read from disk | 133 ms | 131 ms | 144 ms | 211 ms | 136 ms |
| file decoded | 133 ms | 131 ms | 144 ms | 211 ms | 136 ms |
| document built | 134 ms | 131 ms | 145 ms | 211 ms | 136 ms |
| tokenizer attached to editor | 150 ms | 149 ms | 164 ms | 233 ms | — |
| tabs opened | 136 ms | 136 ms | 151 ms | 218 ms | 149 ms |
| built-in extensions registered | 261 ms | 257 ms | 278 ms | 324 ms | 201 ms |
| frame with file text | 150 ms | 147 ms | 162 ms | 231 ms | 161 ms |
| frame with highlighting | 233 ms | 229 ms | 251 ms | 301 ms | — |
| extension host up | 449 ms | 459 ms | 521 ms | 863 ms | 342 ms |
| startup complete | 249 ms | 246 ms | 266 ms | 313 ms | 187 ms |
| to text (black box) | 153 ms | 148 ms | 162 ms | 235 ms | 162 ms |
| to highlight (black box) | 234 ms | 230 ms | 251 ms | 301 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 3 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 25 ms | 10 ms | 7 ms | 5 ms | — | 5 ms | 2 ms |
| `medium` failed | 27 ms | 10 ms | 8 ms | 7 ms | — | 6 ms | 4 ms |
| `large` failed | 29 ms | 20 ms | 19 ms | 14 ms | — | 16 ms | 11 ms |
| `xlarge` failed | 35 ms | 27 ms | 16 ms | 20 ms | — | 9 ms | 59 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
