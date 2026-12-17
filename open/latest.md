# File open benchmark

- Recorded: 2026-12-17T11:20:03.736Z, commit `aca35fea57f7`, diode nightly-aca35fe
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1018-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 18 ms; binary floor (`diode --version` over PTY, median): 56 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **129 ms** | 90 ms | 147 ms | 229 ms | 6 ms | 306 MB | 11 |
| `medium` | 126.7 KB | 2000 | **130 ms** | 92 ms | 148 ms | 240 ms | 12 ms | 312 MB | 11 |
| `large` | 1.3 MB | 20000 | **147 ms** | 108 ms | 164 ms | 254 ms | 6 ms | 325 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **208 ms** | 170 ms | 226 ms | 298 ms | 9 ms | 383 MB | 5 |
| `log500m` | 497 MB | 5295839 | **135 ms** | 96 ms | 153 ms | — (plaintext) | 4 ms | 350 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 4 ms | 5 ms | 5 ms | 7 ms | 4 ms |
| node ready (bootstrapComplete) | 58 ms | 60 ms | 61 ms | 66 ms | 57 ms |
| bundle executed (main:start) | 58 ms | 60 ms | 61 ms | 66 ms | 57 ms |
| config loaded | 76 ms | 78 ms | 78 ms | 80 ms | 78 ms |
| keybindings loaded | 77 ms | 81 ms | 79 ms | 83 ms | 78 ms |
| session state loaded | 78 ms | 81 ms | 79 ms | 83 ms | 78 ms |
| extensions scanned | 70 ms | 73 ms | 73 ms | 76 ms | 69 ms |
| themes ready | 81 ms | 84 ms | 83 ms | 86 ms | 81 ms |
| DI container created | 83 ms | 86 ms | 86 ms | 88 ms | 83 ms |
| workbench mounted | 115 ms | 118 ms | 120 ms | 123 ms | 114 ms |
| first frame | 115 ms | 118 ms | 120 ms | 123 ms | 114 ms |
| workbench activated | 121 ms | 123 ms | 127 ms | 130 ms | 119 ms |
| grammars preloaded | 128 ms | 129 ms | 136 ms | 140 ms | 121 ms |
| file read from disk | 130 ms | 131 ms | 146 ms | 203 ms | 128 ms |
| file decoded | 130 ms | 131 ms | 146 ms | 203 ms | 128 ms |
| document built | 131 ms | 131 ms | 146 ms | 204 ms | 128 ms |
| tokenizer attached to editor | 144 ms | 148 ms | 164 ms | 225 ms | — |
| tabs opened | 133 ms | 135 ms | 152 ms | 212 ms | 141 ms |
| built-in extensions registered | 256 ms | 266 ms | 279 ms | 321 ms | 190 ms |
| frame with file text | 144 ms | 146 ms | 162 ms | 223 ms | 151 ms |
| frame with highlighting | 229 ms | 240 ms | 252 ms | 298 ms | — |
| extension host up | 442 ms | 485 ms | 547 ms | 885 ms | 330 ms |
| startup complete | 243 ms | 254 ms | 268 ms | 310 ms | 176 ms |
| to text (black box) | 147 ms | 148 ms | 164 ms | 226 ms | 153 ms |
| to highlight (black box) | 229 ms | 240 ms | 254 ms | 298 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 2 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 21 ms | 10 ms | 7 ms | 7 ms | — | 4 ms | 3 ms |
| `medium` failed | 30 ms | 14 ms | 9 ms | 6 ms | — | 4 ms | 5 ms |
| `large` failed | 32 ms | 25 ms | 17 ms | 19 ms | — | 13 ms | 16 ms |
| `xlarge` failed | 29 ms | 32 ms | 19 ms | 36 ms | — | 22 ms | 60 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
