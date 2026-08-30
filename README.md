# dsh-snapshoot-ocr

dsh 进程内读图插件：用 `onnxruntime-web` WASM 在本地做画面描述和 OCR，通过 `read_image` 把全文交给纯文本模型。

Settings 命名空间：`dsh-ocr`。

本包第一版只提供工具拉全文，不注册贴图自动摘要拦截器。

## 启用

发布后在 profile 的 `cordis.patch.yml` 增加一行（本仓库已提供同名文件）：

```yaml
- insert:
    - id: dsh-ocr
      name: dsh-snapshoot-ocr
```

本地开发（把路径换成仓库绝对路径）：

```bash
pnpm dsh web --patch D:/code/dsh-ocr/cordis.dev.yml
```

`cordis.dev.yml` 示例：

```yaml
- insert:
    - id: dsh-ocr
      name: D:/code/dsh-ocr/src/index.ts
```

## 模型文件

把下列文件放到仓库或配置的 `modelDir`（默认是插件工作目录下的 `models/`）。第一版**不自动下载**；缺文件时 `read_image` 返回「引擎未就绪 / 模型未安装」。

| 文件 | 用途 |
| --- | --- |
| `models/blip-encoder.onnx` | 画面描述编码器 |
| `models/blip-decoder.onnx` | 画面描述解码器 |
| `models/blip-vocab.txt` | 描述词表，一行一个 token |
| `models/blip-special.json` | `bosId` / `eosId` / `padId` / `maxLength` |
| `models/ppocrv4-det.onnx` | OCR 检测 |
| `models/ppocrv4-rec.onnx` | OCR 识别 |
| `models/ppocrv4-keys.txt` | OCR 字典，一行一个字符 |

`models/` 已 gitignore，不要把权重提交进 git。

## 工具

`read_image` 参数：`path` 或 `attachment_id` 恰好一个；可选 `include_boxes`、`table`。返回值为字符串。失败也是字符串，不会让整轮对话崩溃。
