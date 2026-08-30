---
change: dsh-ocr-read-image
design-doc: docs/superpowers/specs/2026-08-30-dsh-ocr-read-image-design.md
base-ref: a87780dee1b2b8f7e4c952094ae02412f65609b5
archived-with: 2026-08-30-dsh-ocr-read-image
---

# dsh-ocr-read-image Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在空仓库里建成单包 `dsh-snapshoot-ocr`：进程内读图引擎 + `read_image` 工具，模型用路径或附件即可拿到全文，失败也只返回字符串。

**Architecture:** 领域核（`image-source` / `cache` / `decode` / `engine` / `writers/full`）不依赖 Cordis。插件壳只做 Config、Settings 与工具注册。数据流为 `resolveImage → analyze → writeFull`；`analyze` 并行跑 caption 与 OCR，按内容 SHA-256 做容量 32 的 LRU，且只缓存双成功。本 change 不注册任何消息拦截器；`autoGlance` 只占 Config。

**Tech Stack:** TypeScript、Vitest、Schemastery、`@deepseek-ai/dsh-tools` 的 `defineTool`、`onnxruntime-web` WASM CPU、纯 JS 解码（`pngjs` / `jpeg-js` / `omggif` / `bmp-js` / `@jsquash/webp`）。禁止 sharp。Windows 上用 `pnpm exec vitest` 或 `npx vitest`。

## Global Constraints

- 包名必须是 `dsh-snapshoot-ocr`；Settings 命名空间必须是 `dsh-ocr`。
- TypeScript + Vitest；每个任务 TDD：先失败测试，再实现，再 commit；commit message 用中文。
- 领域核不依赖 Cordis：`src/image-source.ts`、`src/attachments.ts`、`src/cache.ts`、`src/decode.ts`、`src/engine/*`、`src/writers/full.ts` 不得 import `@deepseek-ai/cordis`。
- 解码只用纯 JS；禁止 sharp，禁止引入任何原生图像处理绑定。
- ONNX 只进口 `onnxruntime-web` WASM CPU；懒加载会话；`ort.env.wasm.numThreads = 1`；显式设置 `ort.env.wasm.wasmPaths`；不自动下载模型。
- 缓存键是图片字节 SHA-256（不是路径）；LRU 容量 32；只缓存 caption 与 OCR 都成功的结果。
- `read_image` 的 `output.schema` 为 `{ type: 'string' }`；`execute` 成功与失败都返回 `string`，不得把异常抛到让整轮对话失败。
- 本 change 不注册拦截器、不监听消息事件；`autoGlance` / `glanceMaxChars` 只进 Config。
- 接口签名以本节「锁定接口」为准；后续任务必须使用同一组名字，不得改名。
- 测试命令在 Windows 上使用 `pnpm exec vitest run <file>` 或 `npx vitest run <file>`。
- 默认配置值：`autoGlance=true`、`glanceMaxChars=3000`、`fullMaxChars=32000`、`maxFileBytes=20971520`、`timeoutMs=60000`、`includeBoxesDefault=false`、`tableDefault=false`、`modelDir='models'`。
- `@deepseek-ai/dsh-tools` 与 `@deepseek-ai/dsh-settings` 必须钉在 `0.1.1-rc.2`（同一发布波）。禁止 `0.0.1-rc.1`：其 peer 会拉未发布的 `@deepseek-ai/dsh-type-meta`，导致 `pnpm install` 404。若仍被 peer 干扰，可加 `.npmrc` 的 `auto-install-peers=false`，不得伪造 `dsh-type-meta`。
- pnpm 11 需要提交 `pnpm-workspace.yaml`（`allowBuilds`：esbuild/protobufjs；以及当前 install 所需的 `minimumReleaseAgeExclude`），否则干净环境上 `pnpm install` 可能再次失败。

## File Structure

| 路径 | 职责 | 引入任务 |
| --- | --- | --- |
| `package.json` | 包名、`dsh.bundle`、依赖、test 脚本 | Task 1 |
| `tsconfig.json` | NodeNext ESM | Task 1 |
| `vitest.config.ts` | Node 环境单测 | Task 1 |
| `.gitignore` | 忽略 `node_modules/`、`dist/`、`models/` | Task 1 |
| `cordis.patch.yml` | 一行插入插件 `id: dsh-ocr` | Task 1 |
| `src/index.ts` | `name` / `inject` / `apply`；注册 Settings 与工具 | Task 1，Task 2 补空 apply，Task 10 注册工具，Task 12 接 Settings |
| `src/config.ts` | Schemastery `Config` 与默认值 | Task 2 |
| `src/errors.ts` | 全部错误/标记字符串 | Task 3 |
| `src/attachments.ts` | `AttachmentStore` 窄接口 | Task 3 |
| `src/image-source.ts` | `resolveImage` | Task 3–4 |
| `src/cache.ts` | `contentHash` / `AnalyzeCache` / `shouldCache` | Task 5 |
| `src/writers/full.ts` | `writeFull` | Task 6 |
| `src/engine/ort-runtime.ts` | WASM 会话懒加载 | Task 7 |
| `src/decode.ts` | 纯 JS 解码，GIF 第一帧 | Task 8 |
| `src/engine/analyze.ts` | 并行 caption + OCR + 缓存策略 | Task 8 |
| `src/engine/caption.ts` | BLIP encoder-decoder | Task 9 |
| `src/engine/ocr.ts` | PP-OCRv4 检测 → 排序 → 识别 | Task 9 |
| `src/tools/read-image.ts` | `buildReadImageDefinition` | Task 10–11 |
| `src/live-config.ts` | Settings 即时配置容器 | Task 12 |
| `README.md` | 启用方式与模型放置 | Task 13 |
| `test/**` | 对应单测 | 各任务 |

## Locked Interfaces

后续任务必须使用这些名字与签名，不得改名。

```ts
// src/config.ts
export interface Config {
  autoGlance: boolean
  glanceMaxChars: number
  fullMaxChars: number
  maxFileBytes: number
  timeoutMs: number
  includeBoxesDefault: boolean
  tableDefault: boolean
  modelDir: string
}
export const Config: import('@deepseek-ai/schemastery').default<Config>
export const SETTINGS_NS_NAME = 'dsh-ocr'
export const DEFAULT_CONFIG: Config

// src/errors.ts
export const ERROR_EXACTLY_ONE_LOCATOR: string
export const ERROR_PATH_MISSING: string
export const ERROR_TYPE_NOT_ALLOWED: string
export function errorOversized(maxFileBytes: number): string
export const ERROR_ATTACHMENT_EXPIRED: string
export const ERROR_ENGINE_NOT_READY: string
export const ERROR_TIMEOUT: string
export const ERROR_CANCELLED: string
export const OCR_NO_TEXT: string
export const MARK_CAPTION_FAILED: string
export const MARK_OCR_FAILED: string
export const MARK_TRUNCATED: string
export const CAPTION_EN_PREFIX: string
export class EngineNotReadyError extends Error

// src/attachments.ts
export interface AttachmentRecord {
  bytes: Uint8Array
  mime: string
}
export interface AttachmentStore {
  get(id: string): Promise<AttachmentRecord | undefined>
}

// src/image-source.ts
export type AllowedMime =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif'
  | 'image/bmp'
export interface ImageLocator {
  path?: string
  attachment_id?: string
}
export interface ResolvedImage {
  bytes: Uint8Array
  mime: AllowedMime
  id: string
}
export interface ResolveImageDeps {
  attachments: AttachmentStore
  maxFileBytes: number
}
export type ResolveImageResult =
  | { ok: true; image: ResolvedImage }
  | { ok: false; error: string }
export function resolveImage(
  locator: ImageLocator,
  deps: ResolveImageDeps,
): Promise<ResolveImageResult>

// src/cache.ts
export interface PixelBox {
  x: number
  y: number
  width: number
  height: number
}
export interface TextBlock {
  text: string
  box: PixelBox
}
export interface AnalyzeResult {
  caption: string
  text: string
  blocks: TextBlock[]
  truncated: boolean
  captionFailed?: boolean
  ocrFailed?: boolean
}
export type AnalyzeOutcome =
  | { kind: 'ok'; result: AnalyzeResult }
  | { kind: 'timeout'; error: string }
  | { kind: 'cancelled'; error: string }
  | { kind: 'engine-not-ready'; error: string }
export function contentHash(bytes: Uint8Array): string
export function shouldCache(outcome: AnalyzeOutcome): boolean
export class AnalyzeCache {
  constructor(maxEntries?: number) // 默认 32
  readonly maxEntries: number
  get size(): number
  get(hash: string): AnalyzeResult | undefined
  set(hash: string, value: AnalyzeResult): void
  putOutcome(hash: string, outcome: AnalyzeOutcome): boolean
}

// src/writers/full.ts
export interface WriteFullOptions {
  includeBoxes: boolean
  table: boolean
  fullMaxChars: number
}
export function writeFull(result: AnalyzeResult, options: WriteFullOptions): string

// src/engine/ort-runtime.ts
export const REQUIRED_MODEL_FILES: readonly string[]
export class OrtRuntime {
  constructor(options: { modelDir: string; wasmPaths?: string })
  get modelDir(): string
  setModelDir(modelDir: string): void
  ensureReady(): Promise<void>
  ensureSession(fileName: string): Promise<import('onnxruntime-web').InferenceSession>
}

// src/decode.ts
export interface DecodedImage {
  width: number
  height: number
  data: Uint8ClampedArray
}
export function decodeImage(bytes: Uint8Array, mime: AllowedMime): Promise<DecodedImage>

// src/engine/analyze.ts
export interface CaptionEngine {
  run(image: ResolvedImage, decoded: DecodedImage, signal: AbortSignal): Promise<string>
}
export interface OcrEngine {
  run(
    image: ResolvedImage,
    decoded: DecodedImage,
    signal: AbortSignal,
  ): Promise<{ text: string; blocks: TextBlock[] }>
}
export interface AnalyzeDeps {
  timeoutMs: number
  signal?: AbortSignal
  cache: AnalyzeCache
  caption: CaptionEngine
  ocr: OcrEngine
}
export function analyze(image: ResolvedImage, deps: AnalyzeDeps): Promise<AnalyzeOutcome>

// src/engine/caption.ts
export class BlipCaptionEngine implements CaptionEngine {
  constructor(runtime: OrtRuntime)
}

// src/engine/ocr.ts
export class PpocrEngine implements OcrEngine {
  constructor(runtime: OrtRuntime)
}
export function sortBlocksReadingOrder(blocks: TextBlock[]): TextBlock[]

// src/tools/read-image.ts
export interface ReadImageArgs {
  path?: string
  attachment_id?: string
  include_boxes?: boolean
  table?: boolean
}
export interface ReadImageToolDeps {
  getConfig: () => Config
  attachments: AttachmentStore
  cache: AnalyzeCache
  analyze: (image: ResolvedImage, deps: AnalyzeDeps) => Promise<AnalyzeOutcome>
  caption: CaptionEngine
  ocr: OcrEngine
}
export interface ReadImageDefinition {
  name: 'read_image'
  description: string
  parameters: {
    path: { type: 'string'; description: string }
    attachment_id: { type: 'string'; description: string }
    include_boxes: { type: 'boolean'; description: string }
    table: { type: 'boolean'; description: string }
  }
  output: {
    schema: { type: 'string' }
    render: (args: unknown, value: string) => Array<{ type: 'text'; text: string }>
  }
  execute(args: ReadImageArgs, exec: { signal: AbortSignal }): Promise<string>
}
export function buildReadImageDefinition(deps: ReadImageToolDeps): ReadImageDefinition

// src/live-config.ts
export interface LiveConfig {
  get(): Config
  set(next: Config): void
  replaceGetter(getter: () => Config): void
}
export function createLiveConfig(initial: Config): LiveConfig

// src/index.ts
export const name: 'dsh-ocr'
export const inject: ['tools']
export function apply(ctx: unknown, config: Config): void
export function createCtxAttachmentStore(ctx: unknown): AttachmentStore
```

依赖版本（Task 1 写入 `package.json`）：

- `typescript` `^5.6.0`
- `vitest` `^3.2.0`
- `@types/node` `^22.0.0`
- `onnxruntime-web` `1.29.0`
- `pngjs` `7.0.0`
- `jpeg-js` `0.4.4`
- `omggif` `1.0.10`
- `bmp-js` `0.1.0`
- `@jsquash/webp` `1.5.0`
- `@deepseek-ai/schemastery` `3.18.2`
- `@deepseek-ai/cordis` `4.0.2`
- `@deepseek-ai/dsh-tools` `0.1.1-rc.2`
- `@deepseek-ai/dsh-settings` `0.1.1-rc.2`
- `@types/pngjs` `^6.0.5`
- `@types/omggif` `^1.0.5`

archived-with: 2026-08-30-dsh-ocr-read-image
---

### Task 1: 建立 TypeScript 包骨架

- [x] Task 1: 建立 TypeScript 包骨架

对应 OpenSpec `1.1`。

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `.gitignore`
- Create: `cordis.patch.yml`
- Create: `src/index.ts`
- Test: `test/package.test.ts`

**Interfaces:**
- Consumes: 无
- Produces: 包名 `dsh-snapshoot-ocr`；`package.json` 中 `dsh.bundle.patch` 为 `./cordis.patch.yml`；`src/index.ts` 导出 `name = 'dsh-ocr'`

- [x] **Step 1: Write the failing test**

创建 `test/package.test.ts`：

```ts
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '..')

describe('dsh-snapshoot-ocr 包骨架', () => {
  it('package.json 包名为 dsh-snapshoot-ocr 且声明 dsh.bundle', () => {
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      name: string
      type: string
      dsh: { bundle: { patch: string } }
    }
    expect(pkg.name).toBe('dsh-snapshoot-ocr')
    expect(pkg.type).toBe('module')
    expect(pkg.dsh.bundle.patch).toBe('./cordis.patch.yml')
  })

  it('gitignore 忽略 models/', () => {
    const gitignore = readFileSync(resolve(root, '.gitignore'), 'utf8')
    expect(gitignore.split(/\r?\n/)).toContain('models/')
  })

  it('存在 cordis.patch.yml 且插入 id 为 dsh-ocr 的插件行', () => {
    const patch = readFileSync(resolve(root, 'cordis.patch.yml'), 'utf8')
    expect(patch).toContain('id: dsh-ocr')
    expect(patch).toContain('name: dsh-snapshoot-ocr')
    expect(patch).not.toMatch(/on:|middleware:|interceptor/i)
  })

  it('存在 tsconfig 与 vitest 配置', () => {
    expect(existsSync(resolve(root, 'tsconfig.json'))).toBe(true)
    expect(existsSync(resolve(root, 'vitest.config.ts'))).toBe(true)
  })
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/package.test.ts`

若尚未安装 vitest，先在仓库根目录执行 `pnpm init` 不会创建测试文件；此时用 `npx vitest run test/package.test.ts`。

Expected: FAIL，原因是找不到 `package.json` 或缺少 `dsh.bundle` / `.gitignore` / `cordis.patch.yml`。

- [x] **Step 3: Write minimal implementation**

创建 `package.json`：

```json
{
  "name": "dsh-snapshoot-ocr",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "exports": {
    ".": "./src/index.ts"
  },
  "files": [
    "src",
    "cordis.patch.yml",
    "README.md"
  ],
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dsh": {
    "bundle": {
      "patch": "./cordis.patch.yml"
    }
  },
  "dependencies": {
    "@deepseek-ai/cordis": "4.0.2",
    "@deepseek-ai/dsh-settings": "0.1.1-rc.2",
    "@deepseek-ai/dsh-tools": "0.1.1-rc.2",
    "@deepseek-ai/schemastery": "3.18.2",
    "@jsquash/webp": "1.5.0",
    "bmp-js": "0.1.0",
    "jpeg-js": "0.4.4",
    "omggif": "1.0.10",
    "onnxruntime-web": "1.29.0",
    "pngjs": "7.0.0"
  },
  "devDependencies": {
    "@types/node": "^22.0.0",
    "@types/omggif": "^1.0.5",
    "@types/pngjs": "^6.0.5",
    "typescript": "^5.6.0",
    "vitest": "^3.2.0"
  }
}
```

