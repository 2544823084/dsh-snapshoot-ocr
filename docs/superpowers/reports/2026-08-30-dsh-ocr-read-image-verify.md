# dsh-ocr-read-image 验证报告

日期：2026-08-30  
Change：`dsh-ocr-read-image`  
分支：`feature/20260830/dsh-ocr-read-image`  
`verify_mode`：full  
`review_mode`：standard（最终轻量审查 + 一轮修复复查 CLEAN）

## 规模

- 任务 13（> 3）
- delta spec 能力 3（`image-source` / `local-analyze` / `read-image-tool`）
- `a87780de`..`HEAD` 变更文件 57（> 4）
- 判定：full

## Dirty worktree

| 路径 | 归因 |
| --- | --- |
| `openspec/changes/dsh-ocr-read-image/.comet.yaml` | verify 阶段守卫写入（`phase=verify`、`verify_mode=full`），本阶段产物 |
| `openspec/changes/dsh-ocr-auto-glance/` | 不属于本 change；后续独立 change，保留不处理、不提交 |

## 完整验证（7 项）

`openspec-verify-change` 技能未安装；按 `comet-verify` 2b 清单对照 proposal / design.md / Design Doc / delta spec 与实现。

| # | 检查 | 结果 |
| --- | --- | --- |
| 1 | tasks.md 全部 `[x]` | PASS（`grep -c '\- \[ \]'` = 0） |
| 2 | 实现符合 change `design.md` | PASS：单包、领域核无 Cordis、`apply` 只注册 Settings + `read_image`、WASM CPU 懒加载、SHA-256 LRU 32、错误为字符串 |
| 3 | 实现符合 Design Doc | PASS：`docs/superpowers/specs/2026-08-30-dsh-ocr-read-image-design.md` 管线与文件布局一致；无 sharp、无拦截器 |
| 4 | 能力规格场景 | PASS：见下表；`pipeline.test.ts` 无 `models/` 时 skip（3），不失败 |
| 5 | proposal 目标 | PASS：骨架、图片源、本地 ONNX 管线、`read_image`、失败不崩对话；不含 auto-glance 拦截器 |
| 6 | delta spec 与 design doc | PASS（已记录接受项）：`AnalyzeResult.truncated` 字段存在但恒 false，截断在 `writeFull`；standard 审查 Minor 2 已接受 |
| 7 | Design Doc 可定位 | PASS：`design_doc` 指向上述文件且存在 |

### 能力场景对照（摘要）

- **image-source**：恰好一个定位符、允许类型、缺失/超限、附件过期 — `test/image-source-*.test.ts`、`test/read-image.test.ts`、`test/read-image-errors.test.ts`
- **local-analyze**：假推理双成功/单侧失败/无字/超时取消、缓存仅双成功、缺模型引擎未就绪、GIF 第一帧 — `test/analyze.test.ts`、`test/cache.test.ts`、`test/ort-runtime.test.ts`、`test/decode.test.ts`
- **read-image-tool**：注册、flag 回落、全文/框/不编造表/截断、Settings 即时、`modelDir` 延迟、错误字符串 — `test/read-image*.test.ts`、`test/write-full.test.ts`、`test/settings.test.ts`

## 构建与测试（本阶段新鲜跑）

命令：`pnpm test`（`vitest run`）

```
Test Files  14 passed | 1 skipped (15)
Tests       64 passed | 3 skipped (67)
exit code   0
```

跳过：`test/pipeline.test.ts` 三例（无 `models/`，符合「不自动下载、无模型时 skip」）。

## 安全抽查

- 无硬编码密钥 / token
- `maxFileBytes` 限制压缩体积；解码前 `MAX_DECODE_PIXELS`（16MP）拒绝声明超大图
- 路径按真实文件系统校验；附件只走窄 `AttachmentStore`
- 领域核未 `import '@deepseek-ai/cordis'`

## 审查

- 最终轻量审查：0 Critical / 2 Important / 3 Minor
- 修复 `09c3c8b`：OCR `ceil` 对齐、解码像素上限、损坏图「无法解码图片」
- 复查：I1/I2 CLOSED，CLEAN
- 接受：Minor 2（`truncated` 恒 false）、Minor 3（`setModelDir` 未 `release()`）— 已记入 `tasks.md` HTML 注释

## 结论

验证检查通过，等待用户选择分支处理方式后才能写入 `branch_status: handled` 并运行 `comet-guard verify --apply`。

## 分支处理

用户选择：本地合并回 `main`。基线分支：`main`。
