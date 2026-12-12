---
status: archived
date: 2026-12-13
type: defect
wave: 60
affectedFiles:
  - AGENTS.md
  - briefs/**
  - CHANGELOG.md
  - CLAUDE.md
  - docs/WHITEPAPER.md
  - docs/adr/**
  - package-lock.json
  - package.json
protectedFiles:
  - .claude/**
  - .github/**
  - .mcp.json
  - .spec-brief.json
  - .spec-graph.json
  - .spec-guard.json
  - .spec-harness.json
  - engines/**
  - providers/**
  - schemas/**
  - src/**
  - systems/**
  - tests/**
  - tools/**
integrity: sha256-077c62e47b73470eabbccd3e326246d66b321508e8906d8a997cd8e54e751fc2
---

<!-- spec-brief:banner -->
> **Archived 2026-12-12.**
> Merged in pull request [#122](https://github.com/tome-trpg/tome/pull/122).
> Recorded at commit `a924ea1`: 8 files changed, +207 −66.
> The body below describes the tree before execution and is not maintained.
<!-- /spec-brief:banner -->

# 059 — 開發相依的弱點修正

## Intent

這個回合結束時，`npm audit --audit-level=moderate` 在 `main` 上重新通過，Dependabot 的 PR 不再全部卡在 `test`。

* **`minimatch`**：`@stryker-mutator/core` 底下的覆寫從 11.0.1 換成 11.0.10。
* **`@isaacs/nonrecursive-glob-match`**：同時換成 11.0.10 要求的 1.1.0。
* **`cross-spawn`**：鎖定檔升到 7.1.2，也就是 Dependabot PR 120 的內容。

決定寫成 ADR-0150，修改 ADR-0110 第 2 項。

另外，照維護者 2026-12-12 的決定（「分批改」），把 `CLAUDE.md` 的內容搬到 `AGENTS.md`，用獨立的 commit 做。`CLAUDE.md` 只剩一行 `@AGENTS.md`，讓 Claude 以外的代理人也讀得到同一套規矩。

維護者 2026-12-13 選了由 Manager 在這裡做這個回合。

## Negative Scope

* **不碰另外四個大 PR**：Anthropic SDK 1.x（PR 118）、unpdf 2.x（PR 117）、docling（PR 89）與 docling-core（PR 116）各自是以後的回合。
* **不升 Stryker**：只動覆寫與鎖定檔。
* **不改主程式的相依、程式與測試。**
* **`AGENTS.md` 只搬家**：`CLAUDE.md` 的規矩一字不改地搬過去，不順手改寫。

## Not Empowered

* `src/**`、`tests/**`、`tools/**`、workflow。
* ADR-0077 的冷卻期規則本身。

## Invariants

- [x] `npm audit --audit-level=moderate` 在本機通過，0 個弱點
- [x] `npm run spec`、`npm run typecheck`、`npm test`、`npm run licenses` 在本機都通過
- [x] `npm ls minimatch` 顯示 11.0.10，`npm ls cross-spawn` 顯示 7.1.2，鎖定檔裡其他套件的版本沒有變
- [x] ADR-0110 第 2 項的斷言改指新版本，並註明由 ADR-0150 修改
- [x] `AGENTS.md` 的內容和原本的 `CLAUDE.md` 逐字相同，`CLAUDE.md` 只有 `@AGENTS.md` 一行
- [x] `specs`、`test` 在 CI 第一次跑就通過，Windows 與 Ubuntu 都過，沒有靠重跑
- [x] `npx --no-install @spec-family/spec-harness audit` 沒有錯誤

## The Defect, Measured

2026-12-13 開著的 Dependabot PR 有 9 個（89、114 到 121），`test` 在兩個平台都失敗，連只改 `engines/docling/uv.lock` 的 PR 119 也一樣。

失敗的都是 `npm audit --audit-level=moderate` 這一步。以 PR 119 的 job 146219993397 為例，2026-12-06 報了 4 個弱點（3 high、1 critical），都在開發相依：

* **`cross-spawn` 7.0.0 到 7.1.0**（critical）：GHSA-ghv9-86vm-4v8m、GHSA-m6qr-m48x-3xhh、GHSA-w3gc-668g-rf8f，都是 Windows 上的命令或參數注入。來源是 `@stryker-mutator/core` → `execa` → `cross-spawn` 7.0.6。7.1.2 修好了。
* **`minimatch` 7.4.0 到 11.0.7**（high）：GHSA-cf2h-pxjq-68xw、GHSA-c859-jr93-m5j4。TOME 自己用 ADR-0110 的覆寫把它釘在 11.0.1，所以 `npm audit fix` 動不了它。另外兩個 high 是依賴它的 `@stryker-mutator/core` 與 `@stryker-mutator/vitest-runner`。

版本的事實（npm registry，2026-12-13 查）：

* `minimatch` 10.x 最新的是 10.2.6，在弱點範圍內，沒有修補版，所以 ADR-0110 拿掉覆寫的條件沒有成立。
* 11.0.8 起修好了，11.0.10 在 2026-11-30 上架，已滿 patch 一週的冷卻期。11.0.8 到 11.0.10 都要求 `@isaacs/nonrecursive-glob-match` `^1.1.0`，1.1.0 在 2026-11-05 上架。兩者授權都是 BlueOak-1.0.0，ADR-0110 第 3 項已放行。
* `cross-spawn` 7.1.2 在 2026-11-29 上架，授權 MIT。照 ADR-0077「安全更新不等」，它跨了 minor 也不受兩週的限制。
