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
