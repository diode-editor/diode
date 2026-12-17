# File open benchmark

- Recorded: 2026-12-17T03:43:52.423Z, commit `7bff0ca61fad`, diode nightly-7bff0ca
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 19 ms; binary floor (`diode --version` over PTY, median): 52 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **119 ms** | 85 ms | 138 ms | 211 ms | 7 ms | 308 MB | 11 |
| `medium` | 126.7 KB | 2000 | **120 ms** | 87 ms | 139 ms | 208 ms | 8 ms | 312 MB | 11 |
| `large` | 1.3 MB | 20000 | **126 ms** | 92 ms | 144 ms | 218 ms | 6 ms | 327 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **195 ms** | 161 ms | 213 ms | 278 ms | 5 ms | 383 MB | 5 |
| `log500m` | 497 MB | 5295839 | **127 ms** | 93 ms | 146 ms | — (plaintext) | 6 ms | 328 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 5 ms | 10 ms | 5 ms |
| node ready (bootstrapComplete) | 57 ms | 57 ms | 61 ms | 78 ms | 55 ms |
| bundle executed (main:start) | 57 ms | 57 ms | 61 ms | 78 ms | 55 ms |
| config loaded | 74 ms | 76 ms | 78 ms | 98 ms | 73 ms |
| keybindings loaded | 74 ms | 76 ms | 78 ms | 99 ms | 73 ms |
| session state loaded | 74 ms | 76 ms | 79 ms | 99 ms | 73 ms |
| extensions scanned | 68 ms | 70 ms | 73 ms | 93 ms | 66 ms |
| themes ready | 77 ms | 78 ms | 81 ms | 102 ms | 76 ms |
| DI container created | 80 ms | 81 ms | 84 ms | 104 ms | 78 ms |
| workbench mounted | 109 ms | 108 ms | 109 ms | 133 ms | 107 ms |
| first frame | 109 ms | 108 ms | 109 ms | 133 ms | 107 ms |
| workbench activated | 114 ms | 114 ms | 113 ms | 138 ms | 112 ms |
| grammars preloaded | 119 ms | 118 ms | 118 ms | 142 ms | 113 ms |
| file read from disk | 121 ms | 121 ms | 126 ms | 192 ms | 121 ms |
| file decoded | 121 ms | 121 ms | 126 ms | 192 ms | 121 ms |
| document built | 121 ms | 121 ms | 126 ms | 193 ms | 121 ms |
| tokenizer attached to editor | 136 ms | 138 ms | 144 ms | 213 ms | — |
| tabs opened | 124 ms | 125 ms | 131 ms | 199 ms | 134 ms |
| built-in extensions registered | 240 ms | 234 ms | 244 ms | 301 ms | 191 ms |
| frame with file text | 136 ms | 137 ms | 142 ms | 212 ms | 145 ms |
| frame with highlighting | 210 ms | 208 ms | 218 ms | 278 ms | — |
| extension host up | 422 ms | 451 ms | 469 ms | 809 ms | 312 ms |
| startup complete | 229 ms | 225 ms | 235 ms | 292 ms | 177 ms |
| to text (black box) | 138 ms | 139 ms | 144 ms | 213 ms | 146 ms |
| to highlight (black box) | 211 ms | 208 ms | 218 ms | 278 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 3 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 10 ms | 9 ms | 6 ms | 5 ms | — | 3 ms | 2 ms |
| `medium` failed | 21 ms | 10 ms | 8 ms | 7 ms | — | 6 ms | 4 ms |
| `large` failed | 23 ms | 24 ms | 20 ms | 18 ms | — | 14 ms | 12 ms |
| `xlarge` failed | 28 ms | 23 ms | 22 ms | 17 ms | — | 9 ms | 39 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
