---
id: ADR-0142
status: accepted
date: 2026-11-29
depends-on: [ADR-0082]
amends: [ADR-0082]
---

# ADR-0142：寫入防護失敗時擋下

## 脈絡

ADR-0082 第 20 項替 spec-harness 加了 git 的 pre-commit hook。M0 同時在兩個檔案設了 Claude Code 的寫入防護：

* `.claude/settings.json`：PreToolUse 與 PostToolUse 檢查寫入，SessionStart 與 Stop 回報回合的狀態。
* `.mcp.json`：登記 spec-harness 的 MCP server。

兩者都從 `${CLAUDE_PROJECT_DIR}/node_modules/@spec-family/spec-harness/bin/spec-harness.js` 啟動。Claude Code 只在 PreToolUse hook 以結束碼 2 結束時擋下寫入。hook 起不來或超過時限時一律放行，也沒有提示。

2026-11-28 儲存庫從 C: 搬到 `D:\Repos\tome-trpg\tome`，`node_modules` 沒有一起複製。2026-11-29 Manager 查到的狀況（**已量測**）：

* 主 checkout 和 Manager 的 worktree 都沒有 `node_modules`。hook 啟動時 node 找不到檔案，以結束碼 1 失敗。從搬遷到補裝之前，每次寫入都沒有經過防護。
* 唯一看得到的跡象，是 session 開頭顯示 spec-harness 的 MCP server 連不上。
* git 的 pre-commit hook 沒有受影響：沒有安裝時，它本來就以結束碼 2 拒絕 commit。
* 補跑 `npm ci --ignore-scripts` 之後，`spec-harness doctor` 結束碼 0，`guard --brief 052` 以結束碼 2 拒絕，MCP server 回應 initialize。

spec-harness 0.26.0 的 `init --block-on-failure` 會在 init 自己的 PreToolUse、PostToolUse 與 SessionStart 項目加上 `onFailure: "block"`。Claude Code 2.1.295 以上讀到這個欄位後，hook 起不來或超過時限就擋下寫入。這台筆電的桌面版 Claude Code 內附 2.1.330，符合這個要求。

## 決定

1. **`.claude/settings.json` 的 PreToolUse、PostToolUse 與 SessionStart 三個項目加上 `onFailure: "block"`。** 內容和 `init --block-on-failure` 試跑的計畫相同，改完後試跑對這個檔說 keep。Stop 不加：init 不替它設，它是非同步的回合報告，不擋寫入。
2. **修訂 ADR-0082：寫入防護失敗時擋下寫入，不再放行。** hook 的指令、60 秒的時限與 `.mcp.json` 都不變。
3. **`CONTRIBUTING.md` 補上說明。** 剛複製的儲存庫與新的 git worktree，要先執行 `npm ci --ignore-scripts`。
4. **不讀 `onFailure` 的 Claude Code 行為不變。** 2.1.295 以前的版本照舊放行；CI 不執行 Claude Code，也不受影響。
5. 這是維護者在 2026-11-29 的決定。

## 驗證

<!-- @assert-count target=".claude/settings.json" symbol="\"onFailure\": \"block\"" expected="3" comments="include" reason="第 1 項：PreToolUse、PostToolUse、SessionStart 失敗時擋下寫入" -->

## 後果

沒有安裝相依的 checkout 裡，Claude Code 會擋下每一次 Write、Edit 之類的寫入，直到執行 `npm ci --ignore-scripts` 為止。安裝相依走 shell 指令，不經過這些 hook，所以仍然可以裝。SessionStart 也會回報 hook 失敗，問題在 session 一開始就看得到，不會再像這次一樣，只剩 MCP server 連不上這個跡象。

spec-harness 超過 60 秒沒有回應時，寫入同樣會被擋下。spec-harness 0.26.0 的 hook 有 45 秒的時間預算（`HOOK_BUDGET_MS`），會在時限之前回答。

## 替代方案

* **維持放行，靠每個 session 記得先裝相依**：這次搬遷就是這樣漏掉的，而且漏掉時看不出來。
* **在 hook 的指令外包一層 shell，檔案不在就以結束碼 2 結束**：等於自己重做 init 已經提供的功能。包了 shell 之後，`spec-harness doctor` 無法再判斷 hook 的指令碼在不在；用 init 寫的 `args`，它可以逐一檢查。
* **只在 SessionStart 檢查 `node_modules` 並提示**：只提示不擋。session 看到提示後仍可能照常寫入。
