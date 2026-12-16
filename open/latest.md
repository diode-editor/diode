# File open benchmark

- Recorded: 2026-12-16T03:05:47.100Z, commit `bb25547d0280`, diode nightly-bb25547
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 19 ms; binary floor (`diode --version` over PTY, median): 55 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **126 ms** | 90 ms | 145 ms | 217 ms | 6 ms | 306 MB | 11 |
| `medium` | 126.7 KB | 2000 | **128 ms** | 92 ms | 147 ms | 223 ms | 5 ms | 310 MB | 11 |
| `large` | 1.3 MB | 20000 | **144 ms** | 107 ms | 163 ms | 237 ms | 7 ms | 327 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **203 ms** | 167 ms | 222 ms | 291 ms | 4 ms | 383 MB | 5 |
| `log500m` | 497 MB | 5295839 | **127 ms** | 90 ms | 146 ms | — (plaintext) | 9 ms | 369 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 6 ms | 6 ms | 11 ms | 5 ms |
| node ready (bootstrapComplete) | 60 ms | 61 ms | 64 ms | 78 ms | 54 ms |
| bundle executed (main:start) | 60 ms | 61 ms | 64 ms | 78 ms | 54 ms |
| config loaded | 78 ms | 80 ms | 79 ms | 96 ms | 72 ms |
| keybindings loaded | 78 ms | 80 ms | 79 ms | 96 ms | 72 ms |
| session state loaded | 78 ms | 80 ms | 79 ms | 96 ms | 72 ms |
| extensions scanned | 72 ms | 73 ms | 74 ms | 89 ms | 67 ms |
| themes ready | 83 ms | 85 ms | 83 ms | 101 ms | 78 ms |
| DI container created | 85 ms | 87 ms | 86 ms | 104 ms | 80 ms |
| workbench mounted | 116 ms | 116 ms | 118 ms | 136 ms | 107 ms |
| first frame | 116 ms | 116 ms | 118 ms | 136 ms | 107 ms |
| workbench activated | 121 ms | 121 ms | 124 ms | 142 ms | 111 ms |
| grammars preloaded | 125 ms | 126 ms | 133 ms | 151 ms | 113 ms |
| file read from disk | 127 ms | 128 ms | 141 ms | 199 ms | 121 ms |
| file decoded | 127 ms | 128 ms | 141 ms | 199 ms | 121 ms |
| document built | 128 ms | 128 ms | 141 ms | 200 ms | 121 ms |
| tokenizer attached to editor | 143 ms | 146 ms | 161 ms | 223 ms | — |
| tabs opened | 131 ms | 134 ms | 150 ms | 208 ms | 133 ms |
| built-in extensions registered | 247 ms | 250 ms | 267 ms | 315 ms | 188 ms |
| frame with file text | 143 ms | 145 ms | 160 ms | 221 ms | 146 ms |
| frame with highlighting | 217 ms | 223 ms | 237 ms | 291 ms | — |
| extension host up | 437 ms | 478 ms | 514 ms | 842 ms | 315 ms |
| startup complete | 236 ms | 241 ms | 256 ms | 306 ms | 175 ms |
| to text (black box) | 145 ms | 147 ms | 163 ms | 222 ms | 146 ms |
| to highlight (black box) | 217 ms | 223 ms | 237 ms | 291 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 3 ms | 2 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 12 ms | 9 ms | 9 ms | 8 ms | — | 4 ms | 3 ms |
| `medium` failed | 22 ms | 12 ms | 9 ms | 8 ms | — | 5 ms | 4 ms |
| `large` failed | 24 ms | 19 ms | 14 ms | 19 ms | — | 13 ms | 14 ms |
| `xlarge` failed | 33 ms | 26 ms | 20 ms | 24 ms | — | 11 ms | 45 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
