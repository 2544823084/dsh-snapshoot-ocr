# read-image-tool Specification

## Purpose
向模型提供 `read_image` 工具，用路径或附件取出本地分析后的全文，并在失败时返回可读文本而不是让整轮对话崩溃。

## Requirements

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
