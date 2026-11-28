# Xberg 解析引擎評估

回合 055 用的評估資料夾（brief `briefs/055_xberg-eval.md`，決定與結果見 ADR-0144）。這裡的東西**不是 TOME 的一部分**：不在根目錄的 `package.json`、不隨套件發佈、不加 Dependabot。

* `package.json`、`package-lock.json`：評估的 Xberg，版本釘死。維護者同意這次評估不套冷卻期（ADR-0077 的例外，只限這個資料夾）。安裝一律加 `--ignore-scripts`。
* `licenses.ts`：授權審查。讀 runner 上產生的 `cargo tree` 輸出、解開的 npm 平台套件、Xberg 原始碼裡的字型檔，照 LC-1 判，也照 ADR-0016 第 2 項的引擎規則判（ADR-0144 第 12 項），只輸出 JSON。測試在 `tests/evals/xberg-licenses.test.ts`。
* `engine.yaml`、`main.ts`：`tome-engine/1` 的轉接器。`setup.kind: none`，`tome engine add evals/xberg` 會把整個資料夾連同 `node_modules` 複製到工作區；`--prepare` 下載 RT-DETR 與 TATR，執行前驗 SHA-256。輸出每頁一個 `tome-ir/1` 的 source 頁。測試在 `tests/evals/xberg-adapter.test.ts`。
* `compare.ts`：同一份 PDF，兩個引擎的 `document` 層一致到什麼程度：頁的狀態、區塊配對、角色、閱讀順序（Kendall tau）、表格。只印數字，維護者的書也能用。測試在 `tests/evals/xberg-compare.test.ts`。
* 版面模型預設 RT-DETR；設 `TOME_XBERG_LAYOUT=pp_doc_layout_v_3` 改用 PP-DocLayoutV3，安裝與執行都要設。
* `offline.ts`：離線實測的判讀，讀 Linux 的 strace 紀錄與 Windows 的 5156、5157 事件。測試在 `tests/evals/xberg-offline.test.ts`。
* `control.ts`：離線實測的對照組，用空的模型快取直接叫 Xberg，證明紀錄抓得到它的連線。
* `forge.ts`：把 `tests/forge` 的合成 PDF 寫到資料夾。
* 鍛造 PDF 的檢查在 `tests/evals/xberg-forge.test.ts`，跟 `tests/engine/docling.test.ts` 同樣的檢查，設 `TOME_EVAL_HOME` 才跑。

評估分四關，前一關不過就停：授權、離線、量測、維護者的書。授權、離線與量測在 GitHub runner 上跑（`.github/workflows/xberg-eval.yml`，只能手動觸發）。

手動檢查單一平台的判定：

```bash
node evals/xberg/licenses.ts judge --platform win32-x64-msvc --commit <sha> \
  --linked linked.txt --all all.txt --package <解開的平台套件> --assets <xberg>/crates/xberg-native-pdf/src/fonts/assets
```
