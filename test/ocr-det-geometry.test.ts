import { describe, expect, it } from 'vitest'
import { computeDetGeometry } from '../src/engine/ocr.ts'

describe('computeDetGeometry', () => {
  it('100×100 向上对齐到 32 且 padding 非负', () => {
    const geo = computeDetGeometry(100, 100)
    expect(geo.resizedW).toBeGreaterThanOrEqual(100)
    expect(geo.resizedH).toBeGreaterThanOrEqual(100)
    expect(geo.resizedW % 32).toBe(0)
    expect(geo.resizedH % 32).toBe(0)
    expect(geo.padX).toBeGreaterThanOrEqual(0)
    expect(geo.padY).toBeGreaterThanOrEqual(0)
    expect(geo.resizedW).toBeGreaterThanOrEqual(geo.actualW)
    expect(geo.resizedH).toBeGreaterThanOrEqual(geo.actualH)
  })

  it('801×600 对齐为 32 倍数且 padding 非负', () => {
    const geo = computeDetGeometry(801, 600)
    expect(geo.resizedW % 32).toBe(0)
    expect(geo.resizedH % 32).toBe(0)
    expect(geo.padX).toBeGreaterThanOrEqual(0)
    expect(geo.padY).toBeGreaterThanOrEqual(0)
    expect(geo.resizedW).toBeGreaterThanOrEqual(geo.actualW)
    expect(geo.resizedH).toBeGreaterThanOrEqual(geo.actualH)
  })
})
