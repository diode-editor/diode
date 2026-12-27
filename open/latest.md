# File open benchmark

- Recorded: 2026-12-27T02:50:12.713Z, commit `5d5f6f90345f`, diode nightly-5d5f6f9
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 21 ms; binary floor (`diode --version` over PTY, median): 65 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **147 ms** | 103 ms | 168 ms | 257 ms | 8 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **151 ms** | 108 ms | 173 ms | 260 ms | 3 ms | 316 MB | 11 |
| `large` | 1.3 MB | 20000 | **164 ms** | 121 ms | 186 ms | 274 ms | 9 ms | 333 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **239 ms** | 195 ms | 260 ms | 334 ms | 7 ms | 384 MB | 5 |
| `log500m` | 497 MB | 5295839 | **164 ms** | 120 ms | 186 ms | — (plaintext) | 3 ms | 336 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 5 ms | 7 ms | 12 ms | 5 ms |
| node ready (bootstrapComplete) | 68 ms | 70 ms | 73 ms | 92 ms | 65 ms |
| bundle executed (main:start) | 68 ms | 70 ms | 73 ms | 92 ms | 65 ms |
| config loaded | 87 ms | 92 ms | 90 ms | 113 ms | 82 ms |
| keybindings loaded | 88 ms | 92 ms | 91 ms | 113 ms | 83 ms |
| session state loaded | 88 ms | 92 ms | 91 ms | 113 ms | 83 ms |
| extensions scanned | 81 ms | 84 ms | 85 ms | 109 ms | 78 ms |
| themes ready | 93 ms | 95 ms | 96 ms | 116 ms | 88 ms |
| DI container created | 96 ms | 99 ms | 99 ms | 120 ms | 92 ms |
| workbench mounted | 132 ms | 136 ms | 137 ms | 154 ms | 138 ms |
| first frame | 132 ms | 136 ms | 137 ms | 154 ms | 138 ms |
| workbench activated | 142 ms | 141 ms | 147 ms | 160 ms | 144 ms |
| grammars preloaded | 146 ms | 145 ms | 152 ms | 164 ms | 146 ms |
| file read from disk | 148 ms | 149 ms | 164 ms | 233 ms | 156 ms |
| file decoded | 148 ms | 149 ms | 164 ms | 233 ms | 156 ms |
| document built | 148 ms | 149 ms | 165 ms | 234 ms | 156 ms |
| tokenizer attached to editor | 167 ms | 171 ms | 187 ms | 259 ms | — |
| tabs opened | 153 ms | 155 ms | 172 ms | 242 ms | 170 ms |
| built-in extensions registered | 288 ms | 293 ms | 304 ms | 363 ms | 233 ms |
| frame with file text | 166 ms | 169 ms | 185 ms | 257 ms | 184 ms |
| frame with highlighting | 257 ms | 260 ms | 273 ms | 334 ms | — |
| extension host up | 503 ms | 561 ms | 616 ms | 981 ms | 403 ms |
| startup complete | 276 ms | 282 ms | 292 ms | 351 ms | 217 ms |
| to text (black box) | 168 ms | 173 ms | 186 ms | 260 ms | 186 ms |
| to highlight (black box) | 257 ms | 260 ms | 274 ms | 334 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 2 ms | 3 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 31 ms | 16 ms | 8 ms | 9 ms | — | 6 ms | 3 ms |
| `medium` failed | 28 ms | 14 ms | 10 ms | 10 ms | — | 9 ms | 5 ms |
| `large` failed | 30 ms | 22 ms | 19 ms | 14 ms | — | 18 ms | 19 ms |
| `xlarge` failed | 45 ms | 37 ms | 17 ms | 18 ms | — | 15 ms | 74 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
