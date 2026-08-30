## Context

见 `proposal.md` 的 Why。前序 change `dsh-ocr-read-image` 提供 `resolveImage`、`analyze`、缓存和 `read_image`。本 change 只增加「模型开跑前改写用户消息」这一条入口。

## Goals / Non-Goals

**Goals:**

- 贴图即可读：摘要有上限，全文仍走已有工具。
- 拦截失败永不挡住发送。
- 与工具共享缓存，同一张图不推理两次。

**Non-Goals:**

- 不重写 ONNX、图片源或工具契约。
- 不对磁盘 `path` 做自动摘要。
- 不在本 change 改变 `read_image` 的参数或返回格式。

## Decisions

### 1. 挂公开 `agent/pre-step`，不使用 `agent/request`

dsh `@deepseek-ai/dsh-agent` 中，`agent/request` 只能替换 `LlmCallConfig`，**不能改用户消息**。拦截器监听 `agent/pre-step`，对 `payload.messages` 注入摘要后返回 `{ kind: 'enter', messages }`。永不 `reject` 本步。工具路径必须在没有拦截器时仍能独立工作。

备选：`agent/request`——与 SDK 合同冲突，否决。备选：`agent.inject()` 另插一条消息——不满足「紧挨对应附件」。备选：只在 UI 粘贴时改草稿——拿不到持久附件 id。

### 2. 写出器与拦截器分开

`src/writers/glance.ts` 只负责把 `analyze` 结果格式化成摘要字符串。`src/interceptor.ts` 负责找附件、调用 `analyze`、把文本插到附件旁、吞异常。假 ctx 即可测拦截器，不必绑死某个 dsh 补丁版本。

### 3. 摘要插在对应附件旁边

多图时每张一段，使用该附件自己的 `attachment_id`。格式：

```text
[read_image 摘要 | attachment_id=<id>]
画面：<1-3 句描述>
文字（截断）：
<OCR 文本，受 glanceMaxChars 限制>
全文、坐标或表格请调用 read_image({ attachment_id: "<id>" })
```

### 4. autoGlance 保存即生效

沿用前序 change 的 Config。本 change 让 `autoGlance` 与 `glanceMaxChars` 真正参与拦截路径。关闭后零注入。

## Risks / Trade-offs

- [dsh 事件名或附件结构随版本变化] → 对钩子做窄适配层；单测用假上下文；文档写明最低兼容 0.1.x。
- [摘要拉长上下文] → 硬上限 `glanceMaxChars`，全文留给工具。
- [拦截耗时导致发送变慢] → 遵守 `timeoutMs`；超时跳过该图；已缓存的图只做格式化。
- [与工具重复推理] → 强制共用内容哈希缓存。

## Migration Plan

- 必须在 `dsh-ocr-read-image` 的管线可调用之后再启用拦截器。
- 回滚：设 `autoGlance: false` 或卸载拦截器注册；工具不受影响。

## Open Questions

- 具体事件名以实现时对照的 dsh 0.1.x 公开 API 为准，不改变「发送前注入、失败不挡发送」的合同。
