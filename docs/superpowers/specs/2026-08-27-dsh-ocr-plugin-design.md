# DSH OCR 插件设计

日期：2026-08-27  
状态：待用户确认  
仓库：[2544823084/dsh-snapshoot-ocr](https://github.com/2544823084/dsh-snapshoot-ocr)（dsh 截图 OCR 识别插件，MIT）

## 问题

DeepSeek 等纯文本模型在 DeepSeek Harness（dsh）里看不到图。现有接近方案（如 `dsh-tool-ocr`）依赖外挂 OCR 二进制，且通常要等模型先调工具。用户希望：图一进会话就能读，OCR 和画面描述都在本地完成，只把文本交给 LLM，不走多模态模型。

## 目标

做一个 **dsh 原生插件**，在进程内用 ONNX 把图片变成文本：

1. 贴图或上传图片后，在模型开跑前自动注入**有上限的摘要**（画面描述 + 截断 OCR + 拉全文提示）。
2. 提供 `read_image` 工具：用 `path` 或 `attachment_id` 取全文（可选框、简易表）。
3. 推理使用 `onnxruntime-web`（WASM），不安装 `nbocr` 或其他 OCR 可执行文件。
4. 同一张图按内容哈希缓存，摘要和全文不重复推理。

## 非目标

- 不把原图发给多模态 / 云端视觉 API。
- 不做 Cursor 插件、独立 MCP server、浏览器扩展。
- 第一版不做 PDF、Office、长 PDF 扫描件。
- 不追求公开 OCR 榜精度；不把 WebGL/WebGPU 作为第一版默认后端。

## 方案

采用「自动摘要 + 工具拉全文」：

- 自动路径保证「不用模型先调工具也能读图」。
- 工具路径覆盖磁盘文件、全文、坐标和表格，并避免长截图撑爆上下文。

## 架构

插件跑在 dsh 进程内（Cordis）。两条入口共用同一套读图管线：

```
贴图/上传 ──► 附件解析 ──► ONNX 管线 ──► 摘要写入用户消息 ──► 文本 LLM
磁盘路径 ────────────────────►│              │
                              │              └── 内存缓存
模型调用 read_image ───────────┘
```

自动注入挂在「用户消息进入 LLM 请求之前」。若当前 dsh 版本的事件名不同，实现时对接该版本公开的 pre-model / 附件钩子，但不得因此拿掉 `read_image`：工具路径必须在没有拦截器时也能独立工作。

最低兼容：dsh 0.1.x 插件模型（`defineTool` / `ctx.tools`、Schemastery 配置、Settings 卡片）。Settings 命名空间：`dsh-ocr`。

## 组件

### 1. 插件壳

- 读取配置、注册 Settings、注册 `read_image`、注册消息拦截器。
- 配置项（均可在 Settings 改，保存即生效；模型路径除外，模型路径变更后下次推理加载）：
  - `autoGlance`（默认 true）：是否自动注入摘要
  - `glanceMaxChars`（默认 3000）
  - `fullMaxChars`（默认 32000）
  - `maxFileBytes`（默认 20971520，即 20 MiB）
  - `timeoutMs`（默认 60000）
  - `includeBoxesDefault`（默认 false）
  - `tableDefault`（默认 false）
  - `modelDir`：ONNX 模型目录

### 2. 图片源

输入归一为 `{ bytes, mime, id }`。

- `path`：本地文件。必须存在、是文件、扩展名/MIME 属于允许列表。
- `attachment_id`：从 dsh 附件存储读取。
- 允许类型：`png`、`jpeg`/`jpg`、`webp`、`gif`、`bmp`。GIF 只用第一帧。
- `path` 与 `attachment_id` 必须恰好提供一个。

### 3. ONNX 运行时

封装 `onnxruntime-web` WASM：加载会话、跑推理。OCR 与描述都不直接依赖 `ort` 全局对象。第一版固定 WASM CPU，不启用 WebGPU。

### 4. 读图管线

`analyze(image) → { caption, text, blocks, truncated }`

- **描述**：小型图像描述 ONNX（BLIP 结构的 encoder-decoder）。默认输出 1～3 句中文：场景类型（截图 / 文档 / 照片 / UI）、主要内容、是否像有文字或表格。若权重只含英文，用「画面描述：」前缀保留英文原文，不丢内容。
- **OCR**：PP-OCRv4 中英检测 + 识别 ONNX。流程为检测 → 按阅读顺序（上到下、左到右）排序 → 识别。
- 描述与 OCR 可并行。一侧失败时返回成功的一侧，并标明失败项。

模型文件放在 `modelDir`（默认插件目录下 `models/`），不进 git。发布说明列出文件名与放置路径；由使用者放入，或走单独的安装步骤。缺失时工具返回「引擎未就绪 / 模型未安装」，自动摘要跳过该图并写一行提示。第一版不在发消息或 `read_image` 时自动下载。

### 5. 写出器

**摘要**（拦截器写入用户消息，紧挨对应附件）：

```text
[read_image 摘要 | attachment_id=<id>]
画面：<1-3 句描述>
文字（截断）：
<OCR 文本，受 glanceMaxChars 限制>
全文、坐标或表格请调用 read_image({ attachment_id: "<id>" })
```

多图则每张一段，各用自己的 `attachment_id`。

**全文**（工具返回）：

- 默认：画面描述 + 阅读顺序全文。
- `include_boxes: true` 时附加每块文本和像素框。
- `table: true` 时对明显网格做启发式 Markdown 表；宁可不表，不编造单元格。
- 超过 `fullMaxChars` 时截断，并在末尾标明已截断。

### 6. 缓存

- 键：图片内容 SHA-256（不是路径，避免同路径文件被换掉后读到旧结果）。
- 值：完整 `analyze` 结果。
- 范围：进程内 LRU，最多 32 条。
- 只在描述和 OCR 都成功时写入。超时、取消、以及只成功一侧的结果都不缓存，以便下次重试失败的一侧。

## 工具契约

名称：`read_image`

参数：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `path` | string，可选 | 本地图片绝对路径 |
| `attachment_id` | string，可选 | 会话图片附件 id |
| `include_boxes` | boolean，可选 | 默认取 `includeBoxesDefault` |
| `table` | boolean，可选 | 默认取 `tableDefault` |

规则：`path` 与 `attachment_id` 必须恰好一个。磁盘文件没有自动摘要，第一次调用即全文。

## 数据流

1. 用户贴图或上传 → 拦截器（`autoGlance` 为 true）取附件 bytes → 缓存或 `analyze` → 摘要写入用户消息 → LLM 只看到文本。
2. 模型调用 `read_image` → 解析图片 → 缓存或 `analyze` → 按参数写出全文。已出过摘要的附件命中缓存。
3. 仅磁盘 `path`：不走拦截器，只走工具。

## 失败处理

模型始终收到可读文本。插件不得让整轮对话失败。

| 情况 | 工具 | 自动摘要 |
| --- | --- | --- |
| 路径不存在 / 非文件 / 类型不允许 | 返回明确错误 | 不适用 |
| 附件无效或过期 | 提示换 path 或重新上传 | 跳过该附件，必要时一行提示 |
| 超过 `maxFileBytes` | 拒绝并说明上限 | 跳过并说明过大 |
| WASM 或模型未就绪 | 「引擎未就绪」 | 跳过，可写「识别未就绪」；不挡住发消息 |
| 超时或取消 | 中止，不写半截缓存 | 跳过该图 |
| 描述或 OCR 仅一侧成功 | 返回成功侧并标明失败 | 摘要能写多少写多少 |
| 图中无字 | 描述照常；OCR 为「未识别到文字」（成功） | 同左 |
| 拦截器内部异常 | 不适用 | 吞掉、打日志、照常发消息 |
| 多图中一张失败 | 不适用 | 其他图仍注入 |

## 测试

不启动完整 dsh 即可覆盖图片源、写出器、缓存、失败分支。管线测试用固定样张，不断言绝对 OCR 精度。

- 图片源：合法路径、缺失、非图片、超大；假附件存储的命中与过期。
- 写出器：摘要含描述、截断 OCR、`attachment_id`、工具提示；全文阅读顺序；超限标明截断。
- 缓存：同一哈希共享一次推理；失败/超时/取消不写缓存。
- 失败：引擎未就绪、超时、仅 OCR 失败、无字图；拦截器异常不挡住发送。
- 管线（ONNX 可用时）：中文截图、无字图、简单表；检查「有描述」以及「有字/无字」行为。
- 插件壳：注册 `read_image`；`autoGlance` 可关；配置能改上限和超时。拦截 API 用假上下文，不绑死某个 dsh 补丁版本。

不测：公开 OCR 榜、云端视觉、PDF/Office。

## 实现约束

- 包名与仓库名：`dsh-snapshoot-ocr`。
- 语言：TypeScript。
- 安装形态：标准 dsh 插件（profile 的 `cordis.patch.yml` 增加一行即可启用）。
- 第一版默认 CPU WASM，以 Windows 本地 dsh 为主要验证环境。
