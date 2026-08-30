import { describe, expect, it } from 'vitest'
import { AnalyzeCache, contentHash } from '../src/cache.ts'
import {
  ERROR_CANCELLED,
  ERROR_ENGINE_NOT_READY,
  ERROR_TIMEOUT,
  EngineNotReadyError,
  OCR_NO_TEXT,
} from '../src/errors.ts'
import { analyze, type CaptionEngine, type OcrEngine } from '../src/engine/analyze.ts'
import type { ResolvedImage } from '../src/image-source.ts'
import { PNG_1X1 } from './helpers/png.ts'

const image: ResolvedImage = {
  bytes: new Uint8Array(PNG_1X1),
  mime: 'image/png',
  id: 'img-1',
}

function okCaption(text = '界面截图，含文字。'): CaptionEngine {
  return {
    async run() {
      return text
    },
  }
}

function okOcr(text = '确定', empty = false): OcrEngine {
  return {
    async run() {
      if (empty) return { text: OCR_NO_TEXT, blocks: [] }
      return {
        text,
        blocks: [{ text, box: { x: 0, y: 0, width: 8, height: 8 } }],
      }
    },
  }
}

describe('analyze', () => {
  it('双成功写入缓存，再次分析复用且不再推理', async () => {
    const cache = new AnalyzeCache()
    let captionCalls = 0
    const caption: CaptionEngine = {
      async run() {
        captionCalls += 1
        return '界面截图'
      },
    }
    const first = await analyze(image, {
      timeoutMs: 1000,
      cache,
      caption,
      ocr: okOcr(),
    })
    const second = await analyze(image, {
      timeoutMs: 1000,
      cache,
      caption,
      ocr: okOcr(),
    })
    expect(first.kind).toBe('ok')
    expect(second.kind).toBe('ok')
    if (first.kind !== 'ok' || second.kind !== 'ok') return
    expect(first.result.caption).toBe('界面截图')
    expect(first.result.text).toBe('确定')
    expect(second.result).toEqual(first.result)
    expect(captionCalls).toBe(1)
    expect(cache.get(contentHash(image.bytes))).toEqual(first.result)
  })

  it('仅描述失败时返回 OCR 并标明，不写缓存', async () => {
    const cache = new AnalyzeCache()
    const outcome = await analyze(image, {
      timeoutMs: 1000,
      cache,
      caption: {
        async run() {
          throw new Error('caption down')
        },
      },
      ocr: okOcr(),
    })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.result.captionFailed).toBe(true)
    expect(outcome.result.text).toBe('确定')
    expect(cache.size).toBe(0)
  })

  it('仅 OCR 失败时返回描述并标明，不写缓存', async () => {
    const cache = new AnalyzeCache()
    const outcome = await analyze(image, {
      timeoutMs: 1000,
      cache,
      caption: okCaption(),
      ocr: {
        async run() {
          throw new Error('ocr down')
        },
      },
    })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.result.ocrFailed).toBe(true)
    expect(outcome.result.caption).toBe('界面截图，含文字。')
    expect(cache.size).toBe(0)
  })

  it('无字图 OCR 为未识别到文字且视为成功并写缓存', async () => {
    const cache = new AnalyzeCache()
    const outcome = await analyze(image, {
      timeoutMs: 1000,
      cache,
      caption: okCaption('风景照片，无文字。'),
      ocr: okOcr('', true),
    })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.result.text).toBe(OCR_NO_TEXT)
    expect(outcome.result.ocrFailed).not.toBe(true)
    expect(cache.size).toBe(1)
  })

  it('超时中止且不写缓存', async () => {
    const cache = new AnalyzeCache()
    const outcome = await analyze(image, {
      timeoutMs: 20,
      cache,
      caption: {
        async run(_image, _decoded, signal) {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, 500)
            signal.addEventListener('abort', () => {
              clearTimeout(timer)
              reject(signal.reason ?? new Error('aborted'))
            })
          })
          return 'late'
        },
      },
      ocr: okOcr(),
    })
    expect(outcome).toEqual({ kind: 'timeout', error: ERROR_TIMEOUT })
    expect(cache.size).toBe(0)
  })

  it('取消中止且不写缓存', async () => {
    const cache = new AnalyzeCache()
    const ac = new AbortController()
    const pending = analyze(image, {
      timeoutMs: 1000,
      signal: ac.signal,
      cache,
      caption: {
        async run(_image, _decoded, signal) {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, 500)
            signal.addEventListener('abort', () => {
              clearTimeout(timer)
              reject(signal.reason ?? new Error('aborted'))
            })
          })
          return 'late'
        },
      },
      ocr: okOcr(),
    })
    ac.abort()
    await expect(pending).resolves.toEqual({ kind: 'cancelled', error: ERROR_CANCELLED })
    expect(cache.size).toBe(0)
  })

  it('引擎未就绪时返回可读失败且不写缓存', async () => {
    const cache = new AnalyzeCache()
    const outcome = await analyze(image, {
      timeoutMs: 1000,
      cache,
      caption: {
        async run() {
          throw new EngineNotReadyError()
        },
      },
      ocr: {
        async run() {
          throw new EngineNotReadyError()
        },
      },
    })
    expect(outcome).toEqual({ kind: 'engine-not-ready', error: ERROR_ENGINE_NOT_READY })
    expect(cache.size).toBe(0)
  })
})
