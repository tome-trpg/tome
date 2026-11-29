---
id: ADR-0148
status: accepted
date: 2026-11-29
depends-on: [ADR-0068, ADR-0100, ADR-0102, ADR-0126, ADR-0133, ADR-0136]
amends: [ADR-0133, ADR-0102, ADR-0126]
---

# ADR-0148：鎖定譯名比對還原遮蔽後的譯文

## 脈絡

050 收尾量 Q-2（錯誤譯文被放行）時不是 0：ORC 有 9 個、book1 有 3 個單位的譯文多了一份縮寫，例如還原後是「力量（STRSTR）」，驗證卻判通過。讀程式確認的原因（`src/core/verify.ts`，`f8a5383`）：

* `textProblems` 用 `hitTerms` 決定要哪些鎖定譯名，`hitTerms` 比的是沒遮蔽的原文。
* 但 `checkSegments` 傳進去的譯文是拿掉佔位符的看得到的文字，不還原。
* 鎖定譯名含有 `keep_source` 被遮蔽的字時（「力量（STR）」裡的 `STR`），翻對的「力量（`<ph/>`）」被判 `term_missing` 重送；模型自己多打一份 `STR` 反而通過，還原後變成 `STRSTR`。

根源是遮蔽與命中各自用 `chooseRanges`，候選的範圍不同：遮蔽只拿 `keep_source` 詞條與規則包的模式（ADR-0136 第 5 項），`hitTerms` 拿全部詞條、沒有模式（ADR-0133 第 1 項）。「Strength (STR」這張卡在命中時勝出，同一段的 `STR` 卻照樣遮蔽。ADR-0133 Open Questions 第 2 項（鎖定的詞落在骰子的遮蔽裡）是同一個原因。

形狀有兩種：

* ORC 的 9 個是「`STR<ph/>`」緊貼著重複；
* book1 的 3 個是模型在譯文別處多打了一次被遮蔽的字，不相鄰（只看結構與計數，沒有讀內文）。

另外兩類被誤判重送：ORC 32 個未通過裡 18 個是鎖定譯名含骰子（例如譯名裡有 `D20`），book1 19 個裡 5 個同類；還有譯名跟遮蔽衝突的卡（「Armor and SIZ」譯成「護甲與體型」，`SIZ` 被遮蔽，模型看不到，照卡永遠翻不出來）。

開工前的問題與重播量測寫在共用筆記 `brief-057-questions.md`，11 題由維護者在 2026-11-29 全部照建議選定。

## 決定

1. **鎖定譯名比對還原佔位符之後的譯文。** 修改 ADR-0102 第 9 項：`term_missing` 比的譯文，佔位符換回 `unit.placeholders` 裡同編號的原文，只帶註記的標籤走內文。對不上的編號當成空字串，那已經是 `placeholder_mismatch`。數字、長度、混入、用語、代名詞與機翻腔照舊比看得到的文字。
2. **模型多打被遮蔽的字就重送，沿用 `placeholder_mismatch`。** 修改 ADR-0102 第 26 項的意思，不加代碼：`keep_source` 佔位符的每個不重複的原文，在譯文看得到的文字裡出現的次數比原文看得到的文字多（不重疊地數），就記一筆 `placeholder_mismatch`，層級 `resend`，`detail` 的 `extra` 列出多的字，用空白隔開。模式（骰子等）遮蔽的不算：`three` 譯成 `3` 這類情形由數字的規則處理。訊息、報告的分類與 ADR-0130 的覆蓋率分類都不變。
3. **跟遮蔽衝突的卡在那個單位不要求，只報告。** 命中的卡，原文含某個佔位符的原文、譯名卻不含它時，模型照這張卡寫不出來。還原後的譯文裡找不到譯名時，記一筆 `term_missing`，層級 `report`，`detail` 多一個 `masked` 寫是哪個字；找得到就不記。重送三次也修不好，所以不重送。
4. **人工譯文的鎖定譯名比對使用者寫的全文**（拿掉 `*`），不再先拿掉被遮蔽的字。修改 ADR-0126 第 2 項：每個遮蔽內容拿掉一次的整理，只用在鎖定譯名以外的檢查；層級照舊全部是報告。`textProblems` 多收一個還原後的譯文，ADR-0126 第 2 項「同一套比文字的規則」的斷言寫的是舊的呼叫：照 ADR-0131、ADR-0145 的前例，移到這份的驗證一節，換成新的呼叫，守的事不變；ADR-0126 第 2 項下面註明修改。衝突的卡同樣只報告。第 2 項不適用人工譯文：使用者寫的是還原後的全文，沒有佔位符。
5. **不改 `hitTerms`。** 命中不變，所以翻譯記憶的鍵（`termDigest`）、提示的 `<glossary>`、提示雜湊與快取都不變，系列記憶照樣命中。記憶裡 `STRSTR` 那幾筆，`recall` 重驗時會被第 2 項擋下，不會再用。交付報告的「鎖定譯名未用上」本來就比還原後的譯文，修完跟驗證一致。
6. **S-16 不改，記下限制。** `replaceTarget` 在片段的原始文字裡找舊譯名；片段裡是「力量（`<ph/>`）」時找不到「力量（STR）」，換不到，驗證後退回重送。花一點錢，結果是對的；這種卡改名的機會很少。
7. **解掉 ADR-0133 Open Questions 第 2 項。** 骰子在鎖定譯名裡時，譯文寫佔位符就通過。ADR-0133 本身不改寫，在 Open Questions 打勾並指向這份。
8. **重播量測**（**已量測**，2026-11-29）：複製兩本書的 `book.db`，把存下的每一次回應用 `f8a5383` 的驗證器與這份的驗證器各重驗一次。重播的程式在 scratchpad，不進 repo；book1 只看數字與單位 ID。

   | | ORC | book1 |
   | :--- | ---: | ---: |
   | 重驗的回應（含前幾次） | 1,227 | 2,374 |
   | 舊規則通過、新規則不通過 | 9 | 3 |
   | 舊規則不通過、新規則通過 | 72 | 16 |
   | 最後一次回應：`DONE` 轉成不通過 | 9 | 3 |
   | 最後一次回應：`FAILED_QA` 轉成通過（不花錢） | 18 | 5 |
   | 重驗後還是 `FAILED_QA` | 14 | 14 |

   * 轉成不通過的剛好是 050 說的 12 個。ORC 的 9 個是 `placeholder_mismatch` 加 `term_missing`（第 1、2 項都擋得到），book1 的 3 個只有 `placeholder_mismatch`（只有第 2 項擋得到）。
   * 其餘約 3,600 個回應沒有一個因為新規則變成不通過。
   * 實作前的原型與實作後的程式，數字與單位 ID 都相同。
9. **合併後的重翻**照 043 的前例先驗、再重送，由維護者在 main 上跑，不用 `tome run`：每本書 `tome verify`、`tome estimate --confirm`、`tome translate --retry-failed`、`tome report`。結果與 Q-1 到 Q-3 的重量寫進 050 收尾的 ADR。
10. **變異測試**（`mutation-lines`，GitHub runner，`verify.ts` 改到的行，**已量測**）：
    * 第一輪在 `aaf67b6`（run 46257687582）：97.10%，殺掉 67 個、存活 2 個。
    * `restored` 裡的 `?? ''` 換成別的字串存活：`join` 本來就把 undefined 寫成空字串，這個寫法沒有作用，拿掉。
    * 人工譯文拿掉 `*` 的 `'*'` 換成空字串存活：鎖定譯名改比全文之後，拿掉 `*` 只影響其他檢查，沒有測試。補了一個（粗體記號切開用語表的詞時照樣報）。
    * 第二輪在 `41a8778`（run 46258719238）：100%，殺掉 67 個，存活 0 個。
    * 合併後在 main 上 dispatch `mutation.yml`，確認驗證模組不低於 80（ADR-0110）。

## 驗證

<!-- @assert-count target="src/core/verify.ts" symbol="...textProblems(unit, source, translation, restored(segments, hidden), context)," expected="1" reason="第 1 項：鎖定譯名比對還原後的譯文" -->
<!-- @assert-count target="src/core/verify.ts" symbol="...textProblems(unit, source, translation, restored(segments, hidden), context)," expected="1" reason="ADR-0126 第 2 項：模型的片段與人工譯文用同一套比文字的規則（從 ADR-0126 移來）" -->
<!-- @assert-count target="src/core/verify.ts" symbol="translation.split(word).length > source.split(word).length" expected="1" reason="第 2 項：多打被遮蔽的字就重送" -->
<!-- @assert-count target="src/core/verify.ts" symbol="text.includes(hidden.text) && !term.target.includes(hidden.text)" expected="1" reason="第 3 項：跟遮蔽衝突的卡只報告" -->
<!-- @assert-count target="src/core/verify.ts" symbol="rest.replaceAll('*', ''), text.replaceAll('*', ''), context)" expected="1" reason="第 4 項：人工譯文比對全文" -->
<!-- @assert-count target="src/core/verify.ts" symbol="chooseRanges(ranges)" expected="1" reason="第 5 項：hitTerms 不改" -->

## 後果

翻對的「力量（`<ph/>`）」與譯名含骰子的單位不再被退回，模型多打一份被遮蔽的字，不管緊貼佔位符還是在句子別處，都會重送。兩本書合併後跑一次 `tome verify` 就有 23 個單位不花錢轉成完成，12 個錯誤譯文轉成 `FAILED_QA`，再用 `--retry-failed` 重送。

代價：

* 被遮蔽的字在原文看得到的文字裡也出現時（遮蔽沒遮到的那一處），只比次數，模型把那一處搬到別的位置不會被發現。重播上沒有遇到。
* 衝突的卡在那個單位不再強制，譯名錯了只會出現在報告裡；要在鎖定時就擋下，另開回合（Open Questions）。
* S-16 碰到這類卡會退回重送，見第 6 項。

## 替代方案

* **只做第 1 項**：改得最少，ORC 的 9 個擋得到，但 book1 那 3 個不相鄰的照樣放行，Q-2 仍然不是 0。
* **跟遮蔽重疊的卡一律不比對**：誤判消失，但「力量（STRSTR）」照樣放行，「DEX rank」這種出現幾十次的卡也從此不查。
* **讓遮蔽與命中用同一組範圍**（鎖定的卡包住 `keep_source` 時就不遮蔽）：改掉 ADR-0136 第 5 項，送出的內容跟著變；`unit.masked` 在翻譯記憶的鍵裡，兩本書幾乎全部要重翻。
* **多打的字另開代碼**（例如 `placeholder_extra`）：分得比較細，但要加訊息、報告與覆蓋率的分類。意思就是佔位符對不上，沿用就夠。
* **只抓緊貼佔位符的重複**：漏掉 book1 那 3 個不相鄰的。

## Open Questions

- [ ] Pass 0 的 `cleanCandidate` 去掉頭尾標點時，連成對的右括號一起去掉：`Strength (STR):` 得到「Strength (STR」。ORC 2,503 個候選詞裡 214 個括號或引號不成對，119 個已鎖定；book1 858 個裡 48 個，39 個已鎖定。修法建議保留成對的右括號（`()`、`[]`、`"`、`“”`），不從不成對的左括號切掉；改了會讓現有的書多出新的候選詞，舊卡怎麼處理要維護者決定。v0.1.0 之後另開回合。
- [ ] 鎖定時（審定網頁、`tome glossary review`）就警告跟遮蔽衝突的卡。
- [ ] 交付報告的命中改用規則包加實體卡（ADR-0133 Open Questions 第 3 項）。
- [ ] S-16 看得懂佔位符，片段裡是佔位符時也換得到舊譯名（第 6 項）。
