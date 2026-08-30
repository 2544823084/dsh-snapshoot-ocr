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
