# Brainstorm Summary

- Change: dsh-ocr-auto-glance
- Date: 2026-08-30

## 确认的技术方案

- 挂钩：`ctx.on('agent/pre-step')`。返回 `{ kind: 'enter', messages }` 改写本步 `UserMessage`，摘要紧挨对应附件。永不 `kind: 'reject'`。
- 不使用 `agent/request`（该瀑布只能换 `LlmCallConfig`，不能改消息）。
- 新增 `src/writers/glance.ts`（只格式化）与 `src/interceptor.ts`（找附件、analyze、插入、吞异常）。
- `apply` 与 `read_image` 共用同一 `AnalyzeCache` / `OrtRuntime` / `analyze`。
- 只处理会话图片附件；`autoGlance === false` 或无附件则 `next()` 原样。
- 拦截路径与工具共用 `timeoutMs`；命中缓存只做 glance 格式化。
- 钉 `@deepseek-ai/dsh-agent@0.1.1-rc.2`。

## 关键取舍与风险

- OpenSpec 初稿写「优先 agent/request」与 SDK 合同冲突 → 已改为 `pre-step`。
- 共用 60s `timeoutMs` 可能拖慢首次贴图；命中缓存后只拼字符串。失败不挡发送。
- `UserMessage` 附件字段以实现时对照 `dsh-session` 为准；适配层收窄，假 ctx 单测。

## 测试策略

- glance 写出器：`attachment_id`、描述、截断 OCR、`read_image` 提示、超 `glanceMaxChars`。
- 假 ctx 挂 `pre-step`：开关注入、无附件不注入、失败提示、多图部分失败、抛错被吞。
- 摘要成功后同 `attachment_id` 的 `read_image` 命中同一内容哈希缓存。
- README 写明钩子是公开的 `agent/pre-step`。

## Spec Patch

- `design.md` / `proposal.md`：挂钩点改为 `agent/pre-step`。
- `specs/auto-glance/spec.md`：补充「通过 pre-step 改写本步消息、不得用 request 改消息」场景。
