import { describe, expect, it } from 'vitest'
import {
  AnalyzeCache,
  contentHash,
  shouldCache,
  type AnalyzeOutcome,
  type AnalyzeResult,
} from '../src/cache.ts'

const ok: AnalyzeResult = {
  caption: '界面截图',
  text: '确定',
  blocks: [{ text: '确定', box: { x: 1, y: 2, width: 3, height: 4 } }],
  truncated: false,
}

const okOutcome: AnalyzeOutcome = { kind: 'ok', result: ok }

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

describe('AnalyzeCache', () => {
  it('contentHash 是 SHA-256 hex 且由内容决定', () => {
    const a = contentHash(bytes('hello'))
    const b = contentHash(bytes('hello'))
    const c = contentHash(bytes('world'))
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(a).toBe(b)
    expect(a).not.toBe(c)
  })

  it('同哈希复用完整结果', () => {
    const cache = new AnalyzeCache()
    const hash = contentHash(bytes('same'))
    expect(cache.putOutcome(hash, okOutcome)).toBe(true)
    expect(cache.get(hash)).toEqual(ok)
    expect(cache.get(hash)).toBe(cache.get(hash))
  })

  it('单侧成功不写入', () => {
    const cache = new AnalyzeCache()
    const hash = contentHash(bytes('partial'))
    expect(
      cache.putOutcome(hash, {
        kind: 'ok',
        result: { ...ok, captionFailed: true },
      }),
    ).toBe(false)
    expect(
      cache.putOutcome(hash, {
        kind: 'ok',
        result: { ...ok, ocrFailed: true },
      }),
    ).toBe(false)
    expect(cache.size).toBe(0)
    expect(shouldCache({ kind: 'ok', result: { ...ok, captionFailed: true } })).toBe(false)
  })

  it('超时或取消不写入', () => {
    const cache = new AnalyzeCache()
    const hash = contentHash(bytes('abort'))
    expect(cache.putOutcome(hash, { kind: 'timeout', error: '分析超时' })).toBe(false)
    expect(cache.putOutcome(hash, { kind: 'cancelled', error: '分析已取消' })).toBe(false)
    expect(cache.size).toBe(0)
    expect(shouldCache({ kind: 'timeout', error: '分析超时' })).toBe(false)
    expect(shouldCache({ kind: 'cancelled', error: '分析已取消' })).toBe(false)
  })

  it('路径内容替换后按新哈希，不命中旧缓存', () => {
    const cache = new AnalyzeCache()
    const oldHash = contentHash(bytes('old-file'))
    const newHash = contentHash(bytes('new-file'))
    cache.putOutcome(oldHash, okOutcome)
    expect(cache.get(oldHash)).toEqual(ok)
    expect(cache.get(newHash)).toBeUndefined()
  })

  it('容量为 32 的 LRU，超出后淘汰最久未用条目', () => {
    const cache = new AnalyzeCache(32)
    expect(cache.maxEntries).toBe(32)
    const hashes: string[] = []
    for (let i = 0; i < 32; i += 1) {
      const hash = contentHash(bytes(`item-${i}`))
      hashes.push(hash)
      cache.putOutcome(hash, okOutcome)
    }
    expect(cache.size).toBe(32)
    cache.get(hashes[0])
    cache.putOutcome(contentHash(bytes('item-32')), okOutcome)
    expect(cache.size).toBe(32)
    expect(cache.get(hashes[0])).toEqual(ok)
    expect(cache.get(hashes[1])).toBeUndefined()
  })
})
