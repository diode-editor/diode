# File open benchmark

- Recorded: 2026-12-13T19:10:32.742Z, commit `fec60c110bed`, diode nightly-fec60c1
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 76 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **180 ms** | 129 ms | 205 ms | 321 ms | 7 ms | 301 MB | 11 |
| `medium` | 126.7 KB | 2000 | **180 ms** | 130 ms | 205 ms | 321 ms | 6 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **191 ms** | 141 ms | 216 ms | 341 ms | 5 ms | 319 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **288 ms** | 237 ms | 313 ms | 412 ms | 3 ms | 368 MB | 5 |
| `log500m` | 497 MB | 5295839 | **184 ms** | 133 ms | 208 ms | — (plaintext) | 6 ms | 350 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 78 ms | 78 ms | 79 ms | 87 ms | 77 ms |
| bundle executed (main:start) | 78 ms | 78 ms | 79 ms | 87 ms | 77 ms |
| config loaded | 101 ms | 102 ms | 105 ms | 107 ms | 101 ms |
| keybindings loaded | 102 ms | 105 ms | 106 ms | 108 ms | 101 ms |
| session state loaded | 102 ms | 105 ms | 106 ms | 108 ms | 102 ms |
| extensions scanned | 95 ms | 95 ms | 97 ms | 99 ms | 91 ms |
| themes ready | 108 ms | 109 ms | 110 ms | 112 ms | 106 ms |
| DI container created | 111 ms | 113 ms | 114 ms | 116 ms | 109 ms |
| workbench mounted | 164 ms | 161 ms | 158 ms | 169 ms | 152 ms |
| first frame | 164 ms | 161 ms | 158 ms | 169 ms | 152 ms |
| workbench activated | 173 ms | 168 ms | 166 ms | 176 ms | 159 ms |
| grammars preloaded | 178 ms | 173 ms | 171 ms | 183 ms | 161 ms |
| file read from disk | 180 ms | 177 ms | 187 ms | 282 ms | 172 ms |
| file decoded | 180 ms | 177 ms | 187 ms | 282 ms | 172 ms |
| document built | 181 ms | 177 ms | 187 ms | 283 ms | 172 ms |
| tokenizer attached to editor | 205 ms | 204 ms | 215 ms | 311 ms | — |
| tabs opened | 187 ms | 185 ms | 197 ms | 293 ms | 191 ms |
| built-in extensions registered | 360 ms | 357 ms | 371 ms | 442 ms | 260 ms |
| frame with file text | 204 ms | 202 ms | 213 ms | 310 ms | 207 ms |
| frame with highlighting | 321 ms | 321 ms | 340 ms | 411 ms | — |
| extension host up | 619 ms | 651 ms | 739 ms | 1141 ms | 463 ms |
| startup complete | 344 ms | 341 ms | 358 ms | 428 ms | 246 ms |
| to text (black box) | 205 ms | 205 ms | 216 ms | 313 ms | 208 ms |
| to highlight (black box) | 321 ms | 321 ms | 341 ms | 412 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 3 ms | 3 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 37 ms | 17 ms | 15 ms | 14 ms | — | 11 ms | 4 ms |
| `medium` failed | 35 ms | 22 ms | 13 ms | 14 ms | — | 8 ms | 7 ms |
| `large` failed | 35 ms | 18 ms | 25 ms | 33 ms | — | 19 ms | 25 ms |
| `xlarge` failed | 31 ms | 24 ms | 16 ms | 19 ms | — | 14 ms | 93 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
