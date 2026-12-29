# File open benchmark

- Recorded: 2026-12-29T21:04:34.994Z, commit `171507a3c067`, diode nightly-171507a
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 18 ms; binary floor (`diode --version` over PTY, median): 54 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **126 ms** | 90 ms | 144 ms | 215 ms | 8 ms | 317 MB | 11 |
| `medium` | 126.7 KB | 2000 | **122 ms** | 86 ms | 140 ms | 211 ms | 8 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **136 ms** | 100 ms | 154 ms | 225 ms | 6 ms | 338 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **199 ms** | 163 ms | 217 ms | 285 ms | 6 ms | 392 MB | 5 |
| `log500m` | 497 MB | 5295839 | **131 ms** | 95 ms | 149 ms | — (plaintext) | 1 ms | 367 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 6 ms | 8 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 57 ms | 58 ms | 62 ms | 69 ms | 57 ms |
| bundle executed (main:start) | 57 ms | 58 ms | 63 ms | 69 ms | 57 ms |
| config loaded | 74 ms | 72 ms | 83 ms | 93 ms | 74 ms |
| keybindings loaded | 74 ms | 74 ms | 83 ms | 93 ms | 74 ms |
| session state loaded | 74 ms | 74 ms | 83 ms | 93 ms | 74 ms |
| extensions scanned | 68 ms | 68 ms | 77 ms | 87 ms | 68 ms |
| themes ready | 77 ms | 77 ms | 86 ms | 96 ms | 79 ms |
| DI container created | 79 ms | 79 ms | 88 ms | 98 ms | 81 ms |
| workbench mounted | 112 ms | 108 ms | 116 ms | 130 ms | 110 ms |
| first frame | 111 ms | 108 ms | 116 ms | 130 ms | 110 ms |
| workbench activated | 117 ms | 113 ms | 120 ms | 135 ms | 114 ms |
| grammars preloaded | 126 ms | 117 ms | 127 ms | 139 ms | 115 ms |
| file read from disk | 128 ms | 120 ms | 135 ms | 192 ms | 124 ms |
| file decoded | 128 ms | 120 ms | 135 ms | 193 ms | 124 ms |
| document built | 128 ms | 120 ms | 135 ms | 193 ms | 124 ms |
| tokenizer attached to editor | 144 ms | 137 ms | 152 ms | 218 ms | — |
| tabs opened | 132 ms | 124 ms | 141 ms | 201 ms | 137 ms |
| built-in extensions registered | 242 ms | 238 ms | 254 ms | 310 ms | 188 ms |
| frame with file text | 143 ms | 135 ms | 150 ms | 215 ms | 148 ms |
| frame with highlighting | 215 ms | 210 ms | 225 ms | 285 ms | — |
| extension host up | 424 ms | 452 ms | 484 ms | 833 ms | 320 ms |
| startup complete | 231 ms | 227 ms | 243 ms | 300 ms | 177 ms |
| to text (black box) | 144 ms | 140 ms | 154 ms | 217 ms | 149 ms |
| to highlight (black box) | 215 ms | 211 ms | 225 ms | 285 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 3 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 12 ms | 9 ms | 5 ms | 6 ms | — | 4 ms | 3 ms |
| `medium` failed | 19 ms | 14 ms | 9 ms | 7 ms | — | 4 ms | 4 ms |
| `large` failed | 25 ms | 17 ms | 21 ms | 20 ms | — | 14 ms | 12 ms |
| `xlarge` failed | 27 ms | 22 ms | 19 ms | 16 ms | — | 13 ms | 43 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
