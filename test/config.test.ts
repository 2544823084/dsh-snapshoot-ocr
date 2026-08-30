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
