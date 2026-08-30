import {
  AnalyzeCache,
  contentHash,
  type AnalyzeOutcome,
  type AnalyzeResult,
  type TextBlock,
} from '../cache.ts'
import { decodeImage, type DecodedImage } from '../decode.ts'
import {
  ERROR_CANCELLED,
  ERROR_ENGINE_NOT_READY,
  ERROR_TIMEOUT,
  EngineNotReadyError,
  OCR_NO_TEXT,
} from '../errors.ts'
import type { ResolvedImage } from '../image-source.ts'

export interface CaptionEngine {
  run(image: ResolvedImage, decoded: DecodedImage, signal: AbortSignal): Promise<string>
}

export interface OcrEngine {
  run(
    image: ResolvedImage,
    decoded: DecodedImage,
    signal: AbortSignal,
  ): Promise<{ text: string; blocks: TextBlock[] }>
}

export interface AnalyzeDeps {
  timeoutMs: number
  signal?: AbortSignal
  cache: AnalyzeCache
  caption: CaptionEngine
  ocr: OcrEngine
}

export async function analyze(image: ResolvedImage, deps: AnalyzeDeps): Promise<AnalyzeOutcome> {
  const hash = contentHash(image.bytes)
  const cached = deps.cache.get(hash)
  if (cached) return { kind: 'ok', result: cached }

  const { signal, cleanup } = combineSignals(deps.timeoutMs, deps.signal)
  try {
    if (signal.aborted) return classifyAbort(signal)
    const decoded = await decodeImage(image.bytes, image.mime)
    if (signal.aborted) return classifyAbort(signal)

    const captionPromise = deps.caption.run(image, decoded, signal)
    const ocrPromise = deps.ocr.run(image, decoded, signal)
    const [captionSettled, ocrSettled] = await Promise.allSettled([captionPromise, ocrPromise])
    if (signal.aborted) return classifyAbort(signal)

    const captionError = settledError(captionSettled)
    const ocrError = settledError(ocrSettled)
    if (isEngineNotReady(captionError) && isEngineNotReady(ocrError)) {
      return { kind: 'engine-not-ready', error: ERROR_ENGINE_NOT_READY }
    }
    if (isEngineNotReady(captionError) && ocrSettled.status === 'rejected') {
      return { kind: 'engine-not-ready', error: ERROR_ENGINE_NOT_READY }
    }
    if (isEngineNotReady(ocrError) && captionSettled.status === 'rejected') {
      return { kind: 'engine-not-ready', error: ERROR_ENGINE_NOT_READY }
    }

    const result: AnalyzeResult = {
      caption: captionSettled.status === 'fulfilled' ? captionSettled.value : '',
      text: ocrSettled.status === 'fulfilled' ? ocrSettled.value.text : '',
      blocks: ocrSettled.status === 'fulfilled' ? ocrSettled.value.blocks : [],
      truncated: false,
    }
    if (captionSettled.status === 'rejected') result.captionFailed = true
    if (ocrSettled.status === 'rejected') result.ocrFailed = true
    if (ocrSettled.status === 'fulfilled' && result.text.trim() === '') {
      result.text = OCR_NO_TEXT
    }

    const outcome: AnalyzeOutcome = { kind: 'ok', result }
    deps.cache.putOutcome(hash, outcome)
    return outcome
  } catch (error) {
    if (signal.aborted) return classifyAbort(signal)
    if (error instanceof EngineNotReadyError) {
      return { kind: 'engine-not-ready', error: ERROR_ENGINE_NOT_READY }
    }
    throw error
  } finally {
    cleanup()
  }
}

function combineSignals(timeoutMs: number, outer?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  const ac = new AbortController()
  const timer = setTimeout(() => {
    ac.abort(Object.assign(new Error(ERROR_TIMEOUT), { code: 'TIMEOUT' }))
  }, timeoutMs)
  const onAbort = () => {
    ac.abort(Object.assign(new Error(ERROR_CANCELLED), { code: 'CANCELLED' }))
  }
  if (outer?.aborted) onAbort()
  else outer?.addEventListener('abort', onAbort)
  return {
    signal: ac.signal,
    cleanup: () => {
      clearTimeout(timer)
      outer?.removeEventListener('abort', onAbort)
    },
  }
}

function classifyAbort(signal: AbortSignal): AnalyzeOutcome {
  const reason = signal.reason as { code?: string } | undefined
  if (reason?.code === 'CANCELLED') return { kind: 'cancelled', error: ERROR_CANCELLED }
  return { kind: 'timeout', error: ERROR_TIMEOUT }
}

function settledError(settled: PromiseSettledResult<unknown>): unknown {
  return settled.status === 'rejected' ? settled.reason : undefined
}

function isEngineNotReady(error: unknown): boolean {
  return error instanceof EngineNotReadyError
}
