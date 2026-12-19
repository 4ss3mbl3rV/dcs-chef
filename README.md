# DCS Chef

**Data Cyber Shield's data-transformation workbench**: a ground-up rebuild of the CyberChef idea, made for SOC, DFIR and threat-intel work. It decodes, decrypts, hashes, extracts IOCs and analyses data entirely in the browser. No input, file or recipe ever leaves the machine.

*Your Security, Our Priority.*

---

## Why a rebuild?

CyberChef is excellent, but its architecture comes from 2016: a jQuery/Bootstrap UI and a multi-megabyte Webpack bundle, with input handled as a single blob. That makes it slow with **large files and many files at once**. DCS Chef keeps the recipe model and changes the engine underneath it.

| | CyberChef (original) | DCS Chef |
|---|---|---|
| UI | Vanilla JS + jQuery + Bootstrap Material | **Svelte 5** (runes, compiled, no virtual DOM) |
| Build | Webpack + Babel + Grunt | **Vite 8**, TypeScript, ES2022 |
| Main-thread bundle | Several MB | **≈ 44 KB gzipped**. All operation code lives in the worker |
| Hashing | Pure-JS libraries | **WebAssembly** (hash-wasm) |
| Compression | Pure-JS zlib ports | **fflate** (fastest pure-JS deflate/zip) |
| Large files | Read into the page, then copied to the worker | Passed as `File` handles and **read inside the worker**. Hash, entropy and frequency ops **stream in 8 MB chunks** with constant memory |
| Many files | Processed one by one | **Batch mode**: a worker pool (≈ CPU cores) processes files **in parallel**, with a virtualised list for thousands of files, ZIP export of all results, and merged output |
| Thread transfer | Structured-clone copies | **Zero-copy** transferable buffers |
| Data passing | Repeated type conversions | A lazy `Dish` (string ⇄ bytes conversion happens only when an op needs the other type) |
| Stale work | Bake waits for previous bake | A superseded bake **terminates its worker** and respawns, so typing never waits on old work |
| Theme | Generic built-in themes | **DCS light & dark** with an animated toggle that remembers your choice |

Measured in the dev container (2 vCPU, headless Chrome): **25 different hashes over a 300 MB file in a single streaming pass in ~22 s** (results verified against Python `hashlib`). A 40-file IOC-extraction batch finished in 0.2 s.

## Features

- **152 operations** in 12 categories (table below), including `Magic`, which recursively detects encodings and ranks candidate decodings
- **Auto-detect (magic wand)**: as you type or paste, DCS Chef checks the output for ~28 well-known formats — Base64 (standard & URL-safe), hex, hexdump, binary, decimal, octal, Base32, Base58, Ascii85, URL encoding, HTML entities, quoted-printable, `\x41` and `\u0041` escapes, Morse, JWT, defanged IOCs, ROT13, **UTF-16LE/BE** (e.g. PowerShell `-enc`), gzip, zlib, ZIP and raw deflate. It looks up to 3 steps ahead and suggests the whole chain (e.g. *From Base64 → Decode text (UTF-16LE)*, *From Base64 → Gunzip*) with a preview; one click adds every step. Reliable formats are trusted whenever they decode to readable output; guess-prone ones (ROT13, Base58, octal, raw deflate) must clearly improve it, so ordinary text and random binary get no suggestion
- **Text view for any output**: bytes that aren't plain text (NULs in UTF-16, control characters) are shown with visible symbols like CyberChef, colour-coded: **␀ null bytes in red**, other control characters (␛ ␇ ␡ …) in amber, with a small legend. Only the on-screen part is coloured (refreshed as you scroll), so even 1 MB of UTF-16 output stays responsive; hex view is chosen automatically only for genuinely binary data
- **Recipe editor**: drag & drop from the list (or double-click, or search + Enter), reorder, disable steps, **breakpoints**, Fork/Merge flow control, inline error per step
- **Input**: text, a single file (any size) or many files / whole folders (drag a folder in). Shift-drop appends to a batch. A ZIP can be **expanded straight into a batch**
- **Output**: text / hexdump / **image preview** (PNG, JPEG, GIF, WebP and other image types are detected), file-type detection, copy, download with the correct extension, "replace input with output", maximise
- **Batch**: live progress, throughput (MB/s), per-file status, cancel, **Download all (.zip)**, **Merge** (concatenate all text outputs, e.g. IOCs across every log)
- **Recipes**: **save to a file on your computer** (`.dcschef.json`, via the system Save dialog in Chrome/Edge, or a download elsewhere) and **open** it again with the button, Ctrl+O, or by dropping the file onto the Recipe panel. Files can be backed up, committed to Git or shared with the team. Copy/paste as JSON, **import CyberChef recipes** (both "Chef format" `From_Base64('A-Za-z0-9+/=',true)` and JSON), share links (`#recipe=…&input=…`). CyberChef-style links also load when the operation names match
- **Privacy**: input text is **not** kept after a refresh by default. The save icon in the Input header turns on "remember input", which keeps it in this browser only. Recipes are **not** kept between visits either: each new tab or visit starts with an empty recipe (a refresh in the same tab keeps it). Save recipes you want to keep as files. Favourites and settings (theme, layout) are remembered
- **Keyboard**: `Ctrl+Enter` bake · `Ctrl+K` search · `Ctrl+S` save recipe file · `Ctrl+O` open recipe file · `Ctrl+Shift+L` theme
- Responsive: a tabbed layout on tablets and phones

