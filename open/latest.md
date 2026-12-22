# File open benchmark

- Recorded: 2026-12-22T14:45:24.079Z, commit `1d681dfa0496`, diode nightly-1d681df
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 77 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **189 ms** | 136 ms | 214 ms | 350 ms | 18 ms | 312 MB | 11 |
| `medium` | 126.7 KB | 2000 | **184 ms** | 131 ms | 209 ms | 330 ms | 3 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **197 ms** | 145 ms | 222 ms | 341 ms | 9 ms | 328 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **297 ms** | 244 ms | 321 ms | 419 ms | 4 ms | 377 MB | 5 |
| `log500m` | 497 MB | 5295839 | **200 ms** | 147 ms | 224 ms | — (plaintext) | 3 ms | 355 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 85 ms | 81 ms | 83 ms | 88 ms | 80 ms |
| bundle executed (main:start) | 85 ms | 81 ms | 83 ms | 88 ms | 80 ms |
| config loaded | 109 ms | 104 ms | 107 ms | 110 ms | 108 ms |
| keybindings loaded | 110 ms | 105 ms | 110 ms | 111 ms | 108 ms |
| session state loaded | 110 ms | 106 ms | 110 ms | 111 ms | 108 ms |
| extensions scanned | 100 ms | 98 ms | 101 ms | 104 ms | 97 ms |
| themes ready | 118 ms | 110 ms | 115 ms | 117 ms | 112 ms |
| DI container created | 123 ms | 114 ms | 118 ms | 122 ms | 116 ms |
| workbench mounted | 170 ms | 164 ms | 167 ms | 169 ms | 165 ms |
| first frame | 170 ms | 164 ms | 167 ms | 169 ms | 165 ms |
| workbench activated | 179 ms | 171 ms | 174 ms | 177 ms | 173 ms |
| grammars preloaded | 184 ms | 176 ms | 179 ms | 182 ms | 175 ms |
| file read from disk | 187 ms | 181 ms | 193 ms | 288 ms | 186 ms |
| file decoded | 187 ms | 181 ms | 193 ms | 288 ms | 186 ms |
| document built | 187 ms | 181 ms | 194 ms | 289 ms | 187 ms |
| tokenizer attached to editor | 214 ms | 208 ms | 221 ms | 320 ms | — |
| tabs opened | 192 ms | 188 ms | 203 ms | 300 ms | 207 ms |
| built-in extensions registered | 383 ms | 365 ms | 376 ms | 454 ms | 280 ms |
| frame with file text | 214 ms | 206 ms | 219 ms | 318 ms | 224 ms |
| frame with highlighting | 350 ms | 329 ms | 341 ms | 419 ms | — |
| extension host up | 638 ms | 654 ms | 749 ms | 1177 ms | 492 ms |
| startup complete | 367 ms | 349 ms | 360 ms | 436 ms | 262 ms |
| to text (black box) | 214 ms | 209 ms | 222 ms | 321 ms | 224 ms |
| to highlight (black box) | 350 ms | 330 ms | 341 ms | 419 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 2 ms | 3 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 35 ms | 18 ms | 12 ms | 11 ms | — | 8 ms | 4 ms |
| `medium` failed | 34 ms | 18 ms | 15 ms | 11 ms | — | 12 ms | 8 ms |
| `large` failed | 40 ms | 31 ms | 26 ms | 26 ms | — | 18 ms | 18 ms |
| `xlarge` failed | 28 ms | 29 ms | 16 ms | 18 ms | — | 14 ms | 97 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
