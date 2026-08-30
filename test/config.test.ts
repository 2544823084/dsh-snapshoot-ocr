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

describe('Config 与空 apply', () => {
  it('插件模块可被 Node 加载', () => {
    expect(name).toBe('dsh-ocr')
    expect(inject).toEqual(['tools'])
    expect(typeof apply).toBe('function')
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
})