### Operations

⚡ = streams large files with constant memory

| Category | Operations |
|---|---|
| **Data format** (37) | To/From Base64, Base32, Base58, Base85 (Ascii85/Z85), Hex, Binary, Decimal, Octal, Charcode, URL Encode/Decode, To/From HTML Entity, Escape/Unescape Unicode, To/From Quoted Printable, Encode/Decode text (UTF-16, Latin-1, Windows-874 Thai, Shift_JIS, GBK…), To/From Hexdump, Swap endianness, JSON Beautify/Minify, JSON↔CSV, XML Beautify/Minify |
| **Encryption / Encoding** (15) | ROT13, ROT47, XOR, XOR Brute Force, Vigenère Encode/Decode, Atbash, To/From Morse Code, RC4, AES Encrypt/Decrypt (CBC/CTR/GCM via WebCrypto), JWT Decode/Sign/Verify |
| **Hashing** (24) | MD5 ⚡, MD4 ⚡, SHA1 ⚡, SHA2 ⚡, SHA3 ⚡, Keccak ⚡, RIPEMD-160 ⚡, Whirlpool ⚡, BLAKE2b ⚡, BLAKE2s ⚡, BLAKE3 ⚡, SM3 ⚡, CRC32/CRC32C ⚡, CRC64 ⚡, Adler-32 ⚡, xxHash/XXH3 ⚡, HMAC ⚡, Generate all hashes ⚡, Analyse hash, Bcrypt, Bcrypt compare, Argon2, PBKDF2, Scrypt |
| **Compression** (10) | Gzip, Gunzip, Zlib Deflate/Inflate, Raw Deflate/Inflate, Decompress (auto), Zip, List ZIP contents, Unzip file |
| **Text** (24) | Upper/Lower case, Change case style, Reverse, Sort (incl. natural & IP), Unique (with counts), Remove whitespace, Trim lines, Remove null bytes, Find / Replace, Regular expression, Filter, Head, Tail, Count occurrences, Split, Add/Remove line numbers, Pad lines, Take/Drop bytes, Escape/Unescape string, Text statistics |
| **Extractors** (9) | IP addresses (v4/v6, drop private), emails, URLs, domains, MAC addresses, file paths, hashes, CVE IDs, Bitcoin addresses |
| **Forensics** (4) | Strings (ASCII + UTF-16LE, offsets), Detect File Type (60 signatures, incl. PE, ELF, EVTX, LNK, registry hives, PCAP, SQLite), Entropy ⚡, Frequency distribution ⚡ |
| **Networking** (8) | Defang/Fang URL, Defang/Fang IP, Parse URI, Parse IP range (CIDR), Change IP format, Format MAC addresses |
| **Date / Time** (5) | From/To UNIX timestamp (s/ms/μs/ns, time zones incl. Asia/Vientiane), Windows FILETIME ↔ UNIX, Current time |
| **Arithmetic / Logic** (9) | NOT, AND, OR, ADD, SUB, Bit shift, Rotate bits, Number statistics, Convert base (arbitrary precision) |
| **Utils** (4) | Magic, Generate UUID, Random bytes (CSPRNG), Generate password |
| **Flow control** (3) | Fork, Merge, Comment |

## Getting started

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # 24 tests incl. NIST AES, HMAC, JWT and hash vectors
npm run build      # static site in dist/
npm run preview    # serve dist/
```

The build output is a **static site**: host it on Cloudflare Pages, GitHub Pages, S3 or any web server. It uses relative paths, so it also works from a sub-folder.

### GitHub (Actions + Pages)

The repo includes `.github/workflows/build-deploy.yml`. On every push and pull request it installs, type-checks, tests and builds, and attaches the built site to the run as **dcs-chef-dist**. Pushes to the default branch (`main` or `master`) are also deployed to **GitHub Pages**.

One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**. The site then appears at `https://<user>.github.io/<repo>/`. Asset paths are relative, so the sub-path works without any config change.