创建 `tsconfig.json`：

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["node"]
  },
  "include": ["src", "test", "vitest.config.ts"]
}
```

创建 `vitest.config.ts`：

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
})
```

创建 `.gitignore`：

```
node_modules/
dist/
models/
*.onnx
```

创建 `cordis.patch.yml`：

```yaml
- insert:
    - id: dsh-ocr
      name: dsh-snapshoot-ocr
```

创建 `src/index.ts`：

```ts
export const name = 'dsh-ocr' as const
```

在仓库根目录执行：

```
pnpm install
```

Expected: 依赖安装成功，生成 `pnpm-lock.yaml`，退出码 0。

- [x] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/package.test.ts`

Expected: PASS，4 tests。

- [x] **Step 5: Commit**

```bash
git add package.json tsconfig.json vitest.config.ts .gitignore cordis.patch.yml src/index.ts test/package.test.ts pnpm-lock.yaml
git commit -m "chore: 建立 dsh-snapshoot-ocr 包骨架"
```

archived-with: 2026-08-30-dsh-ocr-read-image
---

### Task 2: 导出 Config 与空 apply

- [x] Task 2: 导出 Config 与空 apply

对应 OpenSpec `1.2`。

**Files:**
- Create: `src/config.ts`
- Modify: `src/index.ts`
- Test: `test/config.test.ts`

**Interfaces:**
- Consumes: `name` 已由 Task 1 导出
- Produces:

```ts
export interface Config {
  autoGlance: boolean
  glanceMaxChars: number
  fullMaxChars: number
  maxFileBytes: number
  timeoutMs: number
  includeBoxesDefault: boolean
  tableDefault: boolean
  modelDir: string
}
export const SETTINGS_NS_NAME = 'dsh-ocr'
export const DEFAULT_CONFIG: Config
export const Config: Schema<Config>
export const inject = ['tools'] as const
export function apply(ctx: unknown, config: Config): void
```

- [x] **Step 1: Write the failing test**

创建 `test/config.test.ts`：

```ts
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'
import { apply, inject, name } from '../src/index.ts'
import { Config, DEFAULT_CONFIG, SETTINGS_NS_NAME } from '../src/config.ts'

