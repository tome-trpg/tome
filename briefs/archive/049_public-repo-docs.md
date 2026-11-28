---
status: archived
date: 2026-11-29
type: feature
wave: 56
affectedFiles:
  - CHANGELOG.md
  - CONTRIBUTING.md
  - NOTICE
  - README.en.md
  - README.md
  - SECURITY.md
  - briefs/**
  - docs/WHITEPAPER.md
  - docs/adr/**
  - docs/research/2026-11-28-unsigned-legal-analysis.md
  - providers/anthropic.yaml
  - schemas/tome-provider-1.schema.json
  - src/cli/messages/zh-TW.json
  - src/core/findings.ts
  - src/core/pack-lint.ts
  - src/core/pack-notices.json
  - src/core/provider.ts
  - src/core/request.ts
  - src/core/scan.ts
  - src/core/trial.ts
  - systems/d100-orc/NOTICE
  - tests/**
protectedFiles:
  - .github/**
  - .mcp.json
  - .spec-brief.json
  - .spec-graph.json
  - .spec-guard.json
  - .spec-harness.json
  - CLAUDE.md
  - engines/**
  - languages/**
  - package-lock.json
  - package.json
  - prompts/**
  - src/core/egress/**
  - src/core/process.ts
  - src/core/store.ts
  - stryker.config.mjs
  - tools/**
  - vitest.config.ts
integrity: sha256-e9c545e6950bc637daeafcf32bdc8a071fcf8a6486d773c4fc2173ef31c7ab04
---

<!-- spec-brief:banner -->
> **Archived 2026-11-29.**
> Merged in pull request [#109](https://github.com/tome-trpg/tome/pull/109).
> Recorded at commit `a801024`: 32 files changed, +899 −105.
> The body below describes the tree before execution and is not maintained.
<!-- /spec-brief:banner -->

# 049 — 公開 repo 的文件與聲明

## Intent

這個回合結束時，公開的 repo 講的都是現在的事實：TOME 是維護者自用的專案，不發佈到 npm、不建立 GitHub Release（ADR-0143），README 寫明從原始碼安裝的步驟與一節「使用須知」（合法持有與條款、送出的是原文、個資檢查的用途、Docling 的離線只是環境變數、供應商端的保留期、花費上限與專用金鑰）。白皮書、CONTRIBUTING、`SECURITY.md` 與 CHANGELOG 不再說「發佈後可以 npm 安裝」，0.1.0 改成 M4 結束時由維護者推 git 標籤標記的里程碑。價目表對官方頁面重新查證；估價與 `tome provider list` 依模式與模型顯示保留天數（批次 29 天、即時 30 天、Fable 系列 30 天），並說明被標記的內容可能保留更久，`tome-provider/1` 因此加兩個選填欄位，這是 `v0.1.0` 標籤之前最後一次原地改 schema。`d100-orc` 的 `NOTICE` 照 ORC 授權第 III 節 a 項的範本逐字寫，明確指定的授權素材獨立成一段，`tome system lint --public` 逐字檢查那一句。2026-11-28 收到的未署名法律分析記成查證紀錄，註明不是法律意見。決定寫成 ADR-0145（維護者 2026-11-29 對 `brief-049-questions-2.md` 14 題全部照建議、逐字稿照寫）。

## Negative Scope

* 不做發佈的工作流程、演練、打包與套件大小；不改 `package.json` 的 `private` 與版本；不碰 `tools/npm-placeholder/`；不開改版本的 PR（ADR-0143 第 6 項）。
* `vault` 的聲明不加 ORC 的提醒，`src/cli/messages/zh-TW.json` 的 `vault.notice` 不變。
* 不碰 `engines/docling/**` 與 Dependabot 的 PR（ADR-0143 第 8 項）；不碰回合 055 評估 Xberg 的檔案。
* 不放商業書的任何內容；查證紀錄只放那份回覆與公開來源。
* 不呼叫 LLM、不花 API 的錢；不在維護者的筆電上跑變異測試。
* 不改其他 7 個 schema；不改 `CLAUDE.md`。

## Not Empowered

* `package.json`、`package-lock.json`、`.github/**`、`CLAUDE.md`、`engines/**`、`prompts/**`、`languages/**`、`src/core/egress/**`、`src/core/process.ts`、`src/core/store.ts`。
* README、`NOTICE`、CHANGELOG、`SECURITY.md`、CONTRIBUTING 與 CLI 訊息的字句，以維護者 2026-11-29 確認的逐字稿為準；要改先問。
* 新相依。

## Invariants

- [x] `npm run spec`、`npm run typecheck`、`npm test`、`npm run licenses` 在本機都通過
- [x] 新的測試先在舊程式上失敗過
- [x] 使用者會讀的文字與維護者確認的逐字稿一致
- [x] 沒有簡體字、沒有「你」（ADR-0086）；查證紀錄的原文若過不了，照 ADR-0105 第 3 項列例外並寫理由
- [x] 改過的 `src/` 行跑 `mutation-lines`，存活的變異補上測試，或說明為什麼等價（run 46180804385：93.10%，8 個存活；`68c0b84` 補測試後 run 46181701089：100%，116 個全部殺掉）
- [x] `specs`、`test` 在 CI 第一次跑就通過，沒有靠重跑
- [x] `npx --no-install @spec-family/spec-harness audit` 通過

## Acceptance Criteria

- [x] ADR-0145 寫下 14 題的回答、價目表每個價格的來源與查證日、保留期的來源（兩個說法不一致的地方照實寫）、ORC 聲明的逐項對照，成熟度照 ADR-0068 標
- [x] ADR-0130 第 18 項、ADR-0132 的 Open Question、ADR-0136 第 9 項各加一段註明日期的修改說明；ADR-0136 的 `held in` 斷言移到 ADR-0145
- [x] `providers/anthropic.yaml` 的 `verified` 是查證日，即時 30 天、Fable 5.1 與 5.2 各 30 天
- [x] 估價與 `tome provider list` 依模式與模型顯示保留天數；`--json` 的 `retention_days` 是同一個天數，沒有登記時是 `null`
- [x] `tome system lint --public` 逐字比對 a 項的整句，空白與換行不計，並要求 d 段；`d100-orc` 通過、缺字的合成包失敗
- [x] README 兩份、CONTRIBUTING、`SECURITY.md`、CHANGELOG、根目錄 `NOTICE` 照逐字稿改
- [x] 白皮書照第 11 題改：§7 寫現在的設計、0.1.0 是里程碑、律師審查已取消、介面表的 LLM API 那一格改正；8 個 schema 的凍結狀態寫進 ADR-0145
- [x] `docs/research/2026-11-28-unsigned-legal-analysis.md` 寫好，開頭註明不是法律意見、也不是律師審查
