# File open benchmark

- Recorded: 2026-12-13T12:41:47.834Z, commit `980a5927b311`, diode nightly-980a592
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 23 ms; binary floor (`diode --version` over PTY, median): 72 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **162 ms** | 112 ms | 184 ms | 303 ms | 9 ms | 303 MB | 11 |
| `medium` | 126.7 KB | 2000 | **165 ms** | 116 ms | 188 ms | 307 ms | 5 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **173 ms** | 124 ms | 196 ms | 317 ms | 7 ms | 318 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **280 ms** | 231 ms | 303 ms | 399 ms | 14 ms | 369 MB | 5 |
| `log500m` | 497 MB | 5295839 | **186 ms** | 137 ms | 209 ms | — (plaintext) | 10 ms | 326 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 74 ms | 75 ms | 75 ms | 86 ms | 72 ms |
| bundle executed (main:start) | 74 ms | 75 ms | 75 ms | 86 ms | 72 ms |
| config loaded | 98 ms | 94 ms | 95 ms | 112 ms | 94 ms |
| keybindings loaded | 99 ms | 97 ms | 98 ms | 112 ms | 94 ms |
| session state loaded | 100 ms | 97 ms | 99 ms | 112 ms | 94 ms |
| extensions scanned | 90 ms | 89 ms | 90 ms | 104 ms | 87 ms |
| themes ready | 103 ms | 101 ms | 103 ms | 116 ms | 98 ms |
| DI container created | 107 ms | 104 ms | 106 ms | 119 ms | 102 ms |
| workbench mounted | 148 ms | 147 ms | 146 ms | 163 ms | 152 ms |
| first frame | 148 ms | 147 ms | 146 ms | 163 ms | 152 ms |
| workbench activated | 154 ms | 153 ms | 153 ms | 170 ms | 159 ms |
| grammars preloaded | 159 ms | 159 ms | 158 ms | 177 ms | 162 ms |
| file read from disk | 162 ms | 162 ms | 171 ms | 271 ms | 174 ms |
| file decoded | 162 ms | 162 ms | 171 ms | 271 ms | 174 ms |
| document built | 162 ms | 163 ms | 171 ms | 271 ms | 174 ms |
| tokenizer attached to editor | 182 ms | 187 ms | 195 ms | 301 ms | — |
| tabs opened | 167 ms | 169 ms | 179 ms | 281 ms | 192 ms |
| built-in extensions registered | 332 ms | 337 ms | 346 ms | 426 ms | 252 ms |
| frame with file text | 181 ms | 185 ms | 193 ms | 299 ms | 208 ms |
| frame with highlighting | 302 ms | 307 ms | 316 ms | 399 ms | — |
| extension host up | 583 ms | 634 ms | 699 ms | 1120 ms | 444 ms |
| startup complete | 318 ms | 325 ms | 334 ms | 415 ms | 240 ms |
| to text (black box) | 184 ms | 188 ms | 196 ms | 303 ms | 209 ms |
| to highlight (black box) | 303 ms | 307 ms | 317 ms | 399 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 33 ms | 16 ms | 13 ms | 9 ms | — | 6 ms | 4 ms |
| `medium` failed | 33 ms | 16 ms | 11 ms | 11 ms | — | 5 ms | 7 ms |
| `large` failed | 33 ms | 23 ms | 22 ms | 31 ms | — | 20 ms | 18 ms |
| `xlarge` failed | 30 ms | 29 ms | 14 ms | 15 ms | — | 15 ms | 82 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
