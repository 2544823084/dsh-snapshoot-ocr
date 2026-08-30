import type { Config } from './config.ts'

export { Config, DEFAULT_CONFIG, SETTINGS_NS_NAME } from './config.ts'

export const name = 'dsh-ocr' as const
export const inject = ['tools'] as const

export function apply(_ctx: unknown, _config: Config): void {}
