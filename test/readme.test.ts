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
