# File open benchmark

- Recorded: 2026-12-13T10:53:59.466Z, commit `1a8e645a50b5`, diode nightly-1a8e645
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 18 ms; binary floor (`diode --version` over PTY, median): 54 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **131 ms** | 96 ms | 149 ms | 225 ms | 8 ms | 304 MB | 11 |
| `medium` | 126.7 KB | 2000 | **132 ms** | 97 ms | 151 ms | 228 ms | 6 ms | 309 MB | 11 |
| `large` | 1.3 MB | 20000 | **138 ms** | 103 ms | 156 ms | 233 ms | 8 ms | 323 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **214 ms** | 178 ms | 232 ms | 295 ms | 12 ms | 373 MB | 5 |
| `log500m` | 497 MB | 5295839 | **137 ms** | 102 ms | 156 ms | — (plaintext) | 2 ms | 328 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 6 ms | 7 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 62 ms | 60 ms | 64 ms | 79 ms | 57 ms |
| bundle executed (main:start) | 62 ms | 60 ms | 64 ms | 79 ms | 57 ms |
| config loaded | 77 ms | 74 ms | 81 ms | 101 ms | 70 ms |
| keybindings loaded | 77 ms | 74 ms | 85 ms | 103 ms | 71 ms |
| session state loaded | 77 ms | 74 ms | 85 ms | 103 ms | 71 ms |
| extensions scanned | 72 ms | 69 ms | 79 ms | 96 ms | 67 ms |
| themes ready | 80 ms | 78 ms | 88 ms | 106 ms | 75 ms |
| DI container created | 83 ms | 81 ms | 90 ms | 109 ms | 78 ms |
| workbench mounted | 117 ms | 116 ms | 119 ms | 139 ms | 112 ms |
| first frame | 117 ms | 116 ms | 119 ms | 139 ms | 112 ms |
| workbench activated | 124 ms | 125 ms | 125 ms | 148 ms | 117 ms |
| grammars preloaded | 132 ms | 130 ms | 129 ms | 152 ms | 124 ms |
| file read from disk | 134 ms | 132 ms | 136 ms | 211 ms | 131 ms |
| file decoded | 134 ms | 132 ms | 136 ms | 211 ms | 131 ms |
| document built | 134 ms | 132 ms | 137 ms | 211 ms | 132 ms |
| tokenizer attached to editor | 149 ms | 150 ms | 157 ms | 231 ms | — |
| tabs opened | 138 ms | 137 ms | 142 ms | 218 ms | 144 ms |
| built-in extensions registered | 251 ms | 253 ms | 263 ms | 319 ms | 197 ms |
| frame with file text | 148 ms | 148 ms | 154 ms | 229 ms | 155 ms |
| frame with highlighting | 225 ms | 227 ms | 233 ms | 295 ms | — |
| extension host up | 450 ms | 487 ms | 527 ms | 871 ms | 345 ms |
| startup complete | 242 ms | 245 ms | 252 ms | 310 ms | 185 ms |
| to text (black box) | 149 ms | 151 ms | 156 ms | 232 ms | 156 ms |
| to highlight (black box) | 225 ms | 228 ms | 233 ms | 295 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 17 ms | 11 ms | 8 ms | 7 ms | — | 5 ms | 3 ms |
| `medium` failed | 23 ms | 12 ms | 10 ms | 7 ms | — | 7 ms | 4 ms |
| `large` failed | 33 ms | 21 ms | 22 ms | 21 ms | — | 18 ms | 17 ms |
| `xlarge` failed | 32 ms | 21 ms | 25 ms | 22 ms | — | 15 ms | 59 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
