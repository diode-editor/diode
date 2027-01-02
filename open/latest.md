# File open benchmark

- Recorded: 2027-01-02T01:23:55.173Z, commit `28f699892106`, diode nightly-28f6998
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 23 ms; binary floor (`diode --version` over PTY, median): 64 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **144 ms** | 103 ms | 167 ms | 270 ms | 5 ms | 319 MB | 11 |
| `medium` | 126.7 KB | 2000 | **147 ms** | 107 ms | 171 ms | 270 ms | 5 ms | 321 MB | 11 |
| `large` | 1.3 MB | 20000 | **161 ms** | 121 ms | 185 ms | 281 ms | 8 ms | 335 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **236 ms** | 196 ms | 260 ms | 342 ms | 3 ms | 383 MB | 5 |
| `log500m` | 497 MB | 5295839 | **161 ms** | 120 ms | 184 ms | — (plaintext) | 9 ms | 366 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 5 ms | 6 ms | 6 ms | 6 ms | 4 ms |
| node ready (bootstrapComplete) | 67 ms | 68 ms | 69 ms | 77 ms | 66 ms |
| bundle executed (main:start) | 67 ms | 68 ms | 69 ms | 77 ms | 66 ms |
| config loaded | 90 ms | 90 ms | 86 ms | 97 ms | 90 ms |
| keybindings loaded | 90 ms | 91 ms | 87 ms | 98 ms | 90 ms |
| session state loaded | 90 ms | 91 ms | 87 ms | 98 ms | 90 ms |
| extensions scanned | 83 ms | 83 ms | 82 ms | 90 ms | 82 ms |
| themes ready | 94 ms | 94 ms | 91 ms | 101 ms | 93 ms |
| DI container created | 97 ms | 97 ms | 95 ms | 104 ms | 97 ms |
| workbench mounted | 134 ms | 135 ms | 140 ms | 140 ms | 132 ms |
| first frame | 134 ms | 135 ms | 140 ms | 140 ms | 132 ms |
| workbench activated | 140 ms | 141 ms | 146 ms | 146 ms | 139 ms |
| grammars preloaded | 144 ms | 145 ms | 151 ms | 150 ms | 141 ms |
| file read from disk | 147 ms | 148 ms | 163 ms | 236 ms | 150 ms |
| file decoded | 147 ms | 148 ms | 163 ms | 236 ms | 150 ms |
| document built | 147 ms | 149 ms | 163 ms | 236 ms | 150 ms |
| tokenizer attached to editor | 165 ms | 171 ms | 184 ms | 260 ms | — |
| tabs opened | 151 ms | 155 ms | 170 ms | 244 ms | 167 ms |
| built-in extensions registered | 299 ms | 301 ms | 309 ms | 370 ms | 229 ms |
| frame with file text | 164 ms | 169 ms | 182 ms | 258 ms | 180 ms |
| frame with highlighting | 270 ms | 270 ms | 281 ms | 342 ms | — |
| extension host up | 511 ms | 569 ms | 615 ms | 984 ms | 392 ms |
| startup complete | 285 ms | 288 ms | 295 ms | 356 ms | 211 ms |
| to text (black box) | 167 ms | 171 ms | 185 ms | 260 ms | 184 ms |
| to highlight (black box) | 270 ms | 270 ms | 281 ms | 342 ms | — |
| gap black − white (text) | 2 ms | 3 ms | 4 ms | 1 ms | 3 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 35 ms | 12 ms | 9 ms | 8 ms | — | 5 ms | 3 ms |
| `medium` failed | 28 ms | 13 ms | 9 ms | 9 ms | — | 7 ms | 5 ms |
| `large` failed | 42 ms | 24 ms | 20 ms | 21 ms | — | 14 ms | 16 ms |
| `xlarge` failed | 46 ms | 37 ms | 23 ms | 23 ms | — | 15 ms | 65 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
