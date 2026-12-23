# File open benchmark

- Recorded: 2026-12-23T13:19:33.658Z, commit `02cf14d210b3`, diode nightly-02cf14d
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 17 ms; binary floor (`diode --version` over PTY, median): 51 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **112 ms** | 78 ms | 129 ms | 200 ms | 8 ms | 312 MB | 11 |
| `medium` | 126.7 KB | 2000 | **115 ms** | 81 ms | 132 ms | 203 ms | 8 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **124 ms** | 90 ms | 141 ms | 212 ms | 3 ms | 335 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **191 ms** | 156 ms | 208 ms | 267 ms | 12 ms | 392 MB | 5 |
| `log500m` | 497 MB | 5295839 | **124 ms** | 90 ms | 141 ms | — (plaintext) | 23 ms | 375 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 54 ms | 55 ms | 59 ms | 74 ms | 53 ms |
| bundle executed (main:start) | 54 ms | 55 ms | 59 ms | 74 ms | 53 ms |
| config loaded | 70 ms | 70 ms | 78 ms | 90 ms | 72 ms |
| keybindings loaded | 70 ms | 72 ms | 78 ms | 90 ms | 72 ms |
| session state loaded | 70 ms | 72 ms | 78 ms | 90 ms | 72 ms |
| extensions scanned | 65 ms | 66 ms | 70 ms | 86 ms | 66 ms |
| themes ready | 73 ms | 74 ms | 81 ms | 94 ms | 75 ms |
| DI container created | 77 ms | 77 ms | 83 ms | 96 ms | 77 ms |
| workbench mounted | 103 ms | 104 ms | 108 ms | 127 ms | 105 ms |
| first frame | 103 ms | 104 ms | 108 ms | 127 ms | 105 ms |
| workbench activated | 109 ms | 108 ms | 113 ms | 133 ms | 109 ms |
| grammars preloaded | 112 ms | 112 ms | 116 ms | 141 ms | 111 ms |
| file read from disk | 114 ms | 114 ms | 123 ms | 187 ms | 117 ms |
| file decoded | 114 ms | 114 ms | 123 ms | 187 ms | 117 ms |
| document built | 114 ms | 114 ms | 124 ms | 187 ms | 117 ms |
| tokenizer attached to editor | 127 ms | 131 ms | 142 ms | 208 ms | — |
| tabs opened | 117 ms | 118 ms | 129 ms | 195 ms | 129 ms |
| built-in extensions registered | 225 ms | 228 ms | 238 ms | 291 ms | 180 ms |
| frame with file text | 127 ms | 130 ms | 140 ms | 206 ms | 141 ms |
| frame with highlighting | 197 ms | 203 ms | 212 ms | 267 ms | — |
| extension host up | 395 ms | 432 ms | 466 ms | 797 ms | 312 ms |
| startup complete | 216 ms | 219 ms | 230 ms | 281 ms | 168 ms |
| to text (black box) | 129 ms | 132 ms | 141 ms | 208 ms | 141 ms |
| to highlight (black box) | 200 ms | 203 ms | 212 ms | 267 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 2 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 10 ms | 7 ms | 9 ms | 5 ms | — | 4 ms | 2 ms |
| `medium` failed | 21 ms | 11 ms | 7 ms | 6 ms | — | 4 ms | 4 ms |
| `large` failed | 26 ms | 16 ms | 16 ms | 14 ms | — | 10 ms | 15 ms |
| `xlarge` failed | 20 ms | 24 ms | 18 ms | 21 ms | — | 11 ms | 46 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
