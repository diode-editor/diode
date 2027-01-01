# File open benchmark

- Recorded: 2027-01-01T01:15:26.752Z, commit `a24954eb3fda`, diode nightly-a24954e
- Machine: Intel(R) Xeon(R) 6973P-C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 65 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **154 ms** | 110 ms | 175 ms | 272 ms | 8 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **158 ms** | 115 ms | 180 ms | 279 ms | 8 ms | 321 MB | 11 |
| `large` | 1.3 MB | 20000 | **165 ms** | 122 ms | 187 ms | 290 ms | 10 ms | 334 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **251 ms** | 207 ms | 272 ms | 352 ms | 12 ms | 384 MB | 5 |
| `log500m` | 497 MB | 5295839 | **169 ms** | 125 ms | 190 ms | — (plaintext) | 28 ms | 355 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 69 ms | 72 ms | 72 ms | 84 ms | 67 ms |
| bundle executed (main:start) | 69 ms | 72 ms | 72 ms | 84 ms | 67 ms |
| config loaded | 89 ms | 95 ms | 95 ms | 107 ms | 91 ms |
| keybindings loaded | 91 ms | 96 ms | 95 ms | 107 ms | 91 ms |
| session state loaded | 91 ms | 96 ms | 95 ms | 107 ms | 91 ms |
| extensions scanned | 83 ms | 88 ms | 88 ms | 99 ms | 81 ms |
| themes ready | 95 ms | 100 ms | 100 ms | 111 ms | 95 ms |
| DI container created | 98 ms | 103 ms | 103 ms | 114 ms | 98 ms |
| workbench mounted | 136 ms | 141 ms | 143 ms | 151 ms | 134 ms |
| first frame | 136 ms | 141 ms | 143 ms | 151 ms | 134 ms |
| workbench activated | 144 ms | 147 ms | 149 ms | 157 ms | 147 ms |
| grammars preloaded | 149 ms | 152 ms | 153 ms | 161 ms | 150 ms |
| file read from disk | 151 ms | 156 ms | 165 ms | 239 ms | 161 ms |
| file decoded | 151 ms | 156 ms | 165 ms | 239 ms | 161 ms |
| document built | 151 ms | 157 ms | 165 ms | 240 ms | 161 ms |
| tokenizer attached to editor | 170 ms | 178 ms | 189 ms | 274 ms | — |
| tabs opened | 155 ms | 163 ms | 172 ms | 252 ms | 177 ms |
| built-in extensions registered | 301 ms | 312 ms | 321 ms | 381 ms | 233 ms |
| frame with file text | 169 ms | 176 ms | 187 ms | 271 ms | 190 ms |
| frame with highlighting | 269 ms | 279 ms | 290 ms | 352 ms | — |
| extension host up | 520 ms | 582 ms | 619 ms | 1005 ms | 412 ms |
| startup complete | 286 ms | 297 ms | 307 ms | 367 ms | 217 ms |
| to text (black box) | 175 ms | 180 ms | 187 ms | 272 ms | 190 ms |
| to highlight (black box) | 272 ms | 279 ms | 290 ms | 352 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 33 ms | 14 ms | 8 ms | 9 ms | — | 7 ms | 3 ms |
| `medium` failed | 33 ms | 20 ms | 12 ms | 9 ms | — | 7 ms | 6 ms |
| `large` failed | 39 ms | 30 ms | 25 ms | 20 ms | — | 17 ms | 17 ms |
| `xlarge` failed | 33 ms | 24 ms | 25 ms | 24 ms | — | 12 ms | 80 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
