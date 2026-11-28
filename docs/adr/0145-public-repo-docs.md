---
id: ADR-0145
status: accepted
date: 2026-11-29
depends-on: [ADR-0017, ADR-0040, ADR-0053, ADR-0068, ADR-0086, ADR-0103, ADR-0105, ADR-0118, ADR-0121, ADR-0130, ADR-0132, ADR-0136, ADR-0139, ADR-0143]
amends: [ADR-0130, ADR-0132, ADR-0136]
---

# ADR-0145：公開 repo 的文件與聲明

## 脈絡

ADR-0143 決定 TOME 不發佈、改為維護者自用，repo 維持公開；第 6 項把回合 049 從發佈準備改成「公開 repo 的文件與聲明」。維護者 2026-11-22 與 2026-11-28 對 049 的回答，與發佈無關的照舊：

* 修正「只送遮蔽後的文字」的說法（README 與白皮書的介面表）；
* README 補上 ADR-0040 第 5 項的花費上限與專用金鑰建議，以及 2026-11-28 的使用者說明；
* `d100-orc` 的 ORC 聲明照範本逐字寫、加上逐字檢查；
* 價目表與各模型保留期的重新查證；
* 2026-11-28 那份回覆記成查證紀錄；根目錄 `NOTICE` 拿掉不存在的 `systems/gumshoe-srd`。

2026-11-29 執行 session 把縮小後還沒決定的事列成 14 題，每題附建議。維護者全部照建議，接著逐字確認了使用者會讀的文字。逐字稿裡有一處跟第 4 題的回答不同：回答寫「訊息不再說『最多』」，逐字稿改用「最長」加上但書（理由見第 3 項），維護者選了照逐字稿。

查證時的事實（**已量測**，2026-11-29 讀官方頁面與 `e3955ea`）：

