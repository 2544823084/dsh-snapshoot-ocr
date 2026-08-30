# local-analyze Specification

## Purpose
在进程内把一张已解析图片变成画面描述、阅读顺序文字和文本块，并用内容哈希避免同一张图重复推理。

## Requirements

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
