---
change: dsh-ocr-auto-glance
design-doc: docs/superpowers/specs/2026-08-30-dsh-ocr-auto-glance-design.md
base-ref: b7efd2e68323bcd983bc837a36e843c4016c0aa6
---

# dsh-ocr-auto-glance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在已有 `read_image` 管线上增加贴图自动摘要：`agent/pre-step` 把有上限 glance 插到对应用户附件旁，失败永不挡住发送，并与工具共用同一内容哈希缓存。

**Architecture:** 写出器 `writeGlance` 只做字符串。拦截器 `createPreStepHandler` 找 `ImageBlock`、调用已有 `resolveImage` + `analyze`、把文本插到对应 image 块后面，返回 `{ kind: 'enter', messages }`。`apply` 只多注册 `agent/pre-step`，仍注册 `read_image`。领域核（`image-source` / `engine` / `cache` / `writers/full`）不因本 change 依赖 Cordis，也不重写 ONNX。

**Tech Stack:** TypeScript、Vitest、已有 `createLiveConfig` / `AnalyzeCache` / `analyze`。`@deepseek-ai/dsh-agent` 钉 `0.1.1-rc.2`（与 `dsh-tools` / `dsh-settings` 同系列），拦截器 runtime 不 import 该包。禁止 sharp。Windows 上用 `pnpm exec vitest run <file>`。

## Global Constraints

- 本 change 只消费 `dsh-ocr-read-image` 已交付的 `resolveImage`、`analyze`、`AnalyzeCache`、`read_image`；禁止再实现 ONNX、解码或第二套缓存。
- 禁止 sharp，禁止新增任何原生图像处理绑定。
- 只挂公开钩子 `agent/pre-step`。禁止监听或依赖 `agent/request` 改消息。禁止返回 `{ kind: 'reject' }`。
- 摘要成功时必须返回 `{ kind: 'enter', messages }`；跳过或未预期异常时调用 `next()`，让原消息进入模型。
- glance 成功格式必须逐字如下（`<id>` 换成实际附件 id；工具提示里的 id 带双引号）：

```text
[read_image 摘要 | attachment_id=<id>]
画面：<1-3 句描述>
文字（截断）：
<OCR，受 glanceMaxChars>
全文、坐标或表格请调用 read_image({ attachment_id: "<id>" })
```

- `glanceMaxChars`（默认 3000）只截断 OCR 正文，不得截掉拉全文提示。超限截断 OCR 时用已有 `MARK_TRUNCATED`（`（已截断）`）。
- 磁盘 `path` 与无会话图片附件：拦截器不注入。`autoGlance === false`：零注入。
- 已知失败（引擎未就绪、附件无效/过期、超 `maxFileBytes`、超时）：该图一行提示，其它图继续。未预期异常：catch、打日志、`next()`。
- 失败一行提示格式：`[read_image 摘要 | attachment_id=<id>]\n<一行>`。引擎未就绪用 `识别未就绪`（不是工具那句「引擎未就绪 / 模型未安装」）。
- `autoGlance` / `glanceMaxChars` 经 `createLiveConfig` 读取；保存后下一次 pre-step 立即生效。`modelDir` 仍只在下次推理加载。
- 拦截器与 `read_image` 必须共用同一 `AnalyzeCache` 实例、同一 `analyze`、同一 `OrtRuntime`。
- TypeScript + Vitest；每个任务 TDD：先失败测试，再实现，再 commit；commit message 用中文。
- `src/writers/glance.ts` 不得 import Cordis / dsh-agent。`src/interceptor.ts` 不得 import `@deepseek-ai/dsh-agent`（duck-type payload）。
- 测试不启动完整 dsh。Windows：`pnpm exec vitest run <file>`。
- 接口签名以本节「锁定接口」为准；后续任务必须使用同一组名字，不得改名。
- `@deepseek-ai/dsh-agent` / `dsh-tools` / `dsh-settings` 必须钉 `0.1.1-rc.2`。禁止 `0.0.1-rc.1`。
- 不要勾选 `openspec/changes/dsh-ocr-auto-glance/tasks.md` 里的 checkbox。

## File Structure

| 路径 | 职责 | 引入任务 |
| --- | --- | --- |
| `src/writers/glance.ts` | `writeGlance` / `writeGlanceHint` | Task 1–2，Task 5 补 hint |
| `src/errors.ts` | 增加 `GLANCE_ENGINE_NOT_READY` | Task 5 |
| `src/interceptor.ts` | pre-step 适配，不碰 ONNX | Task 3–6 |
| `src/index.ts` | `apply` 增注册 `agent/pre-step` | Task 8 |
| `package.json` | 钉 `@deepseek-ai/dsh-agent@0.1.1-rc.2` | Task 9 |
| `README.md` | 自动摘要、钩子名、失败不挡发送 | Task 9 |
| `test/helpers/fake-ctx.ts` | 假 `on('agent/pre-step')` 与 `attachments.get` | Task 3 |
| `test/write-glance.test.ts` | 写出器 | Task 1–2 |
| `test/interceptor.test.ts` | 开关、失败、永不 reject | Task 3–6、8 |
| `test/auto-glance-cache.test.ts` | 与工具共享缓存 | Task 7 |
| `test/read-image.test.ts` | 改「不注册拦截器」断言 | Task 8 |
| `test/package.test.ts` | 断言 dsh-agent 版本 | Task 9 |
| `test/readme.test.ts` | 断言 README 写明 `agent/pre-step` | Task 9 |

不改：`src/engine/*`、`src/decode.ts`、`src/cache.ts`、`src/image-source.ts`、`src/writers/full.ts`、`src/tools/read-image.ts` 的契约。

## Locked Interfaces

后续任务必须使用这些名字与签名，不得改名。已有接口（`Config`、`analyze`、`AnalyzeCache`、`writeFull`、`buildReadImageDefinition`）保持不变。

