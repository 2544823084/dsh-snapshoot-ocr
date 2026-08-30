import { analyze as defaultAnalyze, type AnalyzeDeps, type CaptionEngine, type OcrEngine } from '../engine/analyze.ts'
import type { AnalyzeCache, AnalyzeOutcome } from '../cache.ts'
import type { Config } from '../config.ts'
import {
  ERROR_CANCELLED,
  ERROR_ENGINE_NOT_READY,
  ERROR_TIMEOUT,
} from '../errors.ts'
import { resolveImage, type ResolvedImage } from '../image-source.ts'
import type { AttachmentStore } from '../attachments.ts'
import { writeFull } from '../writers/full.ts'

export interface ReadImageArgs {
  path?: string
  attachment_id?: string
  include_boxes?: boolean
  table?: boolean
}

export interface ReadImageToolDeps {
  getConfig: () => Config
  attachments: AttachmentStore
  cache: AnalyzeCache
  analyze: (image: ResolvedImage, deps: AnalyzeDeps) => Promise<AnalyzeOutcome>
  caption: CaptionEngine
  ocr: OcrEngine
}

export interface ReadImageDefinition {
  name: 'read_image'
  description: string
  parameters: {
    path: { type: 'string'; description: string }
    attachment_id: { type: 'string'; description: string }
    include_boxes: { type: 'boolean'; description: string }
    table: { type: 'boolean'; description: string }
  }
  output: {
    schema: { type: 'string' }
    render: (args: unknown, value: string) => Array<{ type: 'text'; text: string }>
  }
  execute(args: ReadImageArgs, exec: { signal: AbortSignal }): Promise<string>
}

export function buildReadImageDefinition(deps: ReadImageToolDeps): ReadImageDefinition {
  return {
    name: 'read_image',
    description: '读取本地图片或会话附件，返回画面描述与阅读顺序全文。',
    parameters: {
      path: { type: 'string', description: '本地图片绝对路径' },
      attachment_id: { type: 'string', description: '会话图片附件 id' },
      include_boxes: { type: 'boolean', description: '是否附加每块文本的像素框' },
      table: { type: 'boolean', description: '是否尝试输出明显网格的 Markdown 表' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args: unknown, value: string) => [{ type: 'text', text: value }],
    },
    async execute(args: ReadImageArgs, exec: { signal: AbortSignal }): Promise<string> {
      try {
        const config = deps.getConfig()
        const resolved = await resolveImage(
          { path: args.path, attachment_id: args.attachment_id },
          { attachments: deps.attachments, maxFileBytes: config.maxFileBytes },
        )
        if (!resolved.ok) return resolved.error
        if (exec.signal.aborted) return ERROR_CANCELLED
        const outcome = await (deps.analyze ?? defaultAnalyze)(resolved.image, {
          timeoutMs: config.timeoutMs,
          signal: exec.signal,
          cache: deps.cache,
          caption: deps.caption,
          ocr: deps.ocr,
        })
        if (outcome.kind === 'timeout') return ERROR_TIMEOUT
        if (outcome.kind === 'cancelled') return ERROR_CANCELLED
        if (outcome.kind === 'engine-not-ready') return ERROR_ENGINE_NOT_READY
        const includeBoxes = args.include_boxes ?? config.includeBoxesDefault
        const table = args.table ?? config.tableDefault
        return writeFull(outcome.result, {
          includeBoxes,
          table,
          fullMaxChars: config.fullMaxChars,
        })
      } catch (error) {
        if (exec.signal.aborted) return ERROR_CANCELLED
        if (error instanceof Error && error.message) return error.message
        return String(error)
      }
    },
  }
}
