---
status: archived
date: 2026-11-29
type: defect
wave: 58
affectedFiles:
  - briefs/**
  - CHANGELOG.md
  - docs/WHITEPAPER.md
  - docs/adr/**
  - src/core/verify.ts
  - tests/core/human.test.ts
  - tests/core/verify.test.ts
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
integrity: sha256-63c074d7a0359175d7c7cbddd35a4a8f6403393c31376cef76b5cc02fb28ed83
---

<!-- spec-brief:banner -->
> **Archived 2026-11-29.**
> Merged in pull request [#111](https://github.com/tome-trpg/tome/pull/111).
> Recorded at commit `57d46ef`: 8 files changed, +374 −12.
> The body below describes the tree before execution and is not maintained.
<!-- /spec-brief:banner -->

# 057 — 鎖定譯名與遮蔽重疊時的驗證

## Intent

這個回合結束時，零 token 驗證的鎖定譯名檢查比對的是**還原佔位符之後**的譯文，不再是拿掉佔位符的譯文：鎖定譯名含有 `keep_source` 被遮蔽的字（例如卡「Vigor (VIG」→「活力（VIG）」，`VIG` 被遮蔽）時，翻對的「活力（`<ph/>`）」不再被判 `term_missing` 而重送。模型在譯文看得到的文字裡多打了被遮蔽的字（緊貼佔位符的「活力（VIG`<ph/>`）」，或句子別處多打一次），記一筆 `placeholder_mismatch` 並重送。鎖定譯名跟遮蔽衝突的卡（卡的原文含被遮蔽的字，譯名卻不含）在那個單位不要求，只記一筆報告層級的 `term_missing`。人工譯文的檢查，鎖定譯名比對使用者寫的全文。這修掉 050 收尾時 Q-2 不達標的原因（ORC 9 個、book1 3 個錯誤譯文被放行），也順帶解掉 ADR-0133 Open Questions 第 2 項（骰子在鎖定譯名裡）。決定寫成 ADR-0148，修改 ADR-0133 與 ADR-0102。維護者 2026-11-29 對 057 的 11 題全部照建議回答：三件一起做、沿用 `placeholder_mismatch`、衝突的卡只報告、不改 `hitTerms`、Pass 0 的括號另開回合、重翻照 043 的前例先驗再重送、回合名稱 `masked-terms`。

## Negative Scope

* 不改 `hitTerms`、`visibleText`、遮蔽（`maskSources`）、翻譯記憶的鍵、提示的 `<glossary>`、交付報告與 S-16（`replaceTarget`）。
* 不修 Pass 0 `cleanCandidate` 去掉成對右括號的問題，不動已經鎖定的括號不成對的卡；記進 ADR-0148 的 Open Questions。
* 不新增問題代碼、訊息或報告分類：多打沿用 `placeholder_mismatch`，衝突沿用 `term_missing`（層級 `report`）。
* 不加鎖定時的衝突警告，不加只重送指定單位的 CLI 選項。
* 不碰 050 要改的地方：CHANGELOG 的 0.1.0 一節、`package.json` 的版本、白皮書的目前階段、050 收尾那份 ADR 的索引列。
* 測試不放任何書的原文或譯文，ORC 也不放；全部用合成文字。
* 不加相依。

## Not Empowered

* `src/core/verify.ts` 以外的程式（含 `units.ts`、`mask.ts`、`candidates.ts`、`glossary.ts`）。
* workflow、`package.json`、`package-lock.json`、規則包（`systems/**`）與 schema。
* 重翻兩本書：由維護者在合併後照步驟在 main 上跑。

## Invariants

- [x] `npm run spec`、`npm run typecheck`、`npm test`、`npm run licenses` 在本機都通過
- [x] 鎖定譯名含 `keep_source` 被遮蔽的字，譯文寫佔位符就通過；緊貼佔位符多打一份被遮蔽的字，記 `placeholder_mismatch` 並重送
- [x] 譯文別處多打一次被遮蔽的字（不相鄰），記 `placeholder_mismatch` 並重送；原文本來就看得到的同一個字不算多打
- [x] 骰子在鎖定譯名裡、譯文寫佔位符就通過（ADR-0133 Open Questions 第 2 項）
- [x] 跟遮蔽衝突的卡不重送，譯名不在時只記一筆 `term_missing`（`report`）
- [x] 人工譯文寫出完整的鎖定譯名時不報 `term_missing`
- [x] 既有的 `hitTerms` 與翻譯記憶的鍵的測試不改就通過
- [x] 用重播原型在兩本書的複本上重驗，結果跟問題檔一樣：ORC 9 個 `DONE` 轉不通過、18 個 `FAILED_QA` 轉通過；book1 3 個、5 個
- [x] ADR-0148 寫好，白皮書 §9.1 有索引列，ADR-0133 Open Questions 第 2 項打勾，CHANGELOG `## 尚未標記` 有一條
- [x] `specs`、`test` 在 CI 第一次跑就通過，Windows 與 Ubuntu 都過，沒有靠重跑
- [x] `mutation-lines` 跑過改到的 `src/core/verify.ts` 行，存活的變異補上測試或說明
- [x] `npx --no-install @spec-family/spec-harness audit` 沒有錯誤

## The Defect, Measured

050 收尾量 Q-2（錯誤譯文被放行）時不是 0。讀程式確認的原因（`src/core/verify.ts`，`f8a5383`）：

* `textProblems` 用 `hitTerms` 決定要哪些鎖定譯名，`hitTerms` 比的是沒遮蔽的原文；
* `checkSegments` 傳進去的譯文是 `visible(segments)`：佔位符直接拿掉，不還原；
* 所以鎖定譯名含被遮蔽的字時（「力量（STR）」裡的 `STR`），翻對的「力量（`<ph/>`）」被判 `term_missing` 重送；模型自己多打一份 `STR` 反而通過，還原後變成 `STRSTR`。

根源是遮蔽與命中各自用 `chooseRanges`，候選的範圍不同：遮蔽只拿 `keep_source` 詞條與規則包的模式，`hitTerms` 拿全部詞條、沒有模式。ADR-0133 Open Questions 第 2 項（骰子）是同一個原因。

重播量測（**已量測**，2026-11-29）：複製兩本書的 `book.db`，用 TOME 自己的 `verifyFragment` 與 `hitTerms`，加上原型規則（就是本回合的修法），把存下的每一次回應重驗一次。原型不進 repo，book1 只看數字與單位 ID。

| | ORC | book1 |
| :--- | ---: | ---: |
| 重驗的回應（含前幾次） | 1,227 | 2,374 |
| 舊規則通過、新規則不通過 | 9 | 3 |
| 舊規則不通過、新規則通過 | 72 | 16 |
| 最後一次回應：`DONE` 轉成不通過 | 9 | 3 |
| 最後一次回應：`FAILED_QA` 轉成通過（不花錢） | 18 | 5 |
| 重驗後還是 `FAILED_QA` | 14 | 14 |

* ORC 的 9 個是「`STR<ph/>`」緊貼著重複；book1 的 3 個是模型在譯文別處多打了一次被遮蔽的字，不相鄰。只抓緊貼的重複會漏掉 book1 的 3 個。
* ORC 32 個未通過裡有 18 個是鎖定譯名含骰子，模型翻對了卻因為骰子被遮蔽而判 `term_missing`；book1 19 個裡有 5 個同類。
* 新規則轉成不通過的剛好是 050 說的 12 個，其餘約 3,600 個回應沒有一個因為新規則變成不通過。
