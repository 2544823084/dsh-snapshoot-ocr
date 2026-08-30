import { access } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ERROR_ENGINE_NOT_READY, EngineNotReadyError } from '../errors.ts'

export const REQUIRED_MODEL_FILES = [
  'blip-encoder.onnx',
  'blip-decoder.onnx',
  'blip-vocab.txt',
  'blip-special.json',
  'ppocrv4-det.onnx',
  'ppocrv4-rec.onnx',
  'ppocrv4-keys.txt',
] as const

export class OrtRuntime {
  private currentDir: string
  private readonly wasmPaths: string
  private loadedDir: string | undefined
  private ortModule: typeof import('onnxruntime-web') | undefined
  private readonly sessions = new Map<string, import('onnxruntime-web').InferenceSession>()

  constructor(options: { modelDir: string; wasmPaths?: string }) {
    this.currentDir = options.modelDir
    this.wasmPaths = options.wasmPaths ?? defaultWasmPaths()
  }

  get modelDir(): string {
    return this.currentDir
  }

  setModelDir(modelDir: string): void {
    if (modelDir === this.currentDir) return
    this.currentDir = modelDir
    this.sessions.clear()
    this.loadedDir = undefined
  }

  async ensureReady(): Promise<void> {
    for (const fileName of REQUIRED_MODEL_FILES) {
      try {
        await access(join(this.currentDir, fileName))
      } catch {
        throw new EngineNotReadyError(ERROR_ENGINE_NOT_READY)
      }
    }
  }

  async ensureSession(fileName: string): Promise<import('onnxruntime-web').InferenceSession> {
    await this.ensureReady()
    if (this.loadedDir !== this.currentDir) {
      this.sessions.clear()
      this.loadedDir = this.currentDir
    }
    const cached = this.sessions.get(fileName)
    if (cached) return cached
    const ort = await this.loadOrt()
    const session = await ort.InferenceSession.create(join(this.currentDir, fileName), {
      executionProviders: ['wasm'],
    })
    this.sessions.set(fileName, session)
    return session
  }

  private async loadOrt(): Promise<typeof import('onnxruntime-web')> {
    if (this.ortModule) return this.ortModule
    const ort = await import('onnxruntime-web')
    ort.env.wasm.numThreads = 1
    ort.env.wasm.wasmPaths = this.wasmPaths
    this.ortModule = ort
    ;(globalThis as { __dshOrt?: typeof import('onnxruntime-web') }).__dshOrt = ort
    return ort
  }
}

function defaultWasmPaths(): string {
  const require = createRequire(import.meta.url)
  const resolved = require.resolve('onnxruntime-web')
  const href = pathToFileURL(join(resolved, '..')).href
  return href.endsWith('/') ? href : `${href}/`
}