```ts
// src/errors.ts（本 change 新增）
export const GLANCE_ENGINE_NOT_READY = '识别未就绪'

// src/writers/glance.ts
export interface WriteGlanceOptions {
  attachmentId: string
  glanceMaxChars: number
}
export function writeGlance(result: AnalyzeResult, options: WriteGlanceOptions): string
export function writeGlanceHint(attachmentId: string, line: string): string

// src/interceptor.ts
export interface GlanceTextBlock {
  type: 'text'
  text: string
}
export interface GlanceImageBlock {
  type: 'image'
  attachment: { attachmentId: string }
}
export type GlanceContentBlock = GlanceTextBlock | GlanceImageBlock | { type: string }
export interface GlanceUserMessage {
  id?: string
  role?: string
  content: GlanceContentBlock[]
  source?: unknown
}
export type PreStepDecision =
  | { kind: 'enter'; messages: GlanceUserMessage[] }
  | { kind: 'reject' }
export interface PreStepPayload {
  messages: GlanceUserMessage[]
  turn?: number
  step?: number
  signal?: AbortSignal
}
export type PreStepNext = () => Promise<PreStepDecision>
export type PreStepHandler = (payload: PreStepPayload, next: PreStepNext) => Promise<PreStepDecision>
export interface AutoGlanceDeps {
  getConfig: () => Config
  attachments: AttachmentStore
  cache: AnalyzeCache
  analyze: (image: ResolvedImage, deps: AnalyzeDeps) => Promise<AnalyzeOutcome>
  caption: CaptionEngine
  ocr: OcrEngine
  logger?: { warn: (message: string, error?: unknown) => void }
}
export function collectImageAttachmentIds(messages: GlanceUserMessage[]): string[]
export function createPreStepHandler(deps: AutoGlanceDeps): PreStepHandler
export function registerAutoGlance(ctx: unknown, deps: AutoGlanceDeps): void

// src/index.ts（仍导出）
export const name: 'dsh-ocr'
export const inject: ['tools']
export function apply(ctx: unknown, config: Config): void
export function createCtxAttachmentStore(ctx: unknown): AttachmentStore
```

duck-type 的 image 块对齐 dsh 0.1.x `ImageBlock`：`{ type: 'image', attachment: { attachmentId } }`。工具参数与 glance 正文仍用 `attachment_id`。

---

### Task 1: glance 写出器（OpenSpec 1.1）

对应 OpenSpec `1.1`。

**Files:**
- Create: `src/writers/glance.ts`
- Test: `test/write-glance.test.ts`

**Interfaces:**
- Consumes: `AnalyzeResult`（`src/cache.ts`）、`MARK_CAPTION_FAILED` / `MARK_OCR_FAILED` / `MARK_TRUNCATED`（`src/errors.ts`）
- Produces: `writeGlance(result, { attachmentId, glanceMaxChars })`

- [ ] **Step 1: Write the failing test**

创建 `test/write-glance.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import type { AnalyzeResult } from '../src/cache.ts'
import { MARK_TRUNCATED } from '../src/errors.ts'
import { writeGlance } from '../src/writers/glance.ts'

const result: AnalyzeResult = {
  caption: '设置界面截图，含登录表单。',
  text: '账号\n密码',
  blocks: [],
  truncated: false,
}

function ocrBody(text: string): string {
  const start = text.indexOf('文字（截断）：\n')
  const end = text.indexOf('\n全文、坐标或表格请调用')
  return text.slice(start + '文字（截断）：\n'.length, end)
}

describe('writeGlance', () => {
  it('含 attachment_id、画面描述、截断 OCR 与 read_image 提示', () => {
    const text = writeGlance(result, { attachmentId: 'att-1', glanceMaxChars: 3000 })
    expect(text).toBe(
      [
        '[read_image 摘要 | attachment_id=att-1]',
        '画面：设置界面截图，含登录表单。',
        '文字（截断）：',
        '账号',
        '密码',
        '全文、坐标或表格请调用 read_image({ attachment_id: "att-1" })',
      ].join('\n'),
    )
  })

  it('OCR 超过 glanceMaxChars 时只截断 OCR 并保留拉全文提示', () => {
    const long: AnalyzeResult = { ...result, text: '汉字'.repeat(40) }
    const text = writeGlance(long, { attachmentId: 'att-1', glanceMaxChars: 20 })
    expect(text.startsWith('[read_image 摘要 | attachment_id=att-1]')).toBe(true)
    expect(text).toContain('全文、坐标或表格请调用 read_image({ attachment_id: "att-1" })')
    const body = ocrBody(text)
    expect(body.length).toBe(20)
    expect(body.endsWith(MARK_TRUNCATED)).toBe(true)
    expect(text.length).toBeGreaterThan(20)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/write-glance.test.ts`

Expected: FAIL，找不到 `src/writers/glance.ts` 或 `writeGlance is not a function`。

- [ ] **Step 3: Write minimal implementation**

创建 `src/writers/glance.ts`：

```ts
import type { AnalyzeResult } from '../cache.ts'
import { MARK_CAPTION_FAILED, MARK_OCR_FAILED, MARK_TRUNCATED } from '../errors.ts'

export interface WriteGlanceOptions {
  attachmentId: string
  glanceMaxChars: number
}

export function writeGlance(result: AnalyzeResult, options: WriteGlanceOptions): string {
  const caption = result.captionFailed ? MARK_CAPTION_FAILED : result.caption
  const rawOcr = result.ocrFailed ? MARK_OCR_FAILED : result.text
  const ocr = truncateGlanceOcr(rawOcr, options.glanceMaxChars)
  return [
    `[read_image 摘要 | attachment_id=${options.attachmentId}]`,
    `画面：${caption}`,
    '文字（截断）：',
    ocr,
    `全文、坐标或表格请调用 read_image({ attachment_id: "${options.attachmentId}" })`,
  ].join('\n')
}

function truncateGlanceOcr(text: string, glanceMaxChars: number): string {
  if (text.length <= glanceMaxChars) return text
  if (glanceMaxChars <= MARK_TRUNCATED.length) return MARK_TRUNCATED.slice(0, glanceMaxChars)
  return text.slice(0, glanceMaxChars - MARK_TRUNCATED.length) + MARK_TRUNCATED
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/write-glance.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/writers/glance.ts test/write-glance.test.ts
git commit -m "feat: 实现 glance 写出器"
```

---

### Task 2: 多 attachment_id 各一段（OpenSpec 1.2）

对应 OpenSpec `1.2`。

**Files:**
- Modify: `test/write-glance.test.ts`
- Modify: `src/writers/glance.ts`（若已满足则不必改）

**Interfaces:**
- Consumes: `writeGlance`
- Produces: 同一 `writeGlance`；不同 `attachmentId` 产出互不含对方 id

- [ ] **Step 1: Write the failing test**

