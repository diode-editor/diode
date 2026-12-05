# File open benchmark

- Recorded: 2026-12-05T17:06:17.590Z, commit `d34686c33fda`, diode nightly-d34686c
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 16 ms; binary floor (`diode --version` over PTY, median): 48 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **114 ms** | 81 ms | 130 ms | 199 ms | 8 ms | 302 MB | 11 |
| `medium` | 126.7 KB | 2000 | **113 ms** | 80 ms | 129 ms | 198 ms | 4 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **121 ms** | 89 ms | 137 ms | 206 ms | 6 ms | 323 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **182 ms** | 150 ms | 198 ms | 258 ms | 12 ms | 373 MB | 5 |
| `log500m` | 497 MB | 5295839 | **120 ms** | 88 ms | 136 ms | — (plaintext) | 2 ms | 327 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 6 ms | 11 ms | 5 ms |
| node ready (bootstrapComplete) | 53 ms | 52 ms | 56 ms | 67 ms | 51 ms |
| bundle executed (main:start) | 53 ms | 52 ms | 56 ms | 67 ms | 51 ms |
| config loaded | 67 ms | 66 ms | 73 ms | 88 ms | 62 ms |
| keybindings loaded | 67 ms | 66 ms | 73 ms | 88 ms | 62 ms |
| session state loaded | 67 ms | 66 ms | 73 ms | 88 ms | 62 ms |
| extensions scanned | 63 ms | 62 ms | 69 ms | 82 ms | 58 ms |
| themes ready | 72 ms | 70 ms | 76 ms | 90 ms | 66 ms |
| DI container created | 74 ms | 72 ms | 78 ms | 93 ms | 68 ms |
| workbench mounted | 101 ms | 99 ms | 103 ms | 117 ms | 99 ms |
| first frame | 101 ms | 99 ms | 103 ms | 117 ms | 99 ms |
| workbench activated | 106 ms | 104 ms | 107 ms | 122 ms | 104 ms |
| grammars preloaded | 113 ms | 111 ms | 110 ms | 125 ms | 108 ms |
| file read from disk | 115 ms | 114 ms | 118 ms | 176 ms | 115 ms |
| file decoded | 115 ms | 114 ms | 118 ms | 176 ms | 115 ms |
| document built | 115 ms | 114 ms | 119 ms | 177 ms | 115 ms |
| tokenizer attached to editor | 128 ms | 129 ms | 137 ms | 197 ms | — |
| tabs opened | 117 ms | 118 ms | 124 ms | 183 ms | 127 ms |
| built-in extensions registered | 223 ms | 223 ms | 230 ms | 281 ms | 171 ms |
| frame with file text | 128 ms | 127 ms | 136 ms | 195 ms | 136 ms |
| frame with highlighting | 199 ms | 198 ms | 206 ms | 258 ms | — |
| extension host up | 391 ms | 435 ms | 468 ms | 795 ms | 291 ms |
| startup complete | 215 ms | 215 ms | 222 ms | 273 ms | 162 ms |
| to text (black box) | 130 ms | 129 ms | 137 ms | 198 ms | 136 ms |
| to highlight (black box) | 199 ms | 198 ms | 206 ms | 258 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 10 ms | 7 ms | 7 ms | 5 ms | — | 3 ms | 2 ms |
| `medium` failed | 18 ms | 8 ms | 6 ms | 7 ms | — | 4 ms | 4 ms |
| `large` failed | 28 ms | 18 ms | 13 ms | 17 ms | — | 13 ms | 13 ms |
| `xlarge` failed | 26 ms | 21 ms | 20 ms | 17 ms | — | 11 ms | 47 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
