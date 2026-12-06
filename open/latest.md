# File open benchmark

- Recorded: 2026-12-06T08:23:34.436Z, commit `d15b3f198ee4`, diode nightly-d15b3f1
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 18 ms; binary floor (`diode --version` over PTY, median): 52 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **126 ms** | 92 ms | 144 ms | 220 ms | 10 ms | 302 MB | 11 |
| `medium` | 126.7 KB | 2000 | **126 ms** | 92 ms | 144 ms | 221 ms | 7 ms | 307 MB | 11 |
| `large` | 1.3 MB | 20000 | **135 ms** | 101 ms | 153 ms | 234 ms | 7 ms | 322 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **201 ms** | 167 ms | 220 ms | 286 ms | 14 ms | 372 MB | 5 |
| `log500m` | 497 MB | 5295839 | **132 ms** | 97 ms | 150 ms | — (plaintext) | 3 ms | 358 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 7 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 58 ms | 59 ms | 62 ms | 75 ms | 54 ms |
| bundle executed (main:start) | 58 ms | 59 ms | 62 ms | 75 ms | 54 ms |
| config loaded | 73 ms | 76 ms | 80 ms | 98 ms | 72 ms |
| keybindings loaded | 74 ms | 77 ms | 81 ms | 100 ms | 72 ms |
| session state loaded | 74 ms | 77 ms | 81 ms | 100 ms | 72 ms |
| extensions scanned | 68 ms | 70 ms | 78 ms | 91 ms | 69 ms |
| themes ready | 77 ms | 80 ms | 83 ms | 104 ms | 75 ms |
| DI container created | 80 ms | 82 ms | 85 ms | 106 ms | 77 ms |
| workbench mounted | 111 ms | 111 ms | 114 ms | 135 ms | 106 ms |
| first frame | 111 ms | 111 ms | 114 ms | 135 ms | 106 ms |
| workbench activated | 117 ms | 116 ms | 120 ms | 139 ms | 112 ms |
| grammars preloaded | 126 ms | 122 ms | 127 ms | 142 ms | 119 ms |
| file read from disk | 128 ms | 125 ms | 136 ms | 195 ms | 126 ms |
| file decoded | 128 ms | 125 ms | 136 ms | 195 ms | 126 ms |
| document built | 128 ms | 125 ms | 136 ms | 195 ms | 126 ms |
| tokenizer attached to editor | 143 ms | 144 ms | 155 ms | 217 ms | — |
| tabs opened | 132 ms | 130 ms | 143 ms | 203 ms | 138 ms |
| built-in extensions registered | 246 ms | 245 ms | 259 ms | 307 ms | 189 ms |
| frame with file text | 142 ms | 142 ms | 153 ms | 215 ms | 148 ms |
| frame with highlighting | 219 ms | 221 ms | 233 ms | 286 ms | — |
| extension host up | 441 ms | 470 ms | 529 ms | 841 ms | 325 ms |
| startup complete | 238 ms | 237 ms | 250 ms | 300 ms | 178 ms |
| to text (black box) | 144 ms | 144 ms | 153 ms | 220 ms | 150 ms |
| to highlight (black box) | 220 ms | 221 ms | 234 ms | 286 ms | — |
| gap black − white (text) | 1 ms | 2 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 13 ms | 9 ms | 7 ms | 7 ms | — | 5 ms | 3 ms |
| `medium` failed | 26 ms | 13 ms | 7 ms | 7 ms | — | 5 ms | 4 ms |
| `large` failed | 24 ms | 18 ms | 19 ms | 18 ms | — | 11 ms | 17 ms |
| `xlarge` failed | 31 ms | 25 ms | 28 ms | 20 ms | — | 14 ms | 50 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
