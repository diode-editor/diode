# File open benchmark

- Recorded: 2026-11-29T07:13:13.993Z, commit `0b9c13c9be73`, diode nightly-0b9c13c
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 63 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **141 ms** | 99 ms | 162 ms | 252 ms | 3 ms | 298 MB | 11 |
| `medium` | 126.7 KB | 2000 | **146 ms** | 104 ms | 167 ms | 259 ms | 9 ms | 304 MB | 11 |
| `large` | 1.3 MB | 20000 | **162 ms** | 119 ms | 182 ms | 273 ms | 8 ms | 318 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **229 ms** | 187 ms | 250 ms | 327 ms | 17 ms | 370 MB | 5 |
| `log500m` | 497 MB | 5295839 | **152 ms** | 109 ms | 172 ms | — (plaintext) | 4 ms | 344 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 8 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 67 ms | 68 ms | 72 ms | 86 ms | 63 ms |
| bundle executed (main:start) | 67 ms | 68 ms | 72 ms | 86 ms | 63 ms |
| config loaded | 87 ms | 87 ms | 93 ms | 106 ms | 84 ms |
| keybindings loaded | 88 ms | 89 ms | 95 ms | 107 ms | 85 ms |
| session state loaded | 88 ms | 89 ms | 95 ms | 107 ms | 85 ms |
| extensions scanned | 82 ms | 83 ms | 88 ms | 102 ms | 82 ms |
| themes ready | 91 ms | 92 ms | 99 ms | 112 ms | 88 ms |
| DI container created | 94 ms | 95 ms | 101 ms | 115 ms | 91 ms |
| workbench mounted | 129 ms | 130 ms | 138 ms | 148 ms | 124 ms |
| first frame | 128 ms | 130 ms | 138 ms | 148 ms | 124 ms |
| workbench activated | 136 ms | 136 ms | 146 ms | 155 ms | 129 ms |
| grammars preloaded | 140 ms | 141 ms | 151 ms | 160 ms | 131 ms |
| file read from disk | 144 ms | 144 ms | 160 ms | 224 ms | 139 ms |
| file decoded | 144 ms | 144 ms | 160 ms | 224 ms | 139 ms |
| document built | 144 ms | 145 ms | 160 ms | 224 ms | 139 ms |
| tokenizer attached to editor | 161 ms | 165 ms | 182 ms | 252 ms | — |
| tabs opened | 147 ms | 150 ms | 167 ms | 233 ms | 156 ms |
| built-in extensions registered | 282 ms | 287 ms | 300 ms | 353 ms | 211 ms |
| frame with file text | 160 ms | 163 ms | 180 ms | 250 ms | 169 ms |
| frame with highlighting | 252 ms | 258 ms | 272 ms | 327 ms | — |
| extension host up | 488 ms | 541 ms | 586 ms | 949 ms | 373 ms |
| startup complete | 271 ms | 278 ms | 290 ms | 343 ms | 199 ms |
| to text (black box) | 162 ms | 167 ms | 182 ms | 250 ms | 172 ms |
| to highlight (black box) | 252 ms | 259 ms | 273 ms | 327 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 30 ms | 13 ms | 11 ms | 7 ms | — | 5 ms | 3 ms |
| `medium` failed | 29 ms | 15 ms | 9 ms | 10 ms | — | 6 ms | 5 ms |
| `large` failed | 27 ms | 26 ms | 22 ms | 23 ms | — | 18 ms | 14 ms |
| `xlarge` failed | 35 ms | 27 ms | 12 ms | 19 ms | — | 10 ms | 75 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
