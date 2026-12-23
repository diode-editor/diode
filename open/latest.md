# File open benchmark

- Recorded: 2026-12-23T22:10:46.249Z, commit `ba93a6c5d574`, diode nightly-ba93a6c
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 78 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **194 ms** | 141 ms | 219 ms | 349 ms | 32 ms | 312 MB | 11 |
| `medium` | 126.7 KB | 2000 | **189 ms** | 136 ms | 214 ms | 336 ms | 12 ms | 317 MB | 11 |
| `large` | 1.3 MB | 20000 | **207 ms** | 155 ms | 232 ms | 350 ms | 14 ms | 328 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **310 ms** | 258 ms | 335 ms | 434 ms | 21 ms | 372 MB | 5 |
| `log500m` | 497 MB | 5295839 | **196 ms** | 143 ms | 221 ms | — (plaintext) | 4 ms | 358 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 7 ms | 11 ms | 6 ms |
| node ready (bootstrapComplete) | 84 ms | 84 ms | 87 ms | 105 ms | 78 ms |
| bundle executed (main:start) | 84 ms | 84 ms | 88 ms | 105 ms | 78 ms |
| config loaded | 109 ms | 110 ms | 118 ms | 138 ms | 103 ms |
| keybindings loaded | 109 ms | 111 ms | 118 ms | 139 ms | 105 ms |
| session state loaded | 110 ms | 111 ms | 118 ms | 139 ms | 106 ms |
| extensions scanned | 101 ms | 101 ms | 109 ms | 127 ms | 96 ms |
| themes ready | 114 ms | 116 ms | 122 ms | 143 ms | 109 ms |
| DI container created | 118 ms | 120 ms | 126 ms | 147 ms | 114 ms |
| workbench mounted | 173 ms | 168 ms | 174 ms | 193 ms | 159 ms |
| first frame | 173 ms | 168 ms | 174 ms | 193 ms | 159 ms |
| workbench activated | 181 ms | 175 ms | 182 ms | 200 ms | 166 ms |
| grammars preloaded | 188 ms | 181 ms | 187 ms | 205 ms | 169 ms |
| file read from disk | 193 ms | 185 ms | 200 ms | 301 ms | 181 ms |
| file decoded | 193 ms | 185 ms | 200 ms | 301 ms | 181 ms |
| document built | 193 ms | 186 ms | 201 ms | 301 ms | 181 ms |
| tokenizer attached to editor | 218 ms | 214 ms | 231 ms | 336 ms | — |
| tabs opened | 198 ms | 192 ms | 210 ms | 314 ms | 202 ms |
| built-in extensions registered | 391 ms | 377 ms | 391 ms | 470 ms | 282 ms |
| frame with file text | 217 ms | 212 ms | 229 ms | 334 ms | 220 ms |
| frame with highlighting | 349 ms | 336 ms | 349 ms | 434 ms | — |
| extension host up | 682 ms | 715 ms | 785 ms | 1232 ms | 499 ms |
| startup complete | 375 ms | 363 ms | 375 ms | 456 ms | 265 ms |
| to text (black box) | 219 ms | 214 ms | 232 ms | 335 ms | 221 ms |
| to highlight (black box) | 349 ms | 336 ms | 350 ms | 434 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 1 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 34 ms | 17 ms | 14 ms | 14 ms | — | 7 ms | 6 ms |
| `medium` failed | 38 ms | 18 ms | 14 ms | 12 ms | — | 12 ms | 6 ms |
| `large` failed | 36 ms | 28 ms | 21 ms | 25 ms | — | 19 ms | 18 ms |
| `xlarge` failed | 29 ms | 26 ms | 28 ms | 28 ms | — | 20 ms | 96 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