在 `test/write-glance.test.ts` 的 `describe('writeGlance')` 内追加：

```ts
  it('每个 attachment_id 各生成一段摘要', () => {
    const a = writeGlance(result, { attachmentId: 'att-a', glanceMaxChars: 3000 })
    const b = writeGlance(result, { attachmentId: 'att-b', glanceMaxChars: 3000 })
    expect(a).toContain('[read_image 摘要 | attachment_id=att-a]')
    expect(b).toContain('[read_image 摘要 | attachment_id=att-b]')
    expect(a).toContain('read_image({ attachment_id: "att-a" })')
    expect(b).toContain('read_image({ attachment_id: "att-b" })')
    expect(a).not.toContain('att-b')
    expect(b).not.toContain('att-a')
  })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/write-glance.test.ts`

Expected: 若 Task 1 的 `writeGlance` 已按 `attachmentId` 格式化，此用例会直接 PASS。若 FAIL，原因应是写死了单个 id。不要为了「先红」改坏 Task 1 实现。

- [ ] **Step 3: Write minimal implementation**

`writeGlance` 已按 `options.attachmentId` 插值则本步无代码。只有写死 id 时才改为使用 `options.attachmentId`。不要新增 `writeGlances`。

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/write-glance.test.ts`

Expected: PASS（3 个用例）

- [ ] **Step 5: Commit**

```bash
git add test/write-glance.test.ts src/writers/glance.ts
git commit -m "test: 覆盖多 attachment_id 的 glance"
```

---

### Task 3: pre-step 成功注入（OpenSpec 2.1）

对应 OpenSpec `2.1`。

**Files:**
- Create: `src/interceptor.ts`
- Modify: `test/helpers/fake-ctx.ts`
- Test: `test/interceptor.test.ts`

**Interfaces:**
- Consumes: `writeGlance`、`resolveImage`、`analyze` 签名、`AutoGlanceDeps`
- Produces: `createPreStepHandler`、`registerAutoGlance`、`collectImageAttachmentIds`；成功时 `{ kind: 'enter', messages }`，glance 紧跟对应 `image` 块

- [ ] **Step 1: Write the failing test**

在 `test/helpers/fake-ctx.ts` 追加（保留原 `createFakeToolsCtx`）：

```ts
import type { AttachmentRecord } from '../../src/attachments.ts'
import type { PreStepDecision, PreStepHandler, PreStepPayload } from '../../src/interceptor.ts'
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

export function createFakePreStepCtx() {
  const listeners = new Map<string, PreStepHandler[]>()
  const store = new Map<string, AttachmentRecord>()
  const logs: Array<{ message: string; error?: unknown }> = []
  const ctx = {
    on(event: string, handler: PreStepHandler) {
      const list = listeners.get(event) ?? []
      list.push(handler)
      listeners.set(event, list)
      return () => {
        listeners.set(event, (listeners.get(event) ?? []).filter((item) => item !== handler))
      }
    },
    middleware: () => {},
    tools: { register() {} },
    attachments: {
      async get(id: string) {
        return store.get(id)
      },
    },
    logger: {
      warn(message: string, error?: unknown) {
        logs.push({ message, error })
      },
    },
  }

  async function emitPreStep(payload: PreStepPayload): Promise<PreStepDecision> {
    const handlers = listeners.get('agent/pre-step') ?? []
    const next = async (): Promise<PreStepDecision> => ({
      kind: 'enter',
      messages: payload.messages,
    })
    let decision = await next()
    for (const handler of handlers) {
      decision = await handler(payload, next)
    }
    return decision
  }

  return { ctx, store, logs, listeners, emitPreStep }
}
```

创建 `test/interceptor.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest'
import { AnalyzeCache } from '../src/cache.ts'
import { DEFAULT_CONFIG, type Config } from '../src/config.ts'
import { createPreStepHandler, registerAutoGlance, type AutoGlanceDeps, type GlanceUserMessage } from '../src/interceptor.ts'
import { PNG_1X1 } from './helpers/png.ts'
import { createFakePreStepCtx } from './helpers/fake-ctx.ts'

function messageWithImages(ids: string[], text = '看图'): GlanceUserMessage {
  return {
    id: 'msg-1',
    role: 'user',
    source: { kind: 'user' },
    content: [
      { type: 'text', text },
      ...ids.map((attachmentId) => ({
        type: 'image' as const,
        attachment: { attachmentId },
      })),
    ],
  }
}

function interceptorDeps(overrides: Partial<AutoGlanceDeps> = {}, config: Config = DEFAULT_CONFIG): AutoGlanceDeps {
  return {
    getConfig: () => config,
    attachments: {
      async get(id) {
        if (id === 'att-1' || id === 'att-2') {
          return { bytes: new Uint8Array(PNG_1X1), mime: 'image/png' }
        }
        return undefined
      },
    },
    cache: new AnalyzeCache(),
    analyze: async () => ({
      kind: 'ok',
      result: {
        caption: '界面截图',
        text: '确定',
        blocks: [],
        truncated: false,
      },
    }),
    caption: { async run() { return '界面截图' } },
    ocr: { async run() { return { text: '确定', blocks: [] } } },
    ...overrides,
  }
}

