// Tests for the milestone views over estado.md.
import test from 'node:test'
import assert from 'node:assert/strict'
import { closedMilestones, openedMilestones } from './milestones.mjs'

test('closedMilestones keeps the line of the CERRADO in force', () => {
  const closed = closedMilestones('H7 ABIERTO 2026-12-04 10:00 e9b7c09\nH7 CERRADO 2026-12-04 15:13 fddd71f\n')
  assert.deepEqual([...closed], [['H7', 'H7 CERRADO 2026-12-04 15:13 fddd71f']])
})

test('closedMilestones: the last CERRADO wins after reopenings, and a reopened milestone does not count', () => {
  const closed = closedMilestones(
    [
      'H6 CERRADO 2026-12-01 10:00 3ec443c',
      'H6 REABIERTO 2026-12-01 11:00 5d53788',
      'H6 CERRADO 2026-12-02 10:00 e306e76',
      'H5 CERRADO 2026-12-01 10:00 aaaaaaa',
      'H5 REABIERTO 2026-12-01 11:00 bbbbbbb',
      'H8 ABIERTO 2026-12-04 15:13 1882137',
    ].join('\n'),
  )
  assert.equal(closed.get('H6'), 'H6 CERRADO 2026-12-02 10:00 e306e76')
  assert.equal(closed.has('H5'), false)
  assert.equal(closed.has('H8'), false)
})

test('closedMilestones accepts the pending-of-H0 note and ignores area lines and prose', () => {
  const closed = closedMilestones('H2C CERRADO (pendiente de H0: e2e) 2026-11-01 10:00 1111111\nBACKEND CERRADO 2026-10-01 10:00 abcdef0\nH1 loose text CERRADO\n', ['BACKEND'])
  assert.deepEqual([...closed.keys()], ['H2C'])
})

test('openedMilestones counts ABIERTO, REABIERTO and CERRADO, not area lines', () => {
  const opened = openedMilestones('H1 ABIERTO 2026-11-01 10:00 1111111\nH2 REABIERTO 2026-11-02 10:00 2222222\nH3 CERRADO 2026-11-03 10:00 3333333\nBACKEND CERRADO 2026-10-01 10:00 abcdef0\n', ['BACKEND'])
  assert.deepEqual([...opened].sort(), ['H1', 'H2', 'H3'])
})
