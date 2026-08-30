import { GifWriter } from 'omggif'
import { describe, expect, it } from 'vitest'
import { decodeImage } from '../src/decode.ts'
import { ERROR_DECODE_FAILED, ERROR_IMAGE_PIXELS_EXCEEDED } from '../src/errors.ts'
import { PNG_1X1 } from './helpers/png.ts'

function pngWithDeclaredSize(width: number, height: number): Uint8Array {
  const bytes = Uint8Array.from(PNG_1X1)
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return bytes
}

describe('decodeImage', () => {
  it('解码 png', async () => {
    const image = await decodeImage(new Uint8Array(PNG_1X1), 'image/png')
    expect(image.width).toBe(1)
    expect(image.height).toBe(1)
    expect(image.data.length).toBe(4)
  })

  it('多帧 GIF 只返回第一帧', async () => {
    const buf = Buffer.alloc(1024)
    const writer = new GifWriter(buf, 1, 1, { loop: 0 })
    writer.addFrame(0, 0, 1, 1, [0], { palette: [0xff0000, 0x000000] })
    writer.addFrame(0, 0, 1, 1, [1], { palette: [0x00ff00, 0x000000] })
    const bytes = new Uint8Array(buf.subarray(0, writer.end()))
    const image = await decodeImage(bytes, 'image/gif')
    expect(image.width).toBe(1)
    expect(image.height).toBe(1)
    expect(image.data[0]).toBeGreaterThan(200)
    expect(image.data[1]).toBeLessThan(40)
    expect(image.data[2]).toBeLessThan(40)
  })

  it('声明超大尺寸的小 PNG 拒绝解码且进程仍在', async () => {
    const bomb = pngWithDeclaredSize(0x0000ffff, 0x0000ffff)
    await expect(decodeImage(bomb, 'image/png')).rejects.toThrow('图片像素超过上限，已拒绝解码')
    expect(ERROR_IMAGE_PIXELS_EXCEEDED).toBe('图片像素超过上限，已拒绝解码')
    expect(process.exitCode ?? 0).toBe(0)
  })

  it('损坏图片返回稳定中文错误', async () => {
    await expect(decodeImage(new Uint8Array([0x00, 0x01, 0x02]), 'image/png')).rejects.toThrow(
      '无法解码图片',
    )
    expect(ERROR_DECODE_FAILED).toBe('无法解码图片')
  })
})
