---
status: archived
date: 2026-12-22
type: feature
wave: 61
affectedFiles:
  - briefs/**
  - CHANGELOG.md
  - docs/WHITEPAPER.md
  - docs/adr/**
  - providers/anthropic.yaml
  - README.en.md
  - README.md
  - tests/cli/estimate.test.ts
  - tests/cli/provider.test.ts
  - tests/core/provider.test.ts
  - tests/core/request.test.ts
protectedFiles:
  - .claude/**
  - .github/**
  - .mcp.json
  - .spec-brief.json
  - .spec-graph.json
  - .spec-guard.json
  - .spec-harness.json
  - engines/**
  - package-lock.json
  - package.json
  - schemas/**
  - src/**
  - systems/**
  - tools/**
integrity: sha256-2c6b1c2cf84e0028c080d96e434c0debcf0b7189588d0305bbfad6201ed8cf18
---

<!-- spec-brief:banner -->
> **Archived 2026-12-22.**
> Merged in pull request [#130](https://github.com/tome-trpg/tome/pull/130).
> Recorded at commit `2c3c970`: 13 files changed, +351 −27.
> The body below describes the tree before execution and is not maintained.
<!-- /spec-brief:banner -->

# 060 — 可選模型加入 Opus 5.6 與 Sonnet 5.6

## Intent

這個回合結束時，使用者可以在 `tome.yaml` 把 `translator_model` 或 `fallback_model` 設成 `claude-opus-5-6` 或 `claude-sonnet-5-6`，估價、保留天數與 `tome provider list` 都照官方資料顯示。

* **`providers/anthropic.yaml`** 在既有項目後面加兩個模型。原有的五個模型都留著，欄位不改。
* **整份價目表與保留期重新查證**，`verified` 改成查證那天。
* 決定寫成 ADR-0151，修改 ADR-0139 與 ADR-0145。

維護者 2026-12-22 選了「開回合」，由 Manager 在這裡做。

## Negative Scope

* **不改程式。** 每個請求只有一則 user 訊息、不送 schema，Opus 5.6 的其他 API 改變都碰不到 TOME。
* **不改建議的模型**：`tome init` 範本的註解仍是 `claude-sonnet-5-5`。4.48 分是它關思考的成績，不能套用到 Sonnet 5.6。
* **不跑評測，不加評測組**：`tools/**` 不動。Opus 5.6 的並排盲評是以後的回合。
* **不移除 Fable 5.1、5.2 與 Opus 5.5。**
* **不修「不認得的 stop reason 當成 `ok`」**（`src/core/llm.ts:219`），只寫進 ADR-0151 的 Open Questions。

## Not Empowered

* `src/**`、`tools/**`、`schemas/**`、workflow、相依套件。
* 呼叫 Claude API：`tome provider test` 由維護者跑。

## Invariants

- [x] `claude-opus-5-6` 的批次與即時價格、快取價格跟官方價目頁一致，`retention_days` 是 30
- [x] `claude-sonnet-5-6` 的價格跟官方價目頁一致；官方有沒有要求它保留 30 天，查證後照實登記
- [x] 兩個模型送出的思考參數只有 `output_config.effort: low`，沒有 `thinking`
- [x] Opus 5.6 當主模型、或當 `fallback_model` 時，批次估價的保留天數都是 30；沒有它時仍是 29
- [x] 原有五個模型的價格重新核對過；有變就照實改，沒變就在 ADR 寫明
- [x] ADR-0145 失效的斷言移到 ADR-0151，並註明由它修改
- [x] `npm run spec`、`npm run typecheck`、`npm test`、`npm run licenses` 在本機都通過
- [x] `specs`、`test` 在 CI 第一次跑就通過，Windows 與 Ubuntu 都過，沒有靠重跑
- [x] `npx --no-install @spec-family/spec-harness audit` 沒有錯誤

## Acceptance Criteria

- [x] `tome.yaml` 的 `translator_model` 與 `fallback_model` 都可以設成這兩個模型，估價、保留天數與 `tome provider list` 照官方資料顯示
- [x] `providers/anthropic.yaml` 的 `verified` 是查證日；原有五個模型都留著，順序與欄位不變
- [x] ADR-0151 寫下決定、價目表的來源與查證日、保留期的來源，成熟度照 ADR-0068 標；`src/core/llm.ts:219` 的缺口寫進 Open Questions
- [x] ADR-0139 與 ADR-0145 受影響的項目各加一行註明日期的修改說明
- [x] README 兩份、白皮書與 CHANGELOG 跟著改，沒有推薦這兩個模型，CHANGELOG 寫明已確認的估價要重新確認

## 官方資料

2026-12-22 讀，實作時要再逐項核對一次：

* [價目頁](https://platform.claude.com/docs/en/about-claude/pricing)：Opus 5.6 跟 Opus 5.5 同價，Sonnet 5.6 跟 Sonnet 5.5 同價。
* [Opus 5.6 遷移指南](https://platform.claude.com/docs/en/models/opus-5-6/migration-guide)：要求保留 30 天；`thinking` 設成 `disabled` 或 `between_tools` 回 400；預設 effort 是 `medium`。
* [Sonnet 5.6 遷移指南](https://platform.claude.com/docs/en/models/sonnet-5-6/migration-guide)：思考關不掉，預設 effort 是 `medium`。
* [後備模型表](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/reference/fallback-models)：兩個模型都有伺服器端回退可用的後備，所以 `fallback.server` 是 `true`。
* [API 資料保留頁](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)：哪些模型是 Covered Models。

## 使用者會感覺到的改變

供應商檔的雜湊在估價的指紋裡（ADR-0139），所以已確認的估價與 Pass 0 都要再 `--confirm` 一次。兩個模型放在同一個回合，就只要重新確認一次。
