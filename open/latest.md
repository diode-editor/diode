# File open benchmark

- Recorded: 2026-11-30T18:48:52.299Z, commit `d645a9da8a14`, diode nightly-d645a9d
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 54 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **122 ms** | 87 ms | 141 ms | 221 ms | 14 ms | 302 MB | 11 |
| `medium` | 126.7 KB | 2000 | **127 ms** | 92 ms | 146 ms | 229 ms | 4 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **136 ms** | 101 ms | 155 ms | 231 ms | 7 ms | 321 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **211 ms** | 176 ms | 230 ms | 298 ms | 19 ms | 376 MB | 5 |
| `log500m` | 497 MB | 5295839 | **148 ms** | 113 ms | 167 ms | — (plaintext) | 2 ms | 326 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 6 ms | 12 ms | 5 ms |
| node ready (bootstrapComplete) | 58 ms | 58 ms | 61 ms | 77 ms | 58 ms |
| bundle executed (main:start) | 58 ms | 58 ms | 61 ms | 77 ms | 58 ms |
| config loaded | 79 ms | 78 ms | 81 ms | 107 ms | 75 ms |
| keybindings loaded | 79 ms | 78 ms | 81 ms | 107 ms | 75 ms |
| session state loaded | 79 ms | 78 ms | 81 ms | 107 ms | 75 ms |
| extensions scanned | 75 ms | 72 ms | 75 ms | 97 ms | 69 ms |
| themes ready | 82 ms | 81 ms | 83 ms | 110 ms | 79 ms |
| DI container created | 84 ms | 85 ms | 86 ms | 113 ms | 83 ms |
| workbench mounted | 114 ms | 114 ms | 114 ms | 143 ms | 121 ms |
| first frame | 114 ms | 114 ms | 114 ms | 143 ms | 121 ms |
| workbench activated | 119 ms | 121 ms | 121 ms | 148 ms | 133 ms |
| grammars preloaded | 123 ms | 127 ms | 129 ms | 152 ms | 135 ms |
| file read from disk | 125 ms | 129 ms | 137 ms | 205 ms | 143 ms |
| file decoded | 125 ms | 130 ms | 137 ms | 205 ms | 143 ms |
| document built | 125 ms | 130 ms | 137 ms | 206 ms | 143 ms |
| tokenizer attached to editor | 141 ms | 146 ms | 154 ms | 232 ms | — |
| tabs opened | 129 ms | 135 ms | 142 ms | 214 ms | 157 ms |
| built-in extensions registered | 249 ms | 253 ms | 257 ms | 323 ms | 210 ms |
| frame with file text | 141 ms | 145 ms | 152 ms | 229 ms | 166 ms |
| frame with highlighting | 221 ms | 229 ms | 231 ms | 298 ms | — |
| extension host up | 439 ms | 487 ms | 510 ms | 940 ms | 357 ms |
| startup complete | 241 ms | 245 ms | 249 ms | 314 ms | 198 ms |
| to text (black box) | 141 ms | 146 ms | 155 ms | 230 ms | 167 ms |
| to highlight (black box) | 221 ms | 229 ms | 231 ms | 298 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 2 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 11 ms | 10 ms | 6 ms | 7 ms | — | 4 ms | 3 ms |
| `medium` failed | 24 ms | 13 ms | 8 ms | 8 ms | — | 9 ms | 4 ms |
| `large` failed | 32 ms | 20 ms | 19 ms | 17 ms | — | 9 ms | 14 ms |
| `xlarge` failed | 24 ms | 35 ms | 22 ms | 16 ms | — | 8 ms | 52 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
