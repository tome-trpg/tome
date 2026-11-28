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

10. **授權審查：兩個平台都不過。照第 2 項，評估停在這裡，不做離線實測與量測，筆電上也沒有安裝 Xberg。**（成熟度：已量測，一次。`xberg-eval` 的 run 46180081954，PR 108 的 head `21b78a8`，attempt 1，成功。）

    | 平台 | 連進二進位檔的 crate | 只在建置時用的 crate | 隨附元件 | 不過 |
    | :--- | ---: | ---: | ---: | ---: |
    | Windows x64 | 659 | 95 | 9 | 51 |
    | Linux x64（glibc） | 658 | 94 | 13 | 54 |

    不過的項目，依授權分：

    * **連進二進位檔的 crate**，兩個平台相同的部分：
      * Unicode-3.0：ICU4X 的 21 個 crate（`icu_normalizer`、`icu_properties`、`icu_segmenter`、`zerovec`、`yoke` 等）；另有 3 個是 `(MIT OR Apache-2.0) AND Unicode-3.0`（`unicode-ident`、`unicode-normalization`、`unicode-properties`），1 個是 `AND Unicode-DFS-2016`（`finl_unicode`）。
      * Zlib：6 個（`foldhash` 兩個版本、`zlib-rs`、`konst`、`const_panic`、`typewit`）。
      * 其他各 1 個：BSL-1.0（`xxhash-rust`）、bzip2-1.0.6（`libbz2-rs-sys`）、CDLA-Permissive-2.0（`webpki-roots`）、MIT-0（`borrow-or-share`）、CC0-1.0（`notify`）；`ppmd-rust` 只能選 CC0-1.0 或 MIT-0，`roman-numerals-rs` 只能選 0BSD 或 CC0-1.0。
    * **隨附元件**：
      * DejaVu Sans 與 DejaVu Sans Bold 兩個字型檔原樣內嵌在兩個平台的 `.node` 裡（Bitstream-Vera）。工具比對字型檔開頭 64 KiB，兩個平台都找到。Noto Emoji 與 Droid Sans Fallback 沒有內嵌。
      * WordPerfect 模組帶的 boost 標頭（BSL-1.0），兩個平台都有。
      * Linux 的 npm 套件另外附 `libheif.so.1` 與 `libde265.so.0`（LGPL-3.0-or-later）。
    * **只在建置時用的 crate**：Unicode-3.0 的 3 個 derive crate、Zlib 1 個（`konst_proc_macros`）、CC0-1.0 1 個（`tiny-keccak`）。
    * **判法本身造成、人工看可能會過的**，不影響結論：
      * 運算式裡有 `WITH`（`Apache-2.0 WITH LLVM-exception`），`tools/check-licenses.ts` 讀不懂，照「看不懂的算不過」：`blake3`、`rustix`、`linux-raw-sys` 都可以改選 Apache-2.0 或 MIT；`target-lexicon` 只在 Linux 建置時用。
      * 沒有 SPDX 授權欄位、只附授權檔的 `model2vec-rs` 與 `nom-exif`（crates.io 標 non-standard），沒有人工讀。
      * 這些都拿掉，Windows 仍有 46 項、Linux 仍有 48 項不過。
    * 除了沒有人工讀的那兩個 crate，Windows 不過的都是沒有 copyleft 的授權；copyleft 只有 Linux 的 libheif 與 libde265。

