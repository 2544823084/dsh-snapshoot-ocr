# Comet Design Handoff

- Change: dsh-ocr-auto-glance
- Phase: design
- Mode: compact
- Context hash: 2848e58156d3e92e282e112daeb6682fdbf0236f60dad0576dc6e51af7272247

Generated-by: comet-handoff.sh

OpenSpec remains the canonical capability spec. This handoff is a deterministic, source-traceable context pack, not an agent-authored summary.

## openspec/changes/dsh-ocr-auto-glance/proposal.md

- Source: openspec/changes/dsh-ocr-auto-glance/proposal.md
- Lines: 1-30
- SHA256: 4825c4bd784ad6ffae252c72af743a1c91882ad5edd2288ea7701b56d77b709b

```md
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
```

## openspec/changes/dsh-ocr-auto-glance/design.md

- Source: openspec/changes/dsh-ocr-auto-glance/design.md
- Lines: 1-61
- SHA256: 80042a6eaac77bdc814555a5920c2ca14b410eb9b2b70ad28a61afebf44a9ec3

```md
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
```

## openspec/changes/dsh-ocr-auto-glance/tasks.md

- Source: openspec/changes/dsh-ocr-auto-glance/tasks.md
- Lines: 1-20
- SHA256: 31174a96e9fdfd429f0c69a8e1dc12903b26545f70c86c922086c006f76d9bd5

```md
## 1. 摘要写出器

- [ ] 1.1 实现 glance 写出器，验证输出含 `attachment_id`、画面描述、截断 OCR 与 `read_image` 提示，且超 `glanceMaxChars` 时截断
- [ ] 1.2 验证多图输入会为每个 `attachment_id` 各生成一段摘要

## 2. 拦截器

- [ ] 2.1 用假 ctx 挂 pre-model 钩子，验证 `autoGlance` 为 true 时把摘要写到对应用户附件旁
- [ ] 2.2 验证 `autoGlance` 为 false 时不注入；仅磁盘 path、无会话附件时不注入
- [ ] 2.3 验证引擎未就绪、附件无效、超限、超时只跳过该图或写一行提示，消息仍发送
- [ ] 2.4 验证拦截器抛错被吞掉并记日志，原消息照常进入模型；多图中一张失败时其余仍注入

## 3. 与工具共享缓存

- [ ] 3.1 验证自动摘要成功后，同一 `attachment_id` 的 `read_image` 命中同一内容哈希缓存，不第二次推理

## 4. 插件接线

- [ ] 4.1 在 `apply` 中注册拦截器，验证 Settings 开关 `autoGlance`、修改 `glanceMaxChars` 对后续消息立即生效
- [ ] 4.2 用假上下文确认拦截 API 未绑死某个 dsh 补丁版本，并在 README 写明对接的是公开 pre-model / 附件钩子
```

## openspec/changes/dsh-ocr-auto-glance/specs/auto-glance/spec.md

- Source: openspec/changes/dsh-ocr-auto-glance/specs/auto-glance/spec.md
- Lines: 1-75
- SHA256: db830ced71fdf7f23d8b2c5fe1eac37d091ed78f00a36977f2b9158daa32d34a

```md
## Purpose

在用户贴图或上传图片后，于模型开跑前自动注入有上限的本地读图摘要，让纯文本模型不必先调工具也能读图。

## ADDED Requirements

### Requirement: Auto inject glance text
当 `autoGlance` 为 true 且用户消息含图片附件时，系统 SHALL 在模型看到该消息之前，紧挨对应附件写入一段摘要。摘要 MUST 包含 `attachment_id`、1 到 3 句画面描述、受 `glanceMaxChars` 限制的 OCR 文字，以及调用 `read_image({ attachment_id })` 取全文、坐标或表格的提示。

#### Scenario: Single pasted image
- **WHEN** 用户贴入一张图片且 `autoGlance` 为 true、引擎就绪
- **THEN** 发给模型的用户消息中出现对应 `attachment_id` 的摘要段落

#### Scenario: Multiple images
- **WHEN** 同一条用户消息含多张图片附件
- **THEN** 每张图各有一段摘要，且各自使用自己的 `attachment_id`

### Requirement: Glance can be disabled
`autoGlance` 为 false 时，系统 MUST NOT 自动注入摘要。磁盘路径图片 MUST NOT 走拦截器。

#### Scenario: Auto glance off
- **WHEN** 用户关闭 `autoGlance` 后贴图
- **THEN** 用户消息不出现自动摘要，模型仍可调用 `read_image`

#### Scenario: Disk path only
- **WHEN** 用户只通过本地 `path` 引用图片、没有会话附件
- **THEN** 拦截器不注入摘要

### Requirement: Truncated OCR in glance
摘要中的 OCR 文字 SHALL 受 `glanceMaxChars`（默认 3000）限制。超限 MUST 截断，并仍保留拉全文提示。

#### Scenario: Long OCR
- **WHEN** 识别出的文字超过 `glanceMaxChars`
- **THEN** 摘要只包含截断后的文字，并提示用 `read_image` 取全文

### Requirement: Failures must not block send
单张图失败时，系统 SHALL 跳过该图或只写一行提示，MUST NOT 让整轮发消息失败。拦截器内部异常 MUST 吞掉并记录日志。多图中一张失败时，其他图仍 MUST 注入。

#### Scenario: Engine not ready
- **WHEN** 引擎未就绪时用户贴图
- **THEN** 该图跳过完整摘要，必要时写一行「识别未就绪」，消息照常发送

#### Scenario: Oversized attachment
- **WHEN** 附件超过 `maxFileBytes`
- **THEN** 该图跳过并说明过大，消息照常发送

#### Scenario: Invalid attachment
- **WHEN** 附件无效或过期
- **THEN** 该图跳过，必要时一行提示，消息照常发送

#### Scenario: Interceptor throws
- **WHEN** 拦截器内部抛出未预期异常
- **THEN** 异常被吞掉并记日志，原用户消息照常进入模型

#### Scenario: One of many fails
- **WHEN** 多图中有一张分析失败、其余成功
- **THEN** 成功的图仍注入摘要，失败的图按失败规则处理

### Requirement: Share analyze cache
自动摘要 MUST 复用与 `read_image` 相同的内容哈希缓存。已出过摘要的附件在随后的工具调用中 SHALL 命中同一缓存。

#### Scenario: Tool after glance
- **WHEN** 自动摘要已成功分析某附件，模型随即用同一 `attachment_id` 调用 `read_image`
- **THEN** 工具使用已缓存的完整分析结果，不重复推理

### Requirement: Pre-step rewrites this step's messages
系统 SHALL 通过公开的 `agent/pre-step` waterfall 改写本步用户消息以注入摘要。系统 MUST NOT 依赖 `agent/request` 修改模型可见正文（该钩子只能替换调用配置）。拦截器 MUST NOT 用 `reject` 阻止本步进入模型。

#### Scenario: Hook is pre-step
- **WHEN** 插件加载成功且 `autoGlance` 为 true
- **THEN** 运行时对 `agent/pre-step` 注册监听，并在需要注入时返回 `{ kind: 'enter', messages }`

#### Scenario: Never reject the step
- **WHEN** 摘要分析失败或拦截器内部异常
- **THEN** 本步仍进入模型（跳过、一行提示或保留原消息），不得因摘要失败拒绝该步
```

