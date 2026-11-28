---
status: archived
date: 2026-11-29
type: feature
wave: 56
affectedFiles:
  - .github/workflows/xberg-eval.yml
  - briefs/**
  - docs/WHITEPAPER.md
  - docs/adr/**
  - evals/**
  - tests/evals/**
protectedFiles:
  - .github/workflows/engine.yml
  - .github/workflows/h15.yml
  - .github/workflows/mutation-lines.yml
  - .github/workflows/mutation.yml
  - .github/workflows/specs.yml
  - .github/workflows/test.yml
  - .github/dependabot.yml
  - .spec-brief.json
  - .spec-graph.json
  - .spec-guard.json
  - .spec-harness.json
  - CLAUDE.md
  - CONTRIBUTING.md
  - README.md
  - README.en.md
  - engines/**
  - languages/**
  - package-lock.json
  - package.json
  - prompts/**
  - providers/**
  - schemas/**
  - src/**
  - systems/**
  - tools/**
  - tsconfig.json
  - vitest.config.ts
integrity: sha256-d7a947515afecf61b8c6a6d9424b7da4b6deae2aa65e49c50fc4d0e988f60d58
---

<!-- spec-brief:banner -->
> **Archived 2026-11-28.**
> Merged in pull request [#108](https://github.com/tome-trpg/tome/pull/108).
> Recorded at commit `bf3fcec`: 19 files changed, +3001 −0.
> The body below describes the tree before execution and is not maintained.
<!-- /spec-brief:banner -->

# 055 — Xberg 解析引擎評估

## Intent

這個回合結束時，維護者手上有一份 ADR-0144「Xberg 解析引擎評估」，可以據此決定 TOME 要不要改用不需要 Python 的解析引擎 Xberg（原 Kreuzberg，Rust 核心，有 Node 綁定）。維護者 2026-11-29 決定筆電上要完全移除 Python，TOME 唯一的 Python 是 Docling 轉接器，方案 C 是換成不需要 Python 的引擎。評估照維護者 2026-11-29 的回答（共用筆記 `brief-055-answers.md`）依序過四關：

1. **授權**：在 GitHub runner 上列出 Xberg 1.5.4 的 Node 版在 Windows 與 Linux 實際編進去的 Rust crate 與隨附元件，先照 LC-1 與 `tools/check-licenses.ts` 的判法嚴格判。2026-11-29 的結果是兩個平台都不過（ADR-0144 第 10 項）；維護者看過結果，決定改用 ADR-0016 第 2 項對獨立行程引擎的規則判，評估繼續，Linux 套件的 LGPL 留到採用時決定（ADR-0144 第 12 項）。引擎規則有一項不過，評估就停在這裡。
2. **離線**：解析時對外連線的嘗試是 0 次，兩個平台都用實測證明，而且要有證明方法抓得到連線的對照組（ADR-0039）。
3. **量測**：以 Docling 2.140.0 為基準，在 runner 的公開素材上量 H-15、字元守恆、鍛造 PDF、區塊、角色、閱讀順序、表格、時間、記憶體與可重現性。
4. **維護者的書**：在筆電上只印數字，先估時間再問。

評估用的東西都放在 `evals/xberg/`，有自己的鎖定檔，透過 `tome-engine/1` 接 TOME 自己的組裝，不改產品。`evals/xberg/package.json` 唯一的相依 `@xberg-io/xberg` 1.5.4 就是被評估的對象，不是給 TOME 用的程式；它不進根目錄的 `package.json`，審查方式見 ADR-0144 第 3 項。

## Negative Scope

* 不改產品：`src/**`、`engines/**`（包括 `engines/docling/**`）、產品預設值、`tome.yaml` 的引擎順序、根目錄的 `package.json` 與 `package-lock.json`。M4 收尾（0.1.0 這個里程碑，TOME 不發佈，ADR-0143）照舊用 docling 2.140.0。
* 不決定要不要採用 Xberg。採用是另一個回合與 ADR。
* 不碰 brief 049、050 與它們的共用筆記，也不碰 049 會改的 `README.md`、`CONTRIBUTING.md`、白皮書附錄 B、`systems/d100-orc/NOTICE`。白皮書只加 §9.1 的 ADR-0144 索引列。
* repo、runner 與 artifact 都不放任何商業書的內容。維護者的書只在筆電上跑，只印數字，公開文件不寫書名。
* 引擎規則不過時不做量測。筆電上只在合成 PDF 上跑 Xberg 來開發轉接器，維護者的書要等 runner 上的離線實測通過。
* 不在筆電上跑長時間、吃滿所有核心的工作，要先問。
* 不用 Python。

## Not Empowered

* 上面 `protectedFiles` 的全部檔案。
* `.github/workflows/` 只能新增 `xberg-eval.yml`（維護者 2026-11-29 同意）。暫時加的 `pull_request` 觸發量完要拿掉。
* LC-1 的白名單、ADR-0016 第 2 項的引擎規則與 ADR-0083 的例外：不過時只回報，不自己開例外，也不自己決定 LGPL 算不算「GPL 類」。
* 冷卻期：維護者同意只有這次評估的 Xberg 不套 ADR-0077，其他相依照舊。

## Invariants

- [x] `npm run spec`、`npm run typecheck`、`npm test`、`npm run licenses` 在本機都通過
- [x] `evals/xberg` 的 Xberg 釘死版本，安裝一律 `--ignore-scripts`
- [x] 授權審查的結果寫進 ADR-0144，含判法、各平台的 crate 數與不過的項目
- [x] runner 上傳的 artifact 只有數字與公開軟體的名稱，沒有任何書本文字（鍛造檢查的失敗訊息只有合成 PDF 的文字）
- [x] `xberg-eval.yml` 的暫時 `pull_request` 觸發在合併前拿掉
- [x] CI 第一次跑就通過，沒有靠重跑
- [x] 結束前跑 `npx --no-install @spec-family/spec-harness audit`

## Acceptance Criteria

- [x] 授權：Windows 與 Linux 的 Node 版各自列出 crate 與隨附元件，照 LC-1 判完，結果寫進 ADR-0144（第 10、11 項；LC-1 不過，維護者改用引擎規則，第 12 項）
- [x] 授權通過時：兩個平台的離線實測有結果，對照組證明方法抓得到連線，結果先回報 Manager（第 13 項）
- [x] 授權通過時：runner 上的量測照 `brief-055-answers.md` 的門檻判定，數字寫進 ADR-0144（第 15、16 項）
- [x] 授權通過時：維護者的書在筆電上量完，或維護者決定不量（維護者 2026-11-29 決定不量，ADR-0144 第 17 項）

- [x] ADR-0144 寫明建議，交維護者決定；白皮書 §9.1 加索引列
