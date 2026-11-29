# File open benchmark

- Recorded: 2026-11-29T01:05:10.582Z, commit `ec387815b75b`, diode nightly-ec38781
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 24 ms; binary floor (`diode --version` over PTY, median): 72 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **175 ms** | 127 ms | 199 ms | 321 ms | 10 ms | 299 MB | 11 |
| `medium` | 126.7 KB | 2000 | **180 ms** | 132 ms | 203 ms | 325 ms | 7 ms | 304 MB | 11 |
| `large` | 1.3 MB | 20000 | **189 ms** | 142 ms | 213 ms | 333 ms | 2 ms | 317 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **298 ms** | 250 ms | 322 ms | 420 ms | 9 ms | 362 MB | 5 |
| `log500m` | 497 MB | 5295839 | **193 ms** | 145 ms | 217 ms | — (plaintext) | 6 ms | 341 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 8 ms | 6 ms |
| node ready (bootstrapComplete) | 78 ms | 80 ms | 79 ms | 93 ms | 74 ms |
| bundle executed (main:start) | 78 ms | 80 ms | 79 ms | 93 ms | 74 ms |
| config loaded | 102 ms | 104 ms | 102 ms | 115 ms | 96 ms |
| keybindings loaded | 103 ms | 104 ms | 102 ms | 115 ms | 99 ms |
| session state loaded | 103 ms | 105 ms | 103 ms | 115 ms | 99 ms |
| extensions scanned | 95 ms | 97 ms | 96 ms | 109 ms | 91 ms |
| themes ready | 107 ms | 110 ms | 108 ms | 121 ms | 103 ms |
| DI container created | 111 ms | 114 ms | 112 ms | 125 ms | 107 ms |
| workbench mounted | 158 ms | 160 ms | 157 ms | 175 ms | 153 ms |
| first frame | 158 ms | 160 ms | 157 ms | 175 ms | 153 ms |
| workbench activated | 165 ms | 167 ms | 164 ms | 183 ms | 161 ms |
| grammars preloaded | 172 ms | 173 ms | 169 ms | 189 ms | 164 ms |
| file read from disk | 174 ms | 177 ms | 185 ms | 293 ms | 176 ms |
| file decoded | 175 ms | 177 ms | 185 ms | 293 ms | 176 ms |
| document built | 175 ms | 178 ms | 185 ms | 293 ms | 176 ms |
| tokenizer attached to editor | 198 ms | 203 ms | 214 ms | 323 ms | — |
| tabs opened | 180 ms | 185 ms | 195 ms | 305 ms | 200 ms |
| built-in extensions registered | 355 ms | 359 ms | 366 ms | 454 ms | 271 ms |
| frame with file text | 197 ms | 201 ms | 212 ms | 321 ms | 216 ms |
| frame with highlighting | 319 ms | 325 ms | 331 ms | 420 ms | — |
| extension host up | 615 ms | 657 ms | 723 ms | 1175 ms | 479 ms |
| startup complete | 344 ms | 348 ms | 354 ms | 441 ms | 258 ms |
| to text (black box) | 199 ms | 203 ms | 213 ms | 322 ms | 217 ms |
| to highlight (black box) | 321 ms | 325 ms | 333 ms | 420 ms | — |
| gap black − white (text) | 2 ms | 1 ms | 1 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 42 ms | 13 ms | 13 ms | 13 ms | — | 6 ms | 4 ms |
| `medium` failed | 30 ms | 18 ms | 14 ms | 12 ms | — | 6 ms | 5 ms |
| `large` failed | 49 ms | 24 ms | 30 ms | 29 ms | — | 13 ms | 19 ms |
| `xlarge` failed | 30 ms | 30 ms | 17 ms | 18 ms | — | 13 ms | 92 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
