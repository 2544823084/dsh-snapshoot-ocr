import type { AnalyzeResult, TextBlock } from '../cache.ts'
import { MARK_CAPTION_FAILED, MARK_OCR_FAILED, MARK_TRUNCATED } from '../errors.ts'

export interface WriteFullOptions {
  includeBoxes: boolean
  table: boolean
  fullMaxChars: number
}

export function writeFull(result: AnalyzeResult, options: WriteFullOptions): string {
  const lines: string[] = []
  lines.push('画面：')
  lines.push(result.captionFailed ? MARK_CAPTION_FAILED : result.caption)
  lines.push('')
  lines.push('文字：')
  lines.push(result.ocrFailed ? MARK_OCR_FAILED : result.text)

  if (options.includeBoxes && result.blocks.length > 0) {
    lines.push('')
    lines.push('文字框：')
    for (const block of result.blocks) {
      const { x, y, width, height } = block.box
      lines.push(`${block.text} @ (${x}, ${y}, ${width}, ${height})`)
    }
  }

  if (options.table) {
    const markdown = heuristicTable(result.blocks)
    if (markdown) {
      lines.push('')
      lines.push('表格：')
      lines.push(markdown)
    }
  }

  return truncate(lines.join('\n'), options.fullMaxChars)
}

function truncate(text: string, fullMaxChars: number): string {
  if (text.length <= fullMaxChars) return text
  if (fullMaxChars <= MARK_TRUNCATED.length) return MARK_TRUNCATED.slice(0, fullMaxChars)
  return text.slice(0, fullMaxChars - MARK_TRUNCATED.length) + MARK_TRUNCATED
}

function heuristicTable(blocks: TextBlock[]): string | undefined {
  const rows = clusterRows(blocks)
  if (rows.length < 2) return undefined
  const width = rows[0].length
  if (width < 2) return undefined
  if (rows.some((row) => row.length !== width)) return undefined
  const header = `| ${rows[0].map((b) => b.text).join(' | ')} |`
  const sep = `| ${rows[0].map(() => '---').join(' | ')} |`
  const body = rows.slice(1).map((row) => `| ${row.map((b) => b.text).join(' | ')} |`)
  return [header, sep, ...body].join('\n')
}

function clusterRows(blocks: TextBlock[]): TextBlock[][] {
  const sorted = [...blocks].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
  const rows: TextBlock[][] = []
  for (const block of sorted) {
    const row = rows.find((candidate) => {
      const sample = candidate[0]
      return Math.abs(sample.box.y - block.box.y) < Math.max(sample.box.height, block.box.height) * 0.5
    })
    if (row) row.push(block)
    else rows.push([block])
  }
  for (const row of rows) row.sort((a, b) => a.box.x - b.box.x)
  return rows
}
