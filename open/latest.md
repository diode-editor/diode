# File open benchmark

- Recorded: 2027-01-01T22:50:28.407Z, commit `840ce9f58ebd`, diode nightly-840ce9f
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 70 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **166 ms** | 118 ms | 188 ms | 290 ms | 9 ms | 319 MB | 11 |
| `medium` | 126.7 KB | 2000 | **165 ms** | 117 ms | 187 ms | 287 ms | 6 ms | 321 MB | 11 |
| `large` | 1.3 MB | 20000 | **180 ms** | 132 ms | 202 ms | 306 ms | 20 ms | 335 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **254 ms** | 206 ms | 276 ms | 360 ms | 3 ms | 384 MB | 5 |
| `log500m` | 497 MB | 5295839 | **164 ms** | 116 ms | 186 ms | — (plaintext) | 3 ms | 364 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 77 ms | 78 ms | 83 ms | 88 ms | 69 ms |
| bundle executed (main:start) | 77 ms | 78 ms | 83 ms | 88 ms | 69 ms |
| config loaded | 100 ms | 101 ms | 105 ms | 106 ms | 92 ms |
| keybindings loaded | 100 ms | 101 ms | 105 ms | 106 ms | 92 ms |
| session state loaded | 100 ms | 101 ms | 105 ms | 106 ms | 92 ms |
| extensions scanned | 95 ms | 93 ms | 97 ms | 100 ms | 83 ms |
| themes ready | 105 ms | 106 ms | 109 ms | 112 ms | 96 ms |
| DI container created | 109 ms | 109 ms | 112 ms | 115 ms | 99 ms |
| workbench mounted | 148 ms | 149 ms | 150 ms | 164 ms | 136 ms |
| first frame | 148 ms | 149 ms | 150 ms | 164 ms | 135 ms |
| workbench activated | 155 ms | 155 ms | 156 ms | 170 ms | 141 ms |
| grammars preloaded | 159 ms | 159 ms | 161 ms | 174 ms | 143 ms |
| file read from disk | 163 ms | 164 ms | 176 ms | 251 ms | 152 ms |
| file decoded | 163 ms | 164 ms | 177 ms | 251 ms | 152 ms |
| document built | 164 ms | 164 ms | 177 ms | 252 ms | 152 ms |
| tokenizer attached to editor | 186 ms | 187 ms | 204 ms | 278 ms | — |
| tabs opened | 168 ms | 171 ms | 185 ms | 260 ms | 172 ms |
| built-in extensions registered | 324 ms | 324 ms | 339 ms | 391 ms | 237 ms |
| frame with file text | 185 ms | 185 ms | 202 ms | 276 ms | 186 ms |
| frame with highlighting | 290 ms | 286 ms | 306 ms | 360 ms | — |
| extension host up | 569 ms | 616 ms | 673 ms | 1017 ms | 410 ms |
| startup complete | 312 ms | 310 ms | 326 ms | 379 ms | 221 ms |
| to text (black box) | 188 ms | 187 ms | 202 ms | 276 ms | 186 ms |
| to highlight (black box) | 290 ms | 287 ms | 306 ms | 360 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 36 ms | 19 ms | 9 ms | 12 ms | — | 6 ms | 4 ms |
| `medium` failed | 32 ms | 13 ms | 12 ms | 10 ms | — | 9 ms | 5 ms |
| `large` failed | 33 ms | 28 ms | 19 ms | 22 ms | — | 17 ms | 15 ms |
| `xlarge` failed | 27 ms | 43 ms | 32 ms | 18 ms | — | 15 ms | 67 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
