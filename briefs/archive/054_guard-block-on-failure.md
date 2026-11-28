---
status: archived
date: 2026-11-29
type: defect
wave: 55
affectedFiles:
  - .claude/settings.json
  - CONTRIBUTING.md
  - briefs/**
  - docs/WHITEPAPER.md
  - docs/adr/**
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
  - providers/**
  - schemas/**
  - src/**
  - systems/**
  - tests/**
  - tools/**
  - vitest.config.ts
integrity: sha256-177f9fa1ffa9aa1c308d11c185f9bc52c697406fa884b9f6b81db584d4b9a8fb
---

<!-- spec-brief:banner -->
> **Archived 2026-11-29.**
> Merged in pull request [#106](https://github.com/tome-trpg/tome/pull/106).
> Recorded at commit `2a475b6`: 5 files changed, +131 −3.
> The body below describes the tree before execution and is not maintained.
<!-- /spec-brief:banner -->

# 054 — 寫入防護失敗時擋下

## Intent

這個回合結束時，`.claude/settings.json` 裡 spec-harness 的 PreToolUse、PostToolUse 與 SessionStart 三個 hook 都設了 `onFailure: "block"`。hook 起不來（例如 `node_modules` 沒裝）或超過時限時，Claude Code 2.1.295 以上會擋下寫入，不再默默放行。內容和 `spec-harness init --block-on-failure` 的計畫相同。決定寫成 ADR-0142，修訂 ADR-0082。`CONTRIBUTING.md` 補一句：剛複製的儲存庫與新的 git worktree 要先裝相依。維護者在 2026-11-29 決定開這個小回合；名稱（`054_guard-block-on-failure`、標題「寫入防護失敗時擋下」）是提案，等維護者確認。

## Negative Scope

* 不改 Stop hook：`init --block-on-failure` 不設它，它是非同步的回合報告，不擋寫入。
* 不改 `.mcp.json`、git 的 pre-commit hook 與 spec-* 的設定檔。pre-commit hook 在沒有安裝時本來就以結束碼 2 拒絕。
* 不升級 spec-harness 或其他相依。
* 不用指令碼改 repo 的檔案；`.claude/settings.json` 用 Edit 改，再用 `init --block-on-failure` 的試跑確認結果一致。

## Not Empowered

* `src/**`、`tests/**`、`tools/**`、`package.json`、`package-lock.json`、workflow。
* hook 的時限（60 秒）與 hook 的指令本身。
* `.github/allowed_signers` 與簽章裁決（ADR-0082 第 19 項）。

## Invariants

- [x] `npm run spec`、`npm run typecheck`、`npm test`、`npm run licenses` 在本機都通過
- [x] `spec-harness init --block-on-failure` 的試跑對 `.claude/settings.json` 說 keep
- [x] `spec-harness doctor` 說三個 hook 設了 `onFailure` 為 `"block"`，結束碼 0
- [x] ADR-0142 用斷言鎖住 `onFailure: "block"` 剛好三處
- [x] 白皮書 §9.1 的 ADR 索引加上 ADR-0142
- [x] `specs`、`test` 在 CI 第一次跑就通過，Windows 與 Ubuntu 都過，沒有靠重跑
- [x] `npx --no-install @spec-family/spec-harness audit` 沒有錯誤

## The Defect, Measured

2026-11-28 儲存庫從 C: 搬到 `D:\Repos\tome-trpg\tome` 時沒有複製 `node_modules`。2026-11-29 Manager 查到：

* 主 checkout 和 Manager 的 worktree 都沒有 `node_modules`。
* `.claude/settings.json` 的 hook 與 `.mcp.json` 的 MCP server 都執行 `node ${CLAUDE_PROJECT_DIR}/node_modules/@spec-family/spec-harness/bin/spec-harness.js`。檔案不在時 node 以結束碼 1 失敗。
* Claude Code 只在 PreToolUse hook 以結束碼 2 結束時擋下寫入；其他失敗一律放行，也沒有提示。所以搬遷後到補裝之前，每次寫入都沒有經過寫入防護。唯一看得到的跡象，是 session 開頭顯示 spec-harness 的 MCP server 連不上。
* 補跑 `npm ci --ignore-scripts`（244 個套件）之後，`spec-harness doctor` 結束碼 0；`guard --brief 052` 以結束碼 2 拒絕；MCP server 回應 initialize，列出 5 個工具。
* `spec-harness doctor` 說 `.claude/settings.json` 的三個 hook 都沒有設 `onFailure`。spec-harness 0.26.0 的 `init --block-on-failure` 試跑，計畫只有一項：在這三個 hook 加上 `onFailure: "block"`。
* 這台筆電上的桌面版 Claude Code 內附 2.1.330，符合 2.1.295 以上的要求。PATH 上另有一支舊的終端機版 2.1.235，維護者不使用；它不讀 `onFailure`，行為和現在相同。
