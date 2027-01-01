# File open benchmark

- Recorded: 2027-01-01T20:37:56.856Z, commit `8aea21fefb26`, diode nightly-8aea21f
- Machine: Intel(R) Xeon(R) Platinum 8370C CPU @ 2.80GHz (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 22 ms; binary floor (`diode --version` over PTY, median): 73 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **172 ms** | 122 ms | 195 ms | 319 ms | 6 ms | 317 MB | 11 |
| `medium` | 126.7 KB | 2000 | **176 ms** | 125 ms | 198 ms | 317 ms | 8 ms | 321 MB | 11 |
| `large` | 1.3 MB | 20000 | **188 ms** | 138 ms | 211 ms | 332 ms | 6 ms | 334 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **292 ms** | 241 ms | 314 ms | 409 ms | 16 ms | 381 MB | 5 |
| `log500m` | 497 MB | 5295839 | **189 ms** | 138 ms | 211 ms | — (plaintext) | 5 ms | 355 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 5 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 77 ms | 77 ms | 77 ms | 91 ms | 74 ms |
| bundle executed (main:start) | 77 ms | 77 ms | 77 ms | 91 ms | 74 ms |
| config loaded | 105 ms | 100 ms | 102 ms | 118 ms | 99 ms |
| keybindings loaded | 105 ms | 100 ms | 103 ms | 119 ms | 101 ms |
| session state loaded | 105 ms | 100 ms | 103 ms | 119 ms | 101 ms |
| extensions scanned | 96 ms | 93 ms | 95 ms | 109 ms | 92 ms |
| themes ready | 110 ms | 106 ms | 107 ms | 123 ms | 107 ms |
| DI container created | 113 ms | 109 ms | 111 ms | 127 ms | 110 ms |
| workbench mounted | 157 ms | 155 ms | 155 ms | 169 ms | 151 ms |
| first frame | 157 ms | 155 ms | 155 ms | 169 ms | 151 ms |
| workbench activated | 164 ms | 162 ms | 161 ms | 177 ms | 159 ms |
| grammars preloaded | 170 ms | 167 ms | 168 ms | 182 ms | 161 ms |
| file read from disk | 172 ms | 171 ms | 179 ms | 287 ms | 171 ms |
| file decoded | 172 ms | 171 ms | 179 ms | 287 ms | 171 ms |
| document built | 173 ms | 171 ms | 180 ms | 288 ms | 171 ms |
| tokenizer attached to editor | 195 ms | 196 ms | 210 ms | 314 ms | — |
| tabs opened | 178 ms | 178 ms | 190 ms | 298 ms | 192 ms |
| built-in extensions registered | 352 ms | 349 ms | 365 ms | 441 ms | 266 ms |
| frame with file text | 194 ms | 194 ms | 208 ms | 312 ms | 211 ms |
| frame with highlighting | 319 ms | 317 ms | 331 ms | 409 ms | — |
| extension host up | 608 ms | 660 ms | 726 ms | 1157 ms | 465 ms |
| startup complete | 337 ms | 334 ms | 349 ms | 425 ms | 248 ms |
| to text (black box) | 195 ms | 198 ms | 211 ms | 314 ms | 211 ms |
| to highlight (black box) | 319 ms | 317 ms | 332 ms | 409 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 2 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 35 ms | 15 ms | 15 ms | 15 ms | — | 9 ms | 4 ms |
| `medium` failed | 31 ms | 17 ms | 12 ms | 11 ms | — | 9 ms | 10 ms |
| `large` failed | 39 ms | 24 ms | 26 ms | 21 ms | — | 15 ms | 19 ms |
| `xlarge` failed | 34 ms | 31 ms | 23 ms | 18 ms | — | 19 ms | 98 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
