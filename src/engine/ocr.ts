import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { InferenceSession, Tensor } from 'onnxruntime-web'
import type { TextBlock } from '../cache.ts'
import type { DecodedImage } from '../decode.ts'
import type { ResolvedImage } from '../image-source.ts'
import type { OrtRuntime } from './ort-runtime.ts'
import { OCR_NO_TEXT } from '../errors.ts'
import type { OcrEngine } from './analyze.ts'

export function computeDetGeometry(width: number, height: number): {
  scale: number
  actualW: number
  actualH: number
  resizedW: number
  resizedH: number
  padX: number
  padY: number
} {
  const maxSide = 960
  const scale = Math.min(1, maxSide / Math.max(width, height))
  const actualW = Math.round(width * scale)
  const actualH = Math.round(height * scale)
  const resizedW = Math.max(32, Math.ceil(width * scale / 32) * 32)
  const resizedH = Math.max(32, Math.ceil(height * scale / 32) * 32)
  const padX = Math.floor((resizedW - actualW) / 2)
  const padY = Math.floor((resizedH - actualH) / 2)
  return { scale, actualW, actualH, resizedW, resizedH, padX, padY }
}

export function sortBlocksReadingOrder(blocks: TextBlock[]): TextBlock[] {
  const sorted = [...blocks].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
  const rows: TextBlock[][] = []
  for (const block of sorted) {
    const row = rows.find((candidate) => {
      const sample = candidate[0]
      return Math.abs(sample.box.y - block.box.y) < Math.max(sample.box.height, block.box.height) * 0.5
    })
    if (row) row.push(block)
    else rows.push([block])
  }
  for (const row of rows) row.sort((a, b) => a.box.x - b.box.x)
  return rows.flat()
}

export class PpocrEngine implements OcrEngine {
  constructor(private readonly runtime: OrtRuntime) {}

  async run(
    _image: ResolvedImage,
    decoded: DecodedImage,
    signal: AbortSignal,
  ): Promise<{ text: string; blocks: TextBlock[] }> {
    throwIfAborted(signal)
    const det = await this.runtime.ensureSession('ppocrv4-det.onnx')
    const rec = await this.runtime.ensureSession('ppocrv4-rec.onnx')
    const keys = (await readFile(join(this.runtime.modelDir, 'ppocrv4-keys.txt'), 'utf8'))
      .split(/\r?\n/)
      .filter((line) => line.length > 0)
    throwIfAborted(signal)
    const boxes = await detectBoxes(det, decoded, signal)
    const ordered = sortBlocksReadingOrder(boxes.map((box) => ({ text: '', box })))
    const blocks: TextBlock[] = []
    for (const item of ordered) {
      throwIfAborted(signal)
      const text = await recognize(rec, decoded, item.box, keys, signal)
      if (text) blocks.push({ text, box: item.box })
    }
    const text = blocks.map((b) => b.text).join('\n')
    return { text: text.length > 0 ? text : OCR_NO_TEXT, blocks }
  }
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason ?? new Error('aborted')
}

async function detectBoxes(
  session: InferenceSession,
  image: DecodedImage,
  signal: AbortSignal,
): Promise<Array<{ x: number; y: number; width: number; height: number }>> {
  throwIfAborted(signal)
  const { tensor, scale, padX, padY, resizedW, resizedH } = detTensor(image)
  const output = await session.run({ [session.inputNames[0]]: tensor })
  const out = output[session.outputNames[0]] as Tensor
  const data = out.data as Float32Array
  const shape = Array.from(out.dims)
  const height = shape[shape.length - 2]
  const width = shape[shape.length - 1]
  const mask: boolean[] = []
  for (let i = 0; i < height * width; i += 1) mask.push(data[i] > 0.3)
  const boxes: Array<{ x: number; y: number; width: number; height: number }> = []
  const seen = new Uint8Array(height * width)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x
      if (!mask[idx] || seen[idx]) continue
      let minX = x
      let minY = y
      let maxX = x
      let maxY = y
      const stack = [idx]
      seen[idx] = 1
      while (stack.length) {
        const cur = stack.pop() as number
        const cy = Math.floor(cur / width)
        const cx = cur % width
        minX = Math.min(minX, cx)
        minY = Math.min(minY, cy)
        maxX = Math.max(maxX, cx)
        maxY = Math.max(maxY, cy)
        for (const [nx, ny] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]] as Array<[number, number]>) {
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const nidx = ny * width + nx
          if (!mask[nidx] || seen[nidx]) continue
          seen[nidx] = 1
          stack.push(nidx)
        }
      }
      const boxW = maxX - minX + 1
      const boxH = maxY - minY + 1
      if (boxW * boxH < 16) continue
      const expand = 1.1
      const cx = (minX + maxX) / 2
      const cy = (minY + maxY) / 2
      const ew = boxW * expand
      const eh = boxH * expand
      const rawX = (cx - ew / 2 - padX) / scale
      const rawY = (cy - eh / 2 - padY) / scale
      const rawW = ew / scale
      const rawH = eh / scale
      const x = Math.round(Math.max(0, Math.min(image.width, rawX)))
      const y = Math.round(Math.max(0, Math.min(image.height, rawY)))
      boxes.push({
        x,
        y,
        width: Math.round(Math.max(0, Math.min(image.width - x, rawW))),
        height: Math.round(Math.max(0, Math.min(image.height - y, rawH))),
      })
    }
  }
  void resizedW
  void resizedH
  return boxes
}

