---
id: ADR-0144
status: accepted
date: 2026-11-29
depends-on: [ADR-0016, ADR-0039, ADR-0043, ADR-0064, ADR-0068, ADR-0077, ADR-0081, ADR-0083, ADR-0085, ADR-0121, ADR-0130, ADR-0136, ADR-0143]
---

# ADR-0144：Xberg 解析引擎評估

## 脈絡

維護者在 2026-11-29 決定筆電上要完全移除 Python。TOME 唯一的 Python 是 Docling 轉接器 `engines/docling/main.py`，它用 uv 管理的 CPython 3.13 建 venv（ADR-0071、ADR-0085）。不需要 Python 的路，是換一個不用 Python 的解析引擎。ADR-0130 第 12 項把引擎評估排在 0.1.0 之後；維護者把評估提前，**只做評估**，產品照舊：M4 收尾（0.1.0 這個里程碑，TOME 不發佈，ADR-0143）照舊用 docling 2.140.0（ADR-0143 第 8 項）。

第一個評估對象是 Xberg（原 Kreuzberg）：Rust 核心、MIT，版面模型是 ONNX，有 Node 綁定。2026-11-07 的書面調查把它列為候選，但沒有實測過，離線行為也沒驗證。

開工前的問題寫在共用筆記 `brief-055-questions.md`，維護者 2026-11-29 逐題回答（`brief-055-answers.md`）。開工前查到的事實（書面查證，2026-11-29）：

* npm 上的 `@xberg-io/xberg` 最新是 1.5.4，2026-11-25 21:33 UTC 上架。1.5.4 照 ADR-0077 要到 2026-12-09 才過 minor 的 14 天冷卻期，當時過了冷卻期的只有 1.3.10。
* npm 套件帶 SLSA provenance。1.5.4 的 provenance 記的 commit 是 `91e44fc3565cd9b0c908237bdcae3e86b3916973`；`v1.5.4` 這個 tag 在 2026-11-26 被往前移到 `4f230f104646366d77df39442093390af0f477b3`，兩者只差 `Package.swift` 一個檔。所以審查用 provenance 的 commit，不用 tag。
* Windows 與 Linux 的 Node 二進位檔編進去的功能不同：Linux 用 `full`，含 REST API、MCP 與 OpenTelemetry；Windows 用 `windows-target`，不含 OpenTelemetry。Linux 的 npm 套件另外附 `libheif.so.1` 與 `libde265.so.0`，授權是 LGPL-3.0-or-later。
* `xberg-native-pdf` 用 `include_bytes!` 無條件內嵌 DejaVu Sans 字型（`crates/xberg-native-pdf/src/fonts/bundled.rs`），PDF 功能兩個平台都有。
* Xberg 自己的 `cargo deny` 允許清單比 LC-1 寬：Zlib、Unicode-3.0、CDLA-Permissive-2.0、BSL-1.0、OpenSSL、NCSA 等。
* 引擎協定的 `setup.kind: none` 加 `prepare`，可以用 `tome engine add` 把 Node 寫的引擎裝進工作區，不用改 `src`（ADR-0085、`src/core/engine.ts`）。

## 決定

**評估的方法**（維護者 2026-11-29 選定）

1. **版本：用最新發佈的版本，不管冷卻期。**安裝當下的最新版是 1.5.4，釘死，之後不追新版。這是 ADR-0077 的例外，**只限這次評估的 `evals/xberg`**；之後要採用 Xberg，照常套冷卻期。
2. **授權：照 LC-1 嚴格判，當第一道門檻。**列出 Xberg 的 Node 版在 Linux 與 Windows 實際編進去的 Rust crate 與隨附元件，照 `tools/check-licenses.ts` 的判法：OR 取其一、AND 全部都要、看不懂的算不通過，TOME 自己綁套件的窄例外不適用。有一項不過，評估就停在這裡，不做量測。
   * 連進二進位檔的 crate（`cargo tree -e normal,no-proc-macro`）用主程式的白名單。只在建置時用到的（build script 的相依、proc-macro）不進二進位檔，比照開發相依，多收 `0BSD`、`BlueOak-1.0.0`、`CC-BY-4.0`。
   * 不是 crate 的元件：由 crate 帶進來的 C／C++ 函式庫（ONNX Runtime、Tesseract、Leptonica、libwpd、librevenge、boost）、npm 平台套件另外附的檔（libheif、libde265、libaom 等），以及原樣內嵌在 `.node` 裡的字型檔。授權照 Xberg 的 `THIRD_PARTY_LICENSES.md`。
   * 在 GitHub runner 上跑（`.github/workflows/xberg-eval.yml`），工具是 `evals/xberg/licenses.ts`。
