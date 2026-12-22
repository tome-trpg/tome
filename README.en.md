# TOME

TOME (TRPG Omnilingual Markdown Engine) is a command-line tool that runs locally. It parses tabletop RPG books that the user owns and translates them into Traditional Chinese with the user's own LLM API key.

[繁體中文](README.md)

> [!IMPORTANT]
> **Status: for the maintainer's own use; no package is provided.** TOME is not published to npm and has no GitHub Releases. The code is public and can be installed from source as described in [Installation](#installation). TOME can parse a book, translate it, and write the result as an Obsidian vault you can read. See [Development status](#development-status) for the state of each feature.

## Overview

General-purpose PDF translators are not designed for tabletop RPG books. Common problems include:

* Two-column and sidebar layouts scramble the reading order.
* Dice notation such as `1D100` or numeric values change during translation, which breaks the rules.
* A single character or proper noun ends up with several translations across the book.

TOME is designed to solve these problems and to produce translations that can be used directly in play.

## Features

The following features are design goals. See [Development status](#development-status) for what is implemented.

| Feature | Description |
| :--- | :--- |
| Local parsing | PDFs and page images are processed locally and never leave the user's computer. See [Before you use TOME](#before-you-use-tome) for the text sent to the LLM API and how long it is kept. |
| Dice and number protection | Dice notation and formulas are masked before translation, and numbers are checked afterwards by a verification step that uses no tokens. |
| Consistent terminology | Proper nouns are extracted before translation, and the high-impact ones are reviewed by a person before translation starts. |
| Cost control | The cost is estimated locally before translation starts. A budget limit is required, and work stops when it is reached. |
| Resuming after interruption | The process can be interrupted at any time. Paragraphs that passed verification are not charged again. |
| Obsidian compatibility | The output is Obsidian-compatible Markdown, and edits made in Obsidian can be imported back into TOME. |
| No telemetry | TOME collects no usage statistics and does not check for updates automatically. It connects to the network in only two cases: calling the LLM APIs the user configures, and downloading files when a parsing engine is installed. |

## Development status

| Feature | Commands | Status |
| :--- | :--- | :--- |
| Workspace setup and environment checks | `tome init`, `tome doctor` | Implemented |
| API key setup | `tome provider auth set` | Implemented |
| Models and prices | `tome provider list` | Implemented: no network and no API key needed; the list is not a recommendation |
| Key and model data check | `tome provider test` | Implemented: queries model data only and spends no tokens |
| Book registration and PDF probing | `tome add`, `tome probe` | Implemented, and suggests a rule pack from the data that packs declare |
| Rule pack management | `tome system new`, `list`, `lint`, `test` | Implemented, with the built-in `generic` and `d100-orc` packs; `d100-orc` follows the ORC content of Basic Roleplaying and so far covers only the stat blocks and terms of its Creatures chapter |
| Parsing engine management | `tome engine add`, `list`, `remove` | Implemented |
| Page parsing | `tome extract` | Implemented: native text pages are handed to a parsing engine, assembled into a document, and checked for lost characters |
| Proper-noun extraction | `tome scan-terms` | Implemented: picks out proper nouns locally and asks a model to propose translations, with an estimate to confirm before anything is sent. The quality of the proposals is not verified yet |
| Term review | `tome glossary review`, `tome glossary import` | Implemented: lock or reject proposals on a web page that accepts local connections only (`--web`) or in a local review file, or import your own translations from CSV |
| Cost estimate | `tome estimate`, `tome translate --dry-run` | Implemented: runs locally with no network. The ratios come from the records of two books, and a trial run can calibrate them for each book |
| Trial run | `tome trial`, `tome run --trial` | Implemented: translates about a tenth of the requests first, calibrates the book's estimate from the actual usage, and measures the prompt cache hit rate. It shows an estimate to confirm before anything is sent, and the trial translations are kept. Not yet run against the real API |
| Translation | `tome translate`, `tome batch status`, `collect`, `cancel` | Implemented: sends in batches by default, or one request at a time with `--realtime`. Run against the real API on a public-domain short story and most of one rulebook, in both batch and real-time mode, with one model only |
| Translation re-verification | `tome verify` | Implemented; spends no tokens |
| Side-by-side review | `tome preview` | Implemented; stays on this machine |
| Output | `tome assemble` | Implemented: writes the translation and a delivery report as an Obsidian vault, with no network |
| Reading edits back | `tome sync` | Implemented: stores the passages edited in the vault as human translations |
| Delivery report numbers | `tome report` | Implemented: prints counts only, with no network |
| Progress and spending | `tome status` | Implemented: reads local data only, with no network, and names the next command to run |
| Run it through | `tome run` | Implemented: runs from parsing to output and stops where a cost or the terms need your confirmation |
| Delete and back up | `tome purge`, `tome backup` | Implemented: lists what it will delete and deletes only after you confirm |

## Out of scope

The following are outside the scope of TOME:

* Providing book content or distributing translations.
* Bypassing DRM. Every encrypted PDF is refused.
* Modifying source PDFs or producing PDFs.
* Operating as an online service.

TOME is intended only for books the user owns. Translations are for personal use and must not be distributed.

## Before you use TOME

Please read the following before using TOME. The provider retention periods follow Anthropic's official documentation as checked on 2026-12-22. The provider may change them, so its policy at the time applies.

* **Ownership and terms**: Make sure you lawfully own the books you process, and follow your local law, the terms of your purchase, and the LLM provider's terms of use.
* **Original text is sent**: When extracting proper nouns (Pass 0), TOME sends each candidate term with up to two sentences of the original text around it, and sends the table of contents and the opening text to produce the book summary. None of this text is masked. The main translation replaces only dice notation, page numbers, and terms kept in the original language with placeholders, and sends the rest of the text as it is.
* **Personal data check**: Before each request is sent, TOME compares it with the names, email addresses, order numbers, and other data the user lists under `pii` in `tome.yaml`, and does not send a request that matches. An empty list only produces a warning and blocks nothing. The check exists to keep personal data from leaking; it does not remove watermarks.
* **Offline setting of the parsing engine**: Docling is kept offline by environment variables. TOME has no network sandbox and cannot guarantee that the parsing engine never tries to connect.
* **Data retention at the provider**:
  * Batch mode: data is kept at the provider for up to 29 days. TOME calls the provider's delete function after collecting the results.
  * Real-time mode: data is kept at the provider for up to 30 days. TOME cannot delete data sent in real-time mode.
  * Fable models and Opus 5.6: the provider requires 30-day retention, in both batch and real-time mode.
  * Content flagged by the provider's safety systems is kept for up to 2 years.
  * When prompt caching is on, the provider holds cache data for the system prompt in memory while the cache is valid (5 minutes or 1 hour). The system prompt contains the book summary.
* **Spending limit and a dedicated key**: TOME stops when it reaches the budget limit. Also set a spending limit in the provider's console as a second safeguard, and create a dedicated API key for TOME.

## Requirements

* Node.js 24 or later. npm comes with Node.js.
* Git, to install from source.
* [uv](https://docs.astral.sh/uv/), only when installing a parsing engine.

## Installation

TOME provides no package. Install it from source. `tome-trpg@0.0.0` on npm is only a placeholder that reserves the name and contains no code.

Run the following commands in order:

```bash
git clone https://github.com/tome-trpg/tome.git
cd tome
npm ci --ignore-scripts
npm run build
npm link --ignore-scripts
```

After that, `tome` runs from any folder. Keep workspaces in a folder outside this repository.

To update, run `git pull` in the repository folder, then run `npm ci --ignore-scripts` and `npm run build` again.

TOME can also run without building; see the [contributing guide](CONTRIBUTING.md).

> [!WARNING]
> Do not run `npx tome`. The `tome` package on npm belongs to another author and is unrelated to this project.

## Documentation

All project documents other than this README are written in Traditional Chinese.

| Document | Contents |
| :--- | :--- |
| [Whitepaper](docs/WHITEPAPER.md) | System design and rationale |
| [Architecture decision records](docs/adr) | The background and outcome of each decision |
| [Changelog](CHANGELOG.md) | Changes, grouped by git tag |
| [Contributing guide](CONTRIBUTING.md) | Development environment and contribution rules |
| [Security policy](SECURITY.md) | How to report a security vulnerability |

## License

The code is licensed under [Apache-2.0](LICENSE). Built-in rule packs carry their own licenses, listed in [NOTICE](NOTICE).

TOME is an independent project. It is not affiliated with or endorsed by any tabletop RPG publisher. Trademarks mentioned in the documentation belong to their respective owners. Legal notes in this project's documentation are not legal advice.

## Contributing

Issues and pull requests are accepted, but this is the maintainer's own project and there is no promise of a reply or action. Please read the [contributing guide](CONTRIBUTING.md) before submitting one.

**Do not post text or translations from any commercial book.** Use a synthetic example when reporting a problem. Report security issues as described in the [security policy](SECURITY.md).
