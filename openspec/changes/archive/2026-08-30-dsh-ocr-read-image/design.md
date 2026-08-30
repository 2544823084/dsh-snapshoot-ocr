## Context

仓库几乎为空，只有已确认的 Superpowers 设计规格。见 `proposal.md` 的 Why。本 change 只做「工具拉全文」半边；自动摘要拦截器留给 `dsh-ocr-auto-glance`，但模块边界必须让后者能直接复用同一套 `analyze` 与缓存。

最低兼容：dsh 0.1.x 插件模型（`defineTool` / `ctx.tools`、Schemastery、Settings）。包名与仓库名：`dsh-snapshoot-ocr`。

## Goals / Non-Goals

**Goals:**

- 插件壳、图片源、ONNX 运行时、读图管线、全文写出器、进程内缓存、`read_image` 一次成型。
- 领域逻辑可在不启动完整 dsh 的情况下单测。
- 后续 change 只需挂拦截器，不得再复制推理或缓存。

**Non-Goals:**

- 不实现贴图自动摘要（`autoGlance` 可先占配置位，本 change 不注册拦截器）。
- 不把原图发给多模态或云端视觉 API。
- 第一版不做 PDF/Office，不默认 WebGPU/WebGL。

## Decisions

### 1. 标准 dsh bundle，而不是独立 MCP

选用 `apply(ctx)` + `ctx.tools.register(defineTool(...))` + `dsh.bundle.patch`。备选 MCP/Cursor 扩展被否，因为宿主是 dsh。

### 2. 领域层与插件壳分离

`src/engine/`、`src/image-source.ts`、`src/cache.ts`、`src/writers/full.ts` 不依赖 Cordis。`src/tools/read-image.ts` 与 `src/index.ts` 只做注册和配置映射。这样单测不必起 dsh，后续拦截器也能直接调用 `analyze`。

### 3. `onnxruntime-web` WASM CPU，会话懒加载

选用 `onnxruntime-web` 的 WASM 入口，固定 CPU。描述与 OCR 各持自己的 `InferenceSession`，首次推理时加载，按 `modelDir` 读本地 `.onnx`。备选：`onnxruntime-node`（绑原生二进制，和「不另装可执行文件」冲突更小但不是用户已选定的 web/WASM 路线）；WebGPU（第一版不做默认后端）。

OCR：PP-OCRv4 检测 → 上到下、左到右排序 → 识别。描述：BLIP 结构 encoder-decoder；若权重只出英文，用「画面描述：」前缀保留原文。两侧并行；只缓存双成功结果。

### 4. 缓存键是内容 SHA-256

避免同路径文件被换掉后读到旧结果。进程内 LRU 最多 32 条。超时、取消、单侧成功不写缓存。

### 5. 工具输出是规范字符串

`read_image` 的 `output.schema` 用 string，`execute` 返回全文或错误说明文本。框和表是同一字符串里的附加段落，而不是另开结构化协议。这样模型始终吃到文本。`exec.signal` 必须贯通到推理。

### 6. 模型不进 git

`models/` gitignore。缺失时返回「引擎未就绪 / 模型未安装」，不在热路径下载。发布说明列出文件名与放置路径。

## Risks / Trade-offs

- [dsh 附件 API 细节随小版本变化] → 图片源通过窄接口读取附件，单测用假存储；不把存储实现写死在工具里。
- [ONNX 包体与 WASM 路径] → 只引 WASM 入口，显式配置 `ort.env.wasm.wasmPaths`；第一版单线程也可接受。
- [描述模型可能只有英文] → 不丢原文，加中文前缀；不在第一版做翻译模型。
- [启发式表格误检] → 宁可不表，不编造单元格。
- [Windows 上路径与取消] → 路径校验用真实文件系统语义；取消只走 `AbortSignal`。

## Migration Plan

- 开发：`pnpm dsh web --patch <本仓库绝对路径 overlay>` 加载本地插件。
- 发布：npm 包 + profile `cordis.patch.yml` 一行启用。
- 回滚：从 patch 去掉该行即卸载；无数据迁移。
- 本 change 可独立交付：没有拦截器时，模型仍能对 `path` / `attachment_id` 调 `read_image`。

## Open Questions

- 具体 ONNX 文件名与默认 `modelDir` 布局以发布说明为准，不改变本 change 的行为合同。
- Settings 卡片字段文案可在实现时按 dsh 当前 API 微调，不改变配置项名称与默认值。
