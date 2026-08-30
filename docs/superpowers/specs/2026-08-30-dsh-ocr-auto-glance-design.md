---
comet_change: dsh-ocr-auto-glance
role: technical-design
canonical_spec: openspec
---

# dsh-ocr-auto-glance 技术设计

日期：2026-08-30  
Change：`dsh-ocr-auto-glance`  
行为合同：`openspec/changes/dsh-ocr-auto-glance/specs/`

## 范围

本文件只覆盖「贴图后、进模型前注入有上限摘要」。管线与 `read_image` 已由 `dsh-ocr-read-image` 交付；本 change 只消费它们。需求以 OpenSpec delta 为准。

## 架构

仍在单包 `dsh-snapshoot-ocr`。拦截器与写出器可单测，不启动完整 dsh。

```
agent/pre-step(messages)
        │
        ├─ autoGlance=false 或无会话图片附件 → next() 原样
        │
        └─ 每张图：attachments.get → analyze（共用 cache / timeoutMs）
                 → writeGlance → 插入该 UserMessage 里对应附件旁
                 → { kind: 'enter', messages }
```

`read_image` 与拦截器共用同一 `AnalyzeCache`、`OrtRuntime`、`analyze`。不得再复制推理。

dsh `@deepseek-ai/dsh-agent`：`agent/request` 只能换 `LlmCallConfig`，**不能改消息**。本 change 只挂 `agent/pre-step`。

## 文件

```
src/writers/glance.ts      # 摘要字符串
src/interceptor.ts         # pre-step 适配
src/index.ts               # apply 增注册拦截器（仍注册工具）
```

领域核（`image-source` / `engine` / `cache` / `writers/full`）不因本 change 依赖 Cordis。

## 关键实现

### pre-step

`ctx.on('agent/pre-step', async (payload, next) => { ... })`：

- `autoGlance === false`、无图片附件、或 `messages` 为空：`return next()`。
- 否则克隆/改写 `payload.messages`，对每个会话图片 `attachment_id` 走已有 `createCtxAttachmentStore` + `analyze`。
- 成功：把 glance 文本插到该消息中对应附件旁。
- 已知失败（引擎未就绪、超限、附件无效、超时）：该图一行提示，其它图继续。
- 未预期异常：catch、打日志、返回原始 messages（整步不注入）。
- 永不返回 `{ kind: 'reject' }`。
- `payload.signal` 与 `timeoutMs` 交给 `analyze`。

### glance 格式

与 OpenSpec `design.md` 一致：

```text
[read_image 摘要 | attachment_id=<id>]
画面：<1-3 句描述>
文字（截断）：
<OCR，受 glanceMaxChars>
全文、坐标或表格请调用 read_image({ attachment_id: "<id>" })
```

超限截断 OCR，保留拉全文提示。`writeGlance` 只做字符串，不碰 ONNX。

### Settings

`autoGlance` / `glanceMaxChars` 走已有 `createLiveConfig`；保存后下一次 pre-step 立即读新值。`modelDir` 仍只在下次推理加载。

### 依赖

`@deepseek-ai/dsh-agent` 钉 `0.1.1-rc.2`，与 `dsh-tools` / `dsh-settings` 同系列。

## 测试

不启动完整 dsh。假 ctx 提供 `on('agent/pre-step')` 与 `attachments.get`。

| 层 | 怎么测 |
| --- | --- |
| glance | id、描述、截断 OCR、工具提示、超 `glanceMaxChars` |
| 拦截 | 开关注入、无附件、失败提示、多图部分失败、抛错被吞 |
| 缓存 | 摘要成功后同 `attachment_id` 的 `read_image` 不二次推理 |
| 接线 | `apply` 注册 pre-step；README 写明钩子名 |

## 发布

README 增补：自动摘要默认开、可关、钩子为 `agent/pre-step`、失败不挡发送。工具路径在无拦截器时仍独立可用。