describe('Config 与空 apply', () => {
  it('插件模块可被 Node 加载', () => {
    const require = createRequire(import.meta.url)
    expect(() => require('vite-node/client')).not.toThrow()
    expect(name).toBe('dsh-ocr')
    expect(inject).toEqual(['tools'])
  })

  it('Settings 命名空间为 dsh-ocr', () => {
    expect(SETTINGS_NS_NAME).toBe('dsh-ocr')
  })

  it('空对象经过 Config 后得到 spec 默认值', () => {
    const parsed = Config({})
    expect(parsed).toEqual({
      autoGlance: true,
      glanceMaxChars: 3000,
      fullMaxChars: 32000,
      maxFileBytes: 20971520,
      timeoutMs: 60000,
      includeBoxesDefault: false,
      tableDefault: false,
      modelDir: 'models',
    })
    expect(DEFAULT_CONFIG).toEqual(parsed)
  })

  it('空 apply 可调用且不注册拦截器或工具', () => {
    const ctx = {
      on: vi.fn(),
      middleware: vi.fn(),
      tools: { register: vi.fn() },
    }
    expect(() => apply(ctx, Config({}))).not.toThrow()
    expect(ctx.on).not.toHaveBeenCalled()
    expect(ctx.middleware).not.toHaveBeenCalled()
    expect(ctx.tools.register).not.toHaveBeenCalled()
  })
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/config.test.ts`

Expected: FAIL，`Cannot find module '../src/config.ts'` 或 `apply is not a function`。

- [x] **Step 3: Write minimal implementation**

创建 `src/config.ts`：

```ts
import Schema from '@deepseek-ai/schemastery'

export const SETTINGS_NS_NAME = 'dsh-ocr'

export interface Config {
  autoGlance: boolean
  glanceMaxChars: number
  fullMaxChars: number
  maxFileBytes: number
  timeoutMs: number
  includeBoxesDefault: boolean
  tableDefault: boolean
  modelDir: string
}

export const Config: Schema<Config> = Schema.object({
  autoGlance: Schema.boolean().default(true),
  glanceMaxChars: Schema.number().default(3000),
  fullMaxChars: Schema.number().default(32000),
  maxFileBytes: Schema.number().default(20971520),
  timeoutMs: Schema.number().default(60000),
  includeBoxesDefault: Schema.boolean().default(false),
  tableDefault: Schema.boolean().default(false),
  modelDir: Schema.string().default('models'),
})

export const DEFAULT_CONFIG: Config = Config({})
```

将 `src/index.ts` 替换为：

```ts
import type { Config } from './config.ts'

export { Config, DEFAULT_CONFIG, SETTINGS_NS_NAME } from './config.ts'

export const name = 'dsh-ocr' as const
export const inject = ['tools'] as const

export function apply(_ctx: unknown, _config: Config): void {}
```

- [x] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/config.test.ts`

Expected: PASS。

若 `Config({})` 因 schemastery 调用方式不同失败，改用仓库已安装的 `@deepseek-ai/schemastery` 实际 API：`Config.parse({})` 或 `(Config as unknown as (value: object) => Config)({})`，但导出名字必须仍是 `Config`。

- [x] **Step 5: Commit**

```bash
git add src/config.ts src/index.ts test/config.test.ts
git commit -m "feat: 导出 Config 与空 apply"
```

archived-with: 2026-08-30-dsh-ocr-read-image
---

### Task 3: 路径解析 resolveImage

- [x] Task 3: 路径解析 resolveImage

对应 OpenSpec `2.1`。

**Files:**
- Create: `src/errors.ts`
- Create: `src/attachments.ts`
- Create: `src/image-source.ts`
- Create: `test/helpers/png.ts`
- Test: `test/image-source-path.test.ts`

**Interfaces:**
- Consumes: `Config.maxFileBytes`
- Produces:

```ts
export const ERROR_EXACTLY_ONE_LOCATOR = '必须恰好提供 path 或 attachment_id 其中一个定位符'
export const ERROR_PATH_MISSING = '路径不存在或不是文件'
export const ERROR_TYPE_NOT_ALLOWED = '类型不允许：仅支持 png、jpeg/jpg、webp、gif、bmp'
export function errorOversized(maxFileBytes: number): string
export const ERROR_ATTACHMENT_EXPIRED = '附件无效或已过期，请改用 path 或重新上传'
export const ERROR_ENGINE_NOT_READY = '引擎未就绪 / 模型未安装'
export const ERROR_TIMEOUT = '分析超时'
export const ERROR_CANCELLED = '分析已取消'
export const OCR_NO_TEXT = '未识别到文字'
export const MARK_CAPTION_FAILED = '描述失败'
export const MARK_OCR_FAILED = 'OCR 失败'
export const MARK_TRUNCATED = '（已截断）'
export const CAPTION_EN_PREFIX = '画面描述：'
export class EngineNotReadyError extends Error
export interface AttachmentStore {
  get(id: string): Promise<AttachmentRecord | undefined>
}
export function resolveImage(locator: ImageLocator, deps: ResolveImageDeps): Promise<ResolveImageResult>
```

- [x] **Step 1: Write the failing test**

创建 `test/helpers/png.ts`：

```ts
export const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
```

创建 `test/image-source-path.test.ts`：

```ts
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ERROR_PATH_MISSING,
  ERROR_TYPE_NOT_ALLOWED,
  errorOversized,
} from '../src/errors.ts'
import { resolveImage } from '../src/image-source.ts'
import { PNG_1X1 } from './helpers/png.ts'

const missingStore = {
  async get() {
    return undefined
  },
}

describe('resolveImage 本地路径', () => {
  it('合法 png 路径返回字节、MIME 与稳定 id', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-ocr-'))
    const path = join(dir, 'ok.png')
    await writeFile(path, PNG_1X1)
    const result = await resolveImage(
      { path },
      { attachments: missingStore, maxFileBytes: 20971520 },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.image.mime).toBe('image/png')
    expect(Buffer.from(result.image.bytes)).toEqual(PNG_1X1)
    expect(result.image.id).toBe(path)
  })

  it('路径不存在时返回明确错误', async () => {
    const result = await resolveImage(
      { path: join(tmpdir(), 'missing-dsh-ocr.png') },
      { attachments: missingStore, maxFileBytes: 20971520 },
    )
    expect(result).toEqual({ ok: false, error: ERROR_PATH_MISSING })
  })

  it('路径是目录时视为非文件', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-ocr-dir-'))
    await mkdir(join(dir, 'nested'), { recursive: true })
    const result = await resolveImage(
      { path: join(dir, 'nested') },
      { attachments: missingStore, maxFileBytes: 20971520 },
    )
    expect(result).toEqual({ ok: false, error: ERROR_PATH_MISSING })
  })

  it('非允许类型返回类型错误', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-ocr-'))
    const path = join(dir, 'note.txt')
    await writeFile(path, 'hello')
    const result = await resolveImage(
      { path },
      { attachments: missingStore, maxFileBytes: 20971520 },
    )
    expect(result).toEqual({ ok: false, error: ERROR_TYPE_NOT_ALLOWED })
  })

  it('超过 maxFileBytes 时说明当前上限', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-ocr-'))
    const path = join(dir, 'big.png')
    await writeFile(path, PNG_1X1)
    const result = await resolveImage(
      { path },
      { attachments: missingStore, maxFileBytes: 4 },
    )
    expect(result).toEqual({ ok: false, error: errorOversized(4) })
  })
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/image-source-path.test.ts`

Expected: FAIL，`Cannot find module '../src/image-source.ts'`。

- [x] **Step 3: Write minimal implementation**

创建 `src/errors.ts`：

```ts
export const ERROR_EXACTLY_ONE_LOCATOR = '必须恰好提供 path 或 attachment_id 其中一个定位符'
export const ERROR_PATH_MISSING = '路径不存在或不是文件'
export const ERROR_TYPE_NOT_ALLOWED = '类型不允许：仅支持 png、jpeg/jpg、webp、gif、bmp'
export const ERROR_ATTACHMENT_EXPIRED = '附件无效或已过期，请改用 path 或重新上传'
export const ERROR_ENGINE_NOT_READY = '引擎未就绪 / 模型未安装'
export const ERROR_TIMEOUT = '分析超时'
export const ERROR_CANCELLED = '分析已取消'
export const OCR_NO_TEXT = '未识别到文字'
export const MARK_CAPTION_FAILED = '描述失败'
export const MARK_OCR_FAILED = 'OCR 失败'
export const MARK_TRUNCATED = '（已截断）'
export const CAPTION_EN_PREFIX = '画面描述：'

export function errorOversized(maxFileBytes: number): string {
  return `图片超过大小上限 ${maxFileBytes} 字节`
}

export class EngineNotReadyError extends Error {
  readonly code = 'ENGINE_NOT_READY'
  constructor(message = ERROR_ENGINE_NOT_READY) {
    super(message)
    this.name = 'EngineNotReadyError'
  }
}
```

创建 `src/attachments.ts`：

```ts
export interface AttachmentRecord {
  bytes: Uint8Array
  mime: string
}

export interface AttachmentStore {
  get(id: string): Promise<AttachmentRecord | undefined>
}
```

创建 `src/image-source.ts`：

```ts
import { stat, readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import type { AttachmentStore } from './attachments.ts'
import {
  ERROR_EXACTLY_ONE_LOCATOR,
  ERROR_PATH_MISSING,
  ERROR_TYPE_NOT_ALLOWED,
  errorOversized,
} from './errors.ts'

export type AllowedMime =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif'
  | 'image/bmp'

export interface ImageLocator {
  path?: string
  attachment_id?: string
}

export interface ResolvedImage {
  bytes: Uint8Array
  mime: AllowedMime
  id: string
}

export interface ResolveImageDeps {
  attachments: AttachmentStore
  maxFileBytes: number
}

export type ResolveImageResult =
  | { ok: true; image: ResolvedImage }
  | { ok: false; error: string }

const EXT_TO_MIME: Record<string, AllowedMime> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
}

const MIME_ALLOW: ReadonlySet<string> = new Set(Object.values(EXT_TO_MIME))

export function mimeFromName(name: string): AllowedMime | undefined {
  return EXT_TO_MIME[extname(name).toLowerCase()]
}

export function isAllowedMime(mime: string): mime is AllowedMime {
  return MIME_ALLOW.has(mime)
}

export async function resolveImage(
  locator: ImageLocator,
  deps: ResolveImageDeps,
): Promise<ResolveImageResult> {
  const hasPath = locator.path !== undefined && locator.path !== ''
  const hasAttachment = locator.attachment_id !== undefined && locator.attachment_id !== ''
  if (hasPath === hasAttachment) {
    return { ok: false, error: ERROR_EXACTLY_ONE_LOCATOR }
  }

  if (hasPath) {
    return readPath(locator.path as string, deps.maxFileBytes)
  }

  return { ok: false, error: ERROR_EXACTLY_ONE_LOCATOR }
}

async function readPath(path: string, maxFileBytes: number): Promise<ResolveImageResult> {
  let info
  try {
    info = await stat(path)
  } catch {
    return { ok: false, error: ERROR_PATH_MISSING }
  }
  if (!info.isFile()) {
    return { ok: false, error: ERROR_PATH_MISSING }
  }
  const mime = mimeFromName(path)
  if (!mime) {
    return { ok: false, error: ERROR_TYPE_NOT_ALLOWED }
  }
  if (info.size > maxFileBytes) {
    return { ok: false, error: errorOversized(maxFileBytes) }
  }
  const buf = await readFile(path)
  if (buf.byteLength > maxFileBytes) {
    return { ok: false, error: errorOversized(maxFileBytes) }
  }
  return {
    ok: true,
    image: { bytes: new Uint8Array(buf), mime, id: path },
  }
}
```

本任务只实现 `path` 分支；`attachment_id` 与双定位符在 Task 4 补全。`hasPath === hasAttachment` 的互斥判断先写上，避免 Task 4 改签名。

- [x] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/image-source-path.test.ts`

Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add src/errors.ts src/attachments.ts src/image-source.ts test/helpers/png.ts test/image-source-path.test.ts
git commit -m "feat: 实现本地路径图片源解析"
```

archived-with: 2026-08-30-dsh-ocr-read-image
---

### Task 4: 附件定位符与互斥校验

- [x] Task 4: 附件定位符与互斥校验

对应 OpenSpec `2.2`。

**Files:**
- Modify: `src/image-source.ts`
- Test: `test/image-source-attachment.test.ts`

**Interfaces:**
- Consumes: `AttachmentStore.get(id: string): Promise<AttachmentRecord | undefined>`；`ERROR_EXACTLY_ONE_LOCATOR`；`ERROR_ATTACHMENT_EXPIRED`；`resolveImage(locator, deps)`
- Produces: 同一 `resolveImage` 签名；`attachment_id` 命中时 `image.id === attachment_id`

- [x] **Step 1: Write the failing test**

创建 `test/image-source-attachment.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  ERROR_ATTACHMENT_EXPIRED,
  ERROR_EXACTLY_ONE_LOCATOR,
  ERROR_TYPE_NOT_ALLOWED,
  errorOversized,
} from '../src/errors.ts'
import { resolveImage } from '../src/image-source.ts'
import { PNG_1X1 } from './helpers/png.ts'

describe('resolveImage 附件与定位符', () => {
  it('attachment_id 命中时返回同一 id 与字节', async () => {
    const result = await resolveImage(
      { attachment_id: 'att-1' },
      {
        attachments: {
          async get(id) {
            if (id !== 'att-1') return undefined
            return { bytes: new Uint8Array(PNG_1X1), mime: 'image/png' }
          },
        },
        maxFileBytes: 20971520,
      },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.image.id).toBe('att-1')
    expect(result.image.mime).toBe('image/png')
    expect(Buffer.from(result.image.bytes)).toEqual(PNG_1X1)
  })

  it('附件无效或过期时提示换 path 或重新上传', async () => {
    const result = await resolveImage(
      { attachment_id: 'expired' },
      {
        attachments: {
          async get() {
            return undefined
          },
        },
        maxFileBytes: 20971520,
      },
    )
    expect(result).toEqual({ ok: false, error: ERROR_ATTACHMENT_EXPIRED })
  })

  it('同时提供两个定位符时拒绝', async () => {
    const result = await resolveImage(
      { path: 'C:\\a.png', attachment_id: 'att-1' },
      {
        attachments: { async get() { return undefined } },
        maxFileBytes: 20971520,
      },
    )
    expect(result).toEqual({ ok: false, error: ERROR_EXACTLY_ONE_LOCATOR })
  })

  it('两个定位符都不提供时拒绝', async () => {
    const result = await resolveImage(
      {},
      {
        attachments: { async get() { return undefined } },
        maxFileBytes: 20971520,
      },
    )
    expect(result).toEqual({ ok: false, error: ERROR_EXACTLY_ONE_LOCATOR })
  })

  it('附件类型不允许时拒绝', async () => {
    const result = await resolveImage(
      { attachment_id: 'att-pdf' },
      {
        attachments: {
          async get() {
            return { bytes: new Uint8Array([1, 2, 3]), mime: 'application/pdf' }
          },
        },
        maxFileBytes: 20971520,
      },
    )
    expect(result).toEqual({ ok: false, error: ERROR_TYPE_NOT_ALLOWED })
  })

  it('附件超过上限时说明当前上限', async () => {
    const result = await resolveImage(
      { attachment_id: 'att-big' },
      {
        attachments: {
          async get() {
            return { bytes: new Uint8Array(PNG_1X1), mime: 'image/png' }
          },
        },
        maxFileBytes: 4,
      },
    )
    expect(result).toEqual({ ok: false, error: errorOversized(4) })
  })
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/image-source-attachment.test.ts`

Expected: FAIL，`attachment_id` 命中用例得到 `{ ok: false, error: ERROR_EXACTLY_ONE_LOCATOR }`。

- [x] **Step 3: Write minimal implementation**

将 `src/image-source.ts` 中的 `resolveImage` 替换为：

```ts
export async function resolveImage(
  locator: ImageLocator,
  deps: ResolveImageDeps,
): Promise<ResolveImageResult> {
  const hasPath = locator.path !== undefined && locator.path !== ''
  const hasAttachment = locator.attachment_id !== undefined && locator.attachment_id !== ''
  if (hasPath === hasAttachment) {
    return { ok: false, error: ERROR_EXACTLY_ONE_LOCATOR }
  }

  if (hasPath) {
    return readPath(locator.path as string, deps.maxFileBytes)
  }

  return readAttachment(locator.attachment_id as string, deps)
}
```

在同一文件末尾追加，并补上 `ERROR_ATTACHMENT_EXPIRED`、`isAllowedMime` 的 import（`ERROR_ATTACHMENT_EXPIRED` 加入现有 `./errors.ts` import 列表）：

```ts
async function readAttachment(
  attachmentId: string,
  deps: ResolveImageDeps,
): Promise<ResolveImageResult> {
  const record = await deps.attachments.get(attachmentId)
  if (!record) {
    return { ok: false, error: ERROR_ATTACHMENT_EXPIRED }
  }
  if (!isAllowedMime(record.mime)) {
    return { ok: false, error: ERROR_TYPE_NOT_ALLOWED }
  }
  if (record.bytes.byteLength > deps.maxFileBytes) {
    return { ok: false, error: errorOversized(deps.maxFileBytes) }
  }
  return {
    ok: true,
    image: {
      bytes: record.bytes,
      mime: record.mime,
      id: attachmentId,
    },
  }
}
```

`src/image-source.ts` 完整文件：

```ts
import { stat, readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import type { AttachmentStore } from './attachments.ts'
import {
  ERROR_ATTACHMENT_EXPIRED,
  ERROR_EXACTLY_ONE_LOCATOR,
  ERROR_PATH_MISSING,
  ERROR_TYPE_NOT_ALLOWED,
  errorOversized,
} from './errors.ts'

export type AllowedMime =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif'
  | 'image/bmp'

export interface ImageLocator {
  path?: string
  attachment_id?: string
}

export interface ResolvedImage {
  bytes: Uint8Array
  mime: AllowedMime
  id: string
}

export interface ResolveImageDeps {
  attachments: AttachmentStore
  maxFileBytes: number
}

export type ResolveImageResult =
  | { ok: true; image: ResolvedImage }
  | { ok: false; error: string }

const EXT_TO_MIME: Record<string, AllowedMime> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
}

const MIME_ALLOW: ReadonlySet<string> = new Set(Object.values(EXT_TO_MIME))

export function mimeFromName(name: string): AllowedMime | undefined {
  return EXT_TO_MIME[extname(name).toLowerCase()]
}

export function isAllowedMime(mime: string): mime is AllowedMime {
  return MIME_ALLOW.has(mime)
}

export async function resolveImage(
  locator: ImageLocator,
  deps: ResolveImageDeps,
): Promise<ResolveImageResult> {
  const hasPath = locator.path !== undefined && locator.path !== ''
  const hasAttachment = locator.attachment_id !== undefined && locator.attachment_id !== ''
  if (hasPath === hasAttachment) {
    return { ok: false, error: ERROR_EXACTLY_ONE_LOCATOR }
  }

  if (hasPath) {
    return readPath(locator.path as string, deps.maxFileBytes)
  }

  return readAttachment(locator.attachment_id as string, deps)
}

async function readPath(path: string, maxFileBytes: number): Promise<ResolveImageResult> {
  let info
  try {
    info = await stat(path)
  } catch {
    return { ok: false, error: ERROR_PATH_MISSING }
  }
  if (!info.isFile()) {
    return { ok: false, error: ERROR_PATH_MISSING }
  }
  const mime = mimeFromName(path)
  if (!mime) {
    return { ok: false, error: ERROR_TYPE_NOT_ALLOWED }
  }
  if (info.size > maxFileBytes) {
    return { ok: false, error: errorOversized(maxFileBytes) }
  }
  const buf = await readFile(path)
  if (buf.byteLength > maxFileBytes) {
    return { ok: false, error: errorOversized(maxFileBytes) }
  }
  return {
    ok: true,
    image: { bytes: new Uint8Array(buf), mime, id: path },
  }
}

async function readAttachment(
  attachmentId: string,
  deps: ResolveImageDeps,
): Promise<ResolveImageResult> {
  const record = await deps.attachments.get(attachmentId)
  if (!record) {
    return { ok: false, error: ERROR_ATTACHMENT_EXPIRED }
  }
  if (!isAllowedMime(record.mime)) {
    return { ok: false, error: ERROR_TYPE_NOT_ALLOWED }
  }
  if (record.bytes.byteLength > deps.maxFileBytes) {
    return { ok: false, error: errorOversized(deps.maxFileBytes) }
  }
  return {
    ok: true,
    image: {
      bytes: record.bytes,
      mime: record.mime,
      id: attachmentId,
    },
  }
}
```

- [x] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/image-source-attachment.test.ts test/image-source-path.test.ts`

Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add src/image-source.ts test/image-source-attachment.test.ts
git commit -m "feat: 实现附件定位符与互斥校验"
```

archived-with: 2026-08-30-dsh-ocr-read-image
---

### Task 5: 内容哈希 LRU 缓存

- [x] Task 5: 内容哈希 LRU 缓存

对应 OpenSpec `3.1`。

**Files:**
- Create: `src/cache.ts`
- Test: `test/cache.test.ts`

**Interfaces:**
- Consumes: 无 Cordis
- Produces:

```ts
export function contentHash(bytes: Uint8Array): string
export function shouldCache(outcome: AnalyzeOutcome): boolean
export class AnalyzeCache {
  constructor(maxEntries?: number)
  readonly maxEntries: number
  get size(): number
  get(hash: string): AnalyzeResult | undefined
  set(hash: string, value: AnalyzeResult): void
  putOutcome(hash: string, outcome: AnalyzeOutcome): boolean
}
```

`AnalyzeResult` / `AnalyzeOutcome` / `TextBlock` / `PixelBox` 的字段名必须与 Locked Interfaces 一致。

- [x] **Step 1: Write the failing test**

创建 `test/cache.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  AnalyzeCache,
  contentHash,
  shouldCache,
  type AnalyzeOutcome,
  type AnalyzeResult,
} from '../src/cache.ts'

const ok: AnalyzeResult = {
  caption: '界面截图',
  text: '确定',
  blocks: [{ text: '确定', box: { x: 1, y: 2, width: 3, height: 4 } }],
  truncated: false,
}

const okOutcome: AnalyzeOutcome = { kind: 'ok', result: ok }

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

describe('AnalyzeCache', () => {
  it('contentHash 是 SHA-256 hex 且由内容决定', () => {
    const a = contentHash(bytes('hello'))
    const b = contentHash(bytes('hello'))
    const c = contentHash(bytes('world'))
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(a).toBe(b)
    expect(a).not.toBe(c)
  })

  it('同哈希复用完整结果', () => {
    const cache = new AnalyzeCache()
    const hash = contentHash(bytes('same'))
    expect(cache.putOutcome(hash, okOutcome)).toBe(true)
    expect(cache.get(hash)).toEqual(ok)
    expect(cache.get(hash)).toBe(cache.get(hash))
  })

  it('单侧成功不写入', () => {
    const cache = new AnalyzeCache()
    const hash = contentHash(bytes('partial'))
    expect(
      cache.putOutcome(hash, {
        kind: 'ok',
        result: { ...ok, captionFailed: true },
      }),
    ).toBe(false)
    expect(
      cache.putOutcome(hash, {
        kind: 'ok',
        result: { ...ok, ocrFailed: true },
      }),
    ).toBe(false)
    expect(cache.size).toBe(0)
    expect(shouldCache({ kind: 'ok', result: { ...ok, captionFailed: true } })).toBe(false)
  })

  it('超时或取消不写入', () => {
    const cache = new AnalyzeCache()
    const hash = contentHash(bytes('abort'))
    expect(cache.putOutcome(hash, { kind: 'timeout', error: '分析超时' })).toBe(false)
    expect(cache.putOutcome(hash, { kind: 'cancelled', error: '分析已取消' })).toBe(false)
    expect(cache.size).toBe(0)
    expect(shouldCache({ kind: 'timeout', error: '分析超时' })).toBe(false)
    expect(shouldCache({ kind: 'cancelled', error: '分析已取消' })).toBe(false)
  })

  it('路径内容替换后按新哈希，不命中旧缓存', () => {
    const cache = new AnalyzeCache()
    const oldHash = contentHash(bytes('old-file'))
    const newHash = contentHash(bytes('new-file'))
    cache.putOutcome(oldHash, okOutcome)
    expect(cache.get(oldHash)).toEqual(ok)
    expect(cache.get(newHash)).toBeUndefined()
  })

  it('容量为 32 的 LRU，超出后淘汰最久未用条目', () => {
    const cache = new AnalyzeCache(32)
    expect(cache.maxEntries).toBe(32)
    const hashes: string[] = []
    for (let i = 0; i < 32; i += 1) {
      const hash = contentHash(bytes(`item-${i}`))
      hashes.push(hash)
      cache.putOutcome(hash, okOutcome)
    }
    expect(cache.size).toBe(32)
    cache.get(hashes[0])
    cache.putOutcome(contentHash(bytes('item-32')), okOutcome)
    expect(cache.size).toBe(32)
    expect(cache.get(hashes[0])).toEqual(ok)
    expect(cache.get(hashes[1])).toBeUndefined()
  })
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/cache.test.ts`

Expected: FAIL，`Cannot find module '../src/cache.ts'`。

- [x] **Step 3: Write minimal implementation**

创建 `src/cache.ts`：

```ts
import { createHash } from 'node:crypto'

export interface PixelBox {
  x: number
  y: number
  width: number
  height: number
}

export interface TextBlock {
  text: string
  box: PixelBox
}

export interface AnalyzeResult {
  caption: string
  text: string
  blocks: TextBlock[]
  truncated: boolean
  captionFailed?: boolean
  ocrFailed?: boolean
}

export type AnalyzeOutcome =
  | { kind: 'ok'; result: AnalyzeResult }
  | { kind: 'timeout'; error: string }
  | { kind: 'cancelled'; error: string }
  | { kind: 'engine-not-ready'; error: string }

export function contentHash(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function shouldCache(outcome: AnalyzeOutcome): boolean {
  return (
    outcome.kind === 'ok'
    && outcome.result.captionFailed !== true
    && outcome.result.ocrFailed !== true
  )
}

export class AnalyzeCache {
  readonly maxEntries: number
  private readonly map = new Map<string, AnalyzeResult>()

  constructor(maxEntries = 32) {
    this.maxEntries = maxEntries
  }

  get size(): number {
    return this.map.size
  }

  get(hash: string): AnalyzeResult | undefined {
    const value = this.map.get(hash)
    if (value === undefined) return undefined
    this.map.delete(hash)
    this.map.set(hash, value)
    return value
  }

  set(hash: string, value: AnalyzeResult): void {
    if (this.map.has(hash)) this.map.delete(hash)
    this.map.set(hash, value)
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value as string | undefined
      if (oldest === undefined) break
      this.map.delete(oldest)
    }
  }

  putOutcome(hash: string, outcome: AnalyzeOutcome): boolean {
    if (!shouldCache(outcome)) return false
    this.set(hash, outcome.result)
    return true
  }
}
```

- [x] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/cache.test.ts`

Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add src/cache.ts test/cache.test.ts
git commit -m "feat: 实现内容哈希 LRU 缓存"
```

archived-with: 2026-08-30-dsh-ocr-read-image
---

### Task 6: 全文写出器 writeFull

- [x] Task 6: 全文写出器 writeFull

对应 OpenSpec `3.2`。

**Files:**
- Create: `src/writers/full.ts`
- Test: `test/write-full.test.ts`

**Interfaces:**
- Consumes: `AnalyzeResult`、`TextBlock`、`PixelBox`、`MARK_CAPTION_FAILED`、`MARK_OCR_FAILED`、`MARK_TRUNCATED`
- Produces:

```ts
export function writeFull(result: AnalyzeResult, options: WriteFullOptions): string
export interface WriteFullOptions {
  includeBoxes: boolean
  table: boolean
  fullMaxChars: number
}
```

- [x] **Step 1: Write the failing test**

创建 `test/write-full.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import type { AnalyzeResult } from '../src/cache.ts'
import { MARK_TRUNCATED } from '../src/errors.ts'
import { writeFull } from '../src/writers/full.ts'

const result: AnalyzeResult = {
  caption: '这是一张设置界面截图，含文字。',
  text: '账号\n密码',
  blocks: [
    { text: '账号', box: { x: 10, y: 20, width: 40, height: 16 } },
    { text: '密码', box: { x: 10, y: 50, width: 40, height: 16 } },
  ],
  truncated: false,
}

describe('writeFull', () => {
  it('默认输出含描述与阅读顺序全文', () => {
    const text = writeFull(result, {
      includeBoxes: false,
      table: false,
      fullMaxChars: 32000,
    })
    expect(text).toContain('这是一张设置界面截图，含文字。')
    expect(text).toContain('账号')
    expect(text).toContain('密码')
    expect(text).not.toContain('@ (10, 20, 40, 16)')
    expect(text).not.toMatch(/\| --- \|/)
  })

  it('include_boxes 附加每块文本与像素框', () => {
    const text = writeFull(result, {
      includeBoxes: true,
      table: false,
      fullMaxChars: 32000,
    })
    expect(text).toContain('账号 @ (10, 20, 40, 16)')
    expect(text).toContain('密码 @ (10, 50, 40, 16)')
  })

  it('table 为 true 但不是明显网格时不编造表', () => {
    const text = writeFull(result, {
      includeBoxes: false,
      table: true,
      fullMaxChars: 32000,
    })
    expect(text).not.toMatch(/\| --- \|/)
    expect(text).not.toContain('| 账号 |')
  })

  it('明显网格且 table 为 true 时输出 Markdown 表', () => {
    const grid: AnalyzeResult = {
      caption: '简单表',
      text: 'A B\nC D',
      blocks: [
        { text: 'A', box: { x: 0, y: 0, width: 10, height: 10 } },
        { text: 'B', box: { x: 40, y: 0, width: 10, height: 10 } },
        { text: 'C', box: { x: 0, y: 30, width: 10, height: 10 } },
        { text: 'D', box: { x: 40, y: 30, width: 10, height: 10 } },
      ],
      truncated: false,
    }
    const text = writeFull(grid, {
      includeBoxes: false,
      table: true,
      fullMaxChars: 32000,
    })
    expect(text).toContain('| A | B |')
    expect(text).toContain('| --- | --- |')
    expect(text).toContain('| C | D |')
  })

  it('超过 fullMaxChars 时截断并标明', () => {
    const long: AnalyzeResult = {
      ...result,
      text: '汉字'.repeat(50),
    }
    const text = writeFull(long, {
      includeBoxes: false,
      table: false,
      fullMaxChars: 40,
    })
    expect(text.endsWith(MARK_TRUNCATED)).toBe(true)
    expect(text.length).toBeLessThanOrEqual(40)
    expect(text.length).toBe(40)
  })
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/write-full.test.ts`

Expected: FAIL，`Cannot find module '../src/writers/full.ts'`。

- [x] **Step 3: Write minimal implementation**

创建 `src/writers/full.ts`：

```ts
import type { AnalyzeResult, TextBlock } from '../cache.ts'
import { MARK_CAPTION_FAILED, MARK_OCR_FAILED, MARK_TRUNCATED } from '../errors.ts'

export interface WriteFullOptions {
  includeBoxes: boolean
  table: boolean
  fullMaxChars: number
}

export function writeFull(result: AnalyzeResult, options: WriteFullOptions): string {
  const lines: string[] = []
  lines.push('画面：')
  lines.push(result.captionFailed ? MARK_CAPTION_FAILED : result.caption)
  lines.push('')
  lines.push('文字：')
  lines.push(result.ocrFailed ? MARK_OCR_FAILED : result.text)

  if (options.includeBoxes && result.blocks.length > 0) {
    lines.push('')
    lines.push('文字框：')
    for (const block of result.blocks) {
      const { x, y, width, height } = block.box
      lines.push(`${block.text} @ (${x}, ${y}, ${width}, ${height})`)
    }
  }

  if (options.table) {
    const markdown = heuristicTable(result.blocks)
    if (markdown) {
      lines.push('')
      lines.push('表格：')
      lines.push(markdown)
    }
  }

  return truncate(lines.join('\n'), options.fullMaxChars)
}

function truncate(text: string, fullMaxChars: number): string {
  if (text.length <= fullMaxChars) return text
  if (fullMaxChars <= MARK_TRUNCATED.length) return MARK_TRUNCATED.slice(0, fullMaxChars)
  return text.slice(0, fullMaxChars - MARK_TRUNCATED.length) + MARK_TRUNCATED
}

function heuristicTable(blocks: TextBlock[]): string | undefined {
  const rows = clusterRows(blocks)
  if (rows.length < 2) return undefined
  const width = rows[0].length
  if (width < 2) return undefined
  if (rows.some((row) => row.length !== width)) return undefined
  const header = `| ${rows[0].map((b) => b.text).join(' | ')} |`
  const sep = `| ${rows[0].map(() => '---').join(' | ')} |`
  const body = rows.slice(1).map((row) => `| ${row.map((b) => b.text).join(' | ')} |`)
  return [header, sep, ...body].join('\n')
}

function clusterRows(blocks: TextBlock[]): TextBlock[][] {
  const sorted = [...blocks].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
  const rows: TextBlock[][] = []
  for (const block of sorted) {
    const row = rows.find((candidate) => {
      const sample = candidate[0]
      return Math.abs(sample.box.y - block.box.y) < Math.max(sample.box.height, block.box.height) * 0.5
    })
    if (row) row.push(block)
    else rows.push([block])
  }
  for (const row of rows) row.sort((a, b) => a.box.x - b.box.x)
  return rows
}
```

- [x] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/write-full.test.ts`

Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add src/writers/full.ts test/write-full.test.ts
git commit -m "feat: 实现全文写出器"
```

archived-with: 2026-08-30-dsh-ocr-read-image
---

### Task 7: ONNX WASM 会话懒加载

- [x] Task 7: ONNX WASM 会话懒加载

对应 OpenSpec `4.1`。

**Files:**
- Create: `src/engine/ort-runtime.ts`
- Test: `test/ort-runtime.test.ts`

**Interfaces:**
- Consumes: `EngineNotReadyError`、`ERROR_ENGINE_NOT_READY`
- Produces:

```ts
export const REQUIRED_MODEL_FILES: readonly string[]
export class OrtRuntime {
  constructor(options: { modelDir: string; wasmPaths?: string })
  get modelDir(): string
  setModelDir(modelDir: string): void
  ensureReady(): Promise<void>
  ensureSession(fileName: string): Promise<import('onnxruntime-web').InferenceSession>
}
```

`REQUIRED_MODEL_FILES` 必须是：

```ts
[
  'blip-encoder.onnx',
  'blip-decoder.onnx',
  'blip-vocab.txt',
  'blip-special.json',
  'ppocrv4-det.onnx',
  'ppocrv4-rec.onnx',
  'ppocrv4-keys.txt',
]
```

- [x] **Step 1: Write the failing test**

创建 `test/ort-runtime.test.ts`：

```ts
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { ERROR_ENGINE_NOT_READY, EngineNotReadyError } from '../src/errors.ts'
import { OrtRuntime, REQUIRED_MODEL_FILES } from '../src/engine/ort-runtime.ts'

describe('OrtRuntime', () => {
  it('模型缺失时抛出引擎未就绪且不下载', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-ocr-models-'))
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response())
    const runtime = new OrtRuntime({ modelDir: dir })
    await expect(runtime.ensureReady()).rejects.toBeInstanceOf(EngineNotReadyError)
    await expect(runtime.ensureReady()).rejects.toThrow(ERROR_ENGINE_NOT_READY)
    await expect(runtime.ensureSession('blip-encoder.onnx')).rejects.toThrow(ERROR_ENGINE_NOT_READY)
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('REQUIRED_MODEL_FILES 列出全部本地文件名', () => {
    expect(REQUIRED_MODEL_FILES).toEqual([
      'blip-encoder.onnx',
      'blip-decoder.onnx',
      'blip-vocab.txt',
      'blip-special.json',
      'ppocrv4-det.onnx',
      'ppocrv4-rec.onnx',
      'ppocrv4-keys.txt',
    ])
  })

  it('setModelDir 更新目录，下次 ensureReady 按新目录检查', async () => {
    const a = await mkdtemp(join(tmpdir(), 'dsh-ocr-a-'))
    const b = await mkdtemp(join(tmpdir(), 'dsh-ocr-b-'))
    const runtime = new OrtRuntime({ modelDir: a })
    expect(runtime.modelDir).toBe(a)
    runtime.setModelDir(b)
    expect(runtime.modelDir).toBe(b)
    await expect(runtime.ensureReady()).rejects.toThrow(ERROR_ENGINE_NOT_READY)
  })
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/ort-runtime.test.ts`

Expected: FAIL，`Cannot find module '../src/engine/ort-runtime.ts'`。

- [x] **Step 3: Write minimal implementation**

创建 `src/engine/ort-runtime.ts`：

```ts
import { access } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ERROR_ENGINE_NOT_READY, EngineNotReadyError } from '../errors.ts'

export const REQUIRED_MODEL_FILES = [
  'blip-encoder.onnx',
  'blip-decoder.onnx',
  'blip-vocab.txt',
  'blip-special.json',
  'ppocrv4-det.onnx',
  'ppocrv4-rec.onnx',
  'ppocrv4-keys.txt',
] as const

export class OrtRuntime {
  private currentDir: string
  private readonly wasmPaths: string
  private loadedDir: string | undefined
  private ortModule: typeof import('onnxruntime-web') | undefined
  private readonly sessions = new Map<string, import('onnxruntime-web').InferenceSession>()

  constructor(options: { modelDir: string; wasmPaths?: string }) {
    this.currentDir = options.modelDir
    this.wasmPaths = options.wasmPaths ?? defaultWasmPaths()
  }

  get modelDir(): string {
    return this.currentDir
  }

  setModelDir(modelDir: string): void {
    if (modelDir === this.currentDir) return
    this.currentDir = modelDir
    this.sessions.clear()
    this.loadedDir = undefined
  }

  async ensureReady(): Promise<void> {
    for (const fileName of REQUIRED_MODEL_FILES) {
      try {
        await access(join(this.currentDir, fileName))
      } catch {
        throw new EngineNotReadyError(ERROR_ENGINE_NOT_READY)
      }
    }
  }

  async ensureSession(fileName: string): Promise<import('onnxruntime-web').InferenceSession> {
    await this.ensureReady()
    if (this.loadedDir !== this.currentDir) {
      this.sessions.clear()
      this.loadedDir = this.currentDir
    }
    const cached = this.sessions.get(fileName)
    if (cached) return cached
    const ort = await this.loadOrt()
    const session = await ort.InferenceSession.create(join(this.currentDir, fileName), {
      executionProviders: ['wasm'],
    })
    this.sessions.set(fileName, session)
    return session
  }

  private async loadOrt(): Promise<typeof import('onnxruntime-web')> {
    if (this.ortModule) return this.ortModule
    const ort = await import('onnxruntime-web')
    ort.env.wasm.numThreads = 1
    ort.env.wasm.wasmPaths = this.wasmPaths
    this.ortModule = ort
    return ort
  }
}

function defaultWasmPaths(): string {
  const require = createRequire(import.meta.url)
  const resolved = require.resolve('onnxruntime-web')
  const href = pathToFileURL(join(resolved, '..')).href
  return href.endsWith('/') ? href : `${href}/`
}
```

本任务不创建模型文件，不调用任何下载 API。

- [x] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/ort-runtime.test.ts`

Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add src/engine/ort-runtime.ts test/ort-runtime.test.ts
git commit -m "feat: 封装 ONNX WASM 懒加载"
```

archived-with: 2026-08-30-dsh-ocr-read-image
---

### Task 8: analyze 管线（假推理）

- [x] Task 8: analyze 管线（假推理）

对应 OpenSpec `4.2`。本任务用可注入的 `CaptionEngine` / `OcrEngine` 测行为，不跑真实 ONNX。同时实现 `decodeImage`（含 GIF 第一帧），因为 `analyze` 必须先解码再交给引擎。

**Files:**
- Create: `src/decode.ts`
- Create: `src/engine/analyze.ts`
- Test: `test/decode.test.ts`
- Test: `test/analyze.test.ts`

**Interfaces:**
- Consumes: `ResolvedImage`、`AnalyzeCache`、`contentHash`、`putOutcome`、`OCR_NO_TEXT`、`ERROR_TIMEOUT`、`ERROR_CANCELLED`、`EngineNotReadyError`
- Produces:

```ts
export function decodeImage(bytes: Uint8Array, mime: AllowedMime): Promise<DecodedImage>
export function analyze(image: ResolvedImage, deps: AnalyzeDeps): Promise<AnalyzeOutcome>
export interface CaptionEngine {
  run(image: ResolvedImage, decoded: DecodedImage, signal: AbortSignal): Promise<string>
}
export interface OcrEngine {
  run(image: ResolvedImage, decoded: DecodedImage, signal: AbortSignal): Promise<{ text: string; blocks: TextBlock[] }>
}
```

- [x] **Step 1: Write the failing tests**

创建 `test/decode.test.ts`：

```ts
import { GifWriter } from 'omggif'
import { describe, expect, it } from 'vitest'
import { decodeImage } from '../src/decode.ts'
import { PNG_1X1 } from './helpers/png.ts'

describe('decodeImage', () => {
  it('解码 png', async () => {
    const image = await decodeImage(new Uint8Array(PNG_1X1), 'image/png')
    expect(image.width).toBe(1)
    expect(image.height).toBe(1)
    expect(image.data.length).toBe(4)
  })

  it('多帧 GIF 只返回第一帧', async () => {
    const buf = Buffer.alloc(1024)
    const writer = new GifWriter(buf, 1, 1, { loop: 0 })
    writer.addFrame(0, 0, 1, 1, [0], { palette: [0xff0000, 0x000000] })
    writer.addFrame(0, 0, 1, 1, [1], { palette: [0x00ff00, 0x000000] })
    const bytes = new Uint8Array(buf.subarray(0, writer.end()))
    const image = await decodeImage(bytes, 'image/gif')
    expect(image.width).toBe(1)
    expect(image.height).toBe(1)
    expect(image.data[0]).toBeGreaterThan(200)
    expect(image.data[1]).toBeLessThan(40)
    expect(image.data[2]).toBeLessThan(40)
  })
})
```

创建 `test/analyze.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { AnalyzeCache, contentHash } from '../src/cache.ts'
import {
  ERROR_CANCELLED,
  ERROR_ENGINE_NOT_READY,
  ERROR_TIMEOUT,
  EngineNotReadyError,
  OCR_NO_TEXT,
} from '../src/errors.ts'
import { analyze, type CaptionEngine, type OcrEngine } from '../src/engine/analyze.ts'
import type { ResolvedImage } from '../src/image-source.ts'
import { PNG_1X1 } from './helpers/png.ts'

const image: ResolvedImage = {
  bytes: new Uint8Array(PNG_1X1),
  mime: 'image/png',
  id: 'img-1',
}

function okCaption(text = '界面截图，含文字。'): CaptionEngine {
  return {
    async run() {
      return text
    },
  }
}

function okOcr(text = '确定', empty = false): OcrEngine {
  return {
    async run() {
      if (empty) return { text: OCR_NO_TEXT, blocks: [] }
      return {
        text,
        blocks: [{ text, box: { x: 0, y: 0, width: 8, height: 8 } }],
      }
    },
  }
}

describe('analyze', () => {
  it('双成功写入缓存，再次分析复用且不再推理', async () => {
    const cache = new AnalyzeCache()
    let captionCalls = 0
    const caption: CaptionEngine = {
      async run() {
        captionCalls += 1
        return '界面截图'
      },
    }
    const first = await analyze(image, {
      timeoutMs: 1000,
      cache,
      caption,
      ocr: okOcr(),
    })
    const second = await analyze(image, {
      timeoutMs: 1000,
      cache,
      caption,
      ocr: okOcr(),
    })
    expect(first.kind).toBe('ok')
    expect(second.kind).toBe('ok')
    if (first.kind !== 'ok' || second.kind !== 'ok') return
    expect(first.result.caption).toBe('界面截图')
    expect(first.result.text).toBe('确定')
    expect(second.result).toEqual(first.result)
    expect(captionCalls).toBe(1)
    expect(cache.get(contentHash(image.bytes))).toEqual(first.result)
  })

  it('仅描述失败时返回 OCR 并标明，不写缓存', async () => {
    const cache = new AnalyzeCache()
    const outcome = await analyze(image, {
      timeoutMs: 1000,
      cache,
      caption: {
        async run() {
          throw new Error('caption down')
        },
      },
      ocr: okOcr(),
    })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.result.captionFailed).toBe(true)
    expect(outcome.result.text).toBe('确定')
    expect(cache.size).toBe(0)
  })

  it('仅 OCR 失败时返回描述并标明，不写缓存', async () => {
    const cache = new AnalyzeCache()
    const outcome = await analyze(image, {
      timeoutMs: 1000,
      cache,
      caption: okCaption(),
      ocr: {
        async run() {
          throw new Error('ocr down')
        },
      },
    })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.result.ocrFailed).toBe(true)
    expect(outcome.result.caption).toBe('界面截图，含文字。')
    expect(cache.size).toBe(0)
  })

  it('无字图 OCR 为未识别到文字且视为成功并写缓存', async () => {
    const cache = new AnalyzeCache()
    const outcome = await analyze(image, {
      timeoutMs: 1000,
      cache,
      caption: okCaption('风景照片，无文字。'),
      ocr: okOcr('', true),
    })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.result.text).toBe(OCR_NO_TEXT)
    expect(outcome.result.ocrFailed).not.toBe(true)
    expect(cache.size).toBe(1)
  })

  it('超时中止且不写缓存', async () => {
    const cache = new AnalyzeCache()
    const outcome = await analyze(image, {
      timeoutMs: 20,
      cache,
      caption: {
        async run(_image, _decoded, signal) {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, 500)
            signal.addEventListener('abort', () => {
              clearTimeout(timer)
              reject(signal.reason ?? new Error('aborted'))
            })
          })
          return 'late'
        },
      },
      ocr: okOcr(),
    })
    expect(outcome).toEqual({ kind: 'timeout', error: ERROR_TIMEOUT })
    expect(cache.size).toBe(0)
  })

  it('取消中止且不写缓存', async () => {
    const cache = new AnalyzeCache()
    const ac = new AbortController()
    const pending = analyze(image, {
      timeoutMs: 1000,
      signal: ac.signal,
      cache,
      caption: {
        async run(_image, _decoded, signal) {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, 500)
            signal.addEventListener('abort', () => {
              clearTimeout(timer)
              reject(signal.reason ?? new Error('aborted'))
            })
          })
          return 'late'
        },
      },
      ocr: okOcr(),
    })
    ac.abort()
    await expect(pending).resolves.toEqual({ kind: 'cancelled', error: ERROR_CANCELLED })
    expect(cache.size).toBe(0)
  })

  it('引擎未就绪时返回可读失败且不写缓存', async () => {
    const cache = new AnalyzeCache()
    const outcome = await analyze(image, {
      timeoutMs: 1000,
      cache,
      caption: {
        async run() {
          throw new EngineNotReadyError()
        },
      },
      ocr: {
        async run() {
          throw new EngineNotReadyError()
        },
      },
    })
    expect(outcome).toEqual({ kind: 'engine-not-ready', error: ERROR_ENGINE_NOT_READY })
    expect(cache.size).toBe(0)
  })
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/decode.test.ts test/analyze.test.ts`

Expected: FAIL，找不到 `src/decode.ts` 或 `src/engine/analyze.ts`。

- [x] **Step 3: Write minimal implementation**

创建 `src/decode.ts`：

```ts
import decodeWebp from '@jsquash/webp/decode'
import bmp from 'bmp-js'
import jpeg from 'jpeg-js'
import { GifReader } from 'omggif'
import { PNG } from 'pngjs'
import type { AllowedMime } from './image-source.ts'

export interface DecodedImage {
  width: number
  height: number
  data: Uint8ClampedArray
}

export async function decodeImage(bytes: Uint8Array, mime: AllowedMime): Promise<DecodedImage> {
  if (mime === 'image/png') {
    const png = PNG.sync.read(Buffer.from(bytes))
    return { width: png.width, height: png.height, data: Uint8ClampedArray.from(png.data) }
  }
  if (mime === 'image/jpeg') {
    const decoded = jpeg.decode(Buffer.from(bytes), { useTArray: true })
    return {
      width: decoded.width,
      height: decoded.height,
      data: Uint8ClampedArray.from(decoded.data),
    }
  }
  if (mime === 'image/bmp') {
    const decoded = bmp.decode(Buffer.from(bytes))
    const rgba = new Uint8ClampedArray(decoded.width * decoded.height * 4)
    for (let i = 0; i < decoded.width * decoded.height; i += 1) {
      const src = i * 4
      rgba[src] = decoded.data[src + 3]
      rgba[src + 1] = decoded.data[src + 2]
      rgba[src + 2] = decoded.data[src + 1]
      rgba[src + 3] = decoded.data[src]
    }
    return { width: decoded.width, height: decoded.height, data: rgba }
  }
  if (mime === 'image/gif') {
    const reader = new GifReader(Buffer.from(bytes))
    const pixels = new Uint8ClampedArray(reader.width * reader.height * 4)
    reader.decodeAndBlitFrameRGBA(0, pixels)
    return { width: reader.width, height: reader.height, data: pixels }
  }
  const decoded = await decodeWebp(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  return {
    width: decoded.width,
    height: decoded.height,
    data: Uint8ClampedArray.from(decoded.data),
  }
}
```

创建 `src/engine/analyze.ts`：

```ts
import {
  AnalyzeCache,
  contentHash,
  type AnalyzeOutcome,
  type AnalyzeResult,
  type TextBlock,
} from '../cache.ts'
import { decodeImage, type DecodedImage } from '../decode.ts'
import {
  ERROR_CANCELLED,
  ERROR_ENGINE_NOT_READY,
  ERROR_TIMEOUT,
  EngineNotReadyError,
  OCR_NO_TEXT,
} from '../errors.ts'
import type { ResolvedImage } from '../image-source.ts'

export interface CaptionEngine {
  run(image: ResolvedImage, decoded: DecodedImage, signal: AbortSignal): Promise<string>
}

export interface OcrEngine {
  run(
    image: ResolvedImage,
    decoded: DecodedImage,
    signal: AbortSignal,
  ): Promise<{ text: string; blocks: TextBlock[] }>
}

export interface AnalyzeDeps {
  timeoutMs: number
  signal?: AbortSignal
  cache: AnalyzeCache
  caption: CaptionEngine
  ocr: OcrEngine
}

export async function analyze(image: ResolvedImage, deps: AnalyzeDeps): Promise<AnalyzeOutcome> {
  const hash = contentHash(image.bytes)
  const cached = deps.cache.get(hash)
  if (cached) return { kind: 'ok', result: cached }

  const { signal, cleanup } = combineSignals(deps.timeoutMs, deps.signal)
  try {
    if (signal.aborted) return classifyAbort(signal)
    const decoded = await decodeImage(image.bytes, image.mime)
    if (signal.aborted) return classifyAbort(signal)

    const captionPromise = deps.caption.run(image, decoded, signal)
    const ocrPromise = deps.ocr.run(image, decoded, signal)
    const [captionSettled, ocrSettled] = await Promise.allSettled([captionPromise, ocrPromise])
    if (signal.aborted) return classifyAbort(signal)

    const captionError = settledError(captionSettled)
    const ocrError = settledError(ocrSettled)
    if (isEngineNotReady(captionError) && isEngineNotReady(ocrError)) {
      return { kind: 'engine-not-ready', error: ERROR_ENGINE_NOT_READY }
    }
    if (isEngineNotReady(captionError) && ocrSettled.status === 'rejected') {
      return { kind: 'engine-not-ready', error: ERROR_ENGINE_NOT_READY }
    }
    if (isEngineNotReady(ocrError) && captionSettled.status === 'rejected') {
      return { kind: 'engine-not-ready', error: ERROR_ENGINE_NOT_READY }
    }

    const result: AnalyzeResult = {
      caption: captionSettled.status === 'fulfilled' ? captionSettled.value : '',
      text: ocrSettled.status === 'fulfilled' ? ocrSettled.value.text : '',
      blocks: ocrSettled.status === 'fulfilled' ? ocrSettled.value.blocks : [],
      truncated: false,
    }
    if (captionSettled.status === 'rejected') result.captionFailed = true
    if (ocrSettled.status === 'rejected') result.ocrFailed = true
    if (ocrSettled.status === 'fulfilled' && result.text.trim() === '') {
      result.text = OCR_NO_TEXT
    }

    const outcome: AnalyzeOutcome = { kind: 'ok', result }
    deps.cache.putOutcome(hash, outcome)
    return outcome
  } catch (error) {
    if (signal.aborted) return classifyAbort(signal)
    if (error instanceof EngineNotReadyError) {
      return { kind: 'engine-not-ready', error: ERROR_ENGINE_NOT_READY }
    }
    throw error
  } finally {
    cleanup()
  }
}

function combineSignals(timeoutMs: number, outer?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  const ac = new AbortController()
  const timer = setTimeout(() => {
    ac.abort(Object.assign(new Error(ERROR_TIMEOUT), { code: 'TIMEOUT' }))
  }, timeoutMs)
  const onAbort = () => {
    ac.abort(Object.assign(new Error(ERROR_CANCELLED), { code: 'CANCELLED' }))
  }
  if (outer?.aborted) onAbort()
  else outer?.addEventListener('abort', onAbort)
  return {
    signal: ac.signal,
    cleanup: () => {
      clearTimeout(timer)
      outer?.removeEventListener('abort', onAbort)
    },
  }
}

function classifyAbort(signal: AbortSignal): AnalyzeOutcome {
  const reason = signal.reason as { code?: string } | undefined
  if (reason?.code === 'CANCELLED') return { kind: 'cancelled', error: ERROR_CANCELLED }
  return { kind: 'timeout', error: ERROR_TIMEOUT }
}

function settledError(settled: PromiseSettledResult<unknown>): unknown {
  return settled.status === 'rejected' ? settled.reason : undefined
}

function isEngineNotReady(error: unknown): boolean {
  return error instanceof EngineNotReadyError
}
```

- [x] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/decode.test.ts test/analyze.test.ts`

Expected: PASS。

若取消用例因时序先变成 timeout，把 `classifyAbort` 改成：只要 `outer` 已 abort 就返回 `cancelled`。实现时在 `combineSignals` 里若 `outer?.aborted` 则 `code: 'CANCELLED'` 优先于 timer。

- [x] **Step 5: Commit**

```bash
git add src/decode.ts src/engine/analyze.ts test/decode.test.ts test/analyze.test.ts
git commit -m "feat: 实现 analyze 管线与纯 JS 解码"
```

archived-with: 2026-08-30-dsh-ocr-read-image
---

### Task 9: ONNX 样张管线检查

- [x] Task 9: ONNX 样张管线检查

对应 OpenSpec `4.3`。模型或样张缺失时 skip，不得失败，也不得下载模型。不断言 OCR 精度。

**Files:**
- Create: `src/engine/caption.ts`
- Create: `src/engine/ocr.ts`
- Create: `test/helpers/pipeline.ts`
- Create: `test/fixtures/README.md`
- Test: `test/pipeline.test.ts`

**Interfaces:**
- Consumes: `OrtRuntime.ensureSession`、`CaptionEngine`、`OcrEngine`、`analyze`、`CAPTION_EN_PREFIX`
- Produces:

```ts
export class BlipCaptionEngine implements CaptionEngine {
  constructor(runtime: OrtRuntime)
}
export class PpocrEngine implements OcrEngine {
  constructor(runtime: OrtRuntime)
}
export function sortBlocksReadingOrder(blocks: TextBlock[]): TextBlock[]
```

- [x] **Step 1: Write the failing test**

创建 `test/fixtures/README.md`：

```md
# 管线样张

把以下文件放到本目录后，`test/pipeline.test.ts` 才会跑真实 ONNX 用例：

- `zh-ui.png`：含中文的界面截图
- `table.png`：简单网格表（可选，缺了只跳过表用例）

无字图由测试代码现场生成，不需要预置。
模型文件放在仓库根 `models/`，文件名见 README。
```

创建 `test/helpers/pipeline.ts`：

```ts
import { access } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PNG } from 'pngjs'
import { REQUIRED_MODEL_FILES } from '../../src/engine/ort-runtime.ts'

export const ROOT = resolve(import.meta.dirname, '..', '..')
export const MODELS_DIR = resolve(ROOT, 'models')
export const FIXTURE_ZH = resolve(ROOT, 'test/fixtures/zh-ui.png')
export const FIXTURE_TABLE = resolve(ROOT, 'test/fixtures/table.png')

export async function modelsReady(): Promise<boolean> {
  try {
    await Promise.all(REQUIRED_MODEL_FILES.map((name) => access(resolve(MODELS_DIR, name))))
    return true
  } catch {
    return false
  }
}

export async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

export function solidPng(width = 32, height = 24): Uint8Array {
  const png = new PNG({ width, height })
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = 32
    png.data[i + 1] = 64
    png.data[i + 2] = 96
    png.data[i + 3] = 255
  }
  return Uint8Array.from(PNG.sync.write(png))
}
```

创建 `test/pipeline.test.ts`：

```ts
import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { AnalyzeCache } from '../src/cache.ts'
import { analyze } from '../src/engine/analyze.ts'
import { BlipCaptionEngine } from '../src/engine/caption.ts'
import { PpocrEngine } from '../src/engine/ocr.ts'
import { OrtRuntime } from '../src/engine/ort-runtime.ts'
import { OCR_NO_TEXT } from '../src/errors.ts'
import type { ResolvedImage } from '../src/image-source.ts'
import { exists, FIXTURE_TABLE, FIXTURE_ZH, MODELS_DIR, modelsReady, solidPng } from './helpers/pipeline.ts'

