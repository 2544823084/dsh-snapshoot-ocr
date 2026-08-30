# image-source Specification

## Purpose
把本地路径或会话附件解析成可推理的图片字节，并在类型、大小和参数不合法时给出明确失败。

## Requirements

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
