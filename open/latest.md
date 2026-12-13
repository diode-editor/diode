# File open benchmark

- Recorded: 2026-12-13T10:04:21.496Z, commit `c23807f46f3f`, diode nightly-c23807f
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 76 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **187 ms** | 136 ms | 211 ms | 335 ms | 12 ms | 302 MB | 11 |
| `medium` | 126.7 KB | 2000 | **191 ms** | 140 ms | 216 ms | 337 ms | 4 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **199 ms** | 148 ms | 223 ms | 351 ms | 17 ms | 318 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **326 ms** | 275 ms | 350 ms | 451 ms | 13 ms | 369 MB | 5 |
| `log500m` | 497 MB | 5295839 | **204 ms** | 153 ms | 229 ms | — (plaintext) | 1 ms | 339 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 9 ms | 10 ms | 6 ms |
| node ready (bootstrapComplete) | 81 ms | 83 ms | 87 ms | 112 ms | 77 ms |
| bundle executed (main:start) | 81 ms | 83 ms | 87 ms | 112 ms | 77 ms |
| config loaded | 103 ms | 107 ms | 110 ms | 139 ms | 105 ms |
| keybindings loaded | 105 ms | 107 ms | 110 ms | 139 ms | 106 ms |
| session state loaded | 105 ms | 107 ms | 111 ms | 139 ms | 106 ms |
| extensions scanned | 97 ms | 98 ms | 102 ms | 131 ms | 97 ms |
| themes ready | 110 ms | 113 ms | 117 ms | 143 ms | 110 ms |
| DI container created | 113 ms | 118 ms | 121 ms | 151 ms | 114 ms |
| workbench mounted | 167 ms | 170 ms | 167 ms | 199 ms | 162 ms |
| first frame | 167 ms | 170 ms | 167 ms | 199 ms | 162 ms |
| workbench activated | 175 ms | 177 ms | 174 ms | 207 ms | 171 ms |
| grammars preloaded | 181 ms | 183 ms | 180 ms | 212 ms | 173 ms |
| file read from disk | 184 ms | 186 ms | 193 ms | 319 ms | 186 ms |
| file decoded | 184 ms | 186 ms | 193 ms | 319 ms | 186 ms |
| document built | 184 ms | 186 ms | 194 ms | 320 ms | 187 ms |
| tokenizer attached to editor | 211 ms | 217 ms | 223 ms | 352 ms | — |
| tabs opened | 189 ms | 195 ms | 203 ms | 332 ms | 210 ms |
| built-in extensions registered | 375 ms | 375 ms | 385 ms | 485 ms | 289 ms |
| frame with file text | 210 ms | 215 ms | 221 ms | 350 ms | 229 ms |
| frame with highlighting | 335 ms | 336 ms | 349 ms | 451 ms | — |
| extension host up | 663 ms | 715 ms | 782 ms | 1252 ms | 487 ms |
| startup complete | 362 ms | 361 ms | 373 ms | 474 ms | 273 ms |
| to text (black box) | 211 ms | 216 ms | 223 ms | 350 ms | 229 ms |
| to highlight (black box) | 335 ms | 337 ms | 351 ms | 451 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 1 ms | 0 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 32 ms | 17 ms | 15 ms | 13 ms | — | 10 ms | 5 ms |
| `medium` failed | 35 ms | 17 ms | 15 ms | 12 ms | — | 13 ms | 6 ms |
| `large` failed | 41 ms | 27 ms | 27 ms | 29 ms | — | 23 ms | 22 ms |
| `xlarge` failed | 33 ms | 48 ms | 31 ms | 36 ms | — | 17 ms | 75 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