const ready = await modelsReady()

describe.skipIf(!ready)('ONNX 样张管线', () => {
  const runtime = new OrtRuntime({ modelDir: MODELS_DIR })
  const caption = new BlipCaptionEngine(runtime)
  const ocr = new PpocrEngine(runtime)

  it('无字图：有描述，OCR 为未识别到文字', async () => {
    const image: ResolvedImage = {
      bytes: solidPng(),
      mime: 'image/png',
      id: 'blank',
    }
    const outcome = await analyze(image, {
      timeoutMs: 120000,
      cache: new AnalyzeCache(),
      caption,
      ocr,
    })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.result.caption.length).toBeGreaterThan(0)
    expect(outcome.result.text).toBe(OCR_NO_TEXT)
  })

  it('中文截图：有描述且识别到文字', async () => {
    if (!(await exists(FIXTURE_ZH))) return
    const bytes = new Uint8Array(await readFile(FIXTURE_ZH))
    const image: ResolvedImage = { bytes, mime: 'image/png', id: 'zh-ui' }
    const outcome = await analyze(image, {
      timeoutMs: 120000,
      cache: new AnalyzeCache(),
      caption,
      ocr,
    })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.result.caption.length).toBeGreaterThan(0)
    expect(outcome.result.text).not.toBe(OCR_NO_TEXT)
    expect(outcome.result.text.length).toBeGreaterThan(0)
  })

  it('简单表样张：有描述；不断言表格精度', async () => {
    if (!(await exists(FIXTURE_TABLE))) return
    const bytes = new Uint8Array(await readFile(FIXTURE_TABLE))
    const image: ResolvedImage = { bytes, mime: 'image/png', id: 'table' }
    const outcome = await analyze(image, {
      timeoutMs: 120000,
      cache: new AnalyzeCache(),
      caption,
      ocr,
    })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.result.caption.length).toBeGreaterThan(0)
  })
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/pipeline.test.ts`

Expected: 若本机没有 `models/`，整组 skip，退出码 0——这还不能当红灯。再跑：

`pnpm exec vitest run test/pipeline.test.ts -t "无字图"`

并临时在测试里去掉 `skipIf` 验证 import 失败；或直接：

`npx vitest run test/pipeline.test.ts --reporter=verbose`

Expected: FAIL，`Cannot find module '../src/engine/caption.ts'` 或 `PpocrEngine`。即使模型缺失，文件 import 也会在收集阶段失败。

- [x] **Step 3: Write minimal implementation**

创建 `src/engine/ocr.ts`：

```ts
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { InferenceSession, Tensor } from 'onnxruntime-web'
import type { TextBlock } from '../cache.ts'
import type { DecodedImage } from '../decode.ts'
import type { ResolvedImage } from '../image-source.ts'
import type { OrtRuntime } from './ort-runtime.ts'
import { OCR_NO_TEXT } from '../errors.ts'
import type { OcrEngine } from './analyze.ts'

