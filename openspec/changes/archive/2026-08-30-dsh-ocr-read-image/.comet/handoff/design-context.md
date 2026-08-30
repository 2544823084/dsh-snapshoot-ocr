# Comet Design Handoff

- Change: dsh-ocr-read-image
- Phase: design
- Mode: compact
- Context hash: e369aed7a9fd2c5cef826864419dc8591c4afee864df82f9922e6c3751cf7e3b

Generated-by: comet-handoff.sh

OpenSpec remains the canonical capability spec. This handoff is a deterministic, source-traceable context pack, not an agent-authored summary.

## openspec/changes/dsh-ocr-read-image/proposal.md

- Source: openspec/changes/dsh-ocr-read-image/proposal.md
- Lines: 1-33
- SHA256: 646f75b895d7f9f1f65a885db24079a80409095cbc3605f8c3ba0947ce6dc158

```md
## Why

DeepSeek 等纯文本模型在 dsh 里看不到图。现有方案依赖外挂 OCR 二进制，且必须等模型先调工具。本 change 先交付一条不依赖消息拦截器的路径：进程内 ONNX 把图片变成文本，模型通过 `read_image` 即可读磁盘文件或会话附件。

## What Changes

- 新增 dsh 原生插件包 `dsh-snapshoot-ocr` 的骨架（TypeScript、`defineTool`、Schemastery 配置、Settings 命名空间 `dsh-ocr`）。
- 新增图片源解析：`path` 与 `attachment_id` 恰好一个，归一为 `{ bytes, mime, id }`。
- 新增本地读图管线：`onnxruntime-web` WASM 跑画面描述 + PP-OCRv4 中英 OCR，结果进程内按内容 SHA-256 缓存。
- 新增 `read_image` 工具：返回画面描述 + 阅读顺序全文，可选框与启发式 Markdown 表。
- 模型缺失、超时、仅一侧成功等失败不得让整轮对话崩溃；工具返回可读文本。

本 change **不包含**贴图后自动注入摘要的拦截器（见后续 change `dsh-ocr-auto-glance`）。

## Capabilities

### New Capabilities

- `image-source`: 从本地路径或会话附件读取图片字节，并校验类型与大小。
- `local-analyze`: 进程内 ONNX 描述 + OCR、并行与部分失败、内容哈希 LRU 缓存。
- `read-image-tool`: `read_image` 工具契约、全文写出、配置项与超时取消。

### Modified Capabilities

- 无。仓库尚无主 spec。

## Impact

- 新建 TypeScript 插件包与测试；依赖 `onnxruntime-web`、`@deepseek-ai/cordis`、`@deepseek-ai/dsh-tools`、`@deepseek-ai/schemastery`。
- 启用方式：profile 的 `cordis.patch.yml` 增加一行。
- 模型文件放在 `modelDir`（默认 `models/`），不进 git。
- 第一版默认 CPU WASM，以 Windows 本地 dsh 为主要验证环境。
- 后续 `dsh-ocr-auto-glance` 将复用本 change 的管线与缓存，不得另起一套推理。
```

## openspec/changes/dsh-ocr-read-image/design.md

- Source: openspec/changes/dsh-ocr-read-image/design.md
- Lines: 1-67
- SHA256: b98cae3cf540b339d3c5dd3938b576b4374f43c7a0803659ddcf8f83a9ee1430

```md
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
```

## openspec/changes/dsh-ocr-read-image/tasks.md

- Source: openspec/changes/dsh-ocr-read-image/tasks.md
- Lines: 1-30
- SHA256: 503a1bdec1279e2731b24234ca1051fae23dcc1fe6d41144fd286fb9f521c899

