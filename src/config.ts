import Schema from '@deepseek-ai/schemastery'

export const SETTINGS_NS_NAME = 'dsh-ocr'

export interface Config {
  autoGlance: boolean
  glanceMaxChars: number
  fullMaxChars: number
  maxFileBytes: number
  timeoutMs: number
  includeBoxesDefault: boolean
  tableDefault: boolean
  modelDir: string
}

export const Config: Schema<Config> = Schema.object({
  autoGlance: Schema.boolean().default(true),
  glanceMaxChars: Schema.number().default(3000),
  fullMaxChars: Schema.number().default(32000),
  maxFileBytes: Schema.number().default(20971520),
  timeoutMs: Schema.number().default(60000),
  includeBoxesDefault: Schema.boolean().default(false),
  tableDefault: Schema.boolean().default(false),
  modelDir: Schema.string().default('models'),
})

export const DEFAULT_CONFIG: Config = Config({})