11. **原生套件的審查**（第 3 項）：
    * 兩個平台的套件都通過 `npm audit signatures`。provenance 記的建置是 `xberg-io/xberg` 的 `.github/workflows/publish.yaml`、`refs/tags/v1.5.4`、commit `91e44fc3565cd9b0c908237bdcae3e86b3916973`，兩個平台相同。
    * **provenance 的 commit 跟現在的 `v1.5.4` tag 不一致**：npm 套件是 2026-11-25 從 `91e44fc`（`chore(release): 1.5.4`）建的；tag 在 2026-11-26 被往前移到 `4f230f104646366d77df39442093390af0f477b3`（`chore(swift): update Package.swift with checksum for v1.5.4`），兩者只差 `Package.swift` 一個檔（GitHub compare API，2026-11-29）。審查與 `cargo tree` 都用 provenance 的 commit，不用 tag。之後要採用時，tag 會被移動這件事也要算進去：釘版本要釘 commit 或套件的 integrity，不能只看 tag。
    * Windows 套件：`xberg-node.win32-x64-msvc.node`、`onnxruntime.dll`、`onnxruntime_providers_shared.dll`、`LICENSE`、`README.md`、`THIRD_PARTY_LICENSES.md`、`package.json`。
    * Linux 套件：`xberg-node.linux-x64-gnu.node`、`libonnxruntime.so.1`、`libheif.so.1`、`libde265.so.0`、`libaom.so.3`、Tesseract 與 Leptonica 的授權檔、`LICENSE`、`THIRD_PARTY_LICENSES.md`、`package.json`。
    * Linux 的 crate 清單有 `xberg-pdfium-render`，但套件沒有附 PDFium 的函式庫，要執行時才載入。離線實測要看它會不會在執行時下載。

**看到結果之後的決定**（維護者 2026-11-29）

12. **修改第 2 項：授權改用 ADR-0016 第 2 項對獨立行程引擎的規則判，評估繼續。**AGPL、GPL、非商業、OpenRAIL 類的元件不收；白名單外的寬鬆授權記錄下來，不擋評估。第 10 項的 LC-1 結果照留，當作紀錄。
    * 維護者 2026-11-29 在問題介面選了「改用引擎規則續評 (建議)」，在 Manager session 裡也選了「用引擎規則繼續 (建議)」。後續兩題選了「兩個平台照評，採用時再定 (Recommended)」與「ADR-0144 第 12 項 (Recommended)」。
    * 理由：LC-1 的白名單管的是主程式同一個行程的相依（ADR-0016 第 1 項）。Docling 的環境本來就帶著聲明過的專有元件 Intel oneMKL（ADR-0087），引擎從來沒有用 LC-1 的白名單判過。
    * **LGPL 留到採用時決定**：Linux 套件的 libheif 與 libde265 是 LGPL-3.0-or-later，ADR-0016 第 2 項沒有寫明 LGPL 算不算「GPL 類」。評估照樣跑兩個平台：評估不散布 Xberg（TOME 不發佈，ADR-0143；套件從 Xberg 自己的 npm 安裝），Linux runner 上的離線實測也最確實。
    * 沒有 SPDX 授權欄位的 `model2vec-rs` 0.5.0 與 `nom-exif` 3.8.0，人工讀過授權檔（docs.rs 上該版本的原始碼），兩個都是 MIT。
    * 這個決定記在這份 ADR，不另開一份：這份 ADR 還沒合併，也是同一個回合。
    * 引擎規則的結果（同一個 run 46183718650）：兩個平台都過，沒有 fail、沒有 review；Linux 的 libheif、libde265 列為留待決定。

