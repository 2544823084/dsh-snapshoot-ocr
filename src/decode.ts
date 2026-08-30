import decodeWebp from '@jsquash/webp/decode'
import bmp from 'bmp-js'
import jpeg from 'jpeg-js'
import { GifReader } from 'omggif'
import { PNG } from 'pngjs'
import { ERROR_DECODE_FAILED, ERROR_IMAGE_PIXELS_EXCEEDED } from './errors.ts'
import type { AllowedMime } from './image-source.ts'

export const MAX_DECODE_PIXELS = 16_777_216

export interface DecodedImage {
  width: number
  height: number
  data: Uint8ClampedArray
}

export async function decodeImage(bytes: Uint8Array, mime: AllowedMime): Promise<DecodedImage> {
  try {
    const declared = readDeclaredSize(bytes, mime)
    assertPixelBudget(declared.width, declared.height)
    return await decodeDeclared(bytes, mime)
  } catch (error) {
    if (
      error instanceof Error
      && (error.message === ERROR_IMAGE_PIXELS_EXCEEDED || error.message === ERROR_DECODE_FAILED)
    ) {
      throw error
    }
    throw new Error(ERROR_DECODE_FAILED)
  }
}

async function decodeDeclared(bytes: Uint8Array, mime: AllowedMime): Promise<DecodedImage> {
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

function failDecode(): never {
  throw new Error(ERROR_DECODE_FAILED)
}

function assertPixelBudget(width: number, height: number): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    failDecode()
  }
  if (width * height > MAX_DECODE_PIXELS) {
    throw new Error(ERROR_IMAGE_PIXELS_EXCEEDED)
  }
}

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

function readDeclaredSize(bytes: Uint8Array, mime: AllowedMime): { width: number; height: number } {
  if (mime === 'image/png') return readPngSize(bytes)
  if (mime === 'image/jpeg') return readJpegSize(bytes)
  if (mime === 'image/gif') return readGifSize(bytes)
  if (mime === 'image/bmp') return readBmpSize(bytes)
  return readWebpSize(bytes)
}

function readPngSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length < 24) failDecode()
  const view = viewOf(bytes)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

function readGifSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length < 10) failDecode()
  const view = viewOf(bytes)
  return { width: view.getUint16(6, true), height: view.getUint16(8, true) }
}

function readJpegSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) failDecode()
  let i = 2
  while (i + 1 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1
      continue
    }
    const marker = bytes[i + 1]
    if (marker === 0xff) {
      i += 1
      continue
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      if (marker === 0xd9) failDecode()
      i += 2
      continue
    }
    if (i + 3 >= bytes.length) failDecode()
    const length = (bytes[i + 2] << 8) | bytes[i + 3]
    if (length < 2) failDecode()
    if (marker === 0xc0 || marker === 0xc2) {
      if (i + 8 >= bytes.length) failDecode()
      return {
        height: (bytes[i + 5] << 8) | bytes[i + 6],
        width: (bytes[i + 7] << 8) | bytes[i + 8],
      }
    }
    i += 2 + length
  }
  failDecode()
}

function readBmpSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length < 26) failDecode()
  const view = viewOf(bytes)
  return {
    width: view.getInt32(18, true),
    height: Math.abs(view.getInt32(22, true)),
  }
}

function ascii(bytes: Uint8Array, start: number, n: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + n))
}

function readWebpSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length < 20) failDecode()
  if (ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP') failDecode()
  let offset = 12
  const view = viewOf(bytes)
  while (offset + 8 <= bytes.length) {
    const fourcc = ascii(bytes, offset, 4)
    const size = view.getUint32(offset + 4, true)
    const payload = offset + 8
    if (fourcc === 'VP8X') {
      if (payload + 10 > bytes.length) failDecode()
      const width = (bytes[payload + 4] | (bytes[payload + 5] << 8) | (bytes[payload + 6] << 16)) + 1
      const height = (bytes[payload + 7] | (bytes[payload + 8] << 8) | (bytes[payload + 9] << 16)) + 1
      return { width, height }
    }
    if (fourcc === 'VP8 ') {
      if (payload + 10 > bytes.length) failDecode()
      if (bytes[payload + 3] !== 0x9d || bytes[payload + 4] !== 0x01 || bytes[payload + 5] !== 0x2a) {
        failDecode()
      }
      return {
        width: view.getUint16(payload + 6, true) & 0x3fff,
        height: view.getUint16(payload + 8, true) & 0x3fff,
      }
    }
    if (fourcc === 'VP8L') {
      if (payload + 5 > bytes.length) failDecode()
      if (bytes[payload] !== 0x2f) failDecode()
      const bits = view.getUint32(payload + 1, true)
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      }
    }
    offset = payload + size + (size & 1)
  }
  failDecode()
}
