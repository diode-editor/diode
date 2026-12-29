# File open benchmark

- Recorded: 2026-12-29T10:26:35.547Z, commit `63dd84d647eb`, diode nightly-63dd84d
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 20 ms; binary floor (`diode --version` over PTY, median): 55 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **126 ms** | 92 ms | 147 ms | 214 ms | 10 ms | 318 MB | 11 |
| `medium` | 126.7 KB | 2000 | **123 ms** | 88 ms | 143 ms | 218 ms | 7 ms | 322 MB | 11 |
| `large` | 1.3 MB | 20000 | **141 ms** | 106 ms | 161 ms | 237 ms | 9 ms | 336 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **205 ms** | 170 ms | 225 ms | 291 ms | 2 ms | 390 MB | 5 |
| `log500m` | 497 MB | 5295839 | **132 ms** | 97 ms | 152 ms | — (plaintext) | 9 ms | 372 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 6 ms | 6 ms | 9 ms | 5 ms |
| node ready (bootstrapComplete) | 60 ms | 56 ms | 66 ms | 77 ms | 56 ms |
| bundle executed (main:start) | 60 ms | 56 ms | 66 ms | 77 ms | 56 ms |
| config loaded | 77 ms | 74 ms | 86 ms | 99 ms | 73 ms |
| keybindings loaded | 77 ms | 74 ms | 87 ms | 99 ms | 73 ms |
| session state loaded | 77 ms | 74 ms | 87 ms | 99 ms | 73 ms |
| extensions scanned | 72 ms | 68 ms | 76 ms | 94 ms | 67 ms |
| themes ready | 81 ms | 78 ms | 90 ms | 104 ms | 76 ms |
| DI container created | 84 ms | 81 ms | 93 ms | 107 ms | 79 ms |
| workbench mounted | 116 ms | 111 ms | 122 ms | 141 ms | 109 ms |
| first frame | 116 ms | 111 ms | 122 ms | 141 ms | 109 ms |
| workbench activated | 122 ms | 115 ms | 126 ms | 147 ms | 113 ms |
| grammars preloaded | 126 ms | 121 ms | 129 ms | 151 ms | 115 ms |
| file read from disk | 128 ms | 124 ms | 141 ms | 202 ms | 123 ms |
| file decoded | 128 ms | 124 ms | 141 ms | 202 ms | 123 ms |
| document built | 128 ms | 124 ms | 141 ms | 202 ms | 123 ms |
| tokenizer attached to editor | 145 ms | 142 ms | 163 ms | 225 ms | — |
| tabs opened | 132 ms | 129 ms | 148 ms | 210 ms | 139 ms |
| built-in extensions registered | 242 ms | 244 ms | 265 ms | 317 ms | 194 ms |
| frame with file text | 144 ms | 141 ms | 161 ms | 223 ms | 152 ms |
| frame with highlighting | 214 ms | 218 ms | 236 ms | 291 ms | — |
| extension host up | 436 ms | 465 ms | 544 ms | 857 ms | 330 ms |
| startup complete | 232 ms | 234 ms | 255 ms | 306 ms | 183 ms |
| to text (black box) | 147 ms | 143 ms | 161 ms | 225 ms | 152 ms |
| to highlight (black box) | 214 ms | 218 ms | 237 ms | 291 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 1 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 12 ms | 8 ms | 7 ms | 7 ms | — | 4 ms | 2 ms |
| `medium` failed | 23 ms | 13 ms | 11 ms | 7 ms | — | 4 ms | 4 ms |
| `large` failed | 34 ms | 21 ms | 22 ms | 21 ms | — | 14 ms | 14 ms |
| `xlarge` failed | 26 ms | 17 ms | 24 ms | 16 ms | — | 10 ms | 55 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
