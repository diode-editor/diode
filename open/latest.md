# File open benchmark

- Recorded: 2026-11-30T05:38:52.528Z, commit `20de2eb7264d`, diode nightly-20de2eb
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 71 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **166 ms** | 116 ms | 187 ms | 304 ms | 15 ms | 301 MB | 11 |
| `medium` | 126.7 KB | 2000 | **161 ms** | 112 ms | 183 ms | 299 ms | 7 ms | 305 MB | 11 |
| `large` | 1.3 MB | 20000 | **183 ms** | 134 ms | 205 ms | 312 ms | 11 ms | 316 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **267 ms** | 217 ms | 288 ms | 385 ms | 2 ms | 368 MB | 5 |
| `log500m` | 497 MB | 5295839 | **176 ms** | 126 ms | 197 ms | — (plaintext) | 1 ms | 353 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 6 ms | 5 ms |
| node ready (bootstrapComplete) | 74 ms | 73 ms | 74 ms | 81 ms | 71 ms |
| bundle executed (main:start) | 74 ms | 73 ms | 74 ms | 81 ms | 71 ms |
| config loaded | 96 ms | 95 ms | 93 ms | 104 ms | 94 ms |
| keybindings loaded | 96 ms | 96 ms | 95 ms | 106 ms | 96 ms |
| session state loaded | 96 ms | 96 ms | 95 ms | 106 ms | 96 ms |
| extensions scanned | 88 ms | 89 ms | 87 ms | 97 ms | 87 ms |
| themes ready | 101 ms | 100 ms | 100 ms | 109 ms | 100 ms |
| DI container created | 105 ms | 104 ms | 103 ms | 113 ms | 103 ms |
| workbench mounted | 152 ms | 143 ms | 154 ms | 152 ms | 141 ms |
| first frame | 152 ms | 143 ms | 154 ms | 152 ms | 141 ms |
| workbench activated | 159 ms | 150 ms | 161 ms | 159 ms | 148 ms |
| grammars preloaded | 165 ms | 155 ms | 166 ms | 164 ms | 151 ms |
| file read from disk | 167 ms | 159 ms | 179 ms | 261 ms | 161 ms |
| file decoded | 167 ms | 159 ms | 179 ms | 261 ms | 161 ms |
| document built | 167 ms | 159 ms | 179 ms | 261 ms | 161 ms |
| tokenizer attached to editor | 187 ms | 182 ms | 204 ms | 290 ms | — |
| tabs opened | 172 ms | 165 ms | 187 ms | 271 ms | 181 ms |
| built-in extensions registered | 331 ms | 328 ms | 343 ms | 413 ms | 242 ms |
| frame with file text | 186 ms | 180 ms | 202 ms | 288 ms | 196 ms |
| frame with highlighting | 304 ms | 298 ms | 312 ms | 385 ms | — |
| extension host up | 564 ms | 581 ms | 660 ms | 1089 ms | 424 ms |
| startup complete | 320 ms | 315 ms | 330 ms | 400 ms | 229 ms |
| to text (black box) | 187 ms | 183 ms | 205 ms | 288 ms | 197 ms |
| to highlight (black box) | 304 ms | 299 ms | 312 ms | 385 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 2 ms | 1 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 35 ms | 15 ms | 11 ms | 9 ms | — | 8 ms | 3 ms |
| `medium` failed | 31 ms | 13 ms | 11 ms | 13 ms | — | 6 ms | 6 ms |
| `large` failed | 32 ms | 22 ms | 23 ms | 16 ms | — | 15 ms | 19 ms |
| `xlarge` failed | 34 ms | 36 ms | 13 ms | 28 ms | — | 13 ms | 75 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
