# Brainstorm Summary

- Change: dsh-ocr-read-image
- Date: 2026-08-30

## 确认的技术方案

方案 A：单包 `dsh-snapshoot-ocr`，领域核 + 薄 dsh 壳。

- `src/engine/`、`image-source`、`cache`、`writers/full` 不依赖 Cordis。
- 图片解码用纯 JS，不引入 sharp 等原生库。
- `onnxruntime-web` WASM CPU，会话懒加载；描述与 OCR 并行。
- `read_image` 返回规范字符串；`exec.signal` 贯通超时/取消。
- 缓存键为内容 SHA-256，LRU 32，只缓存双成功。
- 本 change 不注册自动摘要拦截器；`autoGlance` 仅占配置位。
- 附件读取走窄接口，供假存储单测。

## 关键取舍与风险

- 不拆第二个 npm 包，避免空仓库过早分包。
- 不用 sharp，避免和「不另装本地二进制」冲突；纯 JS 解码较慢，第一版可接受。
- 附件 API 随 dsh 小版本变化 → 窄适配层 + 假存储。
- ONNX 体积与 WASM 路径 → 只引 WASM 入口并配置 `wasmPaths`。
- 启发式表格宁可不表，不编造单元格。
- 管线测试不断言 OCR 精度。

## 测试策略

Vitest 单测：图片源、缓存、写出器、假推理 `analyze`、假 ctx 注册 `read_image`。ONNX 可用时用固定样张做有描述 / 有字无字行为检查。

## Spec Patch

无
