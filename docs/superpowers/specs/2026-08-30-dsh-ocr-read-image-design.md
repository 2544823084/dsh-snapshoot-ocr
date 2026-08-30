---
comet_change: dsh-ocr-read-image
role: technical-design
canonical_spec: openspec
archived-with: 2026-08-30-dsh-ocr-read-image
status: final
---

# dsh-ocr-read-image 技术设计

日期：2026-08-30  
Change：`dsh-ocr-read-image`  
行为合同：`openspec/changes/dsh-ocr-read-image/specs/`

## 范围

本文件只覆盖「进程内读图引擎 + `read_image`」。自动摘要见 `dsh-ocr-auto-glance`。需求以 OpenSpec delta 为准，这里只写实现结构。

产品背景见 `docs/superpowers/specs/2026-08-27-dsh-ocr-plugin-design.md`；若与本 change 的 spec 冲突，以 OpenSpec 为准。

## 架构

单包 `dsh-snapshoot-ocr`。领域核不依赖 Cordis；插件壳只做配置、附件适配和工具注册。

```
resolveImage ──► analyze ──► writeFull
     │              │
     │              ├── caption (ONNX)
     │              ├── ocr detect → sort → recognize
     │              └── cache (SHA-256, LRU 32, 仅双成功)
     │
read_image (defineTool) ──► 上述管线 ──► string
```

后续拦截器只许调用 `resolveImage` / `analyze` / 缓存，不得再复制推理。

## 文件

```
src/
  index.ts                 # apply：Config、Settings、注册工具
  config.ts                # Schemastery Config
  image-source.ts          # path | attachment_id → { bytes, mime, id }
  attachments.ts           # AttachmentStore 窄接口
  cache.ts                 # AnalyzeCache
  decode.ts                # 纯 JS 解码，GIF 第一帧
  engine/
    ort-runtime.ts         # onnxruntime-web WASM，懒加载会话
    analyze.ts             # 并行 caption + ocr，写缓存
    caption.ts
    ocr.ts
  writers/full.ts
  tools/read-image.ts
models/                    # gitignore
cordis.patch.yml
```

## 关键实现

### 图片源

`resolveImage({ path?, attachment_id? }, deps)`：

- 恰好一个定位符，否则返回错误文本（工具层原样交给模型）。
- `path`：存在、是文件、扩展名/MIME 在允许列表、不超过 `maxFileBytes`。
- `attachment_id`：只通过 `AttachmentStore.get(id)`；无效或过期返回「换 path 或重新上传」。
- 允许：`png`、`jpeg`/`jpg`、`webp`、`gif`、`bmp`。GIF 只解码第一帧。
- 解码用纯 JS，不引入 sharp。

### ONNX

- 只进口 `onnxruntime-web` WASM；设置 `ort.env.wasm.wasmPaths`。
- 第一版 CPU、可不设多线程。
- caption 与 OCR 各一个 `InferenceSession`，首次推理加载；`modelDir` 变更后下次推理重载。
- 缺模型：抛/返回「引擎未就绪 / 模型未安装」，不下载。
- OCR：检测 → 上到下、左到右 → 识别。
- 描述：BLIP encoder-decoder；英文权重加「画面描述：」前缀。
- `AbortSignal` 贯通；超时用 `timeoutMs` 包一层。

### 缓存与写出

- 键：图片字节 SHA-256。值：完整 `analyze` 结果。最多 32 条 LRU。
- 只在 caption 与 OCR 都成功时写入。
- `writeFull`：描述 + 阅读顺序正文；可选框；表仅在明显网格时输出 Markdown，否则不表。超 `fullMaxChars` 截断并标明。

### 工具

```ts
defineTool({
  name: 'read_image',
  parameters: { path, attachment_id, include_boxes, table },
  output: { schema: { type: 'string' }, render: text },
  async execute(args, exec) { /* resolve → analyze → writeFull；错误也返回 string */ }
})
```

未传的 flag 回落 `includeBoxesDefault` / `tableDefault`。`execute` 不得抛到让整轮对话失败；领域错误做成返回字符串。

`autoGlance` / `glanceMaxChars` 本 change 只进 Config，不注册拦截器。

## 测试

不启动完整 dsh。

| 层 | 怎么测 |
| --- | --- |
| 图片源 | 合法/缺失/非图/超大；假存储命中与过期；双定位符与空定位符 |
| 写出器 | 描述、阅读顺序、框、不编造表、截断标记 |
| 缓存 | 同哈希复用；失败/超时/取消不写；换内容后不命中 |
| analyze | 假推理：双成功、单侧失败、无字图、超时取消 |
| 管线 | ONNX 可用时固定样张；只断言有描述、有字/无字，不断言精度 |
| 工具 | 假 ctx 注册；signal 取消；错误仍是字符串 |

## 发布

- `models/` 不进 git。README 列出文件名、放置路径、不自动下载。
- 开发：`pnpm dsh web --patch <绝对路径 overlay>`。
- 启用：profile `cordis.patch.yml` 一行。Settings 命名空间：`dsh-ocr`。