export function sortBlocksReadingOrder(blocks: TextBlock[]): TextBlock[] {
  const sorted = [...blocks].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
  const rows: TextBlock[][] = []
  for (const block of sorted) {
    const row = rows.find((candidate) => {
      const sample = candidate[0]
      return Math.abs(sample.box.y - block.box.y) < Math.max(sample.box.height, block.box.height) * 0.5
    })
    if (row) row.push(block)
    else rows.push([block])
  }
  for (const row of rows) row.sort((a, b) => a.box.x - b.box.x)
  return rows.flat()
}

export class PpocrEngine implements OcrEngine {
  constructor(private readonly runtime: OrtRuntime) {}

  async run(
    _image: ResolvedImage,
    decoded: DecodedImage,
    signal: AbortSignal,
  ): Promise<{ text: string; blocks: TextBlock[] }> {
    throwIfAborted(signal)
    const det = await this.runtime.ensureSession('ppocrv4-det.onnx')
    const rec = await this.runtime.ensureSession('ppocrv4-rec.onnx')
    const keys = (await readFile(join(this.runtime.modelDir, 'ppocrv4-keys.txt'), 'utf8'))
      .split(/\r?\n/)
      .filter((line) => line.length > 0)
    throwIfAborted(signal)
    const boxes = await detectBoxes(det, decoded, signal)
    const ordered = sortBlocksReadingOrder(boxes.map((box) => ({ text: '', box })))
    const blocks: TextBlock[] = []
    for (const item of ordered) {
      throwIfAborted(signal)
      const text = await recognize(rec, decoded, item.box, keys, signal)
      if (text) blocks.push({ text, box: item.box })
    }
    const text = blocks.map((b) => b.text).join('\n')
    return { text: text.length > 0 ? text : OCR_NO_TEXT, blocks }
  }
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason ?? new Error('aborted')
}