3. **原生套件的審查寫進這份 ADR**，不加進 `tools/check-licenses.ts` 的審過清單：鎖定檔的 integrity、`npm audit signatures` 驗過的簽章與 provenance、各平台套件的檔案清單、授權，以及離線實測的結果。
4. **評估的東西放 `evals/xberg/`**，有自己的 `package.json` 與鎖定檔，不進主程式、不隨套件發佈、不加 Dependabot。評估結束後先留著；決定不採用，下一個回合刪掉。
5. **接法**：評估用的 `tome-engine/1` 轉接器輸出 `tome-ir/1` 的 `source` 頁，接 TOME 自己的組裝，裝在另一個 `TOME_HOME`，不動維護者的工作區與 `tome.yaml` 的引擎順序。另寫一支只印數字的比較工具。
6. **模型**：RT-DETR（Docling heron 的 ONNX 版）加 TATR 為主，OCR 關掉（0.1.0 只處理原生頁，ADR-0081）。PP-DocLayoutV3 只在 runner 的公開素材多跑一組當參考。
7. **在哪裡跑**：公開素材在 GitHub runner 上跑，ubuntu-24.04 與 windows-2025，只能手動觸發；維護者同意新增 `xberg-eval.yml`。手動觸發要先在預設分支上才能 dispatch，所以比照 ADR-0136 第 13 項，PR 上暫時加 `pull_request` 觸發、路徑只過濾這個檔，量完拿掉。維護者的書只在筆電上跑、只印數字，而且要等 runner 上的授權與離線都通過；斷網用 Windows 防火牆只擋評估專用的 `node.exe` 複本，加稽核（事件 5157）與 DNS Client 紀錄，指令由維護者在管理員 PowerShell 執行。
8. **通過的條件**：硬門檻是授權、離線（解析時對外連線的嘗試是 0 次，兩個平台都是，而且有對照組證明方法抓得到連線）、H-15 不輸 Docling（Creatures 70.0%、整份 60.8%，ADR-0136 第 13 項）、字元守恆的失敗頁不多於 Docling、鍛造 PDF 的檢查 Docling 過的 Xberg 也要過。區塊、角色、閱讀順序、表格、時間、記憶體與可重現性只報告，因為 Docling 不是正解。
9. **素材**：runner 用 `tests/forge` 的全部案例、ORC 內容文件與 ORC 授權定稿（`tests/fixtures/SOURCES.yaml`）；筆電用 #68283 鍛造的 PDF 與維護者的書。維護者書上的 Docling 基準用工作區已有的結果，版本不是 2.140.0 才重跑，重跑前先問。

**結果**

10. 授權審查：待 runner 的結果。

## 驗證

<!-- @assert-count target="evals/xberg/package.json" symbol="1.5.4" expected="1" reason="第 1 項：評估的 Xberg 釘死在 1.5.4" -->
<!-- @assert-count target="package.json" symbol="xberg" expected="0" reason="第 4 項：Xberg 不進主程式的相依" -->
<!-- @assert-count target=".github/workflows/xberg-eval.yml" symbol="--ignore-scripts" min="2" comments="include" reason="第 3 項：安裝不跑套件的腳本" -->
<!-- @assert-count target="evals/xberg/licenses.ts" symbol="fetch(" expected="0" comments="include" reason="第 2 項：授權審查的工具不連網" -->

## 後果

評估多了一個不屬於產品的資料夾與一個手動觸發的 workflow。授權照 LC-1 嚴格判，Xberg 只要帶了一個白名單外的元件就不會進到量測，量測的數字也就不會有。

## 替代方案

**開發用 1.3.10、量測等 1.5.4 過冷卻期**：照 ADR-0077，但要等到 12-09；維護者選不等。**授權只記錄、採用時再判**：可以先看到數字，但不符合 LC-1 的引擎量了也用不了；維護者選先判。**只做比較工具**：量不到 H-15；否決。**評估的 Xberg 當根目錄的開發相依**：主程式的鎖定檔多一個 130 MB 的原生套件；否決。**全部在筆電上跑**：ORC 303 頁兩個引擎各跑一次會長時間吃滿所有核心；否決。

## Open Questions

- [ ] 授權審查的結果（第 10 項）。
