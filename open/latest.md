# File open benchmark

- Recorded: 2026-12-15T06:47:26.040Z, commit `60278baf1c19`, diode nightly-60278ba
- Machine: Intel(R) Xeon(R) 6975P-C (4 cores, 15 GB), linux 7.0.0-1018-aws
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 19 ms; binary floor (`diode --version` over PTY, median): 58 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **139 ms** | 100 ms | 158 ms | 239 ms | 18 ms | 304 MB | 11 |
| `medium` | 126.7 KB | 2000 | **131 ms** | 92 ms | 150 ms | 239 ms | 7 ms | 310 MB | 11 |
| `large` | 1.3 MB | 20000 | **143 ms** | 104 ms | 162 ms | 250 ms | 5 ms | 321 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **201 ms** | 162 ms | 219 ms | 292 ms | 7 ms | 379 MB | 5 |
| `log500m` | 497 MB | 5295839 | **141 ms** | 102 ms | 160 ms | — (plaintext) | 4 ms | 327 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 5 ms | 5 ms | 7 ms | 4 ms |
| node ready (bootstrapComplete) | 61 ms | 62 ms | 62 ms | 64 ms | 57 ms |
| bundle executed (main:start) | 61 ms | 62 ms | 62 ms | 64 ms | 57 ms |
| config loaded | 78 ms | 78 ms | 79 ms | 82 ms | 73 ms |
| keybindings loaded | 79 ms | 80 ms | 79 ms | 82 ms | 74 ms |
| session state loaded | 79 ms | 80 ms | 79 ms | 82 ms | 74 ms |
| extensions scanned | 72 ms | 73 ms | 74 ms | 76 ms | 69 ms |
| themes ready | 84 ms | 83 ms | 83 ms | 86 ms | 78 ms |
| DI container created | 86 ms | 86 ms | 86 ms | 88 ms | 81 ms |
| workbench mounted | 120 ms | 118 ms | 119 ms | 123 ms | 115 ms |
| first frame | 120 ms | 118 ms | 119 ms | 123 ms | 115 ms |
| workbench activated | 128 ms | 124 ms | 124 ms | 130 ms | 122 ms |
| grammars preloaded | 134 ms | 128 ms | 132 ms | 139 ms | 128 ms |
| file read from disk | 136 ms | 130 ms | 142 ms | 201 ms | 136 ms |
| file decoded | 136 ms | 130 ms | 142 ms | 201 ms | 136 ms |
| document built | 136 ms | 130 ms | 142 ms | 201 ms | 136 ms |
| tokenizer attached to editor | 155 ms | 149 ms | 161 ms | 221 ms | — |
| tabs opened | 141 ms | 136 ms | 148 ms | 208 ms | 148 ms |
| built-in extensions registered | 261 ms | 261 ms | 271 ms | 312 ms | 193 ms |
| frame with file text | 155 ms | 147 ms | 159 ms | 219 ms | 158 ms |
| frame with highlighting | 239 ms | 239 ms | 248 ms | 292 ms | — |
| extension host up | 466 ms | 473 ms | 540 ms | 874 ms | 330 ms |
| startup complete | 251 ms | 252 ms | 262 ms | 303 ms | 183 ms |
| to text (black box) | 158 ms | 150 ms | 162 ms | 219 ms | 160 ms |
| to highlight (black box) | 239 ms | 239 ms | 250 ms | 292 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 2 ms | 1 ms | 2 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 25 ms | 13 ms | 10 ms | 9 ms | — | 6 ms | 3 ms |
| `medium` failed | 23 ms | 14 ms | 8 ms | 9 ms | — | 5 ms | 5 ms |
| `large` failed | 29 ms | 19 ms | 18 ms | 17 ms | — | 12 ms | 17 ms |
| `xlarge` failed | 28 ms | 30 ms | 15 ms | 30 ms | — | 11 ms | 68 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
