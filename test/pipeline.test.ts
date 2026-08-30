import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { AnalyzeCache } from '../src/cache.ts'
import { analyze } from '../src/engine/analyze.ts'
import { BlipCaptionEngine } from '../src/engine/caption.ts'
import { PpocrEngine } from '../src/engine/ocr.ts'
import { OrtRuntime } from '../src/engine/ort-runtime.ts'
import { OCR_NO_TEXT } from '../src/errors.ts'
import type { ResolvedImage } from '../src/image-source.ts'
import { exists, FIXTURE_TABLE, FIXTURE_ZH, MODELS_DIR, modelsReady, solidPng } from './helpers/pipeline.ts'

const ready = await modelsReady()

describe.skipIf(!ready)('ONNX 样张管线', () => {
  const runtime = new OrtRuntime({ modelDir: MODELS_DIR })
  const caption = new BlipCaptionEngine(runtime)
  const ocr = new PpocrEngine(runtime)

  it('无字图：有描述，OCR 为未识别到文字', async () => {
    const image: ResolvedImage = {
      bytes: solidPng(),
      mime: 'image/png',
      id: 'blank',
    }
    const outcome = await analyze(image, {
      timeoutMs: 120000,
      cache: new AnalyzeCache(),
      caption,
      ocr,
    })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.result.caption.length).toBeGreaterThan(0)
    expect(outcome.result.text).toBe(OCR_NO_TEXT)
  })

  it('中文截图：有描述且识别到文字', async () => {
    if (!(await exists(FIXTURE_ZH))) return
    const bytes = new Uint8Array(await readFile(FIXTURE_ZH))
    const image: ResolvedImage = { bytes, mime: 'image/png', id: 'zh-ui' }
    const outcome = await analyze(image, {
      timeoutMs: 120000,
      cache: new AnalyzeCache(),
      caption,
      ocr,
    })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.result.caption.length).toBeGreaterThan(0)
    expect(outcome.result.text).not.toBe(OCR_NO_TEXT)
    expect(outcome.result.text.length).toBeGreaterThan(0)
  })

  it('简单表样张：有描述；不断言表格精度', async () => {
    if (!(await exists(FIXTURE_TABLE))) return
    const bytes = new Uint8Array(await readFile(FIXTURE_TABLE))
    const image: ResolvedImage = { bytes, mime: 'image/png', id: 'table' }
    const outcome = await analyze(image, {
      timeoutMs: 120000,
      cache: new AnalyzeCache(),
      caption,
      ocr,
    })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.result.caption.length).toBeGreaterThan(0)
  })
})
