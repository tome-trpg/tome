---
id: ADR-0150
status: accepted
date: 2026-12-13
depends-on: [ADR-0077, ADR-0110]
amends: [ADR-0110]
---

# ADR-0150：開發相依的弱點修正與 `AGENTS.md`

## 脈絡

2026-12-13 開著的 9 個 Dependabot PR 的 `test` 都在 `npm audit --audit-level=moderate` 這一步失敗，連只改 `engines/docling/uv.lock` 的 PR 119 也一樣，所以原因不是那些 PR 的改動，是 2026-12-06 之後公布的弱點（**已量測**，PR 119 的 job 146219993397）：

* **`cross-spawn` 7.0.0 到 7.1.0**（critical）：GHSA-ghv9-86vm-4v8m、GHSA-m6qr-m48x-3xhh、GHSA-w3gc-668g-rf8f，都是 Windows 上的命令或參數注入。它從 `@stryker-mutator/core` → `execa` 帶進來，鎖定檔裡是 7.0.6。
* **`minimatch` 7.4.0 到 11.0.7**（high）：GHSA-cf2h-pxjq-68xw、GHSA-c859-jr93-m5j4。ADR-0110 第 2 項用覆寫把它釘在 11.0.1，所以 `npm audit fix` 動不了它。

兩者都只在開發與 CI 時執行，不進主程式行程。ADR-0110 第 2 項拿掉覆寫的條件，是 Stryker 改範圍或 `minimatch` 10.x 出修補版，兩個都沒有成立：10.x 最新的是 10.2.6，仍在弱點範圍內；Stryker 最新的仍是 10.1.1。

## 決定

1. `@stryker-mutator/core` 底下的 `minimatch` 覆寫從 11.0.1 換成 11.0.10。
   * 11.0.8 起修好了這兩個弱點。11.0.10 在 2026-11-30 上架，是已滿 patch 一週冷卻期的最新版；11.0.11、11.0.12 還沒滿。
   * 照 ADR-0077「安全更新不等」，即使沒滿冷卻期也可以用，這次不需要這個例外。
2. `@isaacs/nonrecursive-glob-match` 跟著換成 1.1.0：11.0.8 起要求 `^1.1.0`。1.1.0 在 2026-11-05 上架，授權 BlueOak-1.0.0，ADR-0110 第 3 項已放行。
3. 鎖定檔裡的 `cross-spawn` 升到 7.1.2，就是 Dependabot PR 120 的內容。7.1.2 在 2026-11-29 上架，授權 MIT。它跨了 minor，照 ADR-0077「安全更新不等」，不等兩週。
   * 鎖定檔只有這三個套件的版本改變；`brace-expansion` 仍是 5.0.12，符合 11.0.10 要求的 `^5.0.12`。
4. ADR-0110 第 2 項的兩條斷言改指新版本，該項補一行註明由這份 ADR 修改。拿掉覆寫的條件不變。
5. 照維護者 2026-12-12 的決定（「分批改」），`CLAUDE.md` 的內容搬到根目錄的 `AGENTS.md`，一字不改。`CLAUDE.md` 只留一行 `@AGENTS.md`。
   * 原因：Claude 以外的代理人讀 `AGENTS.md`；Claude Code 照官方文件用 `@` 匯入，載入的內容跟寫在 `CLAUDE.md` 裡一樣。
   * TOME 的 `CLAUDE.md` 沒有只對 Claude Code 才有意義的指示，所以 `CLAUDE.md` 只剩匯入那一行。
   * 沒有 workflow、設定檔或 spec 工具讀 `CLAUDE.md`（2026-12-12 查過）。ADR-0145 與白皮書提到它的地方是歷史記錄，不改。

## 驗證

<!-- @assert-count target="package.json" regex="true" symbol="\"minimatch\": \{" expected="1" reason="第 1 項：minimatch 仍限定在 Stryker 底下覆寫" -->
<!-- @assert-count target="package-lock.json" regex="true" symbol="cross-spawn-7\.1\.2\.tgz" expected="1" reason="第 3 項：cross-spawn 是修補版" -->
<!-- @assert-count target="CLAUDE.md" regex="true" symbol="^@AGENTS\.md$" expected="1" reason="第 5 項：CLAUDE.md 匯入 AGENTS.md" -->

第 1、2 項的版本由 ADR-0110 第 2 項的斷言守住。`test` workflow 的 `npm audit --audit-level=moderate` 守住「沒有已知的中等以上弱點」。

## 後果

Dependabot 的 PR 重新跑過 CI 之後，`test` 不再因為這兩個弱點失敗，小的相依更新可以照常合併。另外四個大的更新（Anthropic SDK 1.x、unpdf 2.x、docling、docling-core）仍各自是以後的回合。

`minimatch` 11 仍不在 Stryker 宣告的 `~10.2.4` 範圍內，ADR-0110 記下的風險照舊。

之後 Claude 以外的代理人在這個 repo 工作，讀到的規矩跟 Claude 一樣。改規矩的時候改 `AGENTS.md`。

## 替代方案

* **用 `minimatch` 11.0.12**：最新，但上架未滿一週。11.0.10 已經修好這兩個弱點，沒有理由用沒滿冷卻期的版本。
* **把 `npm audit` 的門檻調到 `high` 或 `critical`**：會讓 critical 的 `cross-spawn` 照樣擋住，而且是為了綠燈放鬆檢查，不採用。
* **等 Stryker 新版**：Stryker 在 2026-10-23 之後沒有新版，等的期間每個 PR 都是紅的。
* **`AGENTS.md` 用符號連結**：Claude Code 的文件說 Windows 上用匯入，不用符號連結。
