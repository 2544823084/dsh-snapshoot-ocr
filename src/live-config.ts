import type { Config } from './config.ts'

export interface LiveConfig {
  get(): Config
  set(next: Config): void
  replaceGetter(getter: () => Config): void
}

export function createLiveConfig(initial: Config): LiveConfig {
  let current = initial
  let getter: (() => Config) | undefined
  return {
    get() {
      return getter ? getter() : current
    },
    set(next: Config) {
      current = next
      getter = undefined
    },
    replaceGetter(nextGetter: () => Config) {
      getter = nextGetter
    },
  }
}
