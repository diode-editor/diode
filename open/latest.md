# File open benchmark

- Recorded: 2026-12-22T20:58:34.441Z, commit `239a1005011a`, diode nightly-239a100
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1021-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 18 ms; binary floor (`diode --version` over PTY, median): 55 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **134 ms** | 97 ms | 152 ms | 236 ms | 16 ms | 315 MB | 11 |
| `medium` | 126.7 KB | 2000 | **134 ms** | 97 ms | 152 ms | 233 ms | 10 ms | 320 MB | 11 |
| `large` | 1.3 MB | 20000 | **142 ms** | 105 ms | 160 ms | 241 ms | 13 ms | 332 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **212 ms** | 175 ms | 230 ms | 299 ms | 13 ms | 387 MB | 5 |
| `log500m` | 497 MB | 5295839 | **142 ms** | 105 ms | 161 ms | — (plaintext) | 5 ms | 339 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 4 ms | 4 ms | 7 ms | 4 ms |
| node ready (bootstrapComplete) | 59 ms | 58 ms | 61 ms | 73 ms | 57 ms |
| bundle executed (main:start) | 59 ms | 58 ms | 61 ms | 73 ms | 57 ms |
| config loaded | 78 ms | 74 ms | 77 ms | 87 ms | 74 ms |
| keybindings loaded | 78 ms | 76 ms | 80 ms | 92 ms | 74 ms |
| session state loaded | 78 ms | 76 ms | 80 ms | 92 ms | 74 ms |
| extensions scanned | 72 ms | 71 ms | 73 ms | 83 ms | 70 ms |
| themes ready | 81 ms | 79 ms | 84 ms | 95 ms | 79 ms |
| DI container created | 84 ms | 82 ms | 86 ms | 97 ms | 82 ms |
| workbench mounted | 117 ms | 116 ms | 119 ms | 128 ms | 114 ms |
| first frame | 117 ms | 116 ms | 119 ms | 128 ms | 114 ms |
| workbench activated | 124 ms | 121 ms | 124 ms | 132 ms | 121 ms |
| grammars preloaded | 132 ms | 131 ms | 128 ms | 139 ms | 127 ms |
| file read from disk | 134 ms | 134 ms | 140 ms | 206 ms | 136 ms |
| file decoded | 134 ms | 134 ms | 140 ms | 206 ms | 136 ms |
| document built | 134 ms | 134 ms | 140 ms | 207 ms | 136 ms |
| tokenizer attached to editor | 149 ms | 151 ms | 160 ms | 230 ms | — |
| tabs opened | 138 ms | 139 ms | 146 ms | 214 ms | 149 ms |
| built-in extensions registered | 262 ms | 259 ms | 265 ms | 321 ms | 197 ms |
| frame with file text | 149 ms | 149 ms | 159 ms | 229 ms | 160 ms |
| frame with highlighting | 236 ms | 233 ms | 241 ms | 299 ms | — |
| extension host up | 450 ms | 485 ms | 534 ms | 883 ms | 341 ms |
| startup complete | 249 ms | 247 ms | 254 ms | 310 ms | 184 ms |
| to text (black box) | 152 ms | 152 ms | 160 ms | 230 ms | 161 ms |
| to highlight (black box) | 236 ms | 233 ms | 241 ms | 299 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 23 ms | 9 ms | 7 ms | 7 ms | — | 4 ms | 3 ms |
| `medium` failed | 22 ms | 12 ms | 8 ms | 8 ms | — | 5 ms | 4 ms |
| `large` failed | 33 ms | 18 ms | 24 ms | 14 ms | — | 14 ms | 13 ms |
| `xlarge` failed | 28 ms | 20 ms | 17 ms | 32 ms | — | 16 ms | 69 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
