# File open benchmark

- Recorded: 2026-12-27T10:27:26.490Z, commit `17c624cdaf42`, diode nightly-17c624c
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 26 ms; binary floor (`diode --version` over PTY, median): 73 ms; for reference `node --version`: 3 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **171 ms** | 123 ms | 197 ms | 314 ms | 8 ms | 314 MB | 11 |
| `medium` | 126.7 KB | 2000 | **173 ms** | 125 ms | 199 ms | 314 ms | 7 ms | 319 MB | 11 |
| `large` | 1.3 MB | 20000 | **180 ms** | 132 ms | 206 ms | 331 ms | 13 ms | 332 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **278 ms** | 231 ms | 304 ms | 407 ms | 15 ms | 380 MB | 5 |
| `log500m` | 497 MB | 5295839 | **178 ms** | 130 ms | 204 ms | — (plaintext) | 5 ms | 357 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 78 ms | 77 ms | 79 ms | 89 ms | 75 ms |
| bundle executed (main:start) | 78 ms | 77 ms | 79 ms | 89 ms | 75 ms |
| config loaded | 100 ms | 96 ms | 103 ms | 113 ms | 95 ms |
| keybindings loaded | 102 ms | 98 ms | 103 ms | 115 ms | 96 ms |
| session state loaded | 102 ms | 99 ms | 103 ms | 116 ms | 97 ms |
| extensions scanned | 93 ms | 90 ms | 93 ms | 106 ms | 89 ms |
| themes ready | 107 ms | 103 ms | 107 ms | 120 ms | 101 ms |
| DI container created | 110 ms | 107 ms | 111 ms | 123 ms | 105 ms |
| workbench mounted | 154 ms | 156 ms | 153 ms | 164 ms | 145 ms |
| first frame | 154 ms | 156 ms | 153 ms | 164 ms | 145 ms |
| workbench activated | 161 ms | 164 ms | 161 ms | 172 ms | 152 ms |
| grammars preloaded | 167 ms | 169 ms | 165 ms | 177 ms | 155 ms |
| file read from disk | 170 ms | 173 ms | 179 ms | 274 ms | 165 ms |
| file decoded | 170 ms | 173 ms | 179 ms | 274 ms | 165 ms |
| document built | 170 ms | 174 ms | 179 ms | 275 ms | 165 ms |
| tokenizer attached to editor | 193 ms | 197 ms | 205 ms | 305 ms | — |
| tabs opened | 175 ms | 180 ms | 187 ms | 285 ms | 187 ms |
| built-in extensions registered | 351 ms | 349 ms | 365 ms | 438 ms | 257 ms |
| frame with file text | 192 ms | 195 ms | 203 ms | 303 ms | 204 ms |
| frame with highlighting | 314 ms | 314 ms | 330 ms | 407 ms | — |
| extension host up | 610 ms | 654 ms | 722 ms | 1148 ms | 448 ms |
| startup complete | 333 ms | 332 ms | 351 ms | 423 ms | 240 ms |
| to text (black box) | 197 ms | 199 ms | 206 ms | 304 ms | 204 ms |
| to highlight (black box) | 314 ms | 314 ms | 331 ms | 407 ms | — |
| gap black − white (text) | 1 ms | 3 ms | 3 ms | 1 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 34 ms | 15 ms | 10 ms | 11 ms | — | 7 ms | 4 ms |
| `medium` failed | 31 ms | 16 ms | 12 ms | 12 ms | — | 8 ms | 6 ms |
| `large` failed | 36 ms | 22 ms | 28 ms | 25 ms | — | 15 ms | 21 ms |
| `xlarge` failed | 33 ms | 31 ms | 28 ms | 25 ms | — | 13 ms | 79 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
