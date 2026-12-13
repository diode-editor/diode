# File open benchmark

- Recorded: 2026-12-13T13:55:59.224Z, commit `68cf0ac1107f`, diode nightly-68cf0ac
- Machine: AMD EPYC 7763 64-Core Processor (4 cores, 16 GB), linux 7.0.0-1020-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **186 ms** | 136 ms | 211 ms | 331 ms | 7 ms | 302 MB | 11 |
| `medium` | 126.7 KB | 2000 | **191 ms** | 140 ms | 215 ms | 335 ms | 6 ms | 308 MB | 11 |
| `large` | 1.3 MB | 20000 | **206 ms** | 155 ms | 230 ms | 353 ms | 4 ms | 319 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **306 ms** | 256 ms | 331 ms | 444 ms | 8 ms | 370 MB | 5 |
| `log500m` | 497 MB | 5295839 | **205 ms** | 155 ms | 230 ms | — (plaintext) | 7 ms | 325 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 7 ms | 7 ms | 7 ms | 8 ms | 5 ms |
| node ready (bootstrapComplete) | 83 ms | 83 ms | 85 ms | 101 ms | 75 ms |
| bundle executed (main:start) | 83 ms | 83 ms | 85 ms | 101 ms | 75 ms |
| config loaded | 108 ms | 106 ms | 111 ms | 127 ms | 97 ms |
| keybindings loaded | 108 ms | 107 ms | 111 ms | 127 ms | 97 ms |
| session state loaded | 108 ms | 107 ms | 111 ms | 127 ms | 97 ms |
| extensions scanned | 99 ms | 99 ms | 102 ms | 119 ms | 92 ms |
| themes ready | 113 ms | 112 ms | 115 ms | 132 ms | 105 ms |
| DI container created | 117 ms | 117 ms | 119 ms | 136 ms | 110 ms |
| workbench mounted | 168 ms | 166 ms | 169 ms | 183 ms | 167 ms |
| first frame | 168 ms | 166 ms | 169 ms | 183 ms | 167 ms |
| workbench activated | 176 ms | 175 ms | 177 ms | 190 ms | 175 ms |
| grammars preloaded | 181 ms | 180 ms | 182 ms | 195 ms | 178 ms |
| file read from disk | 184 ms | 185 ms | 198 ms | 300 ms | 192 ms |
| file decoded | 184 ms | 185 ms | 198 ms | 300 ms | 192 ms |
| document built | 184 ms | 185 ms | 198 ms | 301 ms | 192 ms |
| tokenizer attached to editor | 211 ms | 216 ms | 230 ms | 333 ms | — |
| tabs opened | 190 ms | 194 ms | 208 ms | 312 ms | 213 ms |
| built-in extensions registered | 368 ms | 373 ms | 389 ms | 476 ms | 286 ms |
| frame with file text | 210 ms | 214 ms | 228 ms | 331 ms | 229 ms |
| frame with highlighting | 331 ms | 334 ms | 353 ms | 443 ms | — |
| extension host up | 651 ms | 712 ms | 797 ms | 1227 ms | 507 ms |
| startup complete | 355 ms | 360 ms | 376 ms | 464 ms | 271 ms |
| to text (black box) | 211 ms | 215 ms | 230 ms | 331 ms | 230 ms |
| to highlight (black box) | 331 ms | 335 ms | 353 ms | 444 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 2 ms | 0 ms | 1 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 34 ms | 15 ms | 18 ms | 11 ms | — | 7 ms | 4 ms |
| `medium` failed | 36 ms | 17 ms | 16 ms | 11 ms | — | 11 ms | 6 ms |
| `large` failed | 40 ms | 26 ms | 33 ms | 23 ms | — | 16 ms | 17 ms |
| `xlarge` failed | 27 ms | 32 ms | 19 ms | 25 ms | — | 19 ms | 93 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
