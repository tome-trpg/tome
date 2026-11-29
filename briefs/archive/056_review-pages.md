---
status: archived
date: 2026-11-29
type: defect
wave: 57
affectedFiles:
  - briefs/**
  - docs/WHITEPAPER.md
  - docs/adr/**
  - src/cli/messages/zh-TW.json
  - src/cli/review/assets.ts
  - src/cli/review/page.ts
  - src/cli/review/server.ts
  - tests/cli/review-page.test.ts
  - tests/cli/review-web.test.ts
protectedFiles:
  - .claude/**
  - .github/**
  - .mcp.json
  - .spec-brief.json
  - .spec-graph.json
  - .spec-guard.json
  - .spec-harness.json
  - CLAUDE.md
  - engines/**
  - package-lock.json
  - package.json
  - providers/**
  - schemas/**
  - src/core/**
  - systems/**
  - tools/**
integrity: sha256-27feae194eae5ed72f5b30e57c288954c3ae896998596ab33f71baca0e691979
---

<!-- spec-brief:banner -->
> **Archived 2026-11-29.**
> Merged in pull request [#110](https://github.com/tome-trpg/tome/pull/110).
> Recorded at commit `7fba985`: 10 files changed, +445 −10.
> The body below describes the tree before execution and is not maintained.
<!-- /spec-brief:banner -->

# 056 — 審定網頁分頁

## Intent

這個回合結束時，`tome glossary review --web` 的每個分頁一頁最多 50 張卡，上下有換頁的連結；待人審的分頁另有「這一頁全部鎖定」，照每張存著的提議一次鎖定這一頁，沒有譯名的跳過（修改 ADR-0138 第 8 項，維護者 2026-11-29 要求：審定沒清完就不能翻譯，要能快速處理）。鎖定或拒絕之後，會轉到下一張卡所在的那一頁，審的順序不變。篩選照舊作用在全部的卡上。每次決定之後瀏覽器仍然整頁重新載入，但頁面只剩原本的一小部分。決定寫成 ADR-0147，修改 ADR-0138，回答它「要不要分頁」的 Open Question。維護者在 050 收尾審 ORC 時遇到每按一次鎖定要等好幾秒，2026-11-29 選了分頁，不改用 `fetch`。名稱（`056_review-pages`、「審定網頁分頁」）是提案，等維護者確認。

## Negative Scope

* 不用 `fetch` 或其他連網的 API：ADR-0039 的斷言與 `tests/cli/review-web.test.ts` 的檢查照舊。
* 不改核心的 `ReviewSession`、S-16 與審定檔的寫法，也不改伺服器的安全檢查（Host、權杖、Origin、CSP）。
* 篩選條件照舊存在伺服器的記憶體，不放進網址。換頁的網址只帶分頁與頁數。
* 不加相依。

## Not Empowered

* `src/core/**`、`package.json`、`package-lock.json`、workflow。
* 頁面上新增的中文（換頁的三個字串、整頁鎖定的三個字串），commit 前先給維護者逐字看過。

## Invariants

- [x] `npm run spec`、`npm run typecheck`、`npm test`、`npm run licenses` 在本機都通過
- [x] 50 張以內不顯示換頁；超過時第一頁 50 張、最後一頁是剩下的
- [x] 聚焦的卡在清單裡時看它那一頁；看不懂或超出範圍的頁數拉回第 1 頁或最後一頁
- [x] ADR-0147 記下修改前後在 ORC 複本上量的頁面大小
- [x] `specs`、`test` 在 CI 第一次跑就通過，Windows 與 Ubuntu 都過，沒有靠重跑
- [x] `mutation-lines` 跑過改到的 `src/` 行，存活的變異補上測試或說明
- [x] `npx --no-install @spec-family/spec-harness audit` 沒有錯誤

## The Defect, Measured

2026-11-29 維護者照 050 的步驟審 ORC 的 399 張待人審卡。每按一次鎖定，頁面要等好幾秒才能按下一張。

Manager 在 ORC 公開文件的工作區複本上，起了真的審定伺服器量（`2be5eb5`）：

* 伺服器很快：鎖定的 POST 83 ms，重新組頁 69 到 132 ms。
* 頁面很大：一次組好 393 張，1,638,719 位元組，388 個表單、7,366 個下拉選項、9,290 個輸入欄位。
* 每次決定之後是 303 轉址，瀏覽器整頁重新載入。慢在瀏覽器要重新解析、排版這一整頁，再捲到下一張。

ADR-0138 的 Open Questions 正好留了這一項：「三百多張卡一次組好的頁面在瀏覽器裡夠不夠快，要不要分頁；等 book1 這類的書實際用過再定。」