13. **離線實測：兩個平台都通過。**（成熟度：已驗證，一次。`xberg-eval` 的 run 46183718650，PR 108 的 head `ad4b76b`，attempt 1，成功。限 GitHub runner、合成 PDF 與 ORC 內容文件、Xberg 1.5.4。）
    * 安裝：`tome engine add evals/xberg` 時 `--prepare` 下載 RT-DETR 與 TATR，兩個檔的 SHA-256 跟 `model_manager.rs` 釘的相同。這是唯一連網的一步。
    * **Linux**（ubuntu-24.04）：在沒有網路的 namespace 裡用 strace 記下整個行程樹的 `socket`、`connect`、`sendto`、`sendmsg`。

      | 紀錄 | 對外 | DNS | 本機迴路 | 開過的 AF_INET socket | 判定 |
      | :--- | ---: | ---: | ---: | ---: | :--- |
      | `tome extract`：鍛造 blocks（2 頁） | 0 | 0 | 0 | 0 | 通過 |
      | `tome extract`：鍛造 layout（3 頁） | 0 | 0 | 0 | 0 | 通過 |
      | `tome extract`：ORC 內容文件（303 頁） | 0 | 0 | 0 | 0 | 通過 |
      | 不經 TOME、不設離線的環境變數，直接跑轉接器（鍛造 blocks） | 0 | 0 | 0 | 0 | 通過 |
      | 對照：一行 `fetch('https://huggingface.co')` | 0 | 4 | 0 | 4 | 抓到 |
      | 對照：模型快取是空的 Xberg | 0 | 12 | 0 | 12 | 抓到 |

      對照組的 DNS 查詢都送往本機的 `127.0.0.53`，在沒有網路的 namespace 裡失敗。解析時在 `$HOME`、`/root`、`/tmp` 沒有寫任何新檔，只有 runner 自己的紀錄。
    * **Windows**（windows-2025）：輸出封鎖規則只擋評估用的 `node.exe` 複本，TOME 與它叫起來的引擎都用這個複本，稽核事件 5156、5157 依時間分段。

      | 階段 | 擋下（5157） | 放行（5156） | 本機迴路 | 判定 |
      | :--- | ---: | ---: | ---: | :--- |
      | `tome extract`：鍛造 blocks、layout 與 ORC 內容文件 | 0 | 0 | 0 | 通過 |
      | 對照：一行 `fetch` | 4 | 0 | 0 | 抓到 |
      | 對照：模型快取是空的 Xberg | 12 | 0 | 0 | 抓到 |

      對照組擋下的都是連往 `3.167.112.*:443`，DNS Client 紀錄裡也查了 `huggingface.co`。解析那一段的 DNS 查詢全來自別的行程（系統、runner 與映像裡的 Firefox），沒有 `huggingface.co`。
    * **遙測**：Linux 的 Node 二進位檔編進了 OpenTelemetry，但解析時連本機的 4317、4318 埠也沒有嘗試，整段沒有開過任何 AF_INET socket。Windows 的沒有編進 OpenTelemetry。
    * **還沒驗的**：PDFium 只在 Linux 的 crate 清單裡，npm 套件沒有附它的函式庫，這次解析沒有觸發下載，執行時會不會用到沒有查。筆電上的實測要等維護者建防火牆規則（第 7 項）。

14. **量測前修好的轉接器問題：ORC 內容文件的字元守恆。**
    * 第一次離線實測同時組裝了文件：Linux 303 頁裡 22 頁通過、281 頁失敗，Windows 26 頁通過、277 頁失敗；鍛造的 blocks、layout 都通過。
    * 原因（2026-11-29 在筆電上用 ORC 第 21 到 30 頁查，這份是公開素材）：每頁都缺同樣的 45 個字母，是頁尾的「Basic Roleplaying ORC Content Document」與「Chaosium, Inc.」。Xberg 預設會拿掉頁首、頁尾與每頁重複的文字，字元守恆卻看整頁（S-14），Docling 的轉接器則把它們輸出成 `furniture`。鍛造的 PDF 只有兩、三頁，沒有觸發重複文字的過濾。
    * 修法：轉接器用 Xberg 的 `contentFilter` 留下頁首、頁尾、註腳、浮水印與重複的文字。Xberg 仍把它們標成頁首或頁尾層，轉接器照樣輸出成 `furniture`。
    * 同時看到的：Xberg 1.5.4 的許多標題沒有框，文件結構、逐元素輸出與 hierarchy 都沒有。整頁大的框會打亂組裝的閱讀順序與邊欄判斷，轉接器改成先找上層節點的框，找不到就放在下一個節點的正上方（查的那 10 頁有 50 個標題都是這樣估的）。這是轉接器的補救，量測時另外記估了幾個。
    * 修好之後（run 46189096067，head `5a78169`，attempt 1）：ORC 303 頁兩個平台都是 302 頁通過、1 頁失敗；離線實測照樣通過，對照組照樣抓到。
    * 還看到 Xberg 自己的缺字：ORC 第 30 頁把行首的「(Physics)」「(Biology)」當成清單編號拿掉，少了 14 個字母，在門檻以內。
    * 模型不在、又設了 `HF_HUB_OFFLINE` 時，Xberg 會跳過版面模型照樣跑完，不報錯（筆電上用空的快取試過）。所以轉接器執行前一定先驗模型的 SHA-256。
    * 解析時間受 strace 與稽核影響，不算量測：ORC 在 Linux 234 到 392 秒、Windows 355 到 361 秒。

