import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@deepseek-ai/dsh-tools', () => ({
  defineTool: (def: unknown) => def,
}))
vi.mock('@deepseek-ai/dsh-settings', () => ({
  installSettingsSection: () => {},
  settingsNamespace: (name: string) => name,
}))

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
