---
status: archived
date: 2026-11-29
type: feature
wave: 57
affectedFiles:
  - CHANGELOG.md
  - briefs/**
  - docs/WHITEPAPER.md
  - docs/adr/**
  - package-lock.json
  - package.json
protectedFiles:
  - .github/**
  - .mcp.json
  - .spec-brief.json
  - .spec-graph.json
  - .spec-guard.json
  - .spec-harness.json
  - CLAUDE.md
  - CONTRIBUTING.md
  - NOTICE
  - README.en.md
  - README.md
  - SECURITY.md
  - docs/evals/**
  - docs/research/**
  - engines/**
  - evals/**
  - languages/**
  - prompts/**
  - providers/**
  - schemas/**
  - src/**
  - stryker.config.mjs
  - systems/**
  - tests/**
  - tools/**
  - tsconfig.json
  - vitest.config.ts
integrity: sha256-7fc41073d6450d2466cc1fe3203b9388d875413de742035d5ad709850eefc6be
---

<!-- spec-brief:banner -->
> **Archived 2026-11-29.**
> Merged in pull request [#112](https://github.com/tome-trpg/tome/pull/112).
> Recorded at commit `2436b76`: 12 files changed, +309 −24.
> The body below describes the tree before execution and is not maintained.
<!-- /spec-brief:banner -->

# 050 — M4 收尾

## Intent

這個回合結束時，M4 照 ADR-0130 第 20 項與 ADR-0066 第 3 項收尾。維護者用自己的金鑰，在自己的電腦上用 `tome run --trial` 把公開的 Basic Roleplaying ORC 內容文件第 11 章 Creatures 與規則書 `book1` 的 PDF 第 3 到 108 頁（`--chapters 1-172`）跑到 vault，兩本都是 Sonnet 5.5、批次。執行 session 從唯讀的複本量出數字，照 ADR-0130 第 15 項判定 Q-1 到 Q-8，寫成 ADR-0146「M4 收尾與 Q-1 到 Q-8 的判定」，只寫數字與代號，不寫書名與內文。同一個 commit 把 CHANGELOG 的 `## 尚未標記` 改成 `## 0.1.0 - YYYY-MM-DD`、加摘要，並把 `package.json` 的版本改成 0.1.0（ADR-0145 第 6 項）；白皮書的目前階段、附錄 B 與 §10 跟著更新。合併後由維護者推 `v0.1.0` 標籤（ADR-0143 第 4 項）。

細節由維護者在 2026-11-29 選定，17 題全部照建議（共用筆記 `brief-050-questions.md`）：ORC 用第 11 章；book1 先備份、刪掉再重新加入並重新解析，記下解析時間；預算 ORC $3、book1 $4；用 047 的網頁審定並記時間，ORC 待人審超過 400 張先停下來問；Q-1 每本人工抽查 20 個單位，沒過驗證的單位比照 Q-2、Q-3 不算違規、列覆蓋率；Q-1 到 Q-3 不達標時另開修正回合，Q-6 不達標時帶數字回來問。

## Negative Scope

- 執行 session 不呼叫 API、拿不到金鑰；不在維護者的電腦上解析或翻譯，也不跑長時間的工作。真實的翻譯由維護者照共用筆記 `m4-closeout-steps.md` 自己跑。
- 不讀商業書的文字：只讀維護者工作區資料庫與 document 層的唯讀複本，只印數字，量完刪掉；不開 PDF、`ir/source/` 與 book1 的 vault。ORC 是公開素材，可以讀它的譯文與重送原因，但原文與譯文都不寫進 repo。
- 跑的時候發現的程式問題不在這個回合修，列進 ADR-0146 的 Open Questions。Q-1 到 Q-3 不達標時另開修正回合。
- 不改程式、測試、規則包、提示、供應商檔與 schema，不加相依。
- 不動 Dependabot 的 PR 89、101、102、104（ADR-0143 第 8 項，標籤之後再處理），也不動 `cthulhu`。

## Not Empowered

- ADR 沒寫到的選型、命名、範圍、政策不能自己定，要先問 Manager。
- 寫給維護者的理由要先對照程式與 ADR 原文。
- 公開文件寫「維護者」，不寫人名；ADR、白皮書、CHANGELOG 與 PR 只寫數字與代號 `book1`。
- 檔案用 Write 與 Edit 改，不用 Bash 或腳本繞過寫入掛勾。
- 不推 `v*` 標籤。不合併，也不自己封存：CI 第一次跑完全綠就回報 Manager，等審查說可以封存才在回合分支上封存。

## Invariants

- [x] `npm run spec`、`npm run typecheck`、`npm test`、`npm run licenses` 在本機都通過
- [x] `npx --no-install @spec-family/spec-harness audit` 沒有超出範圍的檔案
- [x] `specs`、`test` 在 CI 第一次跑就通過，沒有靠重跑（`0dbffc3`：specs run 46266106226、test run 46266106221，attempt 1，兩個平台都成功；CodeQL 也成功）
- [x] ADR、白皮書、CHANGELOG 與 PR 都不含書本文字與商業書的書名
- [x] `package.json` 仍是 `"private": true`

## Acceptance Criteria

- [x] 維護者照步驟跑完兩本書，數字寫進共用筆記 `m4-closeout-facts.md`
- [x] Q-1 的人工抽查做完，兩本各 20 個單位（維護者目視，沒有逐項記錄，ADR-0146 第 6 項照實寫）
- [x] ADR-0146 記下兩本書的數字、Q-1 到 Q-8 的判定與 M4 結束，以及 ADR-0129 到 ADR-0148 留下的 Open Questions 的分類；已經定案的在原 ADR 打勾
- [x] CHANGELOG 有 `## 0.1.0 - YYYY-MM-DD` 與摘要、上面一個空的 `## 尚未標記`；`package.json` 與 `package-lock.json` 的版本是 0.1.0，在同一個 commit
- [x] 白皮書的目前階段、附錄 B、§10 的量測紀錄與 ADR 索引更新

## Measured

2026-11-29（UTC+8），維護者的 Windows 筆電。

**收尾的真實翻譯**：維護者照共用筆記 `m4-closeout-steps.md`，用自己的金鑰跑完兩本書：ORC 在 `2be5eb5`，book1 在 `f8a5383`（056 合併後）；057（ADR-0148）合併成 `2aa7cb5` 之後重驗、重送。執行 session 沒有呼叫 API。數字由執行 session 從唯讀複本算出，只印數字，量完刪掉複本，寫在共用筆記 `m4-closeout-facts.md` 與 ADR-0146。

| | ORC 第 11 章 | book1 第 1–172 章 |
| :--- | ---: | ---: |
| 範圍內的單位 | 2,776 | 2,550 |
| `FAILED_QA`（057 前 → 後） | 32 → 9 | 19 → 11 |
| Q-6（一般流程） | −12.4% | −16.4% |
| 校準倍數（輸入／輸出） | 1.142／1.109 | 1.050／0.994 |
| 合計花費 | $0.9859 | $1.0938 |
| 待人審／審定 | 399／網頁 42 張，其餘照提議一次鎖定 | 201／約 3 分鐘（分頁後） |
| 解析 | 沿用（048 解析過） | 110 頁 8 分 33 秒 |

**量測時找到的問題**：鎖定譯名跟 `keep_source` 的遮蔽重疊時，驗證器放行縮寫重複的譯文（ORC 9、book1 3 個單位）。照問題第 10 題停下，另開 057 修好（ADR-0148），重驗、重送後兩本都是 0。

本機結果（`8978d38` 之上、這個回合的改動）：`npm run spec` 通過；`npm run typecheck` 通過；`npm test` 98 個測試檔通過、2 個跳過，2,541 個測試通過、7 個跳過；`npm run licenses` 305 個套件沒有違規。