```md
## 1. 插件骨架

- [ ] 1.1 建立 TypeScript 包 `dsh-snapshoot-ocr`（`package.json`、`tsconfig`、`cordis.patch.yml`、`dsh.bundle`、gitignore `models/`），并用 `pnpm install` 验证依赖可安装
- [ ] 1.2 导出 Schemastery `Config`（含 `autoGlance`、`glanceMaxChars`、`fullMaxChars`、`maxFileBytes`、`timeoutMs`、`includeBoxesDefault`、`tableDefault`、`modelDir`）与空 `apply`，验证插件模块可被 Node 加载且默认值符合 spec

## 2. 图片源

- [ ] 2.1 为合法路径、缺失路径、非图片、超大文件编写失败测试，实现 `resolveImage` 后验证这些测试通过
- [ ] 2.2 用假附件存储覆盖 `attachment_id` 命中与过期，并验证同时提供或都不提供定位符时返回明确错误

## 3. 缓存与写出器

- [ ] 3.1 实现内容 SHA-256 LRU（容量 32），验证同哈希复用、单侧成功/超时/取消不写入、路径内容替换后不命中旧缓存
- [ ] 3.2 实现全文写出器，验证默认输出含描述与阅读顺序全文、`include_boxes` 附加像素框、不确定网格不编造表、超 `fullMaxChars` 标明截断

## 4. 读图管线

- [ ] 4.1 封装 `onnxruntime-web` WASM 会话加载，验证模型缺失时返回「引擎未就绪 / 模型未安装」且不自动下载
- [ ] 4.2 实现 `analyze`（描述与 OCR 可并行），用假推理验证双成功、仅一侧成功、无字图、超时与取消行为，以及只有双成功才写缓存
- [ ] 4.3 在 ONNX 可用时用固定样张（中文截图、无字图、简单表）做管线检查，验证有描述以及有字/无字行为，不断言绝对 OCR 精度

## 5. read_image 工具

- [ ] 5.1 用假 ctx 注册 `read_image`，验证参数契约（恰好一个定位符、默认 flag 回落配置）且 `exec.signal` 能取消推理
- [ ] 5.2 验证路径非法、附件过期、超限、引擎未就绪时工具返回可读错误，且不会让调用方当成整轮对话崩溃
- [ ] 5.3 验证 Settings 修改 `timeoutMs`/`fullMaxChars` 立即作用于后续调用，`modelDir` 变更在下次推理加载

## 6. 发布说明

- [ ] 6.1 补充 README：启用方式、`models/` 文件名与放置路径、第一版不自动下载，并核对包名 `dsh-snapshoot-ocr` 与 Settings 命名空间 `dsh-ocr`
```

## openspec/changes/dsh-ocr-read-image/specs/image-source/spec.md

- Source: openspec/changes/dsh-ocr-read-image/specs/image-source/spec.md
- Lines: 1-57
- SHA256: 3262dc52cf7d14b08f5daeba9d7ceed4d7b2685eac814544f7cba4fdf3a23ccf

