# File open benchmark

- Recorded: 2026-11-29T19:58:35.269Z, commit `48fe8a318c54`, diode nightly-48fe8a3
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 73 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **177 ms** | 129 ms | 202 ms | 325 ms | 14 ms | 298 MB | 11 |
| `medium` | 126.7 KB | 2000 | **179 ms** | 131 ms | 204 ms | 330 ms | 11 ms | 305 MB | 11 |
| `large` | 1.3 MB | 20000 | **198 ms** | 150 ms | 223 ms | 343 ms | 9 ms | 315 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **289 ms** | 241 ms | 314 ms | 419 ms | 9 ms | 362 MB | 5 |
| `log500m` | 497 MB | 5295839 | **202 ms** | 153 ms | 226 ms | — (plaintext) | 8 ms | 325 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 6 ms | 9 ms | 12 ms | 6 ms |
| node ready (bootstrapComplete) | 79 ms | 78 ms | 90 ms | 99 ms | 76 ms |
| bundle executed (main:start) | 79 ms | 78 ms | 90 ms | 99 ms | 76 ms |
| config loaded | 102 ms | 101 ms | 114 ms | 122 ms | 96 ms |
| keybindings loaded | 102 ms | 102 ms | 115 ms | 124 ms | 96 ms |
| session state loaded | 102 ms | 102 ms | 115 ms | 124 ms | 97 ms |
| extensions scanned | 95 ms | 95 ms | 108 ms | 116 ms | 92 ms |
| themes ready | 107 ms | 107 ms | 119 ms | 128 ms | 103 ms |
| DI container created | 112 ms | 111 ms | 123 ms | 132 ms | 108 ms |
| workbench mounted | 161 ms | 160 ms | 168 ms | 176 ms | 162 ms |
| first frame | 161 ms | 160 ms | 168 ms | 175 ms | 162 ms |
| workbench activated | 168 ms | 167 ms | 175 ms | 182 ms | 169 ms |
| grammars preloaded | 174 ms | 173 ms | 181 ms | 189 ms | 172 ms |
| file read from disk | 178 ms | 178 ms | 194 ms | 285 ms | 185 ms |
| file decoded | 178 ms | 178 ms | 194 ms | 285 ms | 185 ms |
| document built | 179 ms | 179 ms | 194 ms | 286 ms | 185 ms |
| tokenizer attached to editor | 200 ms | 204 ms | 223 ms | 316 ms | — |
| tabs opened | 183 ms | 185 ms | 203 ms | 297 ms | 207 ms |
| built-in extensions registered | 363 ms | 367 ms | 376 ms | 451 ms | 284 ms |
| frame with file text | 199 ms | 202 ms | 221 ms | 314 ms | 223 ms |
| frame with highlighting | 325 ms | 329 ms | 341 ms | 418 ms | — |
| extension host up | 624 ms | 672 ms | 741 ms | 1167 ms | 489 ms |
| startup complete | 350 ms | 354 ms | 364 ms | 440 ms | 268 ms |
| to text (black box) | 202 ms | 204 ms | 223 ms | 314 ms | 226 ms |
| to highlight (black box) | 325 ms | 330 ms | 343 ms | 419 ms | — |
| gap black − white (text) | 1 ms | 1 ms | 2 ms | 0 ms | 3 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 34 ms | 15 ms | 15 ms | 13 ms | — | 9 ms | 5 ms |
| `medium` failed | 38 ms | 21 ms | 13 ms | 13 ms | — | 9 ms | 6 ms |
| `large` failed | 42 ms | 28 ms | 25 ms | 19 ms | — | 17 ms | 18 ms |
| `xlarge` failed | 28 ms | 32 ms | 23 ms | 32 ms | — | 17 ms | 82 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
