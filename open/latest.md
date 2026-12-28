# File open benchmark

- Recorded: 2026-12-28T02:25:32.517Z, commit `3235568d8c6a`, diode nightly-3235568
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **185 ms** | 134 ms | 209 ms | 333 ms | 31 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **186 ms** | 135 ms | 210 ms | 333 ms | 5 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **205 ms** | 154 ms | 229 ms | 350 ms | 11 ms | 331 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **301 ms** | 250 ms | 325 ms | 426 ms | 18 ms | 380 MB | 5 |
| `log500m` | 497 MB | 5295839 | **198 ms** | 147 ms | 222 ms | — (plaintext) | 4 ms | 353 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 81 ms | 83 ms | 83 ms | 98 ms | 75 ms |
| bundle executed (main:start) | 81 ms | 83 ms | 83 ms | 98 ms | 75 ms |
| config loaded | 106 ms | 108 ms | 108 ms | 123 ms | 100 ms |
| keybindings loaded | 106 ms | 109 ms | 109 ms | 123 ms | 102 ms |
| session state loaded | 106 ms | 109 ms | 109 ms | 123 ms | 102 ms |
| extensions scanned | 97 ms | 101 ms | 104 ms | 114 ms | 92 ms |
| themes ready | 111 ms | 114 ms | 115 ms | 128 ms | 106 ms |
| DI container created | 115 ms | 118 ms | 119 ms | 131 ms | 110 ms |
| workbench mounted | 162 ms | 163 ms | 167 ms | 178 ms | 158 ms |
| first frame | 162 ms | 163 ms | 167 ms | 178 ms | 158 ms |
| workbench activated | 170 ms | 171 ms | 174 ms | 186 ms | 165 ms |
| grammars preloaded | 175 ms | 177 ms | 179 ms | 191 ms | 167 ms |
| file read from disk | 180 ms | 182 ms | 194 ms | 297 ms | 180 ms |
| file decoded | 180 ms | 182 ms | 194 ms | 297 ms | 180 ms |
| document built | 180 ms | 182 ms | 195 ms | 298 ms | 180 ms |
| tokenizer attached to editor | 208 ms | 211 ms | 227 ms | 327 ms | — |
| tabs opened | 186 ms | 190 ms | 205 ms | 308 ms | 200 ms |
| built-in extensions registered | 370 ms | 371 ms | 388 ms | 462 ms | 282 ms |
| frame with file text | 207 ms | 209 ms | 225 ms | 325 ms | 221 ms |
| frame with highlighting | 333 ms | 333 ms | 350 ms | 426 ms | — |
| extension host up | 648 ms | 702 ms | 776 ms | 1214 ms | 470 ms |
| startup complete | 356 ms | 356 ms | 373 ms | 447 ms | 263 ms |
| to text (black box) | 209 ms | 210 ms | 229 ms | 325 ms | 222 ms |
| to highlight (black box) | 333 ms | 333 ms | 350 ms | 426 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 3 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 35 ms | 14 ms | 13 ms | 13 ms | — | 7 ms | 5 ms |
| `medium` failed | 33 ms | 20 ms | 16 ms | 12 ms | — | 9 ms | 5 ms |
| `large` failed | 38 ms | 23 ms | 25 ms | 19 ms | — | 19 ms | 21 ms |
| `xlarge` failed | 28 ms | 24 ms | 16 ms | 18 ms | — | 14 ms | 95 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