describe('agent/pre-step 自动摘要', () => {
  it('autoGlance 为 true 时把摘要写到对应用户附件旁', async () => {
    const messages = [messageWithImages(['att-1'])]
    const next = vi.fn(async () => ({ kind: 'enter' as const, messages }))
    const handler = createPreStepHandler(interceptorDeps())
    const decision = await handler(
      { messages, turn: 1, step: 0, signal: new AbortController().signal },
      next,
    )
    expect(decision.kind).toBe('enter')
    expect(decision).not.toHaveProperty('kind', 'reject')
    if (decision.kind !== 'enter') return
    const content = decision.messages[0].content
    expect(content[0]).toEqual({ type: 'text', text: '看图' })
    expect(content[1]).toEqual({ type: 'image', attachment: { attachmentId: 'att-1' } })
    expect(content[2]).toMatchObject({ type: 'text' })
    const glance = (content[2] as { text: string }).text
    expect(glance).toContain('[read_image 摘要 | attachment_id=att-1]')
    expect(glance).toContain('画面：界面截图')
    expect(glance).toContain('确定')
    expect(glance).toContain('read_image({ attachment_id: "att-1" })')
  })

  it('假 ctx 注册的是 agent/pre-step 且注入后 kind 为 enter', async () => {
    const { ctx, store, emitPreStep, listeners } = createFakePreStepCtx()
    store.set('att-1', { bytes: new Uint8Array(PNG_1X1), mime: 'image/png' })
    registerAutoGlance(ctx, interceptorDeps({ attachments: ctx.attachments }))
    expect(listeners.has('agent/pre-step')).toBe(true)
    expect(listeners.has('agent/request')).toBe(false)
    const decision = await emitPreStep({
      messages: [messageWithImages(['att-1'])],
      signal: new AbortController().signal,
    })
    expect(decision.kind).toBe('enter')
    if (decision.kind !== 'enter') return
    expect(JSON.stringify(decision.messages)).toContain('attachment_id=att-1')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/interceptor.test.ts`

Expected: FAIL，找不到 `src/interceptor.ts`。

- [ ] **Step 3: Write minimal implementation**

创建 `src/interceptor.ts`。本任务只做成功注入；`autoGlance === false` 与失败提示留给后续任务。必须：克隆 `content`、把 glance 插到对应 image 块后面、永不返回 `reject`。

```ts
import type { AnalyzeCache, AnalyzeOutcome } from './cache.ts'
import type { Config } from './config.ts'
import type { AnalyzeDeps, CaptionEngine, OcrEngine } from './engine/analyze.ts'
import { resolveImage, type ResolvedImage } from './image-source.ts'
import type { AttachmentStore } from './attachments.ts'
import { writeGlance } from './writers/glance.ts'

export interface GlanceTextBlock {
  type: 'text'
  text: string
}

export interface GlanceImageBlock {
  type: 'image'
  attachment: { attachmentId: string }
}

export type GlanceContentBlock = GlanceTextBlock | GlanceImageBlock | { type: string }

export interface GlanceUserMessage {
  id?: string
  role?: string
  content: GlanceContentBlock[]
  source?: unknown
}

export type PreStepDecision =
  | { kind: 'enter'; messages: GlanceUserMessage[] }
  | { kind: 'reject' }

export interface PreStepPayload {
  messages: GlanceUserMessage[]
  turn?: number
  step?: number
  signal?: AbortSignal
}

export type PreStepNext = () => Promise<PreStepDecision>
export type PreStepHandler = (payload: PreStepPayload, next: PreStepNext) => Promise<PreStepDecision>

export interface AutoGlanceDeps {
  getConfig: () => Config
  attachments: AttachmentStore
  cache: AnalyzeCache
  analyze: (image: ResolvedImage, deps: AnalyzeDeps) => Promise<AnalyzeOutcome>
  caption: CaptionEngine
  ocr: OcrEngine
  logger?: { warn: (message: string, error?: unknown) => void }
}

export function collectImageAttachmentIds(messages: GlanceUserMessage[]): string[] {
  const ids: string[] = []
  for (const message of messages ?? []) {
    for (const block of message.content ?? []) {
      const id = imageAttachmentId(block)
      if (id && !ids.includes(id)) ids.push(id)
    }
  }
  return ids
}

export function createPreStepHandler(deps: AutoGlanceDeps): PreStepHandler {
  return async (payload, next) => {
    const messages = payload.messages ?? []
    if (messages.length === 0) return next()
    const ids = collectImageAttachmentIds(messages)
    if (ids.length === 0) return next()
    const config = deps.getConfig()
    const glances = new Map<string, string>()
    for (const id of ids) {
      const resolved = await resolveImage(
        { attachment_id: id },
        { attachments: deps.attachments, maxFileBytes: config.maxFileBytes },
      )
      if (!resolved.ok) continue
      const outcome = await deps.analyze(resolved.image, {
        timeoutMs: config.timeoutMs,
        signal: payload.signal,
        cache: deps.cache,
        caption: deps.caption,
        ocr: deps.ocr,
      })
      if (outcome.kind !== 'ok') continue
      glances.set(id, writeGlance(outcome.result, {
        attachmentId: id,
        glanceMaxChars: config.glanceMaxChars,
      }))
    }
    return { kind: 'enter', messages: insertGlances(messages, glances) }
  }
}

export function registerAutoGlance(ctx: unknown, deps: AutoGlanceDeps): void {
  const on = (ctx as { on?: (event: string, handler: PreStepHandler) => unknown }).on
  if (typeof on === 'function') on('agent/pre-step', createPreStepHandler(deps))
}

function imageAttachmentId(block: GlanceContentBlock): string | undefined {
  if (!block || typeof block !== 'object') return undefined
  const record = block as { type?: unknown; attachment?: { attachmentId?: unknown } }
  if (record.type !== 'image') return undefined
  const id = record.attachment?.attachmentId
  return typeof id === 'string' && id.length > 0 ? id : undefined
}

function insertGlances(messages: GlanceUserMessage[], glances: Map<string, string>): GlanceUserMessage[] {
  return messages.map((message) => ({
    ...message,
    content: (message.content ?? []).flatMap((block) => {
      const id = imageAttachmentId(block)
      if (!id) return [block]
      const glance = glances.get(id)
      if (!glance) return [block]
      return [block, { type: 'text' as const, text: glance }]
    }),
  }))
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/interceptor.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/interceptor.ts test/helpers/fake-ctx.ts test/interceptor.test.ts
git commit -m "feat: 在 pre-step 注入 glance"
```

---

### Task 4: 关闭开关与无会话附件不注入（OpenSpec 2.2）

对应 OpenSpec `2.2`。

**Files:**
- Modify: `src/interceptor.ts`
- Modify: `test/interceptor.test.ts`

**Interfaces:**
- Consumes: `createPreStepHandler`、`AutoGlanceDeps.getConfig`
- Produces: `autoGlance === false` 或无 image 块时必须 `return next()`，消息不含 `read_image 摘要`

- [ ] **Step 1: Write the failing test**

在 `test/interceptor.test.ts` 的 describe 内追加：

```ts
  it('autoGlance 为 false 时调用 next 且不注入', async () => {
    const messages = [messageWithImages(['att-1'])]
    const next = vi.fn(async () => ({ kind: 'enter' as const, messages }))
    const handler = createPreStepHandler(interceptorDeps({}, { ...DEFAULT_CONFIG, autoGlance: false }))
    const decision = await handler(
      { messages, signal: new AbortController().signal },
      next,
    )
    expect(next).toHaveBeenCalledOnce()
    expect(decision).toEqual({ kind: 'enter', messages })
    expect(JSON.stringify(decision)).not.toContain('read_image 摘要')
  })

  it('仅有文本、无会话图片附件时不注入', async () => {
    const messages: GlanceUserMessage[] = [{
      id: 'msg-path',
      role: 'user',
      content: [{ type: 'text', text: '请读 C:\\\\shots\\\\a.png' }],
    }]
    const next = vi.fn(async () => ({ kind: 'enter' as const, messages }))
    const analyze = vi.fn()
    const handler = createPreStepHandler(interceptorDeps({ analyze }))
    const decision = await handler(
      { messages, signal: new AbortController().signal },
      next,
    )
    expect(next).toHaveBeenCalledOnce()
    expect(analyze).not.toHaveBeenCalled()
    expect(decision).toEqual({ kind: 'enter', messages })
    expect(JSON.stringify(decision)).not.toContain('read_image 摘要')
  })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/interceptor.test.ts`

Expected: FAIL，`autoGlance: false` 仍注入，或未调用 `next()`。

- [ ] **Step 3: Write minimal implementation**

在 `createPreStepHandler` 里、收集 ids 之前加入：

```ts
    if (deps.getConfig().autoGlance === false) return next()
```

无 image 块时 Task 3 已 `return next()`。不要扫描文本里的磁盘路径，也不要对 `path` 调 `resolveImage`。

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/interceptor.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/interceptor.ts test/interceptor.test.ts
git commit -m "fix: 关闭 autoGlance 或无附件时不注入"
```

---

### Task 5: 已知失败只写一行提示（OpenSpec 2.3）

对应 OpenSpec `2.3`。

**Files:**
- Modify: `src/errors.ts`
- Modify: `src/writers/glance.ts`
- Modify: `src/interceptor.ts`
- Modify: `test/write-glance.test.ts`
- Modify: `test/interceptor.test.ts`

**Interfaces:**
- Consumes: `resolveImage` 错误字符串、`AnalyzeOutcome` 的 `engine-not-ready` / `timeout`
- Produces: `GLANCE_ENGINE_NOT_READY = '识别未就绪'`；`writeGlanceHint(id, line)`；失败图一行提示，决策仍为 `{ kind: 'enter' }`

- [ ] **Step 1: Write the failing test**

在 `test/write-glance.test.ts` 追加（并增加 import）：

```ts
import { writeGlance, writeGlanceHint } from '../src/writers/glance.ts'

  it('writeGlanceHint 只有标题与一行提示', () => {
    expect(writeGlanceHint('att-1', '识别未就绪')).toBe(
      '[read_image 摘要 | attachment_id=att-1]\n识别未就绪',
    )
  })
```

在 `test/interceptor.test.ts` 追加 import 与用例：

```ts
import { ERROR_ATTACHMENT_EXPIRED, ERROR_TIMEOUT, errorOversized, GLANCE_ENGINE_NOT_READY } from '../src/errors.ts'

  it('引擎未就绪、附件无效、超限、超时只写一行提示且消息仍 enter', async () => {
    const messages = [messageWithImages(['att-ready', 'att-expired', 'att-big', 'att-slow'])]
    const next = vi.fn(async () => ({ kind: 'enter' as const, messages }))
    const handler = createPreStepHandler(interceptorDeps({
      attachments: {
        async get(id) {
          if (id === 'att-expired') return undefined
          if (id === 'att-big') {
            return { bytes: new Uint8Array(30), mime: 'image/png' }
          }
          return { bytes: new Uint8Array(PNG_1X1), mime: 'image/png' }
        },
      },
      analyze: async (image) => {
        if (image.id === 'att-ready') {
          return {
            kind: 'engine-not-ready',
            error: '引擎未就绪 / 模型未安装',
          }
        }
        if (image.id === 'att-slow') {
          return { kind: 'timeout', error: ERROR_TIMEOUT }
        }
        return {
          kind: 'ok',
          result: { caption: 'x', text: 'y', blocks: [], truncated: false },
        }
      },
    }, { ...DEFAULT_CONFIG, maxFileBytes: 8 }))
    const decision = await handler(
      { messages, signal: new AbortController().signal },
      next,
    )
    expect(decision.kind).toBe('enter')
    expect(decision).not.toEqual({ kind: 'reject' })
    const blob = JSON.stringify(decision)
    expect(blob).toContain(GLANCE_ENGINE_NOT_READY)
    expect(blob).toContain(ERROR_ATTACHMENT_EXPIRED)
    expect(blob).toContain(errorOversized(8))
    expect(blob).toContain(ERROR_TIMEOUT)
    expect(blob).not.toContain('画面：x')
  })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/write-glance.test.ts test/interceptor.test.ts`

Expected: FAIL，`writeGlanceHint` 未导出，或失败图被 `continue` 掉、消息里没有提示行。

- [ ] **Step 3: Write minimal implementation**

在 `src/errors.ts` 增加：

```ts
export const GLANCE_ENGINE_NOT_READY = '识别未就绪'
```

在 `src/writers/glance.ts` 增加：

```ts
export function writeGlanceHint(attachmentId: string, line: string): string {
  return `[read_image 摘要 | attachment_id=${attachmentId}]\n${line}`
}
```

在 `src/interceptor.ts` 顶部增加 import：

```ts
import { ERROR_TIMEOUT, GLANCE_ENGINE_NOT_READY } from './errors.ts'
import { writeGlance, writeGlanceHint } from './writers/glance.ts'
```

把成功循环里的 `if (!resolved.ok) continue` / `if (outcome.kind !== 'ok') continue` 换成写 hint：

```ts
      if (!resolved.ok) {
        glances.set(id, writeGlanceHint(id, resolved.error))
        continue
      }
      const outcome = await deps.analyze(resolved.image, {
        timeoutMs: config.timeoutMs,
        signal: payload.signal,
        cache: deps.cache,
        caption: deps.caption,
        ocr: deps.ocr,
      })
      if (outcome.kind === 'ok') {
        glances.set(id, writeGlance(outcome.result, {
          attachmentId: id,
          glanceMaxChars: config.glanceMaxChars,
        }))
        continue
      }
      const line = outcome.kind === 'engine-not-ready'
        ? GLANCE_ENGINE_NOT_READY
        : outcome.kind === 'timeout'
          ? ERROR_TIMEOUT
          : outcome.error
      glances.set(id, writeGlanceHint(id, line))
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/write-glance.test.ts test/interceptor.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/errors.ts src/writers/glance.ts src/interceptor.ts test/write-glance.test.ts test/interceptor.test.ts
git commit -m "feat: 摘要失败改为单行提示且不挡发送"
```

---

### Task 6: 吞掉未预期异常与多图部分失败（OpenSpec 2.4）

对应 OpenSpec `2.4`。

**Files:**
- Modify: `src/interceptor.ts`
- Modify: `test/interceptor.test.ts`

**Interfaces:**
- Consumes: `AutoGlanceDeps.logger`、`createPreStepHandler`
- Produces: 外层 try/catch 后 `next()`；单图 `analyze` 抛错不影响其它图；任何路径都不得出现 `kind: 'reject'`

- [ ] **Step 1: Write the failing test**

在 `test/interceptor.test.ts` 追加：

```ts
  it('拦截器内部抛错被吞掉并记日志，原消息 enter', async () => {
    const messages = [messageWithImages(['att-1'])]
    const next = vi.fn(async () => ({ kind: 'enter' as const, messages }))
    const warn = vi.fn()
    const handler = createPreStepHandler(interceptorDeps({
      getConfig: () => {
        throw new Error('boom')
      },
      logger: { warn },
    }))
    const decision = await handler(
      { messages, signal: new AbortController().signal },
      next,
    )
    expect(next).toHaveBeenCalledOnce()
    expect(decision).toEqual({ kind: 'enter', messages })
    expect(decision.kind).not.toBe('reject')
    expect(warn).toHaveBeenCalled()
    expect(String(warn.mock.calls[0]?.[0])).toContain('dsh-ocr')
    expect(warn.mock.calls[0]?.[1]).toBeInstanceOf(Error)
  })

  it('多图中一张分析失败时其余仍注入', async () => {
    const messages = [messageWithImages(['att-1', 'att-2'])]
    const handler = createPreStepHandler(interceptorDeps({
      analyze: async (image) => {
        if (image.id === 'att-2') throw new Error('onnx exploded')
        return {
          kind: 'ok',
          result: {
            caption: '界面截图',
            text: '确定',
            blocks: [],
            truncated: false,
          },
        }
      },
    }))
    const decision = await handler(
      { messages, signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages }),
    )
    expect(decision.kind).toBe('enter')
    const blob = JSON.stringify(decision)
    expect(blob).toContain('attachment_id=att-1')
    expect(blob).toContain('画面：界面截图')
    expect(blob).toContain('attachment_id=att-2')
    expect(blob).not.toContain('画面：x')
    expect(decision).not.toEqual({ kind: 'reject' })
  })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/interceptor.test.ts`

Expected: FAIL，`getConfig` 抛错会冒泡；或 `att-2` 抛错中断整步。

- [ ] **Step 3: Write minimal implementation**

把 `createPreStepHandler` 改成外层 catch + 每张图内层 catch。日志前缀固定为 `[dsh-ocr] auto-glance`。完整函数：

```ts
export function createPreStepHandler(deps: AutoGlanceDeps): PreStepHandler {
  return async (payload, next) => {
    try {
      if (deps.getConfig().autoGlance === false) return next()
      const messages = payload.messages ?? []
      if (messages.length === 0) return next()
      const ids = collectImageAttachmentIds(messages)
      if (ids.length === 0) return next()
      const config = deps.getConfig()
      const glances = new Map<string, string>()
      for (const id of ids) {
        try {
          const resolved = await resolveImage(
            { attachment_id: id },
            { attachments: deps.attachments, maxFileBytes: config.maxFileBytes },
          )
          if (!resolved.ok) {
            glances.set(id, writeGlanceHint(id, resolved.error))
            continue
          }
          const outcome = await deps.analyze(resolved.image, {
            timeoutMs: config.timeoutMs,
            signal: payload.signal,
            cache: deps.cache,
            caption: deps.caption,
            ocr: deps.ocr,
          })
          if (outcome.kind === 'ok') {
            glances.set(id, writeGlance(outcome.result, {
              attachmentId: id,
              glanceMaxChars: config.glanceMaxChars,
            }))
            continue
          }
          const line = outcome.kind === 'engine-not-ready'
            ? GLANCE_ENGINE_NOT_READY
            : outcome.kind === 'timeout'
              ? ERROR_TIMEOUT
              : outcome.error
          glances.set(id, writeGlanceHint(id, line))
        } catch (error) {
          deps.logger?.warn('[dsh-ocr] auto-glance image failed', error)
          glances.set(id, writeGlanceHint(id, GLANCE_ENGINE_NOT_READY))
        }
      }
      return { kind: 'enter', messages: insertGlances(messages, glances) }
    } catch (error) {
      deps.logger?.warn('[dsh-ocr] auto-glance failed', error)
      return next()
    }
  }
}
```

不要在任何分支 `return { kind: 'reject' }`。

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/interceptor.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/interceptor.ts test/interceptor.test.ts
git commit -m "fix: 拦截器异常不阻断进模型"
```

---

### Task 7: 与 read_image 共享缓存（OpenSpec 3.1）

对应 OpenSpec `3.1`。

**Files:**
- Test: `test/auto-glance-cache.test.ts`

**Interfaces:**
- Consumes: 真实 `analyze`（`src/engine/analyze.ts`）、同一 `AnalyzeCache`、`createPreStepHandler`、`buildReadImageDefinition`
- Produces: 无新接口；摘要成功后同 `attachment_id` 的 `read_image` 不得第二次推理

- [ ] **Step 1: Write the failing test**

创建 `test/auto-glance-cache.test.ts`。必须走真实 `analyze`（不要 mock 掉缓存写入），caption/ocr 用计数假引擎：

```ts
import { describe, expect, it } from 'vitest'
import { AnalyzeCache } from '../src/cache.ts'
import { DEFAULT_CONFIG } from '../src/config.ts'
import { analyze } from '../src/engine/analyze.ts'
import { createPreStepHandler, type GlanceUserMessage } from '../src/interceptor.ts'
import { buildReadImageDefinition } from '../src/tools/read-image.ts'
import { PNG_1X1 } from './helpers/png.ts'

describe('自动摘要与 read_image 共享缓存', () => {
  it('摘要成功后同一 attachment_id 的工具不二次推理', async () => {
    const cache = new AnalyzeCache()
    let captionCalls = 0
    const attachments = {
      async get(id: string) {
        if (id !== 'att-1') return undefined
        return { bytes: new Uint8Array(PNG_1X1), mime: 'image/png' as const }
      },
    }
    const caption = {
      async run() {
        captionCalls += 1
        return '界面截图'
      },
    }
    const ocr = {
      async run() {
        return { text: '确定', blocks: [] }
      },
    }
    const shared = {
      attachments,
      cache,
      analyze,
      caption,
      ocr,
    }
    const messages: GlanceUserMessage[] = [{
      id: 'msg-1',
      role: 'user',
      content: [{ type: 'image', attachment: { attachmentId: 'att-1' } }],
    }]
    const handler = createPreStepHandler({
      getConfig: () => DEFAULT_CONFIG,
      ...shared,
    })
    const decision = await handler(
      { messages, signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages }),
    )
    expect(decision.kind).toBe('enter')
    expect(JSON.stringify(decision)).toContain('画面：界面截图')
    expect(captionCalls).toBe(1)

    const tool = buildReadImageDefinition({
      getConfig: () => DEFAULT_CONFIG,
      ...shared,
    })
    const full = await tool.execute(
      { attachment_id: 'att-1' },
      { signal: new AbortController().signal },
    )
    expect(full).toContain('界面截图')
    expect(full).toContain('确定')
    expect(captionCalls).toBe(1)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/auto-glance-cache.test.ts`

Expected: 若 Task 3 已把同一 `cache` 传给 `analyze`，此用例可能直接 PASS。FAIL 的合法原因只有：拦截器 new 了自己的 cache、没调用 `analyze`、或工具用了另一份 cache。不要为了先红而拆掉共享 cache。

- [ ] **Step 3: Write minimal implementation**

`createPreStepHandler` 必须把 `deps.cache` / `deps.analyze` / `deps.caption` / `deps.ocr` 原样传给 `analyze`。`apply`（Task 8）必须把同一个 `cache` 变量同时传给 `registerAutoGlance` 与 `buildReadImageDefinition`。本任务若测试已绿，不改生产代码。

禁止在拦截器里复制推理或再写一套 Map。

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/auto-glance-cache.test.ts test/interceptor.test.ts test/read-image.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add test/auto-glance-cache.test.ts src/interceptor.ts
git commit -m "test: 自动摘要与 read_image 共享缓存"
```

---

### Task 8: apply 注册拦截器与 Settings 即时生效（OpenSpec 4.1）

对应 OpenSpec `4.1`。

**Files:**
- Modify: `src/index.ts`
- Modify: `test/read-image.test.ts`
- Modify: `test/interceptor.test.ts`

**Interfaces:**
- Consumes: `registerAutoGlance`、`createLiveConfig`、`createCtxAttachmentStore`
- Produces: `apply` 调用 `ctx.on('agent/pre-step', ...)`；`getConfig: () => live.get()`；不调用 `agent/request`

- [ ] **Step 1: Write the failing test**

把 `test/read-image.test.ts` 里「不注册拦截器」改成：

```ts
  it('apply 后工具表中存在 read_image 且只注册 agent/pre-step', () => {
    const { ctx, registry } = createFakeToolsCtx()
    const on = vi.fn()
    const middleware = vi.fn()
    apply({ ...ctx, on, middleware }, DEFAULT_CONFIG)
    expect(registry.has('read_image')).toBe(true)
    expect(on).toHaveBeenCalled()
    expect(on.mock.calls.every((call) => call[0] === 'agent/pre-step')).toBe(true)
    expect(on.mock.calls.some((call) => call[0] === 'agent/request')).toBe(false)
    expect(middleware).not.toHaveBeenCalled()
  })
```

在 `test/interceptor.test.ts` 追加（需 import `createLiveConfig`）：

```ts
import { createLiveConfig } from '../src/live-config.ts'

  it('live 配置关闭 autoGlance 或改 glanceMaxChars 对后续 pre-step 立即生效', async () => {
    const live = createLiveConfig(DEFAULT_CONFIG)
    const messages = [messageWithImages(['att-1'])]
    const handler = createPreStepHandler(interceptorDeps({
      getConfig: () => live.get(),
      analyze: async () => ({
        kind: 'ok',
        result: {
          caption: '界面截图',
          text: '汉字'.repeat(40),
          blocks: [],
          truncated: false,
        },
      }),
    }))
    const first = await handler(
      { messages, signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages }),
    )
    expect(JSON.stringify(first)).toContain('画面：界面截图')

    live.set({ ...DEFAULT_CONFIG, autoGlance: false })
    const off = await handler(
      { messages, signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages }),
    )
    expect(JSON.stringify(off)).not.toContain('read_image 摘要')

    live.set({ ...DEFAULT_CONFIG, autoGlance: true, glanceMaxChars: 20 })
    const truncated = await handler(
      { messages, signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages }),
    )
    const blob = JSON.stringify(truncated)
    expect(blob).toContain('（已截断）')
    expect(blob).toContain('read_image({ attachment_id: "att-1" })')
  })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/read-image.test.ts test/interceptor.test.ts`

Expected: FAIL，`apply` 仍不调用 `ctx.on`，或旧断言「on 未被调用」与新断言冲突。

- [ ] **Step 3: Write minimal implementation**

修改 `src/index.ts` 的 `apply`：在注册工具之外调用 `registerAutoGlance`，传入**同一个** `cache` / `analyze` / `caption` / `ocr` / `createCtxAttachmentStore(ctx)`，以及 `getConfig: () => live.get()`。扩大 ctx 类型以读取 `on` 与可选 `logger`：

```ts
import { registerAutoGlance } from './interceptor.ts'

export function apply(ctx: unknown, config: Config): void {
  const typed = ctx as {
    tools: { register: (def: unknown) => unknown }
    on?: (event: string, handler: unknown) => unknown
    logger?: { warn: (message: string, error?: unknown) => void }
  }
  const live = createLiveConfig(config)
  const runtime = new OrtRuntime({
    modelDir: resolveModelDir(config.modelDir),
  })
  const cache = new AnalyzeCache(32)
  const caption = new BlipCaptionEngine(runtime)
  const ocr = new PpocrEngine(runtime)
  const attachments = createCtxAttachmentStore(ctx)
  const shared = {
    getConfig: () => live.get(),
    attachments,
    cache,
    analyze,
    caption,
    ocr,
  }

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

  registerAutoGlance(ctx, {
    ...shared,
    logger: typed.logger,
  })

  typed.tools.register(defineTool(buildReadImageDefinition(shared)))
}
```

不要监听 `agent/request`。不要 new 第二份 `AnalyzeCache`。

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/read-image.test.ts test/interceptor.test.ts test/settings.test.ts test/auto-glance-cache.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/index.ts test/read-image.test.ts test/interceptor.test.ts
git commit -m "feat: apply 注册 pre-step 拦截器"
```

---

### Task 9: 钩子兼容说明与钉 dsh-agent（OpenSpec 4.2）

对应 OpenSpec `4.2`。

**Files:**
- Modify: `package.json`
- Modify: `test/package.test.ts`
- Modify: `README.md`
- Modify: `test/readme.test.ts`
- Modify: `src/interceptor.ts`（仅当误 import 了 dsh-agent）

**Interfaces:**
- Consumes: 已有 `registerAutoGlance` duck-type
- Produces: `package.json` 依赖 `@deepseek-ai/dsh-agent` 精确为 `0.1.1-rc.2`；README 写明钩子是 `agent/pre-step`；拦截源码不 import 该包

- [ ] **Step 1: Write the failing test**

在 `test/package.test.ts` 的包名用例中追加：

```ts
    expect(pkg.dependencies['@deepseek-ai/dsh-agent']).toBe('0.1.1-rc.2')
```

在 `test/package.test.ts` 追加：

```ts
  it('interceptor 不 import dsh-agent', () => {
    const src = readFileSync(resolve(root, 'src/interceptor.ts'), 'utf8')
    expect(src).not.toContain('@deepseek-ai/dsh-agent')
    expect(src).toContain("agent/pre-step")
    expect(src).not.toContain('agent/request')
  })
```

在 `test/readme.test.ts` 追加：

```ts
  it('说明自动摘要挂 agent/pre-step 且失败不挡发送', () => {
    expect(readme).toContain('agent/pre-step')
    expect(readme).not.toContain('agent/request')
    expect(readme).toContain('autoGlance')
    expect(readme).toContain('失败不挡')
    expect(readme).toContain('read_image')
    expect(readme).not.toContain('不注册贴图自动摘要拦截器')
  })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/package.test.ts test/readme.test.ts`

Expected: FAIL，`package.json` 无 `@deepseek-ai/dsh-agent`，README 仍写「不注册贴图自动摘要拦截器」。

- [ ] **Step 3: Write minimal implementation**

在 `package.json` 的 `dependencies` 中与同系列包一起钉上（不要用 `^`）：

```json
    "@deepseek-ai/dsh-agent": "0.1.1-rc.2",
    "@deepseek-ai/dsh-settings": "0.1.1-rc.2",
    "@deepseek-ai/dsh-tools": "0.1.1-rc.2",
```

然后在仓库根目录执行：

```bash
pnpm install
```

`src/interceptor.ts` 继续只 duck-type；不要 `import` `@deepseek-ai/dsh-agent`。

把 `README.md` 里「本包第一版只提供工具拉全文，不注册贴图自动摘要拦截器。」整段换成：

```md
默认开启自动摘要（Settings `autoGlance`，默认 true）。用户贴图后，插件在公开钩子 `agent/pre-step` 把有上限摘要写到对应附件旁，再进入模型。关闭后零注入，模型仍可调用 `read_image`。磁盘 `path` 不走拦截器。

- 钩子：`agent/pre-step`（waterfall）。需要注入时返回 `{ kind: 'enter', messages }`。
- 不使用 `agent/request`（该钩子只能换调用配置，不能改消息）。
- 失败不挡发送：单图失败只写一行提示或跳过；拦截器内部异常被吞掉并记日志。永不 `reject`。
- 兼容 `@deepseek-ai/dsh-agent` 0.1.x 公开 API；单测用假上下文，不绑死某个补丁版本。
- 无拦截器时 `read_image` 仍独立可用。`glanceMaxChars` 默认 3000，保存后对后续消息立即生效。
```

不要引入 sharp。不要重写 ONNX 说明以外的模型表格。

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run`

Expected: 全套 PASS。`package.json` 的 dsh-agent / dsh-tools / dsh-settings 均为 `0.1.1-rc.2`。

- [ ] **Step 5: Commit**

```bash
git add package.json pnpm-lock.yaml test/package.test.ts README.md test/readme.test.ts src/interceptor.ts
git commit -m "docs: 写明 pre-step 自动摘要并钉 dsh-agent"
```

---

## Self-Review

**1. Spec coverage**

| OpenSpec / 设计要求 | 任务 |
| --- | --- |
| 单图注入含 id、描述、截断 OCR、工具提示 | Task 1、Task 3 |
| 多图各用自己的 `attachment_id` | Task 2、Task 6 |
| `autoGlance === false` 零注入 | Task 4、Task 8 |
| 仅磁盘 path、无会话附件不注入 | Task 4 |
| OCR 超 `glanceMaxChars` 截断且保留拉全文提示 | Task 1、Task 8 |
| 引擎未就绪 →「识别未就绪」；超限/无效/超时一行提示；消息仍发送 | Task 5 |
| 未预期异常吞掉并记日志 | Task 6 |
| 多图一张失败其余仍注入 | Task 6 |
| 与 `read_image` 同一内容哈希缓存 | Task 7、Task 8 |
| 只挂 `agent/pre-step`，返回 `enter`，永不 `reject`，不用 `agent/request` | Task 3、Task 6、Task 8、Task 9 |
| Settings 即时生效 | Task 8 |
| 假 ctx、README 写明公开钩子、钉 `0.1.1-rc.2` | Task 9 |
| 不重写 ONNX、不用 sharp | Global Constraints + 不改 `src/engine/*` |

**2. Placeholder scan:** 无 TBD /「类似 Task N」/ 空测试步骤。

**3. Type consistency:** `writeGlance` / `writeGlanceHint` / `AutoGlanceDeps` / `createPreStepHandler` / `registerAutoGlance` / `PreStepDecision` 在后续任务中的名字与 Task 1–3 锁定一致。image 块字段为 `attachment.attachmentId`；正文与工具参数为 `attachment_id`。
