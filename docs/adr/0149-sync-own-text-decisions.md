---
id: ADR-0149
status: accepted
date: 2026-11-29
depends-on: [ADR-0068, ADR-0110, ADR-0125, ADR-0148]
amends: [ADR-0125]
---

# ADR-0149：`tome sync` 不收別的區塊拆出來的片段

## 脈絡

050 收尾的封存 commit `d34ad6a` 只改了文件，`test (windows-2025)` 第一次執行時，H-12 的性質測試（ADR-0125 第 15 項）「回收的文字只能來自那個區塊」在區塊有好幾段的那一個失敗：fast-check `seed: 193537232`，970 次後找到 b0 收到不是自己的文字。前一個 commit `0dbffc3` 是同樣的程式，兩個平台都通過，所以這是 `tome sync` 本來就有的漏洞，被隨機抽中。照規矩不靠重跑換綠燈，維護者比照 053 的前例先開這個修正回合。

`alignFile` 沒有亂數，counterexample 原樣套上就在本機重現（**已量測**）：

* 舊的四個單段區塊 `salt salt bridge salt 0`、`bridge bridge salt salt 1`、`salt salt lantern salt 2`、`warden salt salt warden 3`。
* 刪掉 b0；b2 拆成兩段，前半再拆成兩個 `salt`；其中一個 `salt` 搬到檔案最前面。
* b0 收到 `salt`（b2 拆出來的），b2 那邊記成 `split`。

原因（讀 `src/core/sync.ts`，`2aa7cb5`）：b0 的位置是刪一段、加一段，照 ADR-0125 第 4 項的第一條照位置配給 b0，接著的每一道防護都剛好放過它。

* **比誰比較像**：用字元雙字組的 Dice 係數，`salt` 在每個區塊裡都有，但 Dice 偏向比較短的區塊，b0 以 0.240 對 0.231 勝過 b2，沒有「一樣像或更像」的別的區塊。
* **沒對上的段在它的舊文字裡**：至少要 4 個雙字組，另一個 `salt` 只有 3 個。
* **新文字原封不動出現在別的區塊**：至少要 8 個字，而且自己的舊文字裡也有這串字時不算。

現在的 `main` 上還有更簡單的一種（**已量測**）：b2 拆兩半、前半 `salt salt` 搬到被刪掉的 b0 的位置，b0 收到 `salt salt`，b2 剩下的半段被當成 b2 的修改，所以連沒對上的段都沒有。字都不同的區塊照樣擋得下，問題只出在片段同時也是自己舊文字的一部分。

開工前的 7 題寫在共用筆記 `brief-058-questions.md`，維護者在 2026-11-29 全部照建議選定。

## 決定

1. **加一道回收前的防護。** 修改 ADR-0125 第 4 項：要回收的區塊，新文字有任何一段整段原封不動（忽略行尾空白）出現在別的區塊的舊段裡，而那一段舊段沒有原封不動對上（被刪、被拆或被改都算），就記成 `ambiguous`。跟原本的幾道防護並列，一樣做到沒有變化為止；文字一樣的區塊不算，跟其他防護相同。
   * 只看沒原封不動對上的舊段：片段只能從有改動的區塊拆出來。別的區塊沒動時，使用者把一個區塊刪到只剩一句、而這句那個區塊裡也有，照樣回收。
   * 不設長度下限：Dice 偏向比較短的區塊，短的片段又不到原本兩項的下限。短字串碰巧相同時只是不收，照 ADR-0125「不確定就記成回收不了」的方向。
   * ADR-0125 第 4 項原本的規則與門檻（Dice、75%、八成、4 個雙字組、8 個字）都不改。
2. **不遷移、不重查。** 修法只會讓原本會收的少數情況改成不收，`render`、`render_file`、`human`、`sync_change`、`sync_file` 的格式都不變。維護者沒有用過 `tome sync`，`book.db` 與 `series.db` 裡沒有被這個漏洞存錯的人工譯文。舊的 vault 檔與當時的 `render` 沒有存，也無法準確重查。
3. **測試。**
   * seed 的 counterexample 原樣固定在區塊有好幾段的固定反例裡，「拆兩半、前半搬到被刪掉的區塊的位置」固定在單段的固定反例裡，兩個在 `2aa7cb5` 的程式上都失敗，加上防護後通過。
   * 反向的單元測試：別的區塊沒動時，把一個區塊刪到只剩一段那個區塊裡也有的字，照樣回收成它的修改。
   * 性質測試的次數不變（1,000、1,000、300，區塊有好幾段的 1,000、300）。PR 上推一個暫時的 commit 把次數加到 2 萬（300 的加到 6,000），讓 GitHub runner 跑一次，下一個 commit 改回。結果見第 4 項。筆電上不跑加大的次數。
