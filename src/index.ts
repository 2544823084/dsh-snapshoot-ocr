import { resolve } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { installSettingsSection, settingsNamespace } from '@deepseek-ai/dsh-settings'
import { AnalyzeCache } from './cache.ts'
import { Config, DEFAULT_CONFIG, SETTINGS_NS_NAME } from './config.ts'
import { analyze } from './engine/analyze.ts'
import { BlipCaptionEngine } from './engine/caption.ts'
import { PpocrEngine } from './engine/ocr.ts'
import { OrtRuntime } from './engine/ort-runtime.ts'
import { createLiveConfig } from './live-config.ts'
import { buildReadImageDefinition } from './tools/read-image.ts'

export { Config, DEFAULT_CONFIG, SETTINGS_NS_NAME } from './config.ts'

export const name = 'dsh-ocr' as const
export const inject = ['tools'] as const

export function apply(ctx: unknown, config: Config): void {
  const typed = ctx as {
    tools: { register: (def: unknown) => unknown }
  }
  const live = createLiveConfig(config)
  const runtime = new OrtRuntime({
    modelDir: resolveModelDir(config.modelDir),
  })
  const cache = new AnalyzeCache(32)
  const caption = new BlipCaptionEngine(runtime)
  const ocr = new PpocrEngine(runtime)

  installSettingsSection(
    ctx as never,
    settingsNamespace(SETTINGS_NS_NAME),
    Config,
    config,
    {
      setSource: (current: () => Config) => {
        live.replaceGetter(current)
      },
      onChange: () => {
        const next = live.get()
        runtime.setModelDir(resolveModelDir(next.modelDir))
      },
    },
  )

  typed.tools.register(defineTool(buildReadImageDefinition({
    getConfig: () => live.get(),
    attachments: createCtxAttachmentStore(ctx),
    cache,
    analyze,
    caption,
    ocr,
  })))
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
