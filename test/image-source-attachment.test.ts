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
