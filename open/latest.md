# File open benchmark

- Recorded: 2027-01-01T13:23:16.245Z, commit `a024bfa0bc69`, diode nightly-a024bfa
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 66 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **149 ms** | 104 ms | 170 ms | 261 ms | 6 ms | 318 MB | 11 |
| `medium` | 126.7 KB | 2000 | **159 ms** | 114 ms | 180 ms | 274 ms | 10 ms | 322 MB | 11 |
| `large` | 1.3 MB | 20000 | **172 ms** | 127 ms | 192 ms | 287 ms | 10 ms | 335 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **228 ms** | 183 ms | 249 ms | 324 ms | 9 ms | 384 MB | 5 |
| `log500m` | 497 MB | 5295839 | **161 ms** | 115 ms | 181 ms | — (plaintext) | 2 ms | 337 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 70 ms | 73 ms | 75 ms | 76 ms | 67 ms |
| bundle executed (main:start) | 70 ms | 73 ms | 75 ms | 76 ms | 67 ms |
| config loaded | 91 ms | 94 ms | 98 ms | 99 ms | 82 ms |
| keybindings loaded | 92 ms | 96 ms | 98 ms | 99 ms | 83 ms |
| session state loaded | 92 ms | 96 ms | 98 ms | 99 ms | 83 ms |
| extensions scanned | 84 ms | 87 ms | 94 ms | 91 ms | 78 ms |
| themes ready | 96 ms | 99 ms | 102 ms | 103 ms | 88 ms |
| DI container created | 99 ms | 102 ms | 104 ms | 106 ms | 92 ms |
| workbench mounted | 135 ms | 143 ms | 144 ms | 141 ms | 137 ms |
| first frame | 135 ms | 143 ms | 144 ms | 141 ms | 137 ms |
| workbench activated | 142 ms | 149 ms | 149 ms | 147 ms | 144 ms |
| grammars preloaded | 146 ms | 154 ms | 155 ms | 151 ms | 146 ms |
| file read from disk | 149 ms | 158 ms | 168 ms | 222 ms | 155 ms |
| file decoded | 149 ms | 158 ms | 168 ms | 222 ms | 155 ms |
| document built | 149 ms | 159 ms | 168 ms | 222 ms | 155 ms |
| tokenizer attached to editor | 168 ms | 178 ms | 192 ms | 250 ms | — |
| tabs opened | 153 ms | 164 ms | 175 ms | 231 ms | 169 ms |
| built-in extensions registered | 292 ms | 305 ms | 318 ms | 353 ms | 226 ms |
| frame with file text | 167 ms | 176 ms | 191 ms | 248 ms | 181 ms |
| frame with highlighting | 260 ms | 273 ms | 286 ms | 324 ms | — |
| extension host up | 512 ms | 578 ms | 622 ms | 965 ms | 401 ms |
| startup complete | 279 ms | 293 ms | 305 ms | 341 ms | 213 ms |
| to text (black box) | 170 ms | 180 ms | 192 ms | 249 ms | 181 ms |
| to highlight (black box) | 261 ms | 274 ms | 287 ms | 324 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 1 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 25 ms | 15 ms | 9 ms | 8 ms | — | 5 ms | 3 ms |
| `medium` failed | 32 ms | 19 ms | 10 ms | 10 ms | — | 6 ms | 5 ms |
| `large` failed | 37 ms | 20 ms | 23 ms | 20 ms | — | 18 ms | 16 ms |
| `xlarge` failed | 31 ms | 23 ms | 23 ms | 14 ms | — | 15 ms | 70 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
