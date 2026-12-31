import { describe, expect, it } from 'vitest'

import { tapCheck, tapStatus } from './status'

describe('tapStatus', () => {
  it('toggles between not packed and packed', () => {
    expect(tapStatus('not_packed')).toBe('packed')
    expect(tapStatus('packed')).toBe('not_packed')
  })
  it('brings no_need back to not packed rather than cycling through it', () => {
    expect(tapStatus('no_need')).toBe('not_packed')
  })
})

describe('tapCheck', () => {
  it('toggles between 未確認 and 確認, and brings 不需確認 back to 未確認', () => {
    expect(tapCheck('needed')).toBe('done')
    expect(tapCheck('done')).toBe('needed')
    expect(tapCheck('off')).toBe('needed')
  })
})
