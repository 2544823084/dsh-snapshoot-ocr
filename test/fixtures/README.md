# 管线样张

把以下文件放到本目录后，`test/pipeline.test.ts` 才会跑真实 ONNX 用例：

- `zh-ui.png`：含中文的界面截图
- `table.png`：简单网格表（可选，缺了只跳过表用例）

无字图由测试代码现场生成，不需要预置。
模型文件放在仓库根 `models/`，文件名见 README。
