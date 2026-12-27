# File open benchmark

- Recorded: 2026-12-27T08:36:40.098Z, commit `08f22d218603`, diode nightly-08f22d2
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 19 ms; binary floor (`diode --version` over PTY, median): 62 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **146 ms** | 104 ms | 166 ms | 264 ms | 10 ms | 316 MB | 11 |
| `medium` | 126.7 KB | 2000 | **155 ms** | 113 ms | 175 ms | 271 ms | 9 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **159 ms** | 116 ms | 178 ms | 278 ms | 8 ms | 332 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **241 ms** | 199 ms | 261 ms | 343 ms | 4 ms | 382 MB | 5 |
| `log500m` | 497 MB | 5295839 | **164 ms** | 122 ms | 183 ms | — (plaintext) | 3 ms | 339 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 67 ms | 68 ms | 69 ms | 72 ms | 64 ms |
| bundle executed (main:start) | 67 ms | 68 ms | 69 ms | 72 ms | 64 ms |
| config loaded | 87 ms | 85 ms | 88 ms | 92 ms | 81 ms |
| keybindings loaded | 88 ms | 88 ms | 88 ms | 93 ms | 82 ms |
| session state loaded | 88 ms | 88 ms | 88 ms | 93 ms | 82 ms |
| extensions scanned | 79 ms | 81 ms | 81 ms | 85 ms | 77 ms |
| themes ready | 92 ms | 92 ms | 92 ms | 96 ms | 87 ms |
| DI container created | 95 ms | 94 ms | 95 ms | 100 ms | 90 ms |
| workbench mounted | 131 ms | 139 ms | 133 ms | 137 ms | 130 ms |
| first frame | 131 ms | 139 ms | 133 ms | 137 ms | 130 ms |
| workbench activated | 137 ms | 145 ms | 138 ms | 146 ms | 141 ms |
| grammars preloaded | 143 ms | 150 ms | 142 ms | 151 ms | 143 ms |
| file read from disk | 145 ms | 154 ms | 154 ms | 235 ms | 153 ms |
| file decoded | 145 ms | 154 ms | 154 ms | 235 ms | 153 ms |
| document built | 145 ms | 154 ms | 154 ms | 235 ms | 153 ms |
| tokenizer attached to editor | 164 ms | 175 ms | 178 ms | 260 ms | — |
| tabs opened | 149 ms | 160 ms | 162 ms | 244 ms | 168 ms |
| built-in extensions registered | 293 ms | 301 ms | 305 ms | 370 ms | 224 ms |
| frame with file text | 163 ms | 173 ms | 175 ms | 258 ms | 180 ms |
| frame with highlighting | 264 ms | 271 ms | 278 ms | 343 ms | — |
| extension host up | 502 ms | 549 ms | 605 ms | 981 ms | 397 ms |
| startup complete | 279 ms | 288 ms | 292 ms | 356 ms | 208 ms |
| to text (black box) | 166 ms | 175 ms | 178 ms | 261 ms | 183 ms |
| to highlight (black box) | 264 ms | 271 ms | 278 ms | 343 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 1 ms | 2 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 32 ms | 9 ms | 8 ms | 8 ms | — | 4 ms | 3 ms |
| `medium` failed | 29 ms | 14 ms | 10 ms | 10 ms | — | 9 ms | 5 ms |
| `large` failed | 33 ms | 22 ms | 20 ms | 21 ms | — | 17 ms | 14 ms |
| `xlarge` failed | 46 ms | 24 ms | 20 ms | 22 ms | — | 11 ms | 77 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
