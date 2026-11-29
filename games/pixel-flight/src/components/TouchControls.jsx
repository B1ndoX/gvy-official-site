import { useEffect, useRef, useState } from 'react'

const LAYOUT_KEY = 'gvy.flight-replica.touch-layout.v1'
const EDIT_EVENT = 'gvy-touch-layout-edit'

function readLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null')
    if (saved?.version !== 1 || typeof saved.offsets !== 'object') return {}
    return Object.fromEntries(Object.entries(saved.offsets).filter(([, v]) =>
      Array.isArray(v) && v.length === 2 && v.every(n => Number.isFinite(n))))
  } catch { return {} }
}

export default function TouchControls({ disabled, armed, ammo, boosting, shooting, onDirection, onBoostDown, onBoostUp, onGunDown, onGunUp, onMissile, onView, onLoop }) {
  const dpad = useRef(null)
  const pointer = useRef(null)
  const [direction, setDirection] = useState([0, 0])
  const [editing, setEditing] = useState(false)
  const [offsets, setOffsets] = useState(readLayout)
  const drag = useRef(null)
  const release = () => { pointer.current = null; setDirection([0, 0]); onDirection(0, 0) }
  useEffect(() => { if (disabled) release() }, [disabled])
  useEffect(() => {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, offsets })) } catch { /* Private browsing. */ }
  }, [offsets])
  useEffect(() => {
    const toggle = () => setEditing(on => !on)
    window.addEventListener(EDIT_EVENT, toggle)
    return () => window.removeEventListener(EDIT_EVENT, toggle)
  }, [])
  const move = e => {
    if (pointer.current !== e.pointerId || disabled) return
    e.stopPropagation()
    const r = dpad.current.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5
    const dx = Math.abs(x) > .17 ? Math.sign(x) : 0, dy = Math.abs(y) > .17 ? -Math.sign(y) : 0
    setDirection([dx, dy]); onDirection(dx, dy)
  }
  const down = e => {
    e.stopPropagation(); e.preventDefault()
    if (disabled || pointer.current !== null) return
    pointer.current = e.pointerId
    e.currentTarget.setPointerCapture(e.pointerId)
    move(e)
  }
  const up = e => { e.stopPropagation(); if (pointer.current === e.pointerId) release() }
  const stop = e => e.stopPropagation()
  const instant = action => ({
    onPointerDown: e => { e.stopPropagation(); e.preventDefault(); if (!disabled) action() },
    onClick: e => { if (e.detail === 0 && !disabled) action() },
  })

  const beginDrag = (id, e) => {
    if (!editing) return
    e.stopPropagation(); e.preventDefault()
    const el = e.currentTarget
    drag.current = { id, el, startX: e.clientX, startY: e.clientY, base: offsets[id] || [0, 0], rect: el.getBoundingClientRect() }
    el.setPointerCapture?.(e.pointerId)
  }
  const moveDrag = e => {
    const current = drag.current
    if (!current) return
    e.stopPropagation()
    const shell = current.el.closest('.flight-shell')?.getBoundingClientRect()
    if (!shell) return
    // Keep the button inside the play area, but let it travel the whole screen.
    const margin = 6
    const left = current.rect.left - current.base[0]
    const right = current.rect.right - current.base[0]
    const top = current.rect.top - current.base[1]
    const bottom = current.rect.bottom - current.base[1]
    const x = Math.max(shell.left + margin - left, Math.min(shell.right - margin - right, current.base[0] + e.clientX - current.startX))
    const y = Math.max(shell.top + margin - top, Math.min(shell.bottom - margin - bottom, current.base[1] + e.clientY - current.startY))
    setOffsets(all => ({ ...all, [current.id]: [Math.round(x), Math.round(y)] }))
  }
  const endDrag = e => { if (drag.current) e.stopPropagation(); drag.current = null }
  const spring = (id, extra = {}) => ({
    style: { transform: `translate(${(offsets[id] || [0, 0])[0]}px, ${(offsets[id] || [0, 0])[1]}px)`, ...(editing ? { outline: '1px dashed #a5d9f3aa', outlineOffset: '2px', touchAction: 'none' } : {}), ...extra },
    ...(editing ? {
      onPointerDownCapture: e => beginDrag(id, e),
      onPointerMoveCapture: moveDrag,
      onPointerUpCapture: endDrag,
      onPointerCancelCapture: endDrag,
    } : {}),
  })

  return <div className="flight-touch-console" role="group" aria-label="掌机触控" data-editing={String(editing)} onPointerDown={stop} onPointerMove={stop} onPointerUp={stop}>
    {editing && <div className="flight-touch-editor" role="status">
      <span>拖动按钮调整位置</span>
      <button type="button" onClick={() => setOffsets({})}>重置</button>
      <button type="button" onClick={() => setEditing(false)}>完成</button>
    </div>}
    <div ref={dpad} className="flight-dpad" role="group" aria-label="十字方向键" {...spring('dpad')} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onContextMenu={e => e.preventDefault()}>
      <svg className="flight-dpad-plate" viewBox="0 0 120 120" aria-hidden="true"><polygon points="40,2 80,2 80,40 118,40 118,80 80,80 80,118 40,118 40,80 2,80 2,40 40,40" /></svg>
      {[[0, 1, '上', 'up'], [-1, 0, '左', 'left'], [1, 0, '右', 'right'], [0, -1, '下', 'down']].map(([x, y, label, name]) => <button key={name} type="button" tabIndex={-1} aria-label={`方向${label}`} aria-pressed={(x ? direction[0] === x : direction[1] === y)} className={`flight-dpad-${name}`} disabled={disabled}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3 14 12H2Z" /></svg></button>)}
      <span className="flight-dpad-center" aria-hidden="true" />
    </div>
    <div className="flight-touch-system">
      <button type="button" {...spring('view')} {...instant(onView)} disabled={disabled}>视角</button>
      <button type="button" {...spring('loop')} {...instant(onLoop)} disabled={disabled}>筋斗</button>
    </div>
    <div className="flight-touch-actions">
      <button type="button" className="flight-touch-boost" {...spring('boost')} aria-label="推进，按住开启，松开停止" aria-pressed={boosting} disabled={disabled} onPointerDown={onBoostDown} onPointerUp={onBoostUp} onPointerCancel={onBoostUp} onLostPointerCapture={onBoostUp} onContextMenu={e => e.preventDefault()}>按住推进</button>
      {armed && <>
        <button type="button" className="flight-face flight-face-a" {...spring('gun')} aria-label={`机炮，按住开火，剩余${ammo.rounds}发`} aria-pressed={shooting} disabled={disabled} onPointerDown={onGunDown} onPointerUp={onGunUp} onPointerCancel={onGunUp} onLostPointerCapture={onGunUp} onContextMenu={e => e.preventDefault()}><b>A</b><span>机炮</span><small>{ammo.gunLoad > 0 ? '装填' : ammo.roundsMax > 0 ? ammo.rounds : '∞'}</small></button>
        <button type="button" className="flight-face flight-face-b" {...spring('missile')} aria-label={`导弹，点击发射，剩余${ammo.missiles}枚`} disabled={disabled} onPointerDown={onMissile} onPointerUp={stop} onContextMenu={e => e.preventDefault()}><b>B</b><span>导弹</span><small>{ammo.missileLoad > 0 ? '装填' : ammo.missilesMax > 0 ? ammo.missiles : '∞'}</small></button>
      </>}
    </div>
  </div>
}
