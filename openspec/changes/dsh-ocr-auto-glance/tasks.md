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
