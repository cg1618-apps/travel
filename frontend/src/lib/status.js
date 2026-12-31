/**
 * One tap: 未打包 ⇄ 已打包. 不需打包 is set from the row menu, never by
 * tapping; tapping a 不需打包 row brings it back to 未打包.
 */
export function tapStatus(status) {
  return status === 'not_packed' ? 'packed' : 'not_packed'
}

/**
 * The same for Double Check: 未確認 ⇄ 確認. 不需確認 is set from the row menu,
 * and tapping it brings the item back to 未確認.
 */
export function tapCheck(state) {
  return state === 'needed' ? 'done' : 'needed'
}
