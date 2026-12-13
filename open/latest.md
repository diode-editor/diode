# File open benchmark

- Recorded: 2026-12-13T22:13:48.042Z, commit `f5d0b220724b`, diode nightly-f5d0b22
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1018-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 17 ms; binary floor (`diode --version` over PTY, median): 53 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **127 ms** | 90 ms | 144 ms | 229 ms | 11 ms | 303 MB | 11 |
| `medium` | 126.7 KB | 2000 | **132 ms** | 95 ms | 149 ms | 239 ms | 10 ms | 310 MB | 11 |
| `large` | 1.3 MB | 20000 | **146 ms** | 110 ms | 163 ms | 247 ms | 14 ms | 323 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **210 ms** | 173 ms | 227 ms | 301 ms | 5 ms | 374 MB | 5 |
| `log500m` | 497 MB | 5295839 | **139 ms** | 103 ms | 156 ms | — (plaintext) | 3 ms | 331 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 7 ms | 4 ms |
| node ready (bootstrapComplete) | 58 ms | 58 ms | 65 ms | 67 ms | 56 ms |
| bundle executed (main:start) | 58 ms | 58 ms | 65 ms | 67 ms | 56 ms |
| config loaded | 77 ms | 75 ms | 81 ms | 86 ms | 70 ms |
| keybindings loaded | 78 ms | 76 ms | 81 ms | 86 ms | 70 ms |
| session state loaded | 78 ms | 76 ms | 81 ms | 86 ms | 70 ms |
| extensions scanned | 72 ms | 71 ms | 76 ms | 78 ms | 67 ms |
| themes ready | 82 ms | 80 ms | 84 ms | 89 ms | 75 ms |
| DI container created | 84 ms | 82 ms | 87 ms | 91 ms | 78 ms |
| workbench mounted | 116 ms | 113 ms | 121 ms | 121 ms | 113 ms |
| first frame | 116 ms | 113 ms | 121 ms | 121 ms | 113 ms |
| workbench activated | 121 ms | 120 ms | 126 ms | 128 ms | 118 ms |
| grammars preloaded | 126 ms | 129 ms | 129 ms | 134 ms | 125 ms |
| file read from disk | 127 ms | 132 ms | 142 ms | 204 ms | 133 ms |
| file decoded | 127 ms | 132 ms | 142 ms | 204 ms | 133 ms |
| document built | 127 ms | 132 ms | 142 ms | 205 ms | 133 ms |
| tokenizer attached to editor | 142 ms | 150 ms | 164 ms | 227 ms | — |
| tabs opened | 130 ms | 137 ms | 148 ms | 212 ms | 144 ms |
| built-in extensions registered | 253 ms | 262 ms | 268 ms | 323 ms | 190 ms |
| frame with file text | 141 ms | 148 ms | 160 ms | 225 ms | 154 ms |
| frame with highlighting | 229 ms | 238 ms | 247 ms | 301 ms | — |
| extension host up | 446 ms | 469 ms | 542 ms | 897 ms | 328 ms |
| startup complete | 241 ms | 251 ms | 259 ms | 313 ms | 180 ms |
| to text (black box) | 144 ms | 149 ms | 163 ms | 227 ms | 156 ms |
| to highlight (black box) | 229 ms | 239 ms | 247 ms | 301 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 2 ms | 2 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 15 ms | 8 ms | 6 ms | 5 ms | — | 4 ms | 3 ms |
| `medium` failed | 25 ms | 11 ms | 8 ms | 7 ms | — | 5 ms | 5 ms |
| `large` failed | 30 ms | 21 ms | 17 ms | 18 ms | — | 14 ms | 13 ms |
| `xlarge` failed | 30 ms | 24 ms | 14 ms | 21 ms | — | 13 ms | 85 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