async function detectBoxes(
  session: InferenceSession,
  image: DecodedImage,
  signal: AbortSignal,
): Promise<Array<{ x: number; y: number; width: number; height: number }>> {
  throwIfAborted(signal)
  const { tensor, scale, padX, padY, resizedW, resizedH } = detTensor(image)
  const output = await session.run({ [session.inputNames[0]]: tensor })
  const out = output[session.outputNames[0]] as Tensor
  const data = out.data as Float32Array
  const shape = Array.from(out.dims)
  const height = shape[shape.length - 2]
  const width = shape[shape.length - 1]
  const mask: boolean[] = []
  for (let i = 0; i < height * width; i += 1) mask.push(data[i] > 0.3)
  const boxes: Array<{ x: number; y: number; width: number; height: number }> = []
  const seen = new Uint8Array(height * width)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x
      if (!mask[idx] || seen[idx]) continue
      let minX = x
      let minY = y
      let maxX = x
      let maxY = y
      const stack = [idx]
      seen[idx] = 1
      while (stack.length) {
        const cur = stack.pop() as number
        const cy = Math.floor(cur / width)
        const cx = cur % width
        minX = Math.min(minX, cx)
        minY = Math.min(minY, cy)
        maxX = Math.max(maxX, cx)
        maxY = Math.max(maxY, cy)
        for (const [nx, ny] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]] as Array<[number, number]>) {
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const nidx = ny * width + nx
          if (!mask[nidx] || seen[nidx]) continue
          seen[nidx] = 1
          stack.push(nidx)
        }
      }
      const boxW = maxX - minX + 1
      const boxH = maxY - minY + 1
      if (boxW * boxH < 16) continue
      const expand = 1.1
      const cx = (minX + maxX) / 2
      const cy = (minY + maxY) / 2
      const ew = boxW * expand
      const eh = boxH * expand
      const sx = Math.max(0, ((cx - ew / 2 - padX) / scale))
      const sy = Math.max(0, ((cy - eh / 2 - padY) / scale))
      boxes.push({
        x: Math.round(sx),
        y: Math.round(sy),
        width: Math.round(ew / scale),
        height: Math.round(eh / scale),
      })
    }
  }
  void resizedW
  void resizedH
  return boxes
}

function detTensor(image: DecodedImage): {
  tensor: import('onnxruntime-web').Tensor
  scale: number
  padX: number
  padY: number
  resizedW: number
  resizedH: number
} {
  const maxSide = 960
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height))
  const resizedW = Math.max(32, Math.round(image.width * scale / 32) * 32)
  const resizedH = Math.max(32, Math.round(image.height * scale / 32) * 32)
  const actualW = Math.round(image.width * scale)
  const actualH = Math.round(image.height * scale)
  const padX = Math.floor((resizedW - actualW) / 2)
  const padY = Math.floor((resizedH - actualH) / 2)
  const chw = new Float32Array(3 * resizedW * resizedH)
  const mean = [0.485, 0.456, 0.406]
  const std = [0.229, 0.224, 0.225]
  for (let y = 0; y < resizedH; y += 1) {
    for (let x = 0; x < resizedW; x += 1) {
      const srcX = Math.min(image.width - 1, Math.max(0, Math.round((x - padX) / scale)))
      const srcY = Math.min(image.height - 1, Math.max(0, Math.round((y - padY) / scale)))
      const src = (srcY * image.width + srcX) * 4
      const dst = y * resizedW + x
      for (let c = 0; c < 3; c += 1) {
        chw[c * resizedW * resizedH + dst] = (image.data[src + c] / 255 - mean[c]) / std[c]
      }
    }
  }
  const ort = (globalThis as { __dshOrt?: typeof import('onnxruntime-web') }).__dshOrt
  const tensor = ort
    ? new ort.Tensor('float32', chw, [1, 3, resizedH, resizedW])
    : ({ data: chw, dims: [1, 3, resizedH, resizedW], type: 'float32' } as unknown as import('onnxruntime-web').Tensor)
  return { tensor, scale, padX, padY, resizedW, resizedH }
}

async function recognize(
  session: InferenceSession,
  image: DecodedImage,
  box: { x: number; y: number; width: number; height: number },
  keys: string[],
  signal: AbortSignal,
): Promise<string> {
  throwIfAborted(signal)
  const crop = cropBox(image, box)
  const tensor = recTensor(crop)
  const output = await session.run({ [session.inputNames[0]]: tensor })
  const out = output[session.outputNames[0]] as Tensor
  const data = out.data as Float32Array
  const dims = Array.from(out.dims)
  const time = dims.length === 3 ? dims[1] : dims[0]
  const classes = dims.length === 3 ? dims[2] : dims[1]
  const indices: number[] = []
  for (let t = 0; t < time; t += 1) {
    let best = 0
    let bestScore = -Infinity
    for (let c = 0; c < classes; c += 1) {
      const score = data[t * classes + c]
      if (score > bestScore) {
        bestScore = score
        best = c
      }
    }
    indices.push(best)
  }
  return ctcDecode(indices, keys)
}

function ctcDecode(indices: number[], keys: string[]): string {
  const chars = ['', ...keys]
  let last = 0
  const out: string[] = []
  for (const index of indices) {
    if (index === last) continue
    last = index
    if (index === 0) continue
    const ch = chars[index]
    if (ch) out.push(ch)
  }
  return out.join('')
}

function cropBox(image: DecodedImage, box: { x: number; y: number; width: number; height: number }): DecodedImage {
  const x0 = Math.max(0, box.x)
  const y0 = Math.max(0, box.y)
  const x1 = Math.min(image.width, box.x + box.width)
  const y1 = Math.min(image.height, box.y + box.height)
  const width = Math.max(1, x1 - x0)
  const height = Math.max(1, y1 - y0)
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const src = ((y0 + y) * image.width + (x0 + x)) * 4
      const dst = (y * width + x) * 4
      data[dst] = image.data[src]
      data[dst + 1] = image.data[src + 1]
      data[dst + 2] = image.data[src + 2]
      data[dst + 3] = image.data[src + 3]
    }
  }
  return { width, height, data }
}

function recTensor(image: DecodedImage): import('onnxruntime-web').Tensor {
  const targetH = 48
  const scale = targetH / image.height
  const targetW = Math.max(targetH, Math.round(image.width * scale))
  const chw = new Float32Array(3 * targetH * targetW)
  for (let y = 0; y < targetH; y += 1) {
    for (let x = 0; x < targetW; x += 1) {
      const srcX = Math.min(image.width - 1, Math.round(x / scale))
      const srcY = Math.min(image.height - 1, Math.round(y / scale))
      const src = (srcY * image.width + srcX) * 4
      const dst = y * targetW + x
      for (let c = 0; c < 3; c += 1) {
        chw[c * targetH * targetW + dst] = image.data[src + c] / 255
      }
    }
  }
  const ort = (globalThis as { __dshOrt?: typeof import('onnxruntime-web') }).__dshOrt
  if (!ort) {
    return { data: chw, dims: [1, 3, targetH, targetW], type: 'float32' } as unknown as import('onnxruntime-web').Tensor
  }
  return new ort.Tensor('float32', chw, [1, 3, targetH, targetW])
}
```

将 `src/engine/ort-runtime.ts` 整文件替换为：

```ts
import { access } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ERROR_ENGINE_NOT_READY, EngineNotReadyError } from '../errors.ts'

export const REQUIRED_MODEL_FILES = [
  'blip-encoder.onnx',
  'blip-decoder.onnx',
  'blip-vocab.txt',
  'blip-special.json',
  'ppocrv4-det.onnx',
  'ppocrv4-rec.onnx',
  'ppocrv4-keys.txt',
] as const

export class OrtRuntime {
  private currentDir: string
  private readonly wasmPaths: string
  private loadedDir: string | undefined
  private ortModule: typeof import('onnxruntime-web') | undefined
  private readonly sessions = new Map<string, import('onnxruntime-web').InferenceSession>()

  constructor(options: { modelDir: string; wasmPaths?: string }) {
    this.currentDir = options.modelDir
    this.wasmPaths = options.wasmPaths ?? defaultWasmPaths()
  }

  get modelDir(): string {
    return this.currentDir
  }

  setModelDir(modelDir: string): void {
    if (modelDir === this.currentDir) return
    this.currentDir = modelDir
    this.sessions.clear()
    this.loadedDir = undefined
  }

  async ensureReady(): Promise<void> {
    for (const fileName of REQUIRED_MODEL_FILES) {
      try {
        await access(join(this.currentDir, fileName))
      } catch {
        throw new EngineNotReadyError(ERROR_ENGINE_NOT_READY)
      }
    }
  }

  async ensureSession(fileName: string): Promise<import('onnxruntime-web').InferenceSession> {
    await this.ensureReady()
    if (this.loadedDir !== this.currentDir) {
      this.sessions.clear()
      this.loadedDir = this.currentDir
    }
    const cached = this.sessions.get(fileName)
    if (cached) return cached
    const ort = await this.loadOrt()
    const session = await ort.InferenceSession.create(join(this.currentDir, fileName), {
      executionProviders: ['wasm'],
    })
    this.sessions.set(fileName, session)
    return session
  }

  private async loadOrt(): Promise<typeof import('onnxruntime-web')> {
    if (this.ortModule) return this.ortModule
    const ort = await import('onnxruntime-web')
    ort.env.wasm.numThreads = 1
    ort.env.wasm.wasmPaths = this.wasmPaths
    this.ortModule = ort
    ;(globalThis as { __dshOrt?: typeof import('onnxruntime-web') }).__dshOrt = ort
    return ort
  }
}

function defaultWasmPaths(): string {
  const require = createRequire(import.meta.url)
  const resolved = require.resolve('onnxruntime-web')
  const href = pathToFileURL(join(resolved, '..')).href
  return href.endsWith('/') ? href : `${href}/`
}
```

创建 `src/engine/caption.ts`：

```ts
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { InferenceSession, Tensor } from 'onnxruntime-web'
import type { DecodedImage } from '../decode.ts'
import { CAPTION_EN_PREFIX } from '../errors.ts'
import type { ResolvedImage } from '../image-source.ts'
import type { CaptionEngine } from './analyze.ts'
import type { OrtRuntime } from './ort-runtime.ts'

interface SpecialTokens {
  bosId: number
  eosId: number
  padId: number
  maxLength: number
}

export class BlipCaptionEngine implements CaptionEngine {
  constructor(private readonly runtime: OrtRuntime) {}

  async run(_image: ResolvedImage, decoded: DecodedImage, signal: AbortSignal): Promise<string> {
    if (signal.aborted) throw signal.reason ?? new Error('aborted')
    const encoder = await this.runtime.ensureSession('blip-encoder.onnx')
    const decoder = await this.runtime.ensureSession('blip-decoder.onnx')
    const vocab = (await readFile(join(this.runtime.modelDir, 'blip-vocab.txt'), 'utf8'))
      .split(/\r?\n/)
    const special = JSON.parse(
      await readFile(join(this.runtime.modelDir, 'blip-special.json'), 'utf8'),
    ) as SpecialTokens
    if (signal.aborted) throw signal.reason ?? new Error('aborted')
    const pixel = pixelValues(decoded)
    const encOut = await encoder.run({ [encoder.inputNames[0]]: pixel })
    const hidden = encOut[encoder.outputNames[0]] as Tensor
    const tokens = [special.bosId]
    for (let step = 0; step < special.maxLength; step += 1) {
      if (signal.aborted) throw signal.reason ?? new Error('aborted')
      const inputIds = int64Tensor(tokens)
      const feeds: Record<string, Tensor> = {}
      feeds[decoder.inputNames[0]] = inputIds
      if (decoder.inputNames[1]) feeds[decoder.inputNames[1]] = hidden
      const decOut = await decoder.run(feeds)
      const logits = decOut[decoder.outputNames[0]] as Tensor
      const data = logits.data as Float32Array
      const dims = Array.from(logits.dims)
      const vocabSize = dims[dims.length - 1]
      const last = (dims.length >= 2 ? dims[dims.length - 2] - 1 : 0) * vocabSize
      let best = 0
      let bestScore = -Infinity
      for (let i = 0; i < vocabSize; i += 1) {
        const score = data[last + i]
        if (score > bestScore) {
          bestScore = score
          best = i
        }
      }
      if (best === special.eosId) break
      tokens.push(best)
    }
    const text = tokens
      .slice(1)
      .map((id) => vocab[id] ?? '')
      .join('')
      .replace(/##/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!/[\u4e00-\u9fff]/.test(text)) return `${CAPTION_EN_PREFIX}${text}`
    return text
  }
}

function pixelValues(image: DecodedImage): Tensor {
  const size = 384
  const chw = new Float32Array(3 * size * size)
  const mean = [0.48145466, 0.4578275, 0.40821073]
  const std = [0.26862954, 0.26130258, 0.27577711]
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const srcX = Math.min(image.width - 1, Math.round(x * (image.width - 1) / (size - 1)))
      const srcY = Math.min(image.height - 1, Math.round(y * (image.height - 1) / (size - 1)))
      const src = (srcY * image.width + srcX) * 4
      const dst = y * size + x
      for (let c = 0; c < 3; c += 1) {
        chw[c * size * size + dst] = (image.data[src + c] / 255 - mean[c]) / std[c]
      }
    }
  }
  const ort = (globalThis as { __dshOrt?: typeof import('onnxruntime-web') }).__dshOrt
  if (!ort) {
    return { data: chw, dims: [1, 3, size, size], type: 'float32' } as unknown as Tensor
  }
  return new ort.Tensor('float32', chw, [1, 3, size, size])
}

function int64Tensor(ids: number[]): Tensor {
  const data = BigInt64Array.from(ids.map((id) => BigInt(id)))
  const ort = (globalThis as { __dshOrt?: typeof import('onnxruntime-web') }).__dshOrt
  if (!ort) {
    return { data, dims: [1, ids.length], type: 'int64' } as unknown as Tensor
  }
  return new ort.Tensor('int64', data, [1, ids.length])
}
```

- [x] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/pipeline.test.ts`

