import { defineTool } from '@deepseek-ai/dsh-tools'
import { AnalyzeCache } from './cache.ts'
import { Config, DEFAULT_CONFIG, SETTINGS_NS_NAME } from './config.ts'
import { BlipCaptionEngine } from './engine/caption.ts'
import { PpocrEngine } from './engine/ocr.ts'
import { OrtRuntime } from './engine/ort-runtime.ts'
import { analyze } from './engine/analyze.ts'
import { buildReadImageDefinition } from './tools/read-image.ts'
import { resolve } from 'node:path'

export { Config, DEFAULT_CONFIG, SETTINGS_NS_NAME } from './config.ts'

export const name = 'dsh-ocr' as const
export const inject = ['tools'] as const

export function apply(ctx: unknown, config: Config): void {
  const typed = ctx as {
    tools: { register: (def: unknown) => unknown }
    on?: (...args: unknown[]) => unknown
    middleware?: (...args: unknown[]) => unknown
  }
  const runtime = new OrtRuntime({
    modelDir: resolveModelDir(config.modelDir),
  })
  const cache = new AnalyzeCache(32)
  const caption = new BlipCaptionEngine(runtime)
  const ocr = new PpocrEngine(runtime)
  const definition = buildReadImageDefinition({
    getConfig: () => config,
    attachments: createCtxAttachmentStore(ctx),
    cache,
    analyze,
    caption,
    ocr,
  })
  typed.tools.register(defineTool(definition))
}

export function createCtxAttachmentStore(ctx: unknown): import('./attachments.ts').AttachmentStore {
  const attachments = (ctx as {
    attachments?: {
      get?: (id: string) => Promise<{ bytes: Uint8Array; mime: string } | undefined>
    }
  }).attachments
  return {
    async get(id: string) {
      if (attachments && typeof attachments.get === 'function') {
        return attachments.get(id)
      }
      return undefined
    },
  }
}

function resolveModelDir(modelDir: string): string {
  return resolve(process.cwd(), modelDir)
}
