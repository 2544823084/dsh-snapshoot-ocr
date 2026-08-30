import { access } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PNG } from 'pngjs'
import { REQUIRED_MODEL_FILES } from '../../src/engine/ort-runtime.ts'

export const ROOT = resolve(import.meta.dirname, '..', '..')
export const MODELS_DIR = resolve(ROOT, 'models')
export const FIXTURE_ZH = resolve(ROOT, 'test/fixtures/zh-ui.png')
export const FIXTURE_TABLE = resolve(ROOT, 'test/fixtures/table.png')

export async function modelsReady(): Promise<boolean> {
  try {
    await Promise.all(REQUIRED_MODEL_FILES.map((name) => access(resolve(MODELS_DIR, name))))
    return true
  } catch {
    return false
  }
}

export async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

export function solidPng(width = 32, height = 24): Uint8Array {
  const png = new PNG({ width, height })
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = 32
    png.data[i + 1] = 64
    png.data[i + 2] = 96
    png.data[i + 3] = 255
  }
  return Uint8Array.from(PNG.sync.write(png))
}