* **價目**：`providers/anthropic.yaml` 五個模型的 35 個價格、Haiku 5.5 長 prompt 的 7 個價格與門檻，跟價目頁一致，數字見第 2 項。
* **保留期**：
  * 批次從建立起保留 29 天，處理完可以刪除（[批次頁](https://platform.claude.com/docs/en/build-with-claude/batch-processing) 的 Data retention）。
  * Fable 5.2、Fable 5.1 是 Covered Models，「wherever Covered Models are offered」都要保留 30 天（[API 資料保留頁](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention) 的 Model-specific data retention requirements）。
  * 即時模式，兩個官方來源的說法不同：API 資料保留頁寫「Conversation content (your prompts and Claude's outputs) is not retained by default」；隱私中心的[商業資料保留政策](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data)（頁面日期 2026-07-01）寫 API 使用者的輸入與輸出「within 30 days of receipt or generation」自動刪除。
  * 被信任與安全系統標記的內容最長保留 2 年，兩頁都寫。
  * 提示快取不儲存提示與輸出，KV cache 的表示與雜湊「held in memory for the cache TTL」；TTL 是 5 分鐘或 1 小時（[快取頁](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)）。
* **ORC**：
  * 授權第 III 節 a 項給了固定字句（`systems/d100-orc/LICENSE:133-135`）；e 項的範例在「various locations」後面多了網址，標明只是範例。
  * 原本的 `NOTICE` 寫「held in」並列三個網址，照的是 Chaosium 的 ORC 網頁（ADR-0136 第 9 項）。公開的 BRP ORC 文件第 1 頁自己的聲明也寫「held in the Library of Congress at TX000 [number tbd]」。
  * 同一頁寫「This product is the original work of Chaosium.」，所以沒有上游的授權人（第 III 節 b.i）。它請使用者附「Powered by BRP」標誌，ADR-0136 第 9 項已經否決。
  * 署名照 Chaosium 網頁的範例寫「copyright © 2024 Chaosium Inc.」；ORC 文件第 1 頁的版權行是 2023。b.i 要的是授權人要求的寫法，所以照網頁。
* **安裝**：`npm ci --ignore-scripts`、`npm run build`、`npm link --ignore-scripts` 之後，在 repo 以外的資料夾執行 `tome --version` 與 `tome provider list` 都正常（**已驗證**：這台 Windows，用暫時的 npm prefix，驗證完解除連結；Linux 沒有試）。

## 決定

1. **README 說明自用與從原始碼安裝。**
   * 狀態改成「維護者自用，不提供套件」：不發佈到 npm、不建立 GitHub Release，可以從原始碼安裝。
   * 安裝：`git clone`、`npm ci --ignore-scripts`、`npm run build`、`npm link --ignore-scripts`；更新時 `git pull` 後重跑前兩步的安裝與建置。不建置的執行方式留在 CONTRIBUTING。保留「請勿執行 `npx tome`」的警告。系統需求加 Git。
   * 在「不涵蓋的範圍」後面加一節「使用須知」：合法持有與條款；送出的是原文（Pass 0 不遮蔽，主翻譯只換骰子、頁碼與保留原文的詞，ADR-0118）；個資檢查比對使用者列的清單，命中整筆不送，空清單只警告，不移除浮水印（ADR-0017）；Docling 的離線只是環境變數，沒有網路沙箱；供應商端的保留期（第 3 項的天數、被標記最長 2 年、即時模式 TOME 刪不掉、提示快取在 TTL 內於記憶體保留）；花費上限與專用金鑰（ADR-0040 第 5 項）。
   * 主要功能表「本機解析」那一格拿掉「對外傳送的只有經過遮蔽的文字」。
   * 「參與開發」改成：可以提交 Issue 與 Pull Request，但不保證回覆或處理。CONTRIBUTING 開頭加同樣的說明。
2. **價目表重新查證，價格不變。** 來源是 [價目頁](https://platform.claude.com/docs/en/about-claude/pricing)，2026-11-29 讀（美元／百萬 token）：

   | 模型 | 輸入 | 輸出 | 快取命中 | 5 分鐘寫入 | 1 小時寫入 | 批次輸入 | 批次輸出 |
   | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
   | Opus 5.5 | 4 | 20 | 0.20 | 5 | 8 | 2 | 10 |
   | Sonnet 5.5 | 2 | 10 | 0.10 | 2.50 | 4 | 1 | 5 |
   | Haiku 5.5（100,000 token 以內） | 0.10 | 0.50 | 0.01 | 0.125 | 0.20 | 0.05 | 0.25 |
   | Haiku 5.5（超過 100,000 token） | 0.50 | 2.50 | 0.05 | 0.625 | 1 | 0.25 | 1.25 |
   | Fable 5.1 | 10 | 50 | 0.25 | 12.50 | 20 | 5 | 25 |
   | Fable 5.2 | 8 | 40 | 0.20 | 10 | 16 | 4 | 20 |

   * 頂層 `verified` 改成 2026-11-29；價格沒變，各模型的 `effective` 不動。頁面沒有比 Fable 5.2 新的模型，Fable 5.1 也沒有標退役。
   * 白皮書附錄 A 的數字不變，只改查證日。
   * 供應商檔的雜湊在估價的指紋裡（ADR-0139），已確認的估價與 Pass 0 要重新確認；049 排在 050 之前。
3. **保留期登記在 `tome-provider/1`，估價依模式與模型顯示。**
   * 供應商層加選填的 `realtime_retention_days`，Anthropic 填 30：隱私中心的「30 天內刪除」是上限，API 資料保留頁的「預設不保留」也在這個上限內。
   * 模型層加選填的 `retention_days`，Fable 5.1 與 5.2 填 30（Covered Models）。
   * 顯示的天數取模式的天數與每個模型要求的天數中最大的；模型包含主模型與 `fallback_model`，因為拒答時同一段文字會送到後者。即時模式沒登記天數、模型也沒有要求時，照 ADR-0132 第 1 項只說以供應商的政策為準。
   * 訊息用「最長保留 N 天」，加上「被供應商的安全系統標記的內容可能保留更久，以供應商的政策為準」。批次的 29 天與即時的 30 天都是上限：TOME 收回批次結果後就刪除，API 文件也說即時模式預設不保留。不寫 2 年這個數字，因為 TOME 沒有登記它。
   * `tome provider list` 的第一行不再帶天數，下一行說批次與即時模式的天數；有 `retention_days` 的模型在價格那一行後面多一行。
   * `--json` 的 `retention_days`（估價、Pass 0）改為上面算出的天數，沒有登記時是 `null`；`tome provider list` 的資料加 `realtime_retention_days`（沒有時是 `null`）與模型的 `retention_days`（有才列）。
   * 修改 ADR-0132 第 1 項；它的 Open Question 勾掉。
4. **schema 從 `v0.1.0` 標籤起不再原地改。** 修改 ADR-0130 第 18 項：「0.1.0 發佈之後」改成「維護者推 `v0.1.0` 標籤之後」，要改就升 `/2` 並附遷移。維護者自己的工作區也跨版本，這條規矩照樣有用。8 個 schema 的狀態：
   * `tome-provider/1`：這個回合加了第 3 項的兩個選填欄位，是標籤前最後一次原地改。
   * `tome-book/1`、`tome-engine/1`、`tome-ir/1`、`tome-lang/1`、`tome-overrides/1`、`tome-pack/1`、`tome-probe/1`：沒有已決定、待做的改動，標籤後凍結。
   * 有些 Open Question 將來可能動到 schema，例如 ADR-0121 的「表格形式的數值塊要不要欄位化」。到時照這一項升 `/2`。
5. **`d100-orc` 的 ORC 聲明照授權的範本逐字寫，lint 逐字檢查。**
   * ORC Notice 只放第 III 節 a 項的兩句，一字不改，不列網址。`LICENSE` 就在同一個資料夾。
   * Reserved Material Notice 只寫 TOME 的貢獻者沒有保留素材，以及不含 Chaosium 的保留素材與商標。
   * 另立「Expressly Designated Licensed Material」一段（第 III 節 d 項）：TOME 的貢獻者把這個包裡自己的全部內容，照 ORC 授權以 Licensed Material 提供給之後的被授權人，包括譯名、偵測規則與範例。字句取自 d 項的「agree to offer to prospective licensees under the ORC License as Licensed Material」。
   * 署名照舊，沒有上游的授權人，不附標誌（見脈絡）。
   * `tome system lint --public` 的 ORC 必要字句改成三項：a 項的整句、`Reserved Material`、`Expressly Designated Licensed Material`。比對前把連續的空白與換行壓成一個空格，聲明換行也能通過。缺少時的訊息請使用者照範本逐字寫入。
   * 修改 ADR-0136 第 9 項；它的 `held in` 與「TOME contributors」兩個斷言移到這份 ADR。`vault` 的聲明不加 ORC 的提醒（2026-11-28 的決定）。
6. **CHANGELOG 對應 git 標籤。**
   * 049：開頭說明 TOME 不發佈套件，各節對應維護者推的 git 標籤；`## 尚未發布` 改成 `## 尚未標記`。
   * 050 收尾（推 `v0.1.0` 前的最後一個回合）：`## 尚未標記` 改成 `## 0.1.0 - YYYY-MM-DD`，下面加 3 到 5 行摘要，上面再開一個空的 `## 尚未標記`。
   * 同一個 commit 把 `package.json` 的 `version` 改成 `0.1.0`，讓 `tome --version`、CHANGELOG 與標籤一致；`"private": true` 不變，不另開 PR。
7. **`SECURITY.md` 的支援版本改成「只修正 `main` 分支」**，並說明 npm 上的 `tome-trpg@0.0.0` 是不含程式的預留版本。
8. **白皮書寫現在的設計，發佈的歷史留在 ADR。**
   * §7.1 改成第 1 項的安裝步驟；語言設定檔與 Docling 轉接器從「隨 npm 包發送」改成「放在 repo」。
   * §7.2 的 `.github/` 拿掉「發佈」；§7.3 拿掉「發佈」列；§7.4 改成 TOME 不發佈，ADR-0069 的流程留在 ADR，日後要發佈另寫 ADR；§7.5 的 Immutable releases 改成不需要。
   * 執行摘要、§2.3、附錄 B 的 M4 那一列與目前階段：0.1.0 是 M4 結束的里程碑，由維護者推 git 標籤標記；律師審查已取消。
   * §3.2 介面表的 LLM API 那一格改成實際送出的內容（2026-11-22 第 8 題）。
   * 成本的查證日改成 2026-11-29；ADR 索引加這份 ADR。
9. **2026-11-28 的回覆記成查證紀錄** `docs/research/2026-11-28-unsigned-legal-analysis.md`，開頭註明不是法律意見、也不是律師審查（ADR-0105 第 2 項照舊）。回覆原文全文附在最後。
10. **根目錄 `NOTICE` 拿掉 `systems/gumshoe-srd` 那一行**：這個包排到 0.1.0 之後，目錄不存在。`CLAUDE.md` 不改：那句講的是只有維護者能推標籤，以及若發佈要 2FA，仍然成立。
11. **GitHub Topics** 用 12 個詞：`trpg`、`ttrpg`、`rpg`、`translation`、`machine-translation`、`llm`、`pdf`、`markdown`、`obsidian`、`traditional-chinese`、`zh-tw`、`cli`。GitHub 的上限是 20 個、每個 50 字元以內、只能用小寫英文、數字與連字號（[文件](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/classifying-your-repository-with-topics)，2026-11-29 讀）。token 沒有 Administration 權限，049 合併後由維護者在網頁上設。
12. 這是維護者在 2026-11-29 的決定。

## 驗證

<!-- @assert-count target="providers/anthropic.yaml" symbol="verified: 2026-11-29" expected="1" reason="第 2 項：查證日" -->
<!-- @assert-count target="providers/anthropic.yaml" symbol="realtime_retention_days: 30" expected="1" reason="第 3 項：即時模式最長 30 天" -->
<!-- @assert-count target="providers/anthropic.yaml" symbol="retention_days: 30" expected="3" reason="第 3 項：即時模式加上 Fable 5.1 與 5.2" -->
<!-- @assert-count target="src/cli/messages/zh-TW.json" symbol="最多在供應商端保留" expected="0" reason="第 3 項：用「最長」加上但書（取代 ADR-0132 第 1 項的斷言）" -->
<!-- @assert-count target="src/cli/messages/zh-TW.json" symbol="\"estimate.retention_realtime\":" expected="1" reason="第 3 項：沒有登記天數時那一句還在（ADR-0132 第 1 項的斷言移到這裡）" -->
<!-- @assert-count target="src/cli/messages/zh-TW.json" symbol="\"estimate.retention_realtime_days\":" expected="1" reason="第 3 項：即時模式有天數時另一個代碼" -->
<!-- @assert-count target="src/cli/messages/zh-TW.json" symbol="被供應商的安全系統標記的內容可能保留更久" expected="4" reason="第 3 項：估價兩句與 tome provider list 兩句都帶但書" -->
<!-- @assert-count target="systems/d100-orc/NOTICE" symbol="This product is licensed under the ORC License located at the Library of Congress at TX 9-307-067 and available online at various locations. All warranties are disclaimed as set forth therein." expected="1" reason="第 5 項：第 III 節 a 項的範本" -->
<!-- @assert-count target="systems/d100-orc/NOTICE" symbol="held in" expected="0" reason="第 5 項：取代 ADR-0136 第 9 項的寫法" -->
<!-- @assert-count target="systems/d100-orc/NOTICE" symbol="Expressly Designated Licensed Material" expected="1" reason="第 5 項：第 III 節 d 項獨立成一段" -->
<!-- @assert-count target="systems/d100-orc/NOTICE" symbol="TOME contributors" expected="4" reason="第 5 項：署名、沒有保留素材與明確指定的授權素材（ADR-0136 第 9 項的斷言移到這裡）" -->
<!-- @assert-count target="src/core/pack-notices.json" symbol="located at the Library of Congress at TX 9-307-067" expected="1" reason="第 5 項：lint 逐字比對整句" -->
<!-- @assert-count target="NOTICE" symbol="gumshoe-srd" expected="0" reason="第 10 項" -->
<!-- @assert-count target="README.md" symbol="npm install -g tome-trpg" expected="0" reason="第 1 項：不提供套件" -->
<!-- @assert-count target="README.en.md" symbol="npm install -g tome-trpg" expected="0" reason="第 1 項：不提供套件" -->
<!-- @assert-count target="README.md" symbol="npm link --ignore-scripts" expected="1" reason="第 1 項：從原始碼安裝" -->
<!-- @assert-count target="README.md" symbol="經過遮蔽的文字" expected="0" reason="第 1 項：送出的是原文" -->
<!-- @assert-count target="CHANGELOG.md" symbol="## 尚未發布" expected="0" reason="第 6 項" -->
<!-- @assert-count target="CHANGELOG.md" symbol="## 尚未標記" expected="1" reason="第 6 項" -->

## 後果

公開的 repo 不再暗示有套件可以安裝；從原始碼安裝要多建置一次，更新時也要重新建置。使用者送出前讀得到哪些文字會送出、供應商留多久，以及 TOME 管不到的部分。

估價說的天數對 Fable 與即時模式變長了，也承認被標記的內容會留得更久。這是供應商在 2026-11-29 的說法，價目表滿 60 天會提醒重新查證，保留期跟著一起看。

`tome system lint --public` 變嚴：第三方的 ORC 規則包要逐字照 a 項的範本，並要有 d 段。換行不算差異，但改字、加網址都會判失敗。

## 替代方案

* **README 只寫 `node <repo 路徑>/src/cli/main.ts`**：不用建置，但工作區在 repo 之外（ADR-0053），每個指令都要打完整路徑。
* **即時模式不登記天數，程式不改**：Fable 的估價照樣少算 1 天，「最多」也沒算到被標記的內容。
* **只改訊息、不分模型**：Fable 是供應商明寫要 30 天的模型，不分模型就得在每個模式都寫 30 天，或在 Sonnet 上多報。
* **訊息照第 4 題原本的回答寫「保留 N 天」**：批次會被提早刪除、即時模式預設不保留，拿掉「最長」反而像是一定會留那麼久。
* **ORC Notice 保留網址（e 項範例的寫法），lint 分兩段比對**：e 項標明只是範例，a 項才是授權要求的字句。
* **schema 不再凍結**：沒有外部使用者，但維護者自己的工作區也要跨版本升級。
* **關掉 Issue 與 Pull Request**：安全以外的錯誤就沒有地方回報。

## Open Questions

- [ ] README 的 `npm link` 只在 Windows 驗證過，Linux 沒有試（第 1 項）。
