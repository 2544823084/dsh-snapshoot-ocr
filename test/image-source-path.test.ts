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
