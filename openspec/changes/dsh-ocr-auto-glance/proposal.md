## Why

仅有 `read_image` 时，用户贴图后仍要等模型先调工具。本 change 在消息进入 LLM 之前自动注入有上限的摘要，让纯文本模型不用先调工具也能读图。

## What Changes

- 新增消息拦截器：在用户消息进入模型请求之前，识别图片附件并注入摘要。
- 摘要格式固定为画面描述 + 截断 OCR + `read_image({ attachment_id })` 拉全文提示；多图各用自己的 `attachment_id`。
- 复用 `dsh-ocr-read-image` 的图片源、`analyze` 与内容哈希缓存，不另起推理。
- `autoGlance` 可关；关闭后行为退回「只靠工具」。
- 拦截器内部异常 MUST 吞掉并打日志，MUST NOT 挡住发消息。

本 change **不重复实现** ONNX 管线、缓存或 `read_image` 工具。

## Capabilities

### New Capabilities

- `auto-glance`: 贴图/上传后自动注入有上限摘要，以及可关闭、失败降级和多图行为。

### Modified Capabilities

- 无。`read-image-tool` 与 `local-analyze` 的行为合同不变；本 change 只消费它们。

## Impact

- 依赖前序 change `dsh-ocr-read-image` 已提供的 `analyze`、缓存与附件读取。
- 挂接 dsh 公开的 `agent/pre-step` waterfall（该钩子可替换本步 `UserMessage`）。`agent/request` 只能换调用配置、不能改消息，本 change 不使用。不得因此拿掉 `read_image`。
- 配置项 `autoGlance`（默认 true）与 `glanceMaxChars`（默认 3000）在本 change 生效。
- 磁盘 `path` 仍不走拦截器，只走工具。
