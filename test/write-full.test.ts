import { describe, expect, it } from 'vitest'
import type { AnalyzeResult } from '../src/cache.ts'
import { MARK_TRUNCATED } from '../src/errors.ts'
import { writeFull } from '../src/writers/full.ts'

const result: AnalyzeResult = {
  caption: '这是一张设置界面截图，含文字。',
  text: '账号\n密码',
  blocks: [
    { text: '账号', box: { x: 10, y: 20, width: 40, height: 16 } },
    { text: '密码', box: { x: 10, y: 50, width: 40, height: 16 } },
  ],
  truncated: false,
}

describe('writeFull', () => {
  it('默认输出含描述与阅读顺序全文', () => {
    const text = writeFull(result, {
      includeBoxes: false,
      table: false,
      fullMaxChars: 32000,
    })
    expect(text).toContain('这是一张设置界面截图，含文字。')
    expect(text).toContain('账号')
    expect(text).toContain('密码')
    expect(text).not.toContain('@ (10, 20, 40, 16)')
    expect(text).not.toMatch(/\| --- \|/)
  })

  it('include_boxes 附加每块文本与像素框', () => {
    const text = writeFull(result, {
      includeBoxes: true,
      table: false,
      fullMaxChars: 32000,
    })
    expect(text).toContain('账号 @ (10, 20, 40, 16)')
    expect(text).toContain('密码 @ (10, 50, 40, 16)')
  })

  it('table 为 true 但不是明显网格时不编造表', () => {
    const text = writeFull(result, {
      includeBoxes: false,
      table: true,
      fullMaxChars: 32000,
    })
    expect(text).not.toMatch(/\| --- \|/)
    expect(text).not.toContain('| 账号 |')
  })

  it('明显网格且 table 为 true 时输出 Markdown 表', () => {
    const grid: AnalyzeResult = {
      caption: '简单表',
      text: 'A B\nC D',
      blocks: [
        { text: 'A', box: { x: 0, y: 0, width: 10, height: 10 } },
        { text: 'B', box: { x: 40, y: 0, width: 10, height: 10 } },
        { text: 'C', box: { x: 0, y: 30, width: 10, height: 10 } },
        { text: 'D', box: { x: 40, y: 30, width: 10, height: 10 } },
      ],
      truncated: false,
    }
    const text = writeFull(grid, {
      includeBoxes: false,
      table: true,
      fullMaxChars: 32000,
    })
    expect(text).toContain('| A | B |')
    expect(text).toContain('| --- | --- |')
    expect(text).toContain('| C | D |')
  })

  it('超过 fullMaxChars 时截断并标明', () => {
    const long: AnalyzeResult = {
      ...result,
      text: '汉字'.repeat(50),
    }
    const text = writeFull(long, {
      includeBoxes: false,
      table: false,
      fullMaxChars: 40,
    })
    expect(text.endsWith(MARK_TRUNCATED)).toBe(true)
    expect(text.length).toBeLessThanOrEqual(40)
    expect(text.length).toBe(40)
  })
})