function detTensor(image: DecodedImage): {
  tensor: import('onnxruntime-web').Tensor
  scale: number
  padX: number
  padY: number
  resizedW: number
  resizedH: number
} {
  const { scale, resizedW, resizedH, padX, padY } = computeDetGeometry(image.width, image.height)
  const chw = new Float32Array(3 * resizedW * resizedH)
  const mean = [0.485, 0.456, 0.406]
  const std = [0.229, 0.224, 0.225]
  for (let y = 0; y < resizedH; y += 1) {
    for (let x = 0; x < resizedW; x += 1) {
      const srcX = Math.round((x - padX) / scale)
      const srcY = Math.round((y - padY) / scale)
      if (srcX < 0 || srcY < 0 || srcX >= image.width || srcY >= image.height) continue
      const src = (srcY * image.width + srcX) * 4
      const dst = y * resizedW + x
      for (let c = 0; c < 3; c += 1) {
        chw[c * resizedW * resizedH + dst] = (image.data[src + c] / 255 - mean[c]) / std[c]
      }
    }
  }
  const ort = (globalThis as { __dshOrt?: typeof import('onnxruntime-web') }).__dshOrt
  const tensor = ort
    ? new ort.Tensor('float32', chw, [1, 3, resizedH, resizedW])
    : ({ data: chw, dims: [1, 3, resizedH, resizedW], type: 'float32' } as unknown as import('onnxruntime-web').Tensor)
  return { tensor, scale, padX, padY, resizedW, resizedH }
}

async function recognize(
  session: InferenceSession,
  image: DecodedImage,
  box: { x: number; y: number; width: number; height: number },
  keys: string[],
  signal: AbortSignal,
): Promise<string> {
  throwIfAborted(signal)
  const crop = cropBox(image, box)
  const tensor = recTensor(crop)
  const output = await session.run({ [session.inputNames[0]]: tensor })
  const out = output[session.outputNames[0]] as Tensor
  const data = out.data as Float32Array
  const dims = Array.from(out.dims)
  const time = dims.length === 3 ? dims[1] : dims[0]
  const classes = dims.length === 3 ? dims[2] : dims[1]
  const indices: number[] = []
  for (let t = 0; t < time; t += 1) {
    let best = 0
    let bestScore = -Infinity
    for (let c = 0; c < classes; c += 1) {
      const score = data[t * classes + c]
      if (score > bestScore) {
        bestScore = score
        best = c
      }
    }
    indices.push(best)
  }
  return ctcDecode(indices, keys)
}

function ctcDecode(indices: number[], keys: string[]): string {
  const chars = ['', ...keys]
  let last = 0
  const out: string[] = []
  for (const index of indices) {
    if (index === last) continue
    last = index
    if (index === 0) continue
    const ch = chars[index]
    if (ch) out.push(ch)
  }
  return out.join('')
}

function cropBox(image: DecodedImage, box: { x: number; y: number; width: number; height: number }): DecodedImage {
  const x0 = Math.max(0, box.x)
  const y0 = Math.max(0, box.y)
  const x1 = Math.min(image.width, box.x + box.width)
  const y1 = Math.min(image.height, box.y + box.height)
  const width = Math.max(1, x1 - x0)
  const height = Math.max(1, y1 - y0)
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const src = ((y0 + y) * image.width + (x0 + x)) * 4
      const dst = (y * width + x) * 4
      data[dst] = image.data[src]
      data[dst + 1] = image.data[src + 1]
      data[dst + 2] = image.data[src + 2]
      data[dst + 3] = image.data[src + 3]
    }
  }
  return { width, height, data }
}

function recTensor(image: DecodedImage): import('onnxruntime-web').Tensor {
  const targetH = 48
  const scale = targetH / image.height
  const targetW = Math.max(targetH, Math.round(image.width * scale))
  const chw = new Float32Array(3 * targetH * targetW)
  for (let y = 0; y < targetH; y += 1) {
    for (let x = 0; x < targetW; x += 1) {
      const srcX = Math.min(image.width - 1, Math.round(x / scale))
      const srcY = Math.min(image.height - 1, Math.round(y / scale))
      const src = (srcY * image.width + srcX) * 4
      const dst = y * targetW + x
      for (let c = 0; c < 3; c += 1) {
        chw[c * targetH * targetW + dst] = image.data[src + c] / 255
      }
    }
  }
  const ort = (globalThis as { __dshOrt?: typeof import('onnxruntime-web') }).__dshOrt
  if (!ort) {
    return { data: chw, dims: [1, 3, targetH, targetW], type: 'float32' } as unknown as import('onnxruntime-web').Tensor
  }
  return new ort.Tensor('float32', chw, [1, 3, targetH, targetW])
}
