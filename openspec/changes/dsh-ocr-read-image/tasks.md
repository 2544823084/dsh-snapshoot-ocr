## 1. 插件骨架

- [x] 1.1 建立 TypeScript 包 `dsh-snapshoot-ocr`（`package.json`、`tsconfig`、`cordis.patch.yml`、`dsh.bundle`、gitignore `models/`），并用 `pnpm install` 验证依赖可安装
- [x] 1.2 导出 Schemastery `Config`（含 `autoGlance`、`glanceMaxChars`、`fullMaxChars`、`maxFileBytes`、`timeoutMs`、`includeBoxesDefault`、`tableDefault`、`modelDir`）与空 `apply`，验证插件模块可被 Node 加载且默认值符合 spec

## 2. 图片源

- [x] 2.1 为合法路径、缺失路径、非图片、超大文件编写失败测试，实现 `resolveImage` 后验证这些测试通过
- [x] 2.2 用假附件存储覆盖 `attachment_id` 命中与过期，并验证同时提供或都不提供定位符时返回明确错误

## 3. 缓存与写出器

- [x] 3.1 实现内容 SHA-256 LRU（容量 32），验证同哈希复用、单侧成功/超时/取消不写入、路径内容替换后不命中旧缓存
- [x] 3.2 实现全文写出器，验证默认输出含描述与阅读顺序全文、`include_boxes` 附加像素框、不确定网格不编造表、超 `fullMaxChars` 标明截断

## 4. 读图管线

- [x] 4.1 封装 `onnxruntime-web` WASM 会话加载，验证模型缺失时返回「引擎未就绪 / 模型未安装」且不自动下载
- [x] 4.2 实现 `analyze`（描述与 OCR 可并行），用假推理验证双成功、仅一侧成功、无字图、超时与取消行为，以及只有双成功才写缓存
- [x] 4.3 在 ONNX 可用时用固定样张（中文截图、无字图、简单表）做管线检查，验证有描述以及有字/无字行为，不断言绝对 OCR 精度

## 5. read_image 工具

- [x] 5.1 用假 ctx 注册 `read_image`，验证参数契约（恰好一个定位符、默认 flag 回落配置）且 `exec.signal` 能取消推理
- [x] 5.2 验证路径非法、附件过期、超限、引擎未就绪时工具返回可读错误，且不会让调用方当成整轮对话崩溃
- [x] 5.3 验证 Settings 修改 `timeoutMs`/`fullMaxChars` 立即作用于后续调用，`modelDir` 变更在下次推理加载

## 6. 发布说明

- [x] 6.1 补充 README：启用方式、`models/` 文件名与放置路径、第一版不自动下载，并核对包名 `dsh-snapshoot-ocr` 与 Settings 命名空间 `dsh-ocr`

<!-- review: standard 最终轻量审查 + 一轮修复复查通过。接受 Minor：AnalyzeResult.truncated 恒 false（截断在 writeFull，留给 auto-glance）；setModelDir 未 release() session（不扩 ORT 生命周期）。 -->
