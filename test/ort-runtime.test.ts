import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { ERROR_ENGINE_NOT_READY, EngineNotReadyError } from '../src/errors.ts'
import { OrtRuntime, REQUIRED_MODEL_FILES } from '../src/engine/ort-runtime.ts'

describe('OrtRuntime', () => {
  it('模型缺失时抛出引擎未就绪且不下载', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-ocr-models-'))
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response())
    const runtime = new OrtRuntime({ modelDir: dir })
    await expect(runtime.ensureReady()).rejects.toBeInstanceOf(EngineNotReadyError)
    await expect(runtime.ensureReady()).rejects.toThrow(ERROR_ENGINE_NOT_READY)
    await expect(runtime.ensureSession('blip-encoder.onnx')).rejects.toThrow(ERROR_ENGINE_NOT_READY)
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('REQUIRED_MODEL_FILES 列出全部本地文件名', () => {
    expect(REQUIRED_MODEL_FILES).toEqual([
      'blip-encoder.onnx',
      'blip-decoder.onnx',
      'blip-vocab.txt',
      'blip-special.json',
      'ppocrv4-det.onnx',
      'ppocrv4-rec.onnx',
      'ppocrv4-keys.txt',
    ])
  })

  it('setModelDir 更新目录，下次 ensureReady 按新目录检查', async () => {
    const a = await mkdtemp(join(tmpdir(), 'dsh-ocr-a-'))
    const b = await mkdtemp(join(tmpdir(), 'dsh-ocr-b-'))
    const runtime = new OrtRuntime({ modelDir: a })
    expect(runtime.modelDir).toBe(a)
    runtime.setModelDir(b)
    expect(runtime.modelDir).toBe(b)
    await expect(runtime.ensureReady()).rejects.toThrow(ERROR_ENGINE_NOT_READY)
  })
})
