import { GifWriter } from 'omggif'
import { describe, expect, it } from 'vitest'
import { decodeImage } from '../src/decode.ts'
import { PNG_1X1 } from './helpers/png.ts'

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
})
