# File open benchmark

- Recorded: 2026-12-01T05:57:45.897Z, commit `5196aed4ee24`, diode nightly-5196aed
- Machine: AMD EPYC 9V74 80-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 23 ms; binary floor (`diode --version` over PTY, median): 66 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **153 ms** | 110 ms | 176 ms | 272 ms | 15 ms | 302 MB | 11 |
| `medium` | 126.7 KB | 2000 | **164 ms** | 121 ms | 187 ms | 282 ms | 8 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **177 ms** | 134 ms | 200 ms | 299 ms | 7 ms | 320 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **240 ms** | 198 ms | 264 ms | 347 ms | 14 ms | 370 MB | 5 |
| `log500m` | 497 MB | 5295839 | **167 ms** | 124 ms | 190 ms | — (plaintext) | 5 ms | 353 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 7 ms | 6 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 70 ms | 74 ms | 77 ms | 87 ms | 68 ms |
| bundle executed (main:start) | 70 ms | 74 ms | 77 ms | 87 ms | 68 ms |
| config loaded | 92 ms | 94 ms | 96 ms | 106 ms | 89 ms |
| keybindings loaded | 92 ms | 95 ms | 96 ms | 106 ms | 92 ms |
| session state loaded | 92 ms | 95 ms | 96 ms | 106 ms | 92 ms |
| extensions scanned | 86 ms | 88 ms | 90 ms | 101 ms | 84 ms |
| themes ready | 96 ms | 100 ms | 102 ms | 111 ms | 96 ms |
| DI container created | 100 ms | 103 ms | 106 ms | 115 ms | 99 ms |
| workbench mounted | 144 ms | 149 ms | 156 ms | 155 ms | 142 ms |
| first frame | 144 ms | 149 ms | 156 ms | 155 ms | 142 ms |
| workbench activated | 150 ms | 156 ms | 162 ms | 163 ms | 149 ms |
| grammars preloaded | 154 ms | 161 ms | 168 ms | 167 ms | 152 ms |
| file read from disk | 157 ms | 165 ms | 178 ms | 238 ms | 161 ms |
| file decoded | 157 ms | 165 ms | 178 ms | 238 ms | 161 ms |
| document built | 157 ms | 166 ms | 178 ms | 239 ms | 161 ms |
| tokenizer attached to editor | 175 ms | 187 ms | 202 ms | 262 ms | — |
| tabs opened | 161 ms | 171 ms | 186 ms | 248 ms | 176 ms |
| built-in extensions registered | 300 ms | 312 ms | 330 ms | 376 ms | 240 ms |
| frame with file text | 175 ms | 184 ms | 199 ms | 261 ms | 190 ms |
| frame with highlighting | 272 ms | 281 ms | 299 ms | 347 ms | — |
| extension host up | 530 ms | 603 ms | 665 ms | 1028 ms | 418 ms |
| startup complete | 291 ms | 301 ms | 319 ms | 365 ms | 226 ms |
| to text (black box) | 176 ms | 187 ms | 200 ms | 264 ms | 190 ms |
| to highlight (black box) | 272 ms | 282 ms | 299 ms | 347 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 28 ms | 18 ms | 13 ms | 12 ms | — | 7 ms | 4 ms |
| `medium` failed | 29 ms | 16 ms | 11 ms | 9 ms | — | 7 ms | 5 ms |
| `large` failed | 29 ms | 27 ms | 22 ms | 24 ms | — | 14 ms | 21 ms |
| `xlarge` failed | 34 ms | 35 ms | 31 ms | 27 ms | — | 12 ms | 71 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