15. **量測：Xberg 1.5.4 沒有達到 Docling 的數字。**（成熟度：已量測，兩次。`xberg-eval` 的 `measure` job：第一輪 run 46190504947，head `ac9c8b6`；第二輪 run 46194595156，head `0553a5c`，修好鍛造檢查的跑法後重跑。兩輪都是 attempt 1、成功，ubuntu-24.04 的 GitHub runner，CPU。三組設定各用自己的工作區解析同一批公開素材：Docling 2.140.0、Xberg 加 RT-DETR、Xberg 加 PP-DocLayoutV3。下面的表除了另外註明，都是第一輪的數字。）
    * **H-15**（Creatures 第 262 到 303 頁／整份，數值塊的單位有多少整塊欄位化）：

      | 設定 | Creatures | 整份 | 原樣保留 |
      | :--- | :--- | :--- | ---: |
      | Docling 2.140.0（兩輪相同） | 233／333（70.0%） | 234／385（60.8%） | 0 |
      | Xberg + RT-DETR，第一輪 | 150／280（53.6%） | 150／331（45.3%） | 2 |
      | Xberg + RT-DETR，第二輪 | 150／284（52.8%） | 150／335（44.8%） | 6 |
      | Xberg + PP-DocLayoutV3，第一輪 | 150／289（51.9%） | 150／340（44.1%） | 10 |
      | Xberg + PP-DocLayoutV3，第二輪 | 150／295（50.8%） | 150／346（43.4%） | 16 |

      Docling 在 runner 上兩輪都重現了 ADR-0136 的基準，一個單位都沒差。Xberg 判到的數值塊比較少（Creatures 280 到 284 對 333），欄位化的也少。原因沒有查：可能是 Xberg 把數值塊切成跟 Docling 不同的區塊，讓 `d100-orc` 的偵測或欄位化對不上。
    * **Xberg 在不同的 runner 上結果不同**：同一個 job 裡直接跑轉接器兩次，303 頁的 source 頁雜湊全部相同；但兩輪 run（不同的 runner 機器）之間，Xberg 的表格數（197 對 182）、失敗頁、H-15 都不一樣，Docling 的 H-15 兩輪相同。可能是 ONNX Runtime 在不同的 CPU 上算出略有不同的浮點數，讓版面判斷翻轉；原因沒有查證。
    * **字元守恆**（失敗的頁數）：鍛造的 blocks、layout 與 ORC 授權定稿（5 頁），三組兩輪都全部通過。ORC 內容文件 303 頁：

      | 設定 | 第一輪 | 第二輪 |
      | :--- | :--- | :--- |
      | Docling 2.140.0 | 0 頁 | 0 頁 |
      | Xberg + RT-DETR | 1 頁（第 130 頁，3,048 個字母缺 47 個） | 4 頁（第 130、197、201、301 頁） |
      | Xberg + PP-DocLayoutV3 | 3 頁（第 130、198、226 頁） | 4 頁（第 130、197、226、265 頁） |
    * **跟 Docling 比**（ORC 內容文件，`evals/xberg/compare.ts`，用 `content_hash` 配對區塊；Docling 不是正解，只報告）：

      | 項目 | Xberg + RT-DETR | Xberg + PP-DocLayoutV3 |
      | :--- | :--- | :--- |
      | 區塊數（Docling 7,150） | 6,021 | 5,999 |
      | 文字一模一樣的區塊 | 4,284（Docling 的 59.9%、Xberg 的 71.2%） | 4,272（59.7%、71.2%） |
      | 配對到的區塊，角色相同 | 83.2% | 83.1% |
      | 配對到的區塊，`flow` 相同 | 100% | 100% |
      | 閱讀順序（兩邊都通過的頁，配對到至少 3 塊） | 289 頁，Kendall tau 中位數 1.000，99.0% 的頁順序完全相同 | 287 頁，1.000，99.0% |
      | 表格（Docling 199） | 197 張；同頁、框重疊 0.5 以上的 132 張；其中列數與欄數相同的 21 張，同格文字相同的 36.7% | 184 張；117；17；33.1% |

      閱讀順序幾乎一樣，是因為組裝會自己重排（白皮書 §5.2 第 4 步）。表格的差別最大：重疊得上的 132 張裡，只有 21 張的格線跟 Docling 一樣。
    * **時間與記憶體**（GNU time 量整個 `tome extract`，含啟動與載入模型；RSS 是 TOME 與引擎裡較大的那個）：

      | 素材 | Docling | Xberg + RT-DETR | Xberg + PP-DocLayoutV3 |
      | :--- | :--- | :--- | :--- |
      | ORC 內容文件（303 頁），第一輪 | 978 秒，2,519 MB | 283 秒，2,896 MB | 401 秒，3,480 MB |
      | ORC 內容文件（303 頁），第二輪 | 606 秒，2,622 MB | 244 秒，2,902 MB | 314 秒，3,495 MB |
      | ORC 授權定稿（5 頁） | 13.3 秒，1,391 MB | 6.4 秒，895 MB | 8.4 秒，1,471 MB |
      | 鍛造 blocks（2 頁） | 17.7 秒，1,341 MB | 3.5 秒，668 MB | 4.3 秒，1,367 MB |

      Xberg 比 Docling 快約 2.5 到 3.5 倍（兩輪的 runner 速度不同），大文件的峰值記憶體多約 11% 到 15%。
    * **可重現**：同一份 ORC 直接跑轉接器兩次，303 頁的 source 頁雜湊全部相同。
    * **轉接器的補救**：ORC 有 996 到 997 個節點沒有框，都用前後節點估了框，沒有一個退回整頁；沒有跨頁的節點。
    * **鍛造 PDF 的檢查**（第二輪；第一輪的跑法有錯，三組連 Docling 都失敗：同一個工作區已經用別的書名加過同一份 PDF，TOME 沿用了原本的書名，測試找不到自己的書，第二輪改用全新的工作區）：

      | 設定 | blocks（source 頁、字都在、4×4 表格） | layout（組裝後的閱讀順序、邊欄、首字放大、跨頁表格） |
      | :--- | :--- | :--- |
      | Docling 2.140.0 | 通過 | 通過 |
      | Xberg + RT-DETR | 通過 | **不過**：正文的順序錯，右欄開頭排在左欄的「travellers」前面 |
      | Xberg + PP-DocLayoutV3 | 通過 | **不過**：第一頁的正文沒有接成一段，有一段找不到 |

      RT-DETR 那組的原因在筆電上看過：Xberg 把邊欄上方的左右兩欄合成一個全寬的段落（框從 x=54 到 553），`pdfOptions.readingOrder` 開關都一樣。