### Cloudflare (Pages or Workers)

**Pages** — Workers & Pages → Create → Pages → connect the GitHub repo, then:

| Setting | Value |
|---|---|
| Framework preset | None (or Vite) |
| Build command | `npm run build` |
| Build output directory | `dist` |

Node 24 is picked up from `.nvmrc`. `public/_headers` is copied into the build and applies the same strict CSP and security headers as `nginx.conf`. Add a custom domain under the project's **Custom domains** tab.

**Workers static assets** (Cloudflare's recommended route for new projects): `npm run build && npx wrangler deploy` uses `wrangler.jsonc`. In the dashboard, Workers & Pages → Create → Import a repository, with build command `npm run build` and deploy command `npx wrangler deploy`.

### Docker (hardened nginx, strict CSP)

```bash
docker build -t dcs-chef .
docker run -p 8080:8080 dcs-chef
```

`nginx.conf` ships a strict Content-Security-Policy that allows no third-party origins, plus `nosniff`, `no-referrer` and long-cache headers for hashed assets.

## Architecture

```
src/
├─ main.ts, App.svelte          layout, splitters, shortcuts, auto-bake
├─ app.css                      DCS design tokens (light/dark), primitives
├─ components/                  Header, OpsPanel, RecipePanel, ArgField,
│                               InputPanel, OutputPanel, VirtualList, Modals…
├─ lib/
│  ├─ state.svelte.ts           app state (Svelte runes) + bake/batch actions
│  ├─ chef.ts                   worker client: live worker + batch pool
│  ├─ recipeFormat.ts           JSON / CyberChef Chef-format / share links
│  ├─ engine/                   Dish, runner (Fork/Merge, breakpoints),
│  │                            magic, file-type signatures, utils
│  ├─ ops/                      operation library (one file per category)
│  └─ registry.ts               ops + Magic
└─ worker/chef.worker.ts        executes recipes, streaming, zip/unzip
```

**Data flow:** the UI posts `{recipe, input}` to a worker, where input is text or a `File` handle. The worker reads the file itself, takes the streaming fast-path when the first step supports it, runs the recipe on a lazy `Dish`, then transfers the output buffer back zero-copy, together with a capped preview, a detected file type and a Magic suggestion. The UI only renders the preview (1 M chars / 64 KB hexdump); downloads always contain the full output.

### Adding an operation

Add an object to the right file in `src/lib/ops/`:

```ts
{
  name: 'Reverse bytes', category: 'Arithmetic / Logic',
  description: 'Reverses the order of all bytes.',
  inputType: 'bytes', outputType: 'bytes',
  args: [],                                   // string | text | number | boolean | option | toggleString
  run: (b: Uint8Array) => b.slice().reverse(),
  // stream?: async (chunks, args, total) => …  // optional constant-memory path
}
```

It appears in the UI automatically, because the operation catalogue is generated inside the worker at startup. Add a test in `tests/ops.test.ts`.

## Branding

- DCS brand blue `#1367D2` and light `#F3F3F3` are the theme anchors. The dark theme uses deep navy surfaces with brand-blue accents, and the light theme uses `#F3F3F3` with white panels
- The header uses the official secondary (horizontal) logo, swapped by theme: blue + light text on dark, blue + black text on light. On narrow screens it shows the shield symbol only. The favicon is the unmodified shield symbol
- Panel markers (node + glow) echo the circuit-trace dots of the DCS symbol
- Fonts are self-hosted, so there are no external requests: Inter (UI) and JetBrains Mono (data) for Latin text, **Noto Sans Lao Looped** for Lao and **Chakra Petch** for Thai. The Lao and Thai faces are limited by `unicode-range` (see `src/fonts.css`), so they apply automatically wherever Lao or Thai text appears, including input and output, without changing Latin text
- Dropdowns use a custom themed component (`Select.svelte`) instead of the browser's native list. It supports full keyboard control (↑ ↓ Home End Enter Esc, type-to-jump) and flips upward near the bottom of the screen

## Credits & licence

Inspired by [CyberChef](https://github.com/gchq/CyberChef) by GCHQ (Apache-2.0). DCS Chef is an independent rewrite and contains no CyberChef source. Released under Apache-2.0.

© Data Cyber Shield Co., Ltd. · Vientiane Capital, Lao PDR · www.datacybershield.com
