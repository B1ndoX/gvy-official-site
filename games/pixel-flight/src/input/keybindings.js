export const BINDINGS_STORAGE_KEY = 'gvy.flight-replica.bindings.v1'
export const ACTIONS = [
  { id: 'left', label: '飞行向左', keys: ['KeyA', 'ArrowLeft'] },
  { id: 'right', label: '飞行向右', keys: ['KeyD', 'ArrowRight'] },
  { id: 'up', label: '抬头', keys: ['KeyW', 'ArrowUp'] },
  { id: 'down', label: '低头', keys: ['KeyS', 'ArrowDown'] },
  { id: 'boost', label: '推进（按住）', keys: ['ShiftLeft', 'ShiftRight'] },
  { id: 'rollLeft', label: '向左翻滚', keys: ['KeyQ', ''] },
  { id: 'rollRight', label: '向右翻滚', keys: ['KeyE', ''] },
  { id: 'backflip', label: '后筋斗', keys: ['Space', ''] },
  { id: 'frontflip', label: '前筋斗', keys: ['KeyG', ''] },
  { id: 'view', label: '切换视角', keys: ['KeyF', ''] },
  { id: 'fire', label: '机炮（按住）', keys: ['KeyJ', ''] },
  { id: 'missile', label: '发射导弹', keys: ['KeyM', ''] },
  { id: 'pause', label: '暂停 / 继续', keys: ['KeyP', ''] },
  { id: 'intel', label: '操作说明', keys: ['KeyI', ''] },
  { id: 'tutorial', label: '开始 / 结束教学', keys: ['KeyT', ''] },
  { id: 'skip', label: '跳过教学本课', keys: ['Enter', ''] },
]
export const DEFAULT_BINDINGS = Object.fromEntries(ACTIONS.map(a => [a.id, a.keys]))
export const validCode = code => /^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Shift(Left|Right)|Space|Enter|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash)$/.test(code)
export function cleanBindings(value) {
  const used = new Set()
  const result = {}
  // Saved actions get first choice: new defaults must not steal an existing custom Q/E.
  const saved = ACTIONS.filter(a => Array.isArray(value?.[a.id]))
  const missing = ACTIONS.filter(a => !Array.isArray(value?.[a.id]))
  for (const a of [...saved, ...missing]) {
    const keys = Array.isArray(value?.[a.id]) ? value[a.id] : a.keys
    result[a.id] = [0, 1].map(i => {
      const code = keys[i] || ''
      if (!validCode(code) || used.has(code)) return ''
      used.add(code)
      return code
    })
  }
  return result
}
export function initialBindings() {
  try { const saved = JSON.parse(localStorage.getItem(BINDINGS_STORAGE_KEY) || 'null'); if (saved?.version === 1) return cleanBindings(saved.bindings) } catch { /* Defaults work without storage. */ }
  return cleanBindings(DEFAULT_BINDINGS)
}
export function keyLabel(code) {
  if (!code) return '—'
  const names = { Space: '空格', Enter: '回车', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftLeft: '左 Shift', ShiftRight: '右 Shift', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/' }
  return names[code] || code.replace(/^Key|^Digit/, '')
}
export const matches = (bindings, action, code) => Boolean(code && bindings[action]?.includes(code))
export function bindingLabel(bindings = DEFAULT_BINDINGS, action, all = false) {
  const codes = bindings[action]?.filter(Boolean) || []
  if (action === 'boost' && codes.includes('ShiftLeft') && codes.includes('ShiftRight')) return 'Shift'
  return codes.length ? (all ? codes : codes.slice(0, 1)).map(keyLabel).join(' / ') : '未绑定'
}
export function actionLabel(action, inverted = false) {
  if (action.id === 'up') return inverted ? '低头' : '抬头'
  if (action.id === 'down') return inverted ? '抬头' : '低头'
  return action.label
}