16. **照第 8 項的門檻判定**：

    | 門檻 | 結果 |
    | :--- | :--- |
    | 授權（引擎規則，第 12 項） | 通過 |
    | 離線（第 13 項） | 通過 |
    | H-15 不輸 Docling | **不過**：Creatures 52.8% 到 53.6% 對 70.0%，整份 44.8% 到 45.3% 對 60.8% |
    | 字元守恆的失敗頁不多於 Docling | **不過**：ORC 1 到 4 頁對 0 頁 |
    | 鍛造 PDF 的檢查 Docling 過的都要過 | **不過**：layout 的閱讀順序 |

    三道硬門檻不過，所以照第 8 項的結論寫法，**建議不採用 Xberg 1.5.4**。Xberg 快很多、離線也乾淨，但數值塊的涵蓋率少了約 16 個百分點，表格的格線大多跟 Docling 不同，雙欄的切法也比較弱，這幾項正是 TOME 翻譯規則書要靠的；結果還會隨機器變動。
    * 移除 Python 回到方案 A（只留 uv 管理的 CPython）或方案 B（容器），由維護者決定。
    * 評估的 workflow 與轉接器照第 4 項留著；Xberg 之後的版本如果改善了表格與數值塊的切法，可以用同一套重量。

17. **修改第 7、9 項：不在筆電上量維護者的書，評估到此收尾。**維護者 2026-11-29 看過第 15、16 項，在問題介面選了「不量，直接收尾 (建議)」。公開素材已經有兩道硬門檻不過，維護者的書改變不了結論；也就不用建防火牆規則、不佔筆電的時間。筆電上只在開發時用合成 PDF 與 ORC 的 10 頁跑過 Xberg。

