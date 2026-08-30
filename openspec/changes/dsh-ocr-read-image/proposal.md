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
