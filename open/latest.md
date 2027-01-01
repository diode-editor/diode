# File open benchmark

- Recorded: 2027-01-01T03:58:56.386Z, commit `3fe6e0e39695`, diode nightly-3fe6e0e
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 18 ms; binary floor (`diode --version` over PTY, median): 55 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **128 ms** | 91 ms | 146 ms | 219 ms | 8 ms | 317 MB | 11 |
| `medium` | 126.7 KB | 2000 | **135 ms** | 99 ms | 153 ms | 230 ms | 11 ms | 322 MB | 11 |
| `large` | 1.3 MB | 20000 | **149 ms** | 113 ms | 168 ms | 243 ms | 14 ms | 336 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **195 ms** | 158 ms | 213 ms | 276 ms | 18 ms | 393 MB | 5 |
| `log500m` | 497 MB | 5295839 | **144 ms** | 107 ms | 162 ms | — (plaintext) | 8 ms | 341 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 5 ms | 7 ms | 7 ms | 6 ms |
| node ready (bootstrapComplete) | 60 ms | 60 ms | 73 ms | 75 ms | 58 ms |
| bundle executed (main:start) | 60 ms | 60 ms | 73 ms | 75 ms | 58 ms |
| config loaded | 82 ms | 76 ms | 88 ms | 94 ms | 75 ms |
| keybindings loaded | 82 ms | 76 ms | 89 ms | 96 ms | 76 ms |
| session state loaded | 82 ms | 76 ms | 89 ms | 96 ms | 76 ms |
| extensions scanned | 74 ms | 69 ms | 84 ms | 89 ms | 71 ms |
| themes ready | 85 ms | 80 ms | 94 ms | 99 ms | 80 ms |
| DI container created | 87 ms | 83 ms | 96 ms | 102 ms | 83 ms |
| workbench mounted | 117 ms | 116 ms | 130 ms | 131 ms | 117 ms |
| first frame | 117 ms | 116 ms | 130 ms | 131 ms | 117 ms |
| workbench activated | 122 ms | 123 ms | 134 ms | 138 ms | 123 ms |
| grammars preloaded | 127 ms | 131 ms | 137 ms | 142 ms | 124 ms |
| file read from disk | 129 ms | 134 ms | 148 ms | 190 ms | 133 ms |
| file decoded | 129 ms | 134 ms | 148 ms | 190 ms | 133 ms |
| document built | 129 ms | 134 ms | 148 ms | 190 ms | 133 ms |
| tokenizer attached to editor | 144 ms | 153 ms | 169 ms | 215 ms | — |
| tabs opened | 133 ms | 140 ms | 155 ms | 198 ms | 147 ms |
| built-in extensions registered | 249 ms | 257 ms | 270 ms | 315 ms | 204 ms |
| frame with file text | 144 ms | 151 ms | 167 ms | 213 ms | 161 ms |
| frame with highlighting | 219 ms | 230 ms | 243 ms | 276 ms | — |
| extension host up | 439 ms | 482 ms | 543 ms | 842 ms | 341 ms |
| startup complete | 237 ms | 247 ms | 259 ms | 300 ms | 192 ms |
| to text (black box) | 146 ms | 153 ms | 168 ms | 213 ms | 162 ms |
| to highlight (black box) | 219 ms | 230 ms | 243 ms | 276 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 2 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 12 ms | 9 ms | 5 ms | 7 ms | — | 4 ms | 3 ms |
| `medium` failed | 25 ms | 14 ms | 9 ms | 7 ms | — | 4 ms | 4 ms |
| `large` failed | 36 ms | 24 ms | 20 ms | 19 ms | — | 18 ms | 14 ms |
| `xlarge` failed | 29 ms | 18 ms | 15 ms | 13 ms | — | 14 ms | 56 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
