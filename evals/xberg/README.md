# Xberg 解析引擎評估

回合 055 用的評估資料夾（brief `briefs/055_xberg-eval.md`，決定與結果見 ADR-0144）。這裡的東西**不是 TOME 的一部分**：不在根目錄的 `package.json`、不隨套件發佈、不加 Dependabot。

* `package.json`、`package-lock.json`：評估的 Xberg，版本釘死。維護者同意這次評估不套冷卻期（ADR-0077 的例外，只限這個資料夾）。安裝一律加 `--ignore-scripts`。
* `licenses.ts`：授權審查。讀 runner 上產生的 `cargo tree` 輸出、解開的 npm 平台套件、Xberg 原始碼裡的字型檔，照 LC-1 判，只輸出 JSON。測試在 `tests/evals/xberg-licenses.test.ts`。

評估分四關，前一關不過就停：授權、離線、量測、維護者的書。授權審查在 GitHub runner 上跑（`.github/workflows/xberg-eval.yml`，只能手動觸發），筆電上不跑。

手動檢查單一平台的判定：

```bash
node evals/xberg/licenses.ts judge --platform win32-x64-msvc --commit <sha> \
  --linked linked.txt --all all.txt --package <解開的平台套件> --assets <xberg>/crates/xberg-native-pdf/src/fonts/assets
```
