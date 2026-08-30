import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AnalyzeCache } from '../src/cache.ts'
import { DEFAULT_CONFIG } from '../src/config.ts'
import { analyze } from '../src/engine/analyze.ts'
import {
  ERROR_ATTACHMENT_EXPIRED,
  ERROR_ENGINE_NOT_READY,
  ERROR_IMAGE_PIXELS_EXCEEDED,
  ERROR_PATH_MISSING,
  ERROR_TYPE_NOT_ALLOWED,
  errorOversized,
} from '../src/errors.ts'
import { buildReadImageDefinition } from '../src/tools/read-image.ts'
import { PNG_1X1 } from './helpers/png.ts'

function pngWithDeclaredSize(width: number, height: number): Uint8Array {
  const bytes = Uint8Array.from(PNG_1X1)
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return bytes
}

function tool(options?: {
  attachments?: { get(id: string): Promise<{ bytes: Uint8Array; mime: string } | undefined> }
  analyzeKind?: 'engine-not-ready'
  maxFileBytes?: number
  useRealAnalyze?: boolean
}) {
  return buildReadImageDefinition({
    getConfig: () => ({
      ...DEFAULT_CONFIG,
      maxFileBytes: options?.maxFileBytes ?? DEFAULT_CONFIG.maxFileBytes,
    }),
    attachments: options?.attachments ?? { async get() { return undefined } },
    cache: new AnalyzeCache(),
    analyze: options?.useRealAnalyze
      ? analyze
      : async () => {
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

  it('超大声明尺寸的小 PNG 返回超限文案且不抛', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-ocr-err-'))
    const path = join(dir, 'bomb.png')
    await writeFile(path, pngWithDeclaredSize(0x0000ffff, 0x0000ffff))
    const result = await tool({ useRealAnalyze: true }).execute(
      { path },
      { signal: new AbortController().signal },
    )
    expect(result).toBe(ERROR_IMAGE_PIXELS_EXCEEDED)
  })
})
