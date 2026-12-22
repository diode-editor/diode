# File open benchmark

- Recorded: 2026-12-22T13:45:44.475Z, commit `696d65bcdd3e`, diode nightly-696d65b
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 74 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **169 ms** | 119 ms | 193 ms | 309 ms | 9 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **175 ms** | 125 ms | 199 ms | 318 ms | 6 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **182 ms** | 133 ms | 206 ms | 322 ms | 5 ms | 330 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **282 ms** | 232 ms | 306 ms | 401 ms | 5 ms | 377 MB | 5 |
| `log500m` | 497 MB | 5295839 | **185 ms** | 135 ms | 209 ms | — (plaintext) | 2 ms | 332 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 6 ms | 7 ms | 4 ms |
| node ready (bootstrapComplete) | 78 ms | 78 ms | 77 ms | 86 ms | 73 ms |
| bundle executed (main:start) | 78 ms | 78 ms | 77 ms | 86 ms | 73 ms |
| config loaded | 101 ms | 101 ms | 104 ms | 106 ms | 92 ms |
| keybindings loaded | 101 ms | 104 ms | 104 ms | 106 ms | 93 ms |
| session state loaded | 101 ms | 104 ms | 104 ms | 106 ms | 93 ms |
| extensions scanned | 93 ms | 95 ms | 95 ms | 101 ms | 86 ms |
| themes ready | 105 ms | 108 ms | 108 ms | 112 ms | 99 ms |
| DI container created | 109 ms | 111 ms | 112 ms | 116 ms | 103 ms |
| workbench mounted | 158 ms | 155 ms | 153 ms | 165 ms | 154 ms |
| first frame | 158 ms | 155 ms | 153 ms | 165 ms | 154 ms |
| workbench activated | 164 ms | 162 ms | 160 ms | 171 ms | 161 ms |
| grammars preloaded | 170 ms | 168 ms | 165 ms | 176 ms | 164 ms |
| file read from disk | 173 ms | 173 ms | 178 ms | 276 ms | 175 ms |
| file decoded | 173 ms | 173 ms | 178 ms | 276 ms | 176 ms |
| document built | 173 ms | 173 ms | 178 ms | 276 ms | 176 ms |
| tokenizer attached to editor | 193 ms | 199 ms | 206 ms | 307 ms | — |
| tabs opened | 178 ms | 180 ms | 187 ms | 286 ms | 195 ms |
| built-in extensions registered | 347 ms | 351 ms | 356 ms | 432 ms | 259 ms |
| frame with file text | 192 ms | 197 ms | 204 ms | 304 ms | 208 ms |
| frame with highlighting | 309 ms | 318 ms | 322 ms | 401 ms | — |
| extension host up | 599 ms | 662 ms | 711 ms | 1136 ms | 463 ms |
| startup complete | 332 ms | 335 ms | 342 ms | 417 ms | 243 ms |
| to text (black box) | 193 ms | 199 ms | 206 ms | 306 ms | 209 ms |
| to highlight (black box) | 309 ms | 318 ms | 322 ms | 401 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 3 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 36 ms | 17 ms | 12 ms | 14 ms | — | 10 ms | 4 ms |
| `medium` failed | 36 ms | 19 ms | 10 ms | 10 ms | — | 8 ms | 8 ms |
| `large` failed | 33 ms | 26 ms | 27 ms | 23 ms | — | 14 ms | 23 ms |
| `xlarge` failed | 46 ms | 26 ms | 26 ms | 29 ms | — | 13 ms | 63 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
