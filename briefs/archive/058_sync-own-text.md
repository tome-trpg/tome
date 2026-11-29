---
status: archived
date: 2026-11-29
type: defect
wave: 59
affectedFiles:
  - briefs/**
  - CHANGELOG.md
  - docs/WHITEPAPER.md
  - docs/adr/**
  - src/core/sync.ts
  - tests/core/sync.test.ts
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
  - systems/**
  - tools/**
integrity: sha256-001afa8404b061e68676b985a3eaeda243a0447940450dc3d4c9e535128e046b
---

<!-- spec-brief:banner -->
> **Archived 2026-11-29.**
> Merged in pull request [#113](https://github.com/tome-trpg/tome/pull/113).
> Recorded at commit `bcbf791`: 7 files changed, +200 −1.
> The body below describes the tree before execution and is not maintained.
<!-- /spec-brief:banner -->

# 058 — sync 不拿別的區塊的文字

## Intent

這個回合結束時，`tome sync` 不再把別的區塊拆出來的片段當成某個區塊的人工譯文：要回收的新文字有任何一段整段原封不動出現在別的區塊的舊段裡，而那一段舊段沒有原封不動對上（被刪、被拆或被改），就記成回收不了（`ambiguous`），不設長度下限。這修掉 050 收尾的封存 commit 在 Windows CI 上被 H-12 性質測試（ADR-0125）抽中的漏洞，PR 112 才能更新分支、合併，維護者再推 `v0.1.0`。決定寫成 ADR-0149，修改 ADR-0125 第 4 項。維護者 2026-11-29 對 058 的 7 題全部照建議回答：加這道防護、不遷移不重查、兩個反例加一個反向測試、PR 上暫時加大性質測試的次數、`mutation-lines` 跑改到的行、ADR-0149、回合名稱 `sync-own-text`。

## Negative Scope

* 不改 ADR-0125 第 4 項原本的規則與門檻（Dice 比像不像、75%、八成、4 個雙字組、8 個字），只加一道防護。
* 不改 `render`、`render_file`、`human`、`sync_change`、`sync_file` 的格式，不加遷移，不重查已經存下的人工譯文。
* 不改用每個區塊前的看不見標記（ADR-0125 的替代方案）。
* 不把 `sync.ts` 加進 `mutation.yml` 的模組，不改 workflow。
* 不碰 050 要改的地方：CHANGELOG 的 0.1.0 一節、`package.json` 的版本、白皮書的目前階段、050 收尾那份 ADR 的索引列。
* 測試只用合成文字。
* 不加相依。

## Not Empowered

* `src/core/sync.ts` 以外的程式。
* workflow、`package.json`、`package-lock.json`、規則包（`systems/**`）與 schema。
* 筆電上跑加大次數的性質測試或變異測試：都在 GitHub runner 上跑。

## Invariants

- [x] `npm run spec`、`npm run typecheck`、`npm test`、`npm run licenses` 在本機都通過
- [x] seed 193537232 的 counterexample 固定在 `SEVERAL`，「拆兩半、前半搬到被刪掉的區塊的位置」固定在 `FOUND`，兩個都記成回收不了
- [x] 反向的測試：別的區塊沒動時，把一個區塊刪到只剩一段那個區塊裡也有的字，照樣回收成它的修改
- [x] 既有的 H-12 性質測試不改條件就通過
- [x] PR 上暫時把 H-12 的次數加到 2 萬（300 次的加到 6,000），`test` 在 Ubuntu 與 Windows 的 runner 上通過，下一個 commit 改回原本的次數
- [x] ADR-0149 寫好，記下 057 合併後 `mutation.yml` 的數字（用 API 對過），白皮書 §9.1 有索引列，CHANGELOG `## 尚未標記` 的修正有一條
- [x] `specs`、`test` 在最後一個程式 commit 的 CI 第一次跑就通過，Windows 與 Ubuntu 都過，沒有靠重跑
- [x] `mutation-lines` 跑過改到的 `src/core/sync.ts` 行，存活的變異補上測試或說明
- [x] `npx --no-install @spec-family/spec-harness audit` 沒有錯誤

## The Defect, Measured

PR 112（brief 050）的封存 commit `d34ad6a` 只改了文件，`test (windows-2025)` 第一次執行時 `tests/core/sync.test.ts` 的「H-12 … when blocks hold several paragraphs」失敗：`b0 got text that is not its own`，fast-check `{ seed: 193537232, path: "969:2:1:1:2:2:4:2:4:3:3:2:2:3:2:3:3:3:3:3:3:3:7:6:10:9:9:9:14:15:16:17" }`，970 次後失敗。前一個 commit `0dbffc3` 是同樣的程式，兩個平台都通過。

`alignFile` 沒有亂數，counterexample 原樣套上就在本機重現（**已量測**）：

* 舊的四個區塊 `salt salt bridge salt 0`、`bridge bridge salt salt 1`、`salt salt lantern salt 2`、`warden salt salt warden 3`；刪掉 b0，b2 拆成兩段、前半再拆成兩個 `salt`，其中一個搬到檔案最前面。
* b0 收到 `salt`（b2 拆出來的），b2 那邊記成 `split`。

原因（讀 `src/core/sync.ts`，`2aa7cb5`）：b0 的位置是刪一段、加一段，照位置配給 b0，三道防護都放過它。

* `rivalled` 用 Dice 比像不像，Dice 偏向比較短的區塊，b0 以 0.240 對 0.231 勝過 b2；
* `split` 的沒對上的段要至少 4 個字元雙字組，另一個 `salt` 只有 3 個；
* `borrowed` 要至少 8 個字，而且自己的舊文字裡也有這串字時不算。

現在的 `main` 上還有更簡單的一種（**已量測**）：b2 拆兩半、前半 `salt salt` 搬到被刪掉的 b0 的位置，b0 收到 `salt salt`，b2 剩下的半段被當成 b2 的修改。字都不同的區塊照樣擋得下，問題只出在片段同時也是自己舊文字的一部分。

scratchpad 的原型（**原型**）：加上這道防護後兩種都變成 `ambiguous`；別的區塊沒動時，刪到只剩一段字的區塊照樣回收；`tests/core/sync.test.ts` 用預設次數連跑 15 輪都通過。另外試過改用不受長度影響的雙字組比例比像不像，15 輪裡有 8 輪讓「彼此不相鄰的改字全部回收」失敗，不採用。

維護者這次的翻譯沒有跑 `tome sync`，`book.db` 與 `series.db` 裡沒有被這個漏洞存錯的人工譯文。
