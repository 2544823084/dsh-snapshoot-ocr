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
      dependencies: Record<string, string>
    }
    expect(pkg.name).toBe('dsh-snapshoot-ocr')
    expect(pkg.type).toBe('module')
    expect(pkg.dsh.bundle.patch).toBe('./cordis.patch.yml')
    expect(pkg.dependencies['@deepseek-ai/dsh-settings']).toBe('0.1.1-rc.2')
    expect(pkg.dependencies['@deepseek-ai/dsh-tools']).toBe('0.1.1-rc.2')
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

  it('存在 pnpm-workspace.yaml 且声明 allowBuilds 给 esbuild 与 protobufjs', () => {
    const workspacePath = resolve(root, 'pnpm-workspace.yaml')
    expect(existsSync(workspacePath)).toBe(true)
    const workspace = readFileSync(workspacePath, 'utf8')
    expect(workspace).toContain('allowBuilds:')
    expect(workspace).toContain('esbuild')
    expect(workspace).toContain('protobufjs')
  })
})