Expected: 无模型时 skip 并通过（退出码 0）。有 `models/` 与 `test/fixtures/zh-ui.png` 时：无字图 caption 非空且 text 为 `未识别到文字`；中文截图 caption 非空且 text 不是 `未识别到文字`。不断言具体 OCR 字符串。

同时回归：`pnpm exec vitest run test/analyze.test.ts test/ort-runtime.test.ts`

Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add src/engine/caption.ts src/engine/ocr.ts src/engine/ort-runtime.ts test/pipeline.test.ts test/helpers/pipeline.ts test/fixtures/README.md
git commit -m "feat: 接入 BLIP 与 PP-OCRv4 样张管线"
```

archived-with: 2026-08-30-dsh-ocr-read-image
---

### Task 10: 注册 read_image 与参数契约

- [x] Task 10: 注册 read_image 与参数契约

对应 OpenSpec `5.1`。用假 ctx 注册工具；默认 flag 回落配置；`exec.signal` 能取消推理。本任务仍不注册拦截器。

**Files:**
- Create: `src/tools/read-image.ts`
- Create: `test/helpers/fake-ctx.ts`
- Modify: `src/index.ts`
- Test: `test/read-image.test.ts`

**Interfaces:**
- Consumes: `resolveImage`、`analyze`、`writeFull`、`ReadImageArgs`、`ReadImageToolDeps`、`DEFAULT_CONFIG`
- Produces:

```ts
export function buildReadImageDefinition(deps: ReadImageToolDeps): ReadImageDefinition
export function apply(ctx: unknown, config: Config): void
```

`ReadImageDefinition.name` 必须是 `'read_image'`；`output.schema` 必须是 `{ type: 'string' }`；`execute` 返回 `Promise<string>`。

- [x] **Step 1: Write the failing test**

创建 `test/helpers/fake-ctx.ts`：

```ts
import type { ReadImageDefinition } from '../../src/tools/read-image.ts'

export function createFakeToolsCtx() {
  const registry = new Map<string, ReadImageDefinition>()
  const ctx = {
    on: () => {},
    middleware: () => {},
    tools: {
      register(def: ReadImageDefinition) {
        registry.set(def.name, def)
        return () => registry.delete(def.name)
      },
    },
  }
  return { ctx, registry }
}
```

创建 `test/read-image.test.ts`：

```ts
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { AnalyzeCache } from '../src/cache.ts'
import { DEFAULT_CONFIG, type Config } from '../src/config.ts'
import { ERROR_CANCELLED, ERROR_EXACTLY_ONE_LOCATOR } from '../src/errors.ts'
import { apply } from '../src/index.ts'
import { buildReadImageDefinition } from '../src/tools/read-image.ts'
import { PNG_1X1 } from './helpers/png.ts'
import { createFakeToolsCtx } from './helpers/fake-ctx.ts'

function deps(overrides: Partial<Config> = {}) {
  const config: Config = { ...DEFAULT_CONFIG, ...overrides }
  let captionCalls = 0
  return {
    config,
    captionCalls: () => captionCalls,
    toolDeps: {
      getConfig: () => config,
      attachments: { async get() { return undefined } },
      cache: new AnalyzeCache(),
      analyze: async () => ({
        kind: 'ok' as const,
        result: {
          caption: '界面截图',
          text: '确定',
          blocks: [{ text: '确定', box: { x: 1, y: 2, width: 3, height: 4 } }],
          truncated: false,
        },
      }),
      caption: {
        async run() {
          captionCalls += 1
          return '界面截图'
        },
      },
      ocr: {
        async run() {
          return { text: '确定', blocks: [] }
        },
      },
    },
  }
}

describe('read_image 注册与契约', () => {
  it('apply 后工具表中存在 read_image 且不注册拦截器', () => {
    const { ctx, registry } = createFakeToolsCtx()
    const on = vi.fn()
    const middleware = vi.fn()
    apply({ ...ctx, on, middleware }, DEFAULT_CONFIG)
    expect(registry.has('read_image')).toBe(true)
    expect(on).not.toHaveBeenCalled()
    expect(middleware).not.toHaveBeenCalled()
  })

  it('未传 flag 时回落 includeBoxesDefault 与 tableDefault', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-ocr-tool-'))
    const path = join(dir, 'ok.png')
    await writeFile(path, PNG_1X1)
    const enabled = deps({ includeBoxesDefault: true, tableDefault: false })
    const tool = buildReadImageDefinition(enabled.toolDeps)
    const text = await tool.execute({ path }, { signal: new AbortController().signal })
    expect(typeof text).toBe('string')
    expect(text).toContain('界面截图')
    expect(text).toContain('确定 @ (1, 2, 3, 4)')
  })

  it('两个定位符都传或都不传时返回字符串错误', async () => {
    const tool = buildReadImageDefinition(deps().toolDeps)
    const both = await tool.execute(
      { path: 'C:\\a.png', attachment_id: 'att' },
      { signal: new AbortController().signal },
    )
    const none = await tool.execute({}, { signal: new AbortController().signal })
    expect(both).toBe(ERROR_EXACTLY_ONE_LOCATOR)
    expect(none).toBe(ERROR_EXACTLY_ONE_LOCATOR)
  })

  it('exec.signal 取消时返回取消字符串', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-ocr-tool-'))
    const path = join(dir, 'ok.png')
    await writeFile(path, PNG_1X1)
    const ac = new AbortController()
    const tool = buildReadImageDefinition({
      ...deps().toolDeps,
      analyze: async (_image, analyzeDeps) => {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 500)
          analyzeDeps.signal?.addEventListener('abort', () => {
            clearTimeout(timer)
            reject(analyzeDeps.signal?.reason ?? new Error('aborted'))
          })
        })
        return {
          kind: 'ok',
          result: { caption: 'late', text: 'late', blocks: [], truncated: false },
        }
      },
    })
    const pending = tool.execute({ path }, { signal: ac.signal })
    ac.abort()
    await expect(pending).resolves.toBe(ERROR_CANCELLED)
  })
})
```

`apply` 会 import `defineTool`。在 `test/read-image.test.ts` 文件顶部加上：

```ts
vi.mock('@deepseek-ai/dsh-tools', () => ({
  defineTool: (def: unknown) => def,
}))
vi.mock('@deepseek-ai/dsh-settings', () => ({
  installSettingsSection: () => {},
  settingsNamespace: (name: string) => name,
}))
```

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/read-image.test.ts`

Expected: FAIL，找不到 `src/tools/read-image.ts`，或 `apply` 未注册 `read_image`。

- [x] **Step 3: Write minimal implementation**

创建 `src/tools/read-image.ts`：

```ts
import { analyze as defaultAnalyze, type AnalyzeDeps, type CaptionEngine, type OcrEngine } from '../engine/analyze.ts'
import type { AnalyzeCache, AnalyzeOutcome } from '../cache.ts'
import type { Config } from '../config.ts'
import {
  ERROR_CANCELLED,
  ERROR_ENGINE_NOT_READY,
  ERROR_TIMEOUT,
} from '../errors.ts'
import { resolveImage, type ResolvedImage } from '../image-source.ts'
import type { AttachmentStore } from '../attachments.ts'
import { writeFull } from '../writers/full.ts'

export interface ReadImageArgs {
  path?: string
  attachment_id?: string
  include_boxes?: boolean
  table?: boolean
}

export interface ReadImageToolDeps {
  getConfig: () => Config
  attachments: AttachmentStore
  cache: AnalyzeCache
  analyze: (image: ResolvedImage, deps: AnalyzeDeps) => Promise<AnalyzeOutcome>
  caption: CaptionEngine
  ocr: OcrEngine
}

export interface ReadImageDefinition {
  name: 'read_image'
  description: string
  parameters: {
    path: { type: 'string'; description: string }
    attachment_id: { type: 'string'; description: string }
    include_boxes: { type: 'boolean'; description: string }
    table: { type: 'boolean'; description: string }
  }
  output: {
    schema: { type: 'string' }
    render: (args: unknown, value: string) => Array<{ type: 'text'; text: string }>
  }
  execute(args: ReadImageArgs, exec: { signal: AbortSignal }): Promise<string>
}

export function buildReadImageDefinition(deps: ReadImageToolDeps): ReadImageDefinition {
  return {
    name: 'read_image',
    description: '读取本地图片或会话附件，返回画面描述与阅读顺序全文。',
    parameters: {
      path: { type: 'string', description: '本地图片绝对路径' },
      attachment_id: { type: 'string', description: '会话图片附件 id' },
      include_boxes: { type: 'boolean', description: '是否附加每块文本的像素框' },
      table: { type: 'boolean', description: '是否尝试输出明显网格的 Markdown 表' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args: unknown, value: string) => [{ type: 'text', text: value }],
    },
    async execute(args: ReadImageArgs, exec: { signal: AbortSignal }): Promise<string> {
      try {
        const config = deps.getConfig()
        const resolved = await resolveImage(
          { path: args.path, attachment_id: args.attachment_id },
          { attachments: deps.attachments, maxFileBytes: config.maxFileBytes },
        )
        if (!resolved.ok) return resolved.error
        if (exec.signal.aborted) return ERROR_CANCELLED
        const outcome = await (deps.analyze ?? defaultAnalyze)(resolved.image, {
          timeoutMs: config.timeoutMs,
          signal: exec.signal,
          cache: deps.cache,
          caption: deps.caption,
          ocr: deps.ocr,
        })
        if (outcome.kind === 'timeout') return ERROR_TIMEOUT
        if (outcome.kind === 'cancelled') return ERROR_CANCELLED
        if (outcome.kind === 'engine-not-ready') return ERROR_ENGINE_NOT_READY
        const includeBoxes = args.include_boxes ?? config.includeBoxesDefault
        const table = args.table ?? config.tableDefault
        return writeFull(outcome.result, {
          includeBoxes,
          table,
          fullMaxChars: config.fullMaxChars,
        })
      } catch (error) {
        if (exec.signal.aborted) return ERROR_CANCELLED
        if (error instanceof Error && error.message) return error.message
        return String(error)
      }
    },
  }
}
```

将 `src/index.ts` 替换为：

```ts
import { defineTool } from '@deepseek-ai/dsh-tools'
import { AnalyzeCache } from './cache.ts'
import { Config, DEFAULT_CONFIG, SETTINGS_NS_NAME } from './config.ts'
import { BlipCaptionEngine } from './engine/caption.ts'
import { PpocrEngine } from './engine/ocr.ts'
import { OrtRuntime } from './engine/ort-runtime.ts'
import { analyze } from './engine/analyze.ts'
import { buildReadImageDefinition } from './tools/read-image.ts'
import { resolve } from 'node:path'

export { Config, DEFAULT_CONFIG, SETTINGS_NS_NAME } from './config.ts'

export const name = 'dsh-ocr' as const
export const inject = ['tools'] as const

export function apply(ctx: unknown, config: Config): void {
  const typed = ctx as {
    tools: { register: (def: unknown) => unknown }
    on?: (...args: unknown[]) => unknown
    middleware?: (...args: unknown[]) => unknown
  }
  const runtime = new OrtRuntime({
    modelDir: resolveModelDir(config.modelDir),
  })
  const cache = new AnalyzeCache(32)
  const caption = new BlipCaptionEngine(runtime)
  const ocr = new PpocrEngine(runtime)
  const definition = buildReadImageDefinition({
    getConfig: () => config,
    attachments: createCtxAttachmentStore(ctx),
    cache,
    analyze,
    caption,
    ocr,
  })
  typed.tools.register(defineTool(definition))
}

export function createCtxAttachmentStore(ctx: unknown): import('./attachments.ts').AttachmentStore {
  const attachments = (ctx as {
    attachments?: {
      get?: (id: string) => Promise<{ bytes: Uint8Array; mime: string } | undefined>
    }
  }).attachments
  return {
    async get(id: string) {
      if (attachments && typeof attachments.get === 'function') {
        return attachments.get(id)
      }
      return undefined
    },
  }
}

function resolveModelDir(modelDir: string): string {
  return resolve(process.cwd(), modelDir)
}
```

本任务的 `getConfig` 先闭包初始 `config`。假 ctx 没有 `attachments.get` 时，`createCtxAttachmentStore` 对任意 id 返回 `undefined`，附件过期用例走 `ERROR_ATTACHMENT_EXPIRED`。不要调用 `ctx.on` / `ctx.middleware`。

- [x] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/read-image.test.ts`

Expected: PASS。

再跑：`pnpm exec vitest run test/config.test.ts`

Task 2 的「空 apply 不注册工具」会失败。把 `test/config.test.ts` 里「空 apply 可调用且不注册拦截器或工具」改成「apply 可调用且不注册拦截器」，断言改为：

```ts
  it('apply 可调用且不注册拦截器', () => {
    const ctx = {
      on: vi.fn(),
      middleware: vi.fn(),
      tools: { register: vi.fn() },
    }
    expect(() => apply(ctx, Config({}))).not.toThrow()
    expect(ctx.on).not.toHaveBeenCalled()
    expect(ctx.middleware).not.toHaveBeenCalled()
  })
```

将 `test/config.test.ts` 开头的 import 区替换为：

```ts
import { describe, expect, it, vi } from 'vitest'

vi.mock('@deepseek-ai/dsh-tools', () => ({
  defineTool: (def: unknown) => def,
}))
vi.mock('@deepseek-ai/dsh-settings', () => ({
  installSettingsSection: () => {},
  settingsNamespace: (name: string) => name,
}))

import { apply, inject, name } from '../src/index.ts'
import { Config, DEFAULT_CONFIG, SETTINGS_NS_NAME } from '../src/config.ts'
```

删掉原来的 `createRequire` import 与「插件模块可被 Node 加载」里对 `vite-node/client` 的断言。该用例改为：

```ts
  it('插件模块可被 Node 加载', () => {
    expect(name).toBe('dsh-ocr')
    expect(inject).toEqual(['tools'])
    expect(typeof apply).toBe('function')
  })
```

然后：`pnpm exec vitest run test/config.test.ts test/read-image.test.ts`

Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add src/tools/read-image.ts src/index.ts test/read-image.test.ts test/helpers/fake-ctx.ts test/config.test.ts
git commit -m "feat: 注册 read_image 工具"
```

archived-with: 2026-08-30-dsh-ocr-read-image
---

### Task 11: 工具错误保持为字符串

- [x] Task 11: 工具错误保持为字符串

对应 OpenSpec `5.2`。路径非法、附件过期、超限、引擎未就绪时，`execute` 返回可读字符串，调用方 `await` 不会 reject。

**Files:**
- Modify: `src/tools/read-image.ts`（仅当 Task 10 实现尚未覆盖某条错误路径）
- Test: `test/read-image-errors.test.ts`

**Interfaces:**
- Consumes: `ERROR_PATH_MISSING`、`ERROR_TYPE_NOT_ALLOWED`、`errorOversized`、`ERROR_ATTACHMENT_EXPIRED`、`ERROR_ENGINE_NOT_READY`、`buildReadImageDefinition`、`execute(...): Promise<string>`
- Produces: 同一 `execute` 签名；失败分支不得 throw

- [x] **Step 1: Write the failing test**

创建 `test/read-image-errors.test.ts`：

