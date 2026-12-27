# File open benchmark

- Recorded: 2026-12-27T12:42:35.217Z, commit `30c5a3a4d0ba`, diode nightly-30c5a3a
- Machine: INTEL(R) XEON(R) PLATINUM 8573C (4 cores, 16 GB), linux 7.0.0-1024-azure
- Conditions: CI, shared runner (GitHub Actions)
- node floor (`node -e ""` over PTY, median): 25 ms; binary floor (`diode --version` over PTY, median): 75 ms; for reference `node --version`: 4 ms (answers before V8 starts)

## Over the floor

The headline number is **our ms**: time to text minus the node floor (what everything of ours costs on top of the runtime). "Over binary floor" also subtracts SEA bundle parsing (`diode --version`), leaving the workbench startup itself. Medians across runs; IQR is the interquartile range, a row with IQR > 20 % of the median is marked "noisy".

| file | size | lines | our ms | over binary floor | to text | to highlight | IQR (to text) | peak RSS | runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` | 6.0 KB | 100 | **171 ms** | 121 ms | 196 ms | 312 ms | 9 ms | 313 MB | 11 |
| `medium` | 126.7 KB | 2000 | **173 ms** | 123 ms | 198 ms | 316 ms | 7 ms | 318 MB | 11 |
| `large` | 1.3 MB | 20000 | **186 ms** | 136 ms | 211 ms | 335 ms | 13 ms | 331 MB | 7 |
| `xlarge` | 13.1 MB | 200000 | **278 ms** | 228 ms | 303 ms | 398 ms | 9 ms | 378 MB | 5 |
| `log500m` | 497 MB | 5295839 | **183 ms** | 132 ms | 208 ms | — (plaintext) | 4 ms | 347 MB | 3 |

## Mark ladder (white box)

`performance.mark` marks inside the process (`DIODE_STARTUP_TRACE`), median ms from spawn. The last rows are the black box (same run, from PTY bytes) and the gap "to text − frame with text": the cost of delivering the frame over PTY and through the bench parser.

| mark | `small` | `medium` | `large` | `xlarge` | `log500m` |
| --- | ---: | ---: | ---: | ---: | ---: |
| process start (timeOrigin) | 6 ms | 6 ms | 6 ms | 7 ms | 5 ms |
| node ready (bootstrapComplete) | 77 ms | 76 ms | 77 ms | 88 ms | 75 ms |
| bundle executed (main:start) | 77 ms | 76 ms | 77 ms | 88 ms | 75 ms |
| config loaded | 100 ms | 100 ms | 100 ms | 107 ms | 98 ms |
| keybindings loaded | 102 ms | 103 ms | 100 ms | 107 ms | 101 ms |
| session state loaded | 102 ms | 103 ms | 100 ms | 107 ms | 102 ms |
| extensions scanned | 94 ms | 94 ms | 95 ms | 102 ms | 92 ms |
| themes ready | 107 ms | 108 ms | 107 ms | 113 ms | 106 ms |
| DI container created | 111 ms | 111 ms | 111 ms | 117 ms | 109 ms |
| workbench mounted | 156 ms | 153 ms | 154 ms | 164 ms | 151 ms |
| first frame | 156 ms | 153 ms | 154 ms | 164 ms | 151 ms |
| workbench activated | 163 ms | 161 ms | 161 ms | 171 ms | 158 ms |
| grammars preloaded | 169 ms | 167 ms | 167 ms | 176 ms | 162 ms |
| file read from disk | 171 ms | 171 ms | 181 ms | 273 ms | 172 ms |
| file decoded | 171 ms | 171 ms | 181 ms | 273 ms | 172 ms |
| document built | 172 ms | 171 ms | 182 ms | 274 ms | 172 ms |
| tokenizer attached to editor | 195 ms | 197 ms | 209 ms | 302 ms | — |
| tabs opened | 177 ms | 178 ms | 191 ms | 284 ms | 192 ms |
| built-in extensions registered | 349 ms | 352 ms | 367 ms | 430 ms | 261 ms |
| frame with file text | 194 ms | 195 ms | 207 ms | 300 ms | 208 ms |
| frame with highlighting | 312 ms | 316 ms | 335 ms | 398 ms | — |
| extension host up | 596 ms | 646 ms | 718 ms | 1130 ms | 450 ms |
| startup complete | 331 ms | 333 ms | 351 ms | 414 ms | 245 ms |
| to text (black box) | 196 ms | 198 ms | 211 ms | 303 ms | 208 ms |
| to highlight (black box) | 312 ms | 316 ms | 335 ms | 398 ms | — |
| gap black − white (text) | 2 ms | 2 ms | 1 ms | 2 ms | 0 ms |

## Workload after open

Keystroke latency: from the write to the PTY to the frame where the change is visible (median ms). The cursor is mid-file; search types one word as a single paste event.

| file | insert char | Enter | undo (Enter) | undo (char) | save | Ctrl+End | word search |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `small` failed | 34 ms | 17 ms | 13 ms | 11 ms | — | 8 ms | 4 ms |
| `medium` failed | 42 ms | 18 ms | 14 ms | 13 ms | — | 8 ms | 8 ms |
| `large` failed | 35 ms | 26 ms | 23 ms | 21 ms | — | 17 ms | 16 ms |
| `xlarge` failed | 41 ms | 27 ms | 22 ms | 28 ms | — | 17 ms | 72 ms |
| `log500m` | — | — | — | — | — | — | — |

Methodology: the SEA binary runs in a PTY (120×32) in a hermetic environment (its own user-data-dir and HOME); time is counted from process spawn; the moment text/highlighting appears is recovered from stdout chunk timestamps. The node and binary floors are taken in the same run the same way (spawn over PTY, until the first output chunk): the node floor is `node -e ""`, the minimal process with a full V8 bootstrap (`node --version` answers before V8 starts and cannot be the runtime floor); the binary floor is `diode --version`, i.e. plus SEA bundle parsing. "To highlight" is the first frame where a keyword is colored by the theme. Peak RSS is the editor process `VmHWM` over the whole run (startup + workload). LSP is not measured. The first run of each size is a warm-up and is excluded from the stats.
