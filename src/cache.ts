import { createHash } from 'node:crypto'

export interface PixelBox {
  x: number
  y: number
  width: number
  height: number
}

export interface TextBlock {
  text: string
  box: PixelBox
}

export interface AnalyzeResult {
  caption: string
  text: string
  blocks: TextBlock[]
  truncated: boolean
  captionFailed?: boolean
  ocrFailed?: boolean
}

export type AnalyzeOutcome =
  | { kind: 'ok'; result: AnalyzeResult }
  | { kind: 'timeout'; error: string }
  | { kind: 'cancelled'; error: string }
  | { kind: 'engine-not-ready'; error: string }

export function contentHash(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function shouldCache(outcome: AnalyzeOutcome): boolean {
  return (
    outcome.kind === 'ok'
    && outcome.result.captionFailed !== true
    && outcome.result.ocrFailed !== true
  )
}

export class AnalyzeCache {
  readonly maxEntries: number
  private readonly map = new Map<string, AnalyzeResult>()

  constructor(maxEntries = 32) {
    this.maxEntries = maxEntries
  }

  get size(): number {
    return this.map.size
  }

  get(hash: string): AnalyzeResult | undefined {
    const value = this.map.get(hash)
    if (value === undefined) return undefined
    this.map.delete(hash)
    this.map.set(hash, value)
    return value
  }

  set(hash: string, value: AnalyzeResult): void {
    if (this.map.has(hash)) this.map.delete(hash)
    this.map.set(hash, value)
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value as string | undefined
      if (oldest === undefined) break
      this.map.delete(oldest)
    }
  }

  putOutcome(hash: string, outcome: AnalyzeOutcome): boolean {
    if (!shouldCache(outcome)) return false
    this.set(hash, outcome.result)
    return true
  }
}