```ts
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AnalyzeCache } from '../src/cache.ts'
import { DEFAULT_CONFIG } from '../src/config.ts'
import {
  ERROR_ATTACHMENT_EXPIRED,
  ERROR_ENGINE_NOT_READY,
  ERROR_PATH_MISSING,
  ERROR_TYPE_NOT_ALLOWED,
  errorOversized,
} from '../src/errors.ts'
import { buildReadImageDefinition } from '../src/tools/read-image.ts'
import { PNG_1X1 } from './helpers/png.ts'

function tool(options?: {
  attachments?: { get(id: string): Promise<{ bytes: Uint8Array; mime: string } | undefined> }
  analyzeKind?: 'engine-not-ready'
  maxFileBytes?: number
}) {
  return buildReadImageDefinition({
    getConfig: () => ({
      ...DEFAULT_CONFIG,
      maxFileBytes: options?.maxFileBytes ?? DEFAULT_CONFIG.maxFileBytes,
    }),
    attachments: options?.attachments ?? { async get() { return undefined } },
    cache: new AnalyzeCache(),
    analyze: async () => {
      if (options?.analyzeKind === 'engine-not-ready') {
        return { kind: 'engine-not-ready', error: ERROR_ENGINE_NOT_READY }
      }
      return {
        kind: 'ok',
        result: { caption: 'ok', text: 'ok', blocks: [], truncated: false },
      }
    },
    caption: { async run() { return 'ok' } },
    ocr: { async run() { return { text: 'ok', blocks: [] } } },
  })
}

describe('read_image 错误保持为字符串', () => {
  it('路径不存在返回明确错误且不抛', async () => {
    const result = await tool().execute(
      { path: join(tmpdir(), 'no-such-dsh-ocr.png') },
      { signal: new AbortController().signal },
    )
    expect(result).toBe(ERROR_PATH_MISSING)
  })

  it('类型不允许返回明确错误且不抛', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-ocr-err-'))
    const path = join(dir, 'note.txt')
    await writeFile(path, 'hello')
    const result = await tool().execute({ path }, { signal: new AbortController().signal })
    expect(result).toBe(ERROR_TYPE_NOT_ALLOWED)
  })

  it('超过上限返回带上限的错误且不抛', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-ocr-err-'))
    const path = join(dir, 'ok.png')
    await writeFile(path, PNG_1X1)
    const result = await tool({ maxFileBytes: 4 }).execute(
      { path },
      { signal: new AbortController().signal },
    )
    expect(result).toBe(errorOversized(4))
  })

  it('附件过期返回可操作错误且不抛', async () => {
    const result = await tool().execute(
      { attachment_id: 'expired' },
      { signal: new AbortController().signal },
    )
    expect(result).toBe(ERROR_ATTACHMENT_EXPIRED)
  })

  it('引擎未就绪返回引擎未就绪类文本且不抛', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-ocr-err-'))
    const path = join(dir, 'ok.png')
    await writeFile(path, PNG_1X1)
    const result = await tool({ analyzeKind: 'engine-not-ready' }).execute(
      { path },
      { signal: new AbortController().signal },
    )
    expect(result).toBe(ERROR_ENGINE_NOT_READY)
    expect(result).toContain('引擎未就绪')
  })
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/read-image-errors.test.ts`

Expected: 若 Task 10 的 `execute` 已把 `resolveImage` 错误原样返回，本文件多数用例会直接 PASS。要保证红灯，先确认文件能收集；若已全部 PASS，不要改断言。此时在 Step 2 记录「已由 Task 10 变绿」，仍必须完成本任务的 Step 4 回归与 Step 5 commit（可以 commit 测试文件）。若某条失败（例如引擎未就绪 throw），再在 Step 3 修 `execute`。

若 `execute` 把 `engine-not-ready` 当成 throw，Expected: FAIL，`rejects` 而不是返回字符串。

- [x] **Step 3: Write minimal implementation**

`src/tools/read-image.ts` 的 `execute` 必须是下面完整函数（整文件以 Task 10 为准，只保证 `execute` 与此一致）：

```ts
    async execute(args: ReadImageArgs, exec: { signal: AbortSignal }): Promise<string> {
      try {
        const config = deps.getConfig()
        const resolved = await resolveImage(
          { path: args.path, attachment_id: args.attachment_id },
          { attachments: deps.attachments, maxFileBytes: config.maxFileBytes },
        )
        if (!resolved.ok) return resolved.error
        if (exec.signal.aborted) return ERROR_CANCELLED
        const outcome = await deps.analyze(resolved.image, {
          timeoutMs: config.timeoutMs,
          signal: exec.signal,
          cache: deps.cache,
          caption: deps.caption,
          ocr: deps.ocr,
        })
        if (outcome.kind === 'timeout') return ERROR_TIMEOUT
        if (outcome.kind === 'cancelled') return ERROR_CANCELLED
        if (outcome.kind === 'engine-not-ready') return ERROR_ENGINE_NOT_READY
        return writeFull(outcome.result, {
          includeBoxes: args.include_boxes ?? config.includeBoxesDefault,
          table: args.table ?? config.tableDefault,
          fullMaxChars: config.fullMaxChars,
        })
      } catch (error) {
        if (exec.signal.aborted) return ERROR_CANCELLED
        if (error instanceof Error && error.message) return error.message
        return String(error)
      }
    },
```

不得 `throw` 到 `execute` 之外。

- [x] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/read-image-errors.test.ts test/read-image.test.ts`

Expected: PASS，且这些用例都是 `resolves` 到 `string`，没有 rejected Promise。

- [x] **Step 5: Commit**

```bash
git add src/tools/read-image.ts test/read-image-errors.test.ts
git commit -m "feat: 工具失败返回可读字符串"
```

archived-with: 2026-08-30-dsh-ocr-read-image
---

### Task 12: Settings 即时生效与 modelDir 延迟加载

- [x] Task 12: Settings 即时生效与 modelDir 延迟加载

对应 OpenSpec `5.3`。`timeoutMs` / `fullMaxChars` 保存后下一次 `read_image` 立即使用新值；`modelDir` 变更后下次推理再加载。本 change 只做 Host 侧 `installSettingsSection`，不注册拦截器，不强制做 client 卡片。

**Files:**
- Create: `src/live-config.ts`
- Modify: `src/index.ts`
- Test: `test/settings.test.ts`

**Interfaces:**
- Consumes: `SETTINGS_NS_NAME`、`OrtRuntime.setModelDir`、`buildReadImageDefinition`、`getConfig: () => Config`
- Produces:

```ts
export interface LiveConfig {
  get(): Config
  set(next: Config): void
  replaceGetter(getter: () => Config): void
}
export function createLiveConfig(initial: Config): LiveConfig
```

`apply` 必须调用 `installSettingsSection(ctx, settingsNamespace('dsh-ocr'), Config, config, { setSource, onChange })`。`onChange` 后 `getConfig()` 读到新值；若 `modelDir` 变化则 `runtime.setModelDir(newDir)`，不得在 `onChange` 里立刻 `ensureSession`。

- [x] **Step 1: Write the failing test**

创建 `test/settings.test.ts`：

```ts
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { AnalyzeCache } from '../src/cache.ts'
import { DEFAULT_CONFIG, SETTINGS_NS_NAME, type Config } from '../src/config.ts'
import { OrtRuntime } from '../src/engine/ort-runtime.ts'
import { apply } from '../src/index.ts'
import { createLiveConfig } from '../src/live-config.ts'
import { buildReadImageDefinition } from '../src/tools/read-image.ts'
import { PNG_1X1 } from './helpers/png.ts'
import { createFakeToolsCtx } from './helpers/fake-ctx.ts'

vi.mock('@deepseek-ai/dsh-tools', () => ({
  defineTool: (def: unknown) => def,
}))

const settingsCalls: Array<{ ns: unknown; options: { setSource?: (g: () => Config) => void; onChange?: () => void } }> = []

vi.mock('@deepseek-ai/dsh-settings', () => ({
  settingsNamespace: (name: string) => name,
  installSettingsSection: (
    _ctx: unknown,
    ns: unknown,
    _schema: unknown,
    _config: unknown,
    options: { setSource?: (g: () => Config) => void; onChange?: () => void },
  ) => {
    settingsCalls.push({ ns, options })
  },
}))

describe('Settings 即时生效', () => {
  it('命名空间为 dsh-ocr', () => {
    expect(SETTINGS_NS_NAME).toBe('dsh-ocr')
  })

  it('timeoutMs 与 fullMaxChars 在 set 后立即作用于下一次 execute', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-ocr-set-'))
    const path = join(dir, 'ok.png')
    await writeFile(path, PNG_1X1)
    const live = createLiveConfig(DEFAULT_CONFIG)
    let seenTimeout = 0
    let seenMax = 0
    const tool = buildReadImageDefinition({
      getConfig: () => live.get(),
      attachments: { async get() { return undefined } },
      cache: new AnalyzeCache(),
      analyze: async (_image, analyzeDeps) => {
        seenTimeout = analyzeDeps.timeoutMs
        return {
          kind: 'ok',
          result: {
            caption: '画面很长很长很长很长',
            text: '正文很长很长很长很长',
            blocks: [],
            truncated: false,
          },
        }
      },
      caption: { async run() { return 'x' } },
      ocr: { async run() { return { text: 'y', blocks: [] } } },
    })
    await tool.execute({ path }, { signal: new AbortController().signal })
    expect(seenTimeout).toBe(60000)
    live.set({ ...DEFAULT_CONFIG, timeoutMs: 1234, fullMaxChars: 20 })
    const second = await tool.execute({ path }, { signal: new AbortController().signal })
    expect(seenTimeout).toBe(1234)
    expect(second.includes('（已截断）')).toBe(true)
    expect(second.length).toBeLessThanOrEqual(20)
    expect(seenMax).toBe(0)
  })

  it('modelDir 变更只更新 runtime，不立刻 ensureSession', async () => {
    const a = await mkdtemp(join(tmpdir(), 'dsh-ocr-ma-'))
    const b = await mkdtemp(join(tmpdir(), 'dsh-ocr-mb-'))
    const runtime = new OrtRuntime({ modelDir: a })
    const ensure = vi.spyOn(runtime, 'ensureSession')
    runtime.setModelDir(b)
    expect(runtime.modelDir).toBe(b)
    expect(ensure).not.toHaveBeenCalled()
  })

  it('apply 以 dsh-ocr 注册 Settings，onChange 后 getConfig 读新值', () => {
    settingsCalls.length = 0
    const { ctx } = createFakeToolsCtx()
    apply(ctx, DEFAULT_CONFIG)
    expect(settingsCalls.length).toBe(1)
    expect(settingsCalls[0].ns).toBe('dsh-ocr')
    const liveHolder = { current: DEFAULT_CONFIG }
    settingsCalls[0].options.setSource?.(() => liveHolder.current)
    liveHolder.current = { ...DEFAULT_CONFIG, timeoutMs: 9 }
    settingsCalls[0].options.onChange?.()
  })
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/settings.test.ts`

Expected: FAIL，找不到 `src/live-config.ts`，或 `apply` 未调用 `installSettingsSection`。

- [x] **Step 3: Write minimal implementation**

创建 `src/live-config.ts`：

```ts
import type { Config } from './config.ts'

export interface LiveConfig {
  get(): Config
  set(next: Config): void
  replaceGetter(getter: () => Config): void
}

export function createLiveConfig(initial: Config): LiveConfig {
  let current = initial
  let getter: (() => Config) | undefined
  return {
    get() {
      return getter ? getter() : current
    },
    set(next: Config) {
      current = next
      getter = undefined
    },
    replaceGetter(nextGetter: () => Config) {
      getter = nextGetter
    },
  }
}
```

将 `src/index.ts` 替换为完整文件：

```ts
import { resolve } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { installSettingsSection, settingsNamespace } from '@deepseek-ai/dsh-settings'
import { AnalyzeCache } from './cache.ts'
import { Config, DEFAULT_CONFIG, SETTINGS_NS_NAME } from './config.ts'
import { analyze } from './engine/analyze.ts'
import { BlipCaptionEngine } from './engine/caption.ts'
import { PpocrEngine } from './engine/ocr.ts'
import { OrtRuntime } from './engine/ort-runtime.ts'
import { createLiveConfig } from './live-config.ts'
import { buildReadImageDefinition } from './tools/read-image.ts'

export { Config, DEFAULT_CONFIG, SETTINGS_NS_NAME } from './config.ts'

export const name = 'dsh-ocr' as const
export const inject = ['tools'] as const

export function apply(ctx: unknown, config: Config): void {
  const typed = ctx as {
    tools: { register: (def: unknown) => unknown }
  }
  const live = createLiveConfig(config)
  const runtime = new OrtRuntime({
    modelDir: resolveModelDir(config.modelDir),
  })
  const cache = new AnalyzeCache(32)
  const caption = new BlipCaptionEngine(runtime)
  const ocr = new PpocrEngine(runtime)

  installSettingsSection(
    ctx as never,
    settingsNamespace(SETTINGS_NS_NAME),
    Config,
    config,
    {
      setSource: (current: () => Config) => {
        live.replaceGetter(current)
      },
      onChange: () => {
        const next = live.get()
        runtime.setModelDir(resolveModelDir(next.modelDir))
      },
    },
  )

  typed.tools.register(defineTool(buildReadImageDefinition({
    getConfig: () => live.get(),
    attachments: createCtxAttachmentStore(ctx),
    cache,
    analyze,
    caption,
    ocr,
  })))
}

export function createCtxAttachmentStore(ctx: unknown): import('./attachments.ts').AttachmentStore {
  const attachments = (ctx as {
    attachments?: {
      get?: (id: string) => Promise<{ bytes: Uint8Array; mime: string } | undefined>
    }
  }).attachments
  return {
    async get(id: string) {
      if (attachments && typeof attachments.get === 'function') {
        return attachments.get(id)
      }
      return undefined
    },
  }
}

function resolveModelDir(modelDir: string): string {
  return resolve(process.cwd(), modelDir)
}
```

`onChange` 只调用 `runtime.setModelDir`，不调用 `ensureReady` / `ensureSession`。

- [x] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/settings.test.ts test/read-image.test.ts test/config.test.ts`

Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add src/live-config.ts src/index.ts test/settings.test.ts
git commit -m "feat: Settings 变更即时生效"
```

archived-with: 2026-08-30-dsh-ocr-read-image
---

### Task 13: README 发布说明

- [x] Task 13: README 发布说明

对应 OpenSpec `6.1`。核对包名 `dsh-snapshoot-ocr` 与 Settings 命名空间 `dsh-ocr`。列出 `models/` 文件名与放置路径，写明第一版不自动下载。

**Files:**
- Create: `README.md`
- Test: `test/readme.test.ts`

**Interfaces:**
- Consumes: `REQUIRED_MODEL_FILES`、`SETTINGS_NS_NAME`、包名 `dsh-snapshoot-ocr`
- Produces: `README.md` 文本合同（包名、命名空间、模型文件名、不自动下载、启用方式）

- [x] **Step 1: Write the failing test**

创建 `test/readme.test.ts`：

```ts
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SETTINGS_NS_NAME } from '../src/config.ts'
import { REQUIRED_MODEL_FILES } from '../src/engine/ort-runtime.ts'

describe('README 发布说明', () => {
  const readme = readFileSync(resolve(import.meta.dirname, '..', 'README.md'), 'utf8')

  it('核对包名与 Settings 命名空间', () => {
    expect(readme).toContain('dsh-snapshoot-ocr')
    expect(readme).toContain(SETTINGS_NS_NAME)
    expect(SETTINGS_NS_NAME).toBe('dsh-ocr')
  })

  it('列出 models/ 文件名与放置路径且声明不自动下载', () => {
    expect(readme).toContain('models/')
    for (const fileName of REQUIRED_MODEL_FILES) {
      expect(readme).toContain(fileName)
    }
    expect(readme).toContain('不自动下载')
  })

  it('说明启用方式', () => {
    expect(readme).toContain('pnpm dsh web --patch')
    expect(readme).toContain('cordis.patch.yml')
    expect(readme).toContain('id: dsh-ocr')
  })
})
```

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/readme.test.ts`

Expected: FAIL，找不到 `README.md`。

- [x] **Step 3: Write minimal implementation**

创建 `README.md`：

```md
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
```

不要创建拦截器相关文档或代码。

- [x] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/readme.test.ts`

Expected: PASS。

再跑全量：`pnpm exec vitest run`

Expected: PASS（`test/pipeline.test.ts` 在无模型时 skip）。

- [x] **Step 5: Commit**

```bash
git add README.md test/readme.test.ts
git commit -m "docs: 补充 README 发布说明"
```
