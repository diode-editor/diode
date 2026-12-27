# File open benchmark

- Recorded: 2026-12-27T23:33:41.699Z, commit `e395ee8b480e`, diode nightly-e395ee8
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **174 ms** | 123 ms | 198 ms | 314 ms | 10 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **174 ms** | 123 ms | 197 ms | 325 ms | 10 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **186 ms** | 134 ms | 209 ms | 337 ms | 7 ms | 333 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **276 ms** | 225 ms | 299 ms | 402 ms | 9 ms | 379 MB | 5 |
| `log500m` | 497 MB | 5295839 | **186 ms** | 135 ms | 210 ms | — (plaintext) | 6 ms | 353 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 77 ms | 77 ms | 78 ms | 86 ms | 76 ms |
| bundle executed (main:start) | 77 ms | 77 ms | 78 ms | 86 ms | 76 ms |
| config loaded | 100 ms | 101 ms | 104 ms | 111 ms | 100 ms |
| keybindings loaded | 101 ms | 101 ms | 105 ms | 111 ms | 100 ms |
| session state loaded | 101 ms | 102 ms | 105 ms | 111 ms | 100 ms |
| extensions scanned | 94 ms | 93 ms | 96 ms | 101 ms | 90 ms |
| themes ready | 106 ms | 107 ms | 110 ms | 115 ms | 104 ms |
| DI container created | 110 ms | 110 ms | 113 ms | 119 ms | 108 ms |
| workbench mounted | 158 ms | 155 ms | 154 ms | 161 ms | 150 ms |
| first frame | 158 ms | 155 ms | 154 ms | 161 ms | 150 ms |
| workbench activated | 166 ms | 162 ms | 162 ms | 168 ms | 157 ms |
| grammars preloaded | 172 ms | 167 ms | 168 ms | 173 ms | 159 ms |
| file read from disk | 174 ms | 172 ms | 181 ms | 270 ms | 169 ms |
| file decoded | 175 ms | 172 ms | 181 ms | 270 ms | 169 ms |
| document built | 175 ms | 172 ms | 181 ms | 270 ms | 169 ms |
| tokenizer attached to editor | 197 ms | 197 ms | 211 ms | 301 ms | — |
| tabs opened | 181 ms | 179 ms | 190 ms | 281 ms | 191 ms |
| built-in extensions registered | 348 ms | 358 ms | 369 ms | 434 ms | 262 ms |
| frame with file text | 196 ms | 195 ms | 206 ms | 299 ms | 210 ms |
| frame with highlighting | 314 ms | 325 ms | 337 ms | 402 ms | — |
| extension host up | 611 ms | 642 ms | 733 ms | 1143 ms | 464 ms |
| startup complete | 331 ms | 343 ms | 354 ms | 418 ms | 247 ms |
| to text (black box) | 198 ms | 197 ms | 209 ms | 299 ms | 210 ms |
| to highlight (black box) | 314 ms | 325 ms | 337 ms | 402 ms | — |
| gap black − white (text) | 3 ms | 3 ms | 1 ms | 3 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 38 ms | 18 ms | 14 ms | 14 ms | — | 8 ms | 4 ms |
| `medium` failed | 36 ms | 20 ms | 13 ms | 10 ms | — | 8 ms | 8 ms |
| `large` failed | 34 ms | 31 ms | 31 ms | 25 ms | — | 21 ms | 20 ms |
| `xlarge` failed | 35 ms | 24 ms | 25 ms | 25 ms | — | 17 ms | 84 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