```md
## Purpose

把本地路径或会话附件解析成可推理的图片字节，并在类型、大小和参数不合法时给出明确失败。

## ADDED Requirements

### Requirement: Exactly one image locator
调用方 MUST 恰好提供 `path` 或 `attachment_id` 其中一个。系统 SHALL 将合法输入归一为包含字节、MIME 与稳定 id 的图片对象。

#### Scenario: Path only
- **WHEN** 调用只提供合法本地图片绝对路径
- **THEN** 系统返回该文件的字节、MIME 与可用于后续引用的 id

#### Scenario: Attachment only
- **WHEN** 调用只提供可从会话附件存储读到的 `attachment_id`
- **THEN** 系统返回该附件的字节、MIME 与同一 `attachment_id`

#### Scenario: Both locators
- **WHEN** 调用同时提供 `path` 与 `attachment_id`
- **THEN** 系统拒绝该请求并返回说明必须恰好提供一个定位符的错误

#### Scenario: Neither locator
- **WHEN** 调用两者都不提供
- **THEN** 系统拒绝该请求并返回说明必须恰好提供一个定位符的错误

### Requirement: Allowed image types
系统 SHALL 只接受 `png`、`jpeg`/`jpg`、`webp`、`gif`、`bmp`。GIF MUST 只使用第一帧。

#### Scenario: Allowed extension
- **WHEN** 路径或附件的类型属于允许列表
- **THEN** 系统继续读取字节

#### Scenario: Disallowed type
- **WHEN** 路径存在但是非允许的图片类型
- **THEN** 系统拒绝并返回类型不允许的明确错误

#### Scenario: Animated gif
- **WHEN** 输入是多帧 GIF
- **THEN** 系统只把第一帧交给后续管线

### Requirement: Path and size guards
本地 `path` MUST 指向已存在的普通文件。系统 SHALL 拒绝超过配置上限 `maxFileBytes`（默认 20971520）的输入。

#### Scenario: Missing path
- **WHEN** `path` 不存在或不是文件
- **THEN** 系统返回路径不存在或非文件的明确错误

#### Scenario: Oversized file
- **WHEN** 图片字节数超过 `maxFileBytes`
- **THEN** 系统拒绝并说明当前上限

### Requirement: Invalid or expired attachment
系统 SHALL 在附件无效或过期时提示改用 `path` 或重新上传，且 MUST NOT 因此让整轮对话失败。

#### Scenario: Expired attachment
- **WHEN** `attachment_id` 在附件存储中无效或已过期
- **THEN** 系统返回可操作的错误文本，提示换 path 或重新上传
```

## openspec/changes/dsh-ocr-read-image/specs/local-analyze/spec.md

- Source: openspec/changes/dsh-ocr-read-image/specs/local-analyze/spec.md
- Lines: 1-60
- SHA256: b21db96847022bc66be8a9b3f399335ca5c082036835976e7def2346e9f2395d

```md
## Purpose

在进程内把一张已解析图片变成画面描述、阅读顺序文字和文本块，并用内容哈希避免同一张图重复推理。

## ADDED Requirements

### Requirement: Analyze result shape
系统 SHALL 对一张图产出包含画面描述、OCR 全文、文本块列表以及是否截断标记的分析结果。描述默认 1 到 3 句，说明场景类型、主要内容和是否像有文字或表格。

#### Scenario: Screenshot with text
- **WHEN** 输入是含中文的界面截图且引擎就绪
- **THEN** 结果同时包含非空描述和按阅读顺序排列的 OCR 文字

#### Scenario: Image without text
- **WHEN** 输入是无字图且引擎就绪
- **THEN** 描述仍正常返回，OCR 文本为「未识别到文字」，并视为成功

### Requirement: Partial success
描述与 OCR MUST 可独立失败。一侧失败时系统 SHALL 返回成功的一侧，并标明失败项。

#### Scenario: Caption fails
- **WHEN** 描述推理失败但 OCR 成功
- **THEN** 结果包含 OCR 文字，并标明描述失败

#### Scenario: OCR fails
- **WHEN** OCR 失败但描述成功
- **THEN** 结果包含描述，并标明 OCR 失败

### Requirement: Engine not ready
模型文件缺失或运行时未就绪时，系统 SHALL 返回「引擎未就绪 / 模型未安装」类可读错误，MUST NOT 在本次调用中自动下载模型。

#### Scenario: Missing models
- **WHEN** `modelDir` 中缺少所需模型文件
- **THEN** 分析失败并返回引擎未就绪或模型未安装的说明

### Requirement: Timeout and cancel
超时或取消时系统 SHALL 中止分析，MUST NOT 写入半截缓存，并返回可读失败。

#### Scenario: Timeout
- **WHEN** 分析超过配置的 `timeoutMs`
- **THEN** 系统中止本次推理且不把结果写入缓存

#### Scenario: Cancelled
- **WHEN** 调用被取消
- **THEN** 系统中止本次推理且不把结果写入缓存

### Requirement: Content hash cache
缓存键 MUST 是图片内容的 SHA-256，而不是路径。缓存范围是进程内 LRU，最多 32 条。系统 SHALL 只在描述和 OCR 都成功时写入缓存。

#### Scenario: Same bytes reused
- **WHEN** 同一内容哈希的图片在进程内再次分析
- **THEN** 系统复用已缓存的完整分析结果，不再重复推理

#### Scenario: Partial result not cached
- **WHEN** 仅一侧成功、超时或取消
- **THEN** 系统不写入缓存，以便下次重试失败的一侧

#### Scenario: Path overwritten
- **WHEN** 同一路径上的文件内容已被替换
- **THEN** 系统按新内容哈希分析，不得返回旧文件的缓存
```

