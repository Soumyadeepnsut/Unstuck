import { describe, expect, it } from 'vitest'
import { STATES, VERSION } from '../src/index'

describe('core package surface', () => {
  it('exposes a semver version', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it('lists the five states in a stable order', () => {
    expect(STATES).toEqual(['blocked', 'searching', 'hesitating', 'agitated', 'idle'])
  })
})
