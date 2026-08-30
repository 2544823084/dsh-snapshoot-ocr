import decodeWebp from '@jsquash/webp/decode'
import bmp from 'bmp-js'
import jpeg from 'jpeg-js'
import { GifReader } from 'omggif'
import { PNG } from 'pngjs'
import type { AllowedMime } from './image-source.ts'

export interface DecodedImage {
  width: number
  height: number
  data: Uint8ClampedArray
}

export async function decodeImage(bytes: Uint8Array, mime: AllowedMime): Promise<DecodedImage> {
  if (mime === 'image/png') {
    const png = PNG.sync.read(Buffer.from(bytes))
    return { width: png.width, height: png.height, data: Uint8ClampedArray.from(png.data) }
  }
  if (mime === 'image/jpeg') {
    const decoded = jpeg.decode(Buffer.from(bytes), { useTArray: true })
    return {
      width: decoded.width,
      height: decoded.height,
      data: Uint8ClampedArray.from(decoded.data),
    }
  }
  if (mime === 'image/bmp') {
    const decoded = bmp.decode(Buffer.from(bytes))
    const rgba = new Uint8ClampedArray(decoded.width * decoded.height * 4)
    for (let i = 0; i < decoded.width * decoded.height; i += 1) {
      const src = i * 4
      rgba[src] = decoded.data[src + 3]
      rgba[src + 1] = decoded.data[src + 2]
      rgba[src + 2] = decoded.data[src + 1]
      rgba[src + 3] = decoded.data[src]
    }
    return { width: decoded.width, height: decoded.height, data: rgba }
  }
  if (mime === 'image/gif') {
    const reader = new GifReader(Buffer.from(bytes))
    const pixels = new Uint8ClampedArray(reader.width * reader.height * 4)
    reader.decodeAndBlitFrameRGBA(0, pixels)
    return { width: reader.width, height: reader.height, data: pixels }
  }
  const decoded = await decodeWebp(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  return {
    width: decoded.width,
    height: decoded.height,
    data: Uint8ClampedArray.from(decoded.data),
  }
}
