# File open benchmark

- Recorded: 2026-12-12T21:01:59.939Z, commit `0ced1e252f96`, diode nightly-0ced1e2
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 58 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **138 ms** | 100 ms | 158 ms | 241 ms | 10 ms | 301 MB | 11 |
| `medium` | 126.7 KB | 2000 | **140 ms** | 102 ms | 160 ms | 246 ms | 10 ms | 307 MB | 11 |
| `large` | 1.3 MB | 20000 | **144 ms** | 106 ms | 164 ms | 244 ms | 10 ms | 323 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **207 ms** | 170 ms | 227 ms | 295 ms | 10 ms | 376 MB | 5 |
| `log500m` | 497 MB | 5295839 | **128 ms** | 90 ms | 148 ms | — (plaintext) | 5 ms | 361 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 10 ms | 5 ms |
| node ready (bootstrapComplete) | 63 ms | 66 ms | 67 ms | 74 ms | 53 ms |
| bundle executed (main:start) | 63 ms | 66 ms | 67 ms | 74 ms | 53 ms |
| config loaded | 82 ms | 85 ms | 85 ms | 105 ms | 73 ms |
| keybindings loaded | 82 ms | 87 ms | 85 ms | 106 ms | 73 ms |
| session state loaded | 82 ms | 87 ms | 85 ms | 106 ms | 73 ms |
| extensions scanned | 76 ms | 80 ms | 80 ms | 95 ms | 69 ms |
| themes ready | 86 ms | 90 ms | 89 ms | 109 ms | 76 ms |
| DI container created | 89 ms | 94 ms | 91 ms | 111 ms | 78 ms |
| workbench mounted | 123 ms | 127 ms | 122 ms | 141 ms | 106 ms |
| first frame | 123 ms | 127 ms | 122 ms | 141 ms | 106 ms |
| workbench activated | 131 ms | 134 ms | 129 ms | 146 ms | 111 ms |
| grammars preloaded | 136 ms | 137 ms | 134 ms | 150 ms | 113 ms |
| file read from disk | 138 ms | 140 ms | 142 ms | 204 ms | 121 ms |
| file decoded | 138 ms | 140 ms | 142 ms | 204 ms | 121 ms |
| document built | 139 ms | 140 ms | 142 ms | 204 ms | 121 ms |
| tokenizer attached to editor | 156 ms | 162 ms | 163 ms | 227 ms | — |
| tabs opened | 143 ms | 145 ms | 149 ms | 212 ms | 135 ms |
| built-in extensions registered | 269 ms | 272 ms | 271 ms | 320 ms | 183 ms |
| frame with file text | 155 ms | 159 ms | 160 ms | 225 ms | 145 ms |
| frame with highlighting | 241 ms | 245 ms | 243 ms | 295 ms | — |
| extension host up | 472 ms | 529 ms | 549 ms | 888 ms | 320 ms |
| startup complete | 260 ms | 263 ms | 260 ms | 312 ms | 173 ms |
| to text (black box) | 158 ms | 160 ms | 164 ms | 227 ms | 148 ms |
| to highlight (black box) | 241 ms | 246 ms | 244 ms | 295 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 2 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 23 ms | 11 ms | 9 ms | 10 ms | — | 5 ms | 3 ms |
| `medium` failed | 25 ms | 15 ms | 11 ms | 10 ms | — | 8 ms | 5 ms |
| `large` failed | 34 ms | 24 ms | 18 ms | 21 ms | — | 18 ms | 14 ms |
| `xlarge` failed | 28 ms | 23 ms | 25 ms | 12 ms | — | 15 ms | 57 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