## openspec/changes/dsh-ocr-read-image/specs/read-image-tool/spec.md

- Source: openspec/changes/dsh-ocr-read-image/specs/read-image-tool/spec.md
- Lines: 1-57
- SHA256: 6014074285add8698a27549a9cc116accfba047ce56a7f5811ebbcec66732f57

```md
## Purpose

向模型提供 `read_image` 工具，用路径或附件取出本地分析后的全文，并在失败时返回可读文本而不是让整轮对话崩溃。

## ADDED Requirements

### Requirement: Tool contract
系统 SHALL 注册名为 `read_image` 的工具。参数为可选的 `path`、`attachment_id`、`include_boxes`、`table`。`path` 与 `attachment_id` MUST 恰好提供一个。`include_boxes` 与 `table` 未给出时 SHALL 分别回落到配置 `includeBoxesDefault` 与 `tableDefault`。

#### Scenario: Register tool
- **WHEN** 插件加载成功
- **THEN** 工具注册表中存在 `read_image`

#### Scenario: Default flags
- **WHEN** 调用未传 `include_boxes` 和 `table`
- **THEN** 系统使用当前配置默认值生成全文

### Requirement: Full text output
默认全文 SHALL 包含画面描述和阅读顺序 OCR。`include_boxes` 为 true 时 MUST 附加每块文本及其像素框。`table` 为 true 时 MAY 对明显网格输出启发式 Markdown 表，但 MUST NOT 编造单元格；没有把握时不输出表。超过 `fullMaxChars` 时 MUST 截断并在末尾标明已截断。

#### Scenario: Default full text
- **WHEN** 模型对一张已识别图片调用 `read_image` 且不要求框或表
- **THEN** 返回画面描述加阅读顺序全文

#### Scenario: Include boxes
- **WHEN** `include_boxes` 为 true
- **THEN** 返回值包含每块文本和对应像素框

#### Scenario: Uncertain table
- **WHEN** `table` 为 true 但画面不是明显网格
- **THEN** 系统不输出表格，也不编造单元格

#### Scenario: Truncated full text
- **WHEN** 全文超过 `fullMaxChars`
- **THEN** 返回截断文本并在末尾标明已截断

### Requirement: Configurable limits
系统 SHALL 通过 Settings 命名空间 `dsh-ocr` 暴露 `fullMaxChars`、`maxFileBytes`、`timeoutMs`、`includeBoxesDefault`、`tableDefault`、`modelDir`。除 `modelDir` 外，保存即对后续调用生效；`modelDir` 变更后下次推理再加载。

#### Scenario: Update timeout
- **WHEN** 用户在 Settings 中修改 `timeoutMs` 并保存
- **THEN** 下一次 `read_image` 使用新的超时值

#### Scenario: Update model dir
- **WHEN** 用户修改 `modelDir`
- **THEN** 系统在下一次推理时按新目录加载模型

### Requirement: Tool failures stay textual
路径非法、附件无效、超限、引擎未就绪、超时或取消时，工具 SHALL 返回明确可读错误，MUST NOT 使整轮对话失败。

#### Scenario: Engine unreadiness
- **WHEN** 引擎未就绪时调用 `read_image`
- **THEN** 工具返回「引擎未就绪」类文本，对话可以继续

#### Scenario: Invalid path
- **WHEN** 路径不存在、非文件或类型不允许
- **THEN** 工具返回对应明确错误，对话可以继续
```

