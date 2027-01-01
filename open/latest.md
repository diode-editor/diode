# File open benchmark

- Recorded: 2027-01-01T06:22:54.167Z, commit `872958de2b90`, diode nightly-872958d
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 17 ms; binary floor (`diode --version` over PTY, median): 56 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **135 ms** | 96 ms | 152 ms | 237 ms | 12 ms | 318 MB | 11 |
| `medium` | 126.7 KB | 2000 | **137 ms** | 97 ms | 153 ms | 239 ms | 10 ms | 323 MB | 11 |
| `large` | 1.3 MB | 20000 | **152 ms** | 113 ms | 169 ms | 255 ms | 15 ms | 336 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **214 ms** | 175 ms | 231 ms | 305 ms | 12 ms | 387 MB | 5 |
| `log500m` | 497 MB | 5295839 | **141 ms** | 102 ms | 158 ms | — (plaintext) | 8 ms | 382 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 5 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 60 ms | 59 ms | 64 ms | 71 ms | 59 ms |
| bundle executed (main:start) | 60 ms | 59 ms | 64 ms | 71 ms | 59 ms |
| config loaded | 80 ms | 79 ms | 83 ms | 89 ms | 78 ms |
| keybindings loaded | 81 ms | 79 ms | 83 ms | 89 ms | 79 ms |
| session state loaded | 81 ms | 80 ms | 83 ms | 89 ms | 79 ms |
| extensions scanned | 73 ms | 73 ms | 76 ms | 81 ms | 71 ms |
| themes ready | 84 ms | 83 ms | 86 ms | 92 ms | 82 ms |
| DI container created | 87 ms | 86 ms | 88 ms | 95 ms | 84 ms |
| workbench mounted | 119 ms | 118 ms | 121 ms | 127 ms | 118 ms |
| first frame | 119 ms | 117 ms | 121 ms | 127 ms | 118 ms |
| workbench activated | 125 ms | 123 ms | 126 ms | 132 ms | 123 ms |
| grammars preloaded | 128 ms | 128 ms | 135 ms | 136 ms | 126 ms |
| file read from disk | 132 ms | 132 ms | 147 ms | 208 ms | 134 ms |
| file decoded | 132 ms | 132 ms | 147 ms | 208 ms | 134 ms |
| document built | 132 ms | 132 ms | 147 ms | 208 ms | 134 ms |
| tokenizer attached to editor | 151 ms | 151 ms | 167 ms | 232 ms | — |
| tabs opened | 136 ms | 137 ms | 153 ms | 215 ms | 146 ms |
| built-in extensions registered | 263 ms | 266 ms | 282 ms | 329 ms | 195 ms |
| frame with file text | 150 ms | 148 ms | 165 ms | 229 ms | 158 ms |
| frame with highlighting | 237 ms | 238 ms | 254 ms | 305 ms | — |
| extension host up | 452 ms | 490 ms | 551 ms | 919 ms | 353 ms |
| startup complete | 250 ms | 252 ms | 270 ms | 317 ms | 182 ms |
| to text (black box) | 152 ms | 153 ms | 169 ms | 231 ms | 158 ms |
| to highlight (black box) | 237 ms | 239 ms | 255 ms | 305 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 1 ms | 2 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 30 ms | 12 ms | 8 ms | 7 ms | — | 4 ms | 3 ms |
| `medium` failed | 25 ms | 13 ms | 9 ms | 8 ms | — | 6 ms | 5 ms |
| `large` failed | 36 ms | 24 ms | 21 ms | 18 ms | — | 16 ms | 14 ms |
| `xlarge` failed | 40 ms | 26 ms | 14 ms | 21 ms | — | 13 ms | 66 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
