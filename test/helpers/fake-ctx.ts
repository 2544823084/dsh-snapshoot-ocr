import type { ReadImageDefinition } from '../../src/tools/read-image.ts'

export function createFakeToolsCtx() {
  const registry = new Map<string, ReadImageDefinition>()
  const ctx = {
    on: () => {},
    middleware: () => {},
    tools: {
      register(def: ReadImageDefinition) {
        registry.set(def.name, def)
        return () => registry.delete(def.name)
      },
    },
  }
  return { ctx, registry }
}