## 驗證

<!-- @assert-count target="evals/xberg/package.json" symbol="1.5.4" expected="1" reason="第 1 項：評估的 Xberg 釘死在 1.5.4" -->
<!-- @assert-count target="package.json" symbol="xberg" expected="0" reason="第 4 項：Xberg 不進主程式的相依" -->
<!-- @assert-count target=".github/workflows/xberg-eval.yml" symbol="--ignore-scripts" min="2" comments="include" reason="第 3 項：安裝不跑套件的腳本" -->
<!-- @assert-count target="evals/xberg/licenses.ts" symbol="fetch(" expected="0" comments="include" reason="第 2 項：授權審查的工具不連網" -->
<!-- @assert-count target="evals/xberg/compare.ts" symbol="fetch(" expected="0" comments="include" reason="第 8 項：比較工具不連網，維護者的書也能用" -->
<!-- @assert-count target="evals/xberg/main.ts" symbol="missingModels(manifest.data_dir)" expected="1" reason="第 14 項：執行前先驗模型，模型不在時 Xberg 會靜默跳過版面模型" -->
<!-- @assert-count target=".github/workflows/xberg-eval.yml" symbol="pull_request" expected="0" comments="include" reason="第 7 項：量完之後只能手動觸發，暫時的觸發已經拿掉" -->

## 後果

評估多了一個不屬於產品的資料夾與一個手動觸發的 workflow。產品沒有改：預設引擎仍是 Docling 2.140.0。

Xberg 1.5.4 照 LC-1 嚴格判不過，照 ADR-0016 第 2 項的引擎規則判通過；離線乾淨，比 Docling 快約 2.5 到 3.5 倍，但 H-15、字元守恆與鍛造檢查三道門檻都不過，表格的格線大多跟 Docling 不同，結果還會隨 runner 機器變動。照這些數字，Xberg 1.5.4 還不能取代 Docling，移除 Python 要回到方案 A 或方案 B，由維護者另外決定。

Xberg 的預建套件是固定的，TOME 拿掉不了裡面的 ICU4X 或內嵌的字型；要採用時，LC-1 外的寬鬆授權與 Linux 套件的 LGPL 都要先由維護者決定。`evals/xberg/` 與 `xberg-eval.yml` 留著，換 Xberg 的版本可以重量，只要改 `evals/xberg/package.json` 的版本，並照新版本的 `model_manager.rs` 更新轉接器釘的模型。

## 替代方案

**開發用 1.3.10、量測等 1.5.4 過冷卻期**：照 ADR-0077，但要等到 12-09；維護者選不等。**授權只記錄、採用時再判**：可以先看到數字，但不符合 LC-1 的引擎量了也用不了；維護者選先判。**只做比較工具**：量不到 H-15；否決。**評估的 Xberg 當根目錄的開發相依**：主程式的鎖定檔多一個 130 MB 的原生套件；否決。**全部在筆電上跑**：ORC 303 頁兩個引擎各跑一次會長時間吃滿所有核心；否決。

## Open Questions

- [x] 要不要繼續評估 Xberg。維護者 2026-11-29 決定改用 ADR-0016 第 2 項的引擎規則判，繼續評估（第 12 項）。
- [ ] Linux 套件的 LGPL-3.0 libheif 與 libde265 能不能接受，採用時決定（第 12 項）。