4. **加大次數的性質測試**（GitHub runner）：待 PR 的 CI 跑完後填入。
5. **變異測試**（`mutation-lines`，GitHub runner，`sync.ts` 改到的行）：待 PR 上跑完後填入。`sync.ts` 不加進 `mutation.yml` 的模組。
6. **057 合併後的 `mutation.yml`**（**已量測**，用 API 讀 run 的工作紀錄確認）：ADR-0148 第 10 項說合併後在 main 上跑一次。`2aa7cb5` 上的 run 46261534715，attempt 1，六個模組都通過 80 的門檻（ADR-0110）。

   | 模組 | 分數 | 殺掉 | 逾時 | 存活 | 沒涵蓋 |
   | :--- | ---: | ---: | ---: | ---: | ---: |
   | `verify.ts` | 94.87 | 590 | 2 | 28 | 4 |
   | `mask.ts` | 91.96 | 304 | 5 | 25 | 2 |
   | 對外出口（`gate.ts`、`client.ts`、`anthropic.ts`） | 95.70 | 243 | 2 | 11 | 0 |
   | `memory.ts` | 98.00 | 94 | 4 | 2 | 0 |
   | `state.ts` | 97.50 | 39 | 0 | 1 | 0 |
   | `budget.ts` | 100.00 | 9 | 0 | 0 | 0 |

## 驗證

<!-- @assert-count target="src/core/sync.ts" symbol="if (grams !== undefined && !split && !merged && !piece) continue;" expected="1" reason="第 1 項：片段也是一道回收前的防護" -->
<!-- @assert-count target="src/core/sync.ts" symbol="!unchanged.has(index) && (blocks[chunk.owner] as OldBlock).markdown !== (blocks[edit.owner] as OldBlock).markdown && keyOf(chunk.text).includes(text)" expected="1" reason="第 1 項：只看別的區塊沒原封不動對上的舊段，不設長度下限" -->
<!-- @assert-count target="tests/core/sync.test.ts" symbol="'a piece of a split block, found in the deleted one too, moved into its place'" expected="1" reason="第 3 項：seed 193537232 的反例固定成測試" -->

## 後果

別的區塊拆出來、搬進某個區塊位置的片段，就算那串字在這個區塊自己的舊文字裡也有，也不會被收成它的人工譯文，`tome assemble` 照樣擋下，交付報告列出位置。PR 112 更新分支、CI 通過後才合併，之後維護者推 `v0.1.0`。

代價：使用者把一個區塊刪到只剩一句，而這句剛好原封不動在同一個檔另一個也改過的區塊裡，這次不收，要分開改、分開跑 `tome sync`。這只在合成的修改上試過（**原型**階段在 scratchpad 用預設次數連跑 15 輪，加上第 4 項），真的使用者修改上會擋下多少，跟 ADR-0125 Open Questions 第 1 項一起等實際使用。

## 替代方案

* **比像不像改用不受長度影響的量**（新文字的雙字組有多少落在別的區塊裡，跟落在自己裡的比）：原型在 15 輪裡有 8 輪讓「彼此不相鄰的改字全部回收」失敗。雙字組不看順序，短的新文字落在長的別的區塊裡的比例常常很高，正常的改字也會被擋。
* **拿掉 4 個雙字組與 8 個字的下限**：只擋得住 seed 的形狀，擋不住「拆兩半」那一種（自己的舊文字也有這串字時本來就不算）；使用者加的分隔線這類短段也會到處擋下。
* **改用每個區塊前的看不見標記**（ADR-0125 的替代方案）：要改 ADR-0122 的區塊回溯，範圍太大。
* **把 `sync.ts` 加進 `mutation.yml`**：要改 workflow 與門檻，整檔跑起來時間長。

## Open Questions

- [ ] 這道防護在真的使用者修改上會擋下多少正常的改字，跟 ADR-0125 Open Questions 第 1 項一起，等有人在 vault 裡實際改過。
