import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { InferenceSession, Tensor } from 'onnxruntime-web'
import type { DecodedImage } from '../decode.ts'
import { CAPTION_EN_PREFIX } from '../errors.ts'
import type { ResolvedImage } from '../image-source.ts'
import type { CaptionEngine } from './analyze.ts'
import type { OrtRuntime } from './ort-runtime.ts'

interface SpecialTokens {
  bosId: number
  eosId: number
  padId: number
  maxLength: number
}

export class BlipCaptionEngine implements CaptionEngine {
  constructor(private readonly runtime: OrtRuntime) {}

  async run(_image: ResolvedImage, decoded: DecodedImage, signal: AbortSignal): Promise<string> {
    if (signal.aborted) throw signal.reason ?? new Error('aborted')
    const encoder = await this.runtime.ensureSession('blip-encoder.onnx')
    const decoder = await this.runtime.ensureSession('blip-decoder.onnx')
    const vocab = (await readFile(join(this.runtime.modelDir, 'blip-vocab.txt'), 'utf8'))
      .split(/\r?\n/)
    const special = JSON.parse(
      await readFile(join(this.runtime.modelDir, 'blip-special.json'), 'utf8'),
    ) as SpecialTokens
    if (signal.aborted) throw signal.reason ?? new Error('aborted')
    const pixel = pixelValues(decoded)
    const encOut = await encoder.run({ [encoder.inputNames[0]]: pixel })
    const hidden = encOut[encoder.outputNames[0]] as Tensor
    const tokens = [special.bosId]
    for (let step = 0; step < special.maxLength; step += 1) {
      if (signal.aborted) throw signal.reason ?? new Error('aborted')
      const inputIds = int64Tensor(tokens)
      const feeds: Record<string, Tensor> = {}
      feeds[decoder.inputNames[0]] = inputIds
      if (decoder.inputNames[1]) feeds[decoder.inputNames[1]] = hidden
      const decOut = await decoder.run(feeds)
      const logits = decOut[decoder.outputNames[0]] as Tensor
      const data = logits.data as Float32Array
      const dims = Array.from(logits.dims)
      const vocabSize = dims[dims.length - 1]
      const last = (dims.length >= 2 ? dims[dims.length - 2] - 1 : 0) * vocabSize
      let best = 0
      let bestScore = -Infinity
      for (let i = 0; i < vocabSize; i += 1) {
        const score = data[last + i]
        if (score > bestScore) {
          bestScore = score
          best = i
        }
      }
      if (best === special.eosId) break
      tokens.push(best)
    }
    const text = tokens
      .slice(1)
      .map((id) => vocab[id] ?? '')
      .join('')
      .replace(/##/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!/[\u4e00-\u9fff]/.test(text)) return `${CAPTION_EN_PREFIX}${text}`
    return text
  }
}

function pixelValues(image: DecodedImage): Tensor {
  const size = 384
  const chw = new Float32Array(3 * size * size)
  const mean = [0.48145466, 0.4578275, 0.40821073]
  const std = [0.26862954, 0.26130258, 0.27577711]
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const srcX = Math.min(image.width - 1, Math.round(x * (image.width - 1) / (size - 1)))
      const srcY = Math.min(image.height - 1, Math.round(y * (image.height - 1) / (size - 1)))
      const src = (srcY * image.width + srcX) * 4
      const dst = y * size + x
      for (let c = 0; c < 3; c += 1) {
        chw[c * size * size + dst] = (image.data[src + c] / 255 - mean[c]) / std[c]
      }
    }
  }
  const ort = (globalThis as { __dshOrt?: typeof import('onnxruntime-web') }).__dshOrt
  if (!ort) {
    return { data: chw, dims: [1, 3, size, size], type: 'float32' } as unknown as Tensor
  }
  return new ort.Tensor('float32', chw, [1, 3, size, size])
}

function int64Tensor(ids: number[]): Tensor {
  const data = BigInt64Array.from(ids.map((id) => BigInt(id)))
  const ort = (globalThis as { __dshOrt?: typeof import('onnxruntime-web') }).__dshOrt
  if (!ort) {
    return { data, dims: [1, ids.length], type: 'int64' } as unknown as Tensor
  }
  return new ort.Tensor('int64', data, [1, ids.length])
}
