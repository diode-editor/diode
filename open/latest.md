# File open benchmark

- Recorded: 2026-12-05T14:29:45.781Z, commit `1e6b35126b2c`, diode nightly-1e6b351
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 21 ms; binary floor (`diode --version` over PTY, median): 65 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **147 ms** | 103 ms | 168 ms | 263 ms | 9 ms | 302 MB | 11 |
| `medium` | 126.7 KB | 2000 | **143 ms** | 99 ms | 164 ms | 254 ms | 8 ms | 306 MB | 11 |
| `large` | 1.3 MB | 20000 | **152 ms** | 109 ms | 173 ms | 269 ms | 10 ms | 320 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **235 ms** | 191 ms | 256 ms | 331 ms | 3 ms | 371 MB | 5 |
| `log500m` | 497 MB | 5295839 | **151 ms** | 107 ms | 172 ms | — (plaintext) | 8 ms | 351 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 68 ms | 67 ms | 70 ms | 84 ms | 62 ms |
| bundle executed (main:start) | 68 ms | 67 ms | 70 ms | 84 ms | 62 ms |
| config loaded | 90 ms | 83 ms | 89 ms | 98 ms | 79 ms |
| keybindings loaded | 90 ms | 85 ms | 89 ms | 99 ms | 80 ms |
| session state loaded | 90 ms | 85 ms | 89 ms | 99 ms | 80 ms |
| extensions scanned | 84 ms | 79 ms | 83 ms | 94 ms | 75 ms |
| themes ready | 94 ms | 91 ms | 94 ms | 104 ms | 85 ms |
| DI container created | 97 ms | 94 ms | 98 ms | 108 ms | 88 ms |
| workbench mounted | 133 ms | 129 ms | 132 ms | 147 ms | 122 ms |
| first frame | 133 ms | 129 ms | 132 ms | 147 ms | 122 ms |
| workbench activated | 139 ms | 135 ms | 138 ms | 153 ms | 127 ms |
| grammars preloaded | 144 ms | 140 ms | 142 ms | 158 ms | 129 ms |
| file read from disk | 146 ms | 143 ms | 151 ms | 232 ms | 139 ms |
| file decoded | 146 ms | 143 ms | 151 ms | 232 ms | 139 ms |
| document built | 146 ms | 143 ms | 152 ms | 232 ms | 140 ms |
| tokenizer attached to editor | 166 ms | 164 ms | 174 ms | 255 ms | — |
| tabs opened | 150 ms | 149 ms | 159 ms | 241 ms | 156 ms |
| built-in extensions registered | 291 ms | 281 ms | 296 ms | 358 ms | 215 ms |
| frame with file text | 165 ms | 162 ms | 172 ms | 254 ms | 171 ms |
| frame with highlighting | 263 ms | 254 ms | 268 ms | 330 ms | — |
| extension host up | 510 ms | 550 ms | 605 ms | 971 ms | 368 ms |
| startup complete | 281 ms | 272 ms | 287 ms | 347 ms | 203 ms |
| to text (black box) | 168 ms | 164 ms | 173 ms | 256 ms | 172 ms |
| to highlight (black box) | 263 ms | 254 ms | 269 ms | 331 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 1 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 32 ms | 12 ms | 10 ms | 9 ms | — | 6 ms | 3 ms |
| `medium` failed | 28 ms | 15 ms | 11 ms | 11 ms | — | 8 ms | 5 ms |
| `large` failed | 35 ms | 26 ms | 18 ms | 22 ms | — | 12 ms | 15 ms |
| `xlarge` failed | 29 ms | 20 ms | 17 ms | 15 ms | — | 13 ms | 56 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
