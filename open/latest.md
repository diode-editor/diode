# File open benchmark

- Recorded: 2026-11-30T03:54:43.013Z, commit `bc581c9015d6`, diode nightly-bc581c9
- Machine: AMD EPYC 9V45 96-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 16 ms; binary floor (`diode --version` over PTY, median): 52 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **122 ms** | 86 ms | 138 ms | 216 ms | 10 ms | 299 MB | 11 |
| `medium` | 126.7 KB | 2000 | **119 ms** | 83 ms | 135 ms | 210 ms | 9 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **136 ms** | 100 ms | 151 ms | 226 ms | 8 ms | 322 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **199 ms** | 163 ms | 215 ms | 286 ms | 11 ms | 371 MB | 5 |
| `log500m` | 497 MB | 5295839 | **135 ms** | 100 ms | 151 ms | — (plaintext) | 5 ms | 325 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 5 ms | 7 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 57 ms | 56 ms | 67 ms | 75 ms | 54 ms |
| bundle executed (main:start) | 57 ms | 56 ms | 67 ms | 75 ms | 54 ms |
| config loaded | 73 ms | 69 ms | 78 ms | 94 ms | 70 ms |
| keybindings loaded | 73 ms | 70 ms | 78 ms | 96 ms | 71 ms |
| session state loaded | 74 ms | 70 ms | 78 ms | 96 ms | 71 ms |
| extensions scanned | 68 ms | 66 ms | 74 ms | 89 ms | 67 ms |
| themes ready | 76 ms | 73 ms | 82 ms | 99 ms | 74 ms |
| DI container created | 79 ms | 76 ms | 85 ms | 101 ms | 77 ms |
| workbench mounted | 110 ms | 105 ms | 116 ms | 128 ms | 108 ms |
| first frame | 110 ms | 105 ms | 116 ms | 128 ms | 108 ms |
| workbench activated | 116 ms | 110 ms | 122 ms | 133 ms | 113 ms |
| grammars preloaded | 120 ms | 118 ms | 127 ms | 140 ms | 119 ms |
| file read from disk | 122 ms | 120 ms | 134 ms | 192 ms | 128 ms |
| file decoded | 122 ms | 120 ms | 134 ms | 192 ms | 128 ms |
| document built | 122 ms | 120 ms | 134 ms | 192 ms | 128 ms |
| tokenizer attached to editor | 137 ms | 136 ms | 153 ms | 214 ms | — |
| tabs opened | 125 ms | 125 ms | 140 ms | 200 ms | 139 ms |
| built-in extensions registered | 241 ms | 233 ms | 251 ms | 309 ms | 192 ms |
| frame with file text | 137 ms | 134 ms | 151 ms | 212 ms | 150 ms |
| frame with highlighting | 215 ms | 208 ms | 225 ms | 286 ms | — |
| extension host up | 403 ms | 417 ms | 470 ms | 836 ms | 330 ms |
| startup complete | 232 ms | 225 ms | 241 ms | 301 ms | 181 ms |
| to text (black box) | 138 ms | 135 ms | 151 ms | 215 ms | 151 ms |
| to highlight (black box) | 216 ms | 210 ms | 226 ms | 286 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 3 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 11 ms | 7 ms | 7 ms | 6 ms | — | 3 ms | 2 ms |
| `medium` failed | 23 ms | 14 ms | 8 ms | 7 ms | — | 4 ms | 4 ms |
| `large` failed | 26 ms | 23 ms | 22 ms | 15 ms | — | 10 ms | 17 ms |
| `xlarge` failed | 24 ms | 23 ms | 13 ms | 18 ms | — | 10 ms | 48 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
