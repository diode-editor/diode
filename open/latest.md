# File open benchmark

- Recorded: 2026-12-01T01:13:26.289Z, commit `9306435f3735`, diode nightly-9306435
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 19 ms; binary floor (`diode --version` over PTY, median): 54 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **134 ms** | 99 ms | 153 ms | 237 ms | 11 ms | 301 MB | 11 |
| `medium` | 126.7 KB | 2000 | **142 ms** | 107 ms | 162 ms | 242 ms | 5 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **153 ms** | 118 ms | 172 ms | 253 ms | 7 ms | 320 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **201 ms** | 167 ms | 221 ms | 289 ms | 12 ms | 374 MB | 5 |
| `log500m` | 497 MB | 5295839 | **142 ms** | 107 ms | 161 ms | — (plaintext) | 2 ms | 324 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 62 ms | 64 ms | 71 ms | 74 ms | 59 ms |
| bundle executed (main:start) | 62 ms | 64 ms | 71 ms | 74 ms | 59 ms |
| config loaded | 81 ms | 81 ms | 92 ms | 100 ms | 75 ms |
| keybindings loaded | 81 ms | 81 ms | 94 ms | 101 ms | 75 ms |
| session state loaded | 81 ms | 81 ms | 94 ms | 101 ms | 75 ms |
| extensions scanned | 76 ms | 76 ms | 89 ms | 94 ms | 71 ms |
| themes ready | 85 ms | 84 ms | 96 ms | 104 ms | 80 ms |
| DI container created | 87 ms | 87 ms | 99 ms | 106 ms | 83 ms |
| workbench mounted | 119 ms | 124 ms | 131 ms | 136 ms | 118 ms |
| first frame | 119 ms | 124 ms | 131 ms | 136 ms | 118 ms |
| workbench activated | 125 ms | 134 ms | 136 ms | 143 ms | 124 ms |
| grammars preloaded | 135 ms | 138 ms | 141 ms | 147 ms | 127 ms |
| file read from disk | 137 ms | 141 ms | 149 ms | 196 ms | 134 ms |
| file decoded | 137 ms | 141 ms | 149 ms | 196 ms | 134 ms |
| document built | 137 ms | 142 ms | 150 ms | 196 ms | 135 ms |
| tokenizer attached to editor | 152 ms | 160 ms | 171 ms | 221 ms | — |
| tabs opened | 140 ms | 147 ms | 156 ms | 204 ms | 148 ms |
| built-in extensions registered | 260 ms | 269 ms | 279 ms | 313 ms | 201 ms |
| frame with file text | 151 ms | 158 ms | 169 ms | 218 ms | 160 ms |
| frame with highlighting | 236 ms | 242 ms | 254 ms | 289 ms | — |
| extension host up | 465 ms | 502 ms | 567 ms | 865 ms | 358 ms |
| startup complete | 252 ms | 260 ms | 271 ms | 304 ms | 191 ms |
| to text (black box) | 153 ms | 162 ms | 172 ms | 221 ms | 161 ms |
| to highlight (black box) | 237 ms | 242 ms | 253 ms | 289 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 22 ms | 11 ms | 8 ms | 7 ms | — | 5 ms | 3 ms |
| `medium` failed | 22 ms | 13 ms | 9 ms | 8 ms | — | 6 ms | 4 ms |
| `large` failed | 34 ms | 23 ms | 18 ms | 21 ms | — | 12 ms | 18 ms |
| `xlarge` failed | 31 ms | 25 ms | 12 ms | 34 ms | — | 10 ms | 59 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
