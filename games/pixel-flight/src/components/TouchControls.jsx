import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const LAYOUT_KEY = 'gvy.flight-replica.touch-layout.v1'
const EDIT_EVENT = 'gvy-touch-layout-edit'
const EDGE_MARGIN = 6

const TOP_CONTROLS = '.flight-hud-toggle, .flight-toolbar, .flight-rank-toggle, .flight-corner-actions'

function measureLayout(controls) {
  const shell = controls.closest('.flight-shell')
  const reserved = [...shell.querySelectorAll(TOP_CONTROLS)].flatMap(el => [...el.getClientRects()])
  return { area: shell.getBoundingClientRect(), reserved }
}

function fitButton(button, { area, reserved }, desiredX = parseFloat(button.style.getPropertyValue('--flight-touch-x'))) {
  const rect = button.getBoundingClientRect()
  const transform = new DOMMatrixReadOnly(getComputedStyle(button).transform)
  const { m41: x, m42: y } = transform
  const minX = Math.ceil(area.left + EDGE_MARGIN - rect.left + x)
  const maxX = Math.floor(area.right - EDGE_MARGIN - rect.right + x)
  // Use the destination column. Reserving a whole row would push Boost
  // onto Missile on short screens, even when only the left toolbar is open.
  const left = rect.left - x + clamp(desiredX, minX, maxX)
  let top = area.top
  for (const item of reserved) {
    if (item.left < left + rect.width && item.right > left) top = Math.max(top, item.bottom)
  }
  const maxY = Math.floor(area.bottom - EDGE_MARGIN - rect.bottom + y)
  const minY = Math.min(maxY, Math.ceil(top + EDGE_MARGIN - rect.top + y))
  button.style.setProperty('--flight-touch-min-x', `${minX}px`)
  button.style.setProperty('--flight-touch-max-x', `${maxX}px`)
  button.style.setProperty('--flight-touch-min-y', `${minY}px`)
  button.style.setProperty('--flight-touch-max-y', `${maxY}px`)
  return { x, y, minX, maxX, minY, maxY }
}

function fitControls(controls, desiredX) {
  const layout = measureLayout(controls)
  for (const button of controls.querySelectorAll('[data-flight-layout-key]')) {
    fitButton(button, layout, desiredX)
  }
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

function clearDrag(drag) {
  const active = drag.current
  drag.current = null
  if (active?.button.hasPointerCapture(active.pointerId)) {
    active.button.releasePointerCapture(active.pointerId)
  }
}

function readLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null')
    if (saved?.version !== 1 || typeof saved.offsets !== 'object') return {}
    return Object.fromEntries(Object.entries(saved.offsets).filter(([, v]) =>
      Array.isArray(v) && v.length === 2 && v.every(n => Number.isFinite(n))))
  } catch { return {} }
}

export default function TouchControls({ disabled, armed, showHint, ammo, boosting, shooting, onDirection, onBoostDown, onBoostUp, onGunDown, onGunUp, onMissile, onView, onLoop }) {
  const consoleRef = useRef(null)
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
    const toggle = () => {
      clearDrag(drag)
      setEditing(on => !on)
    }
    window.addEventListener(EDIT_EVENT, toggle)
    return () => window.removeEventListener(EDIT_EVENT, toggle)
  }, [])
  useLayoutEffect(() => {
    const controls = consoleRef.current
    const shell = controls.closest('.flight-shell')
    // Clamp only what is drawn. Keep the saved position for when the player
    // returns to the window size at which they placed the button.
    const fit = () => fitControls(controls)
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(shell)
    observer.observe(controls)
    for (const element of shell.querySelectorAll(`[data-flight-layout-key], ${TOP_CONTROLS}`)) observer.observe(element)
    return () => {
      observer.disconnect()
      clearDrag(drag)
    }
  }, [armed, showHint])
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
    onPointerDown: e => {
      if (e.button !== 0 || e.currentTarget.disabled) return
      e.stopPropagation()
      e.preventDefault()
      action()
    },
    // Keyboard and assistive activation have no preceding pointer press.
    onClick: e => { if (e.detail === 0 && !e.currentTarget.disabled) action() },
  })

  const beginDrag = (id, e) => {
    e.stopPropagation(); e.preventDefault()
    if (e.button !== 0 || drag.current) return
    const button = e.currentTarget
    const { x, y } = fitButton(button, measureLayout(consoleRef.current))
    button.setPointerCapture(e.pointerId)
    drag.current = { id, button, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, x, y }
  }
  const moveDrag = e => {
    e.stopPropagation()
    const current = drag.current
    if (!current || current.pointerId !== e.pointerId) return
    const desiredX = Math.round(current.x + e.clientX - current.startX)
    const { minX, maxX, minY, maxY } = fitButton(current.button, measureLayout(consoleRef.current), desiredX)
    const x = clamp(desiredX, minX, maxX)
    const y = clamp(Math.round(current.y + e.clientY - current.startY), minY, maxY)
    setOffsets(all => ({ ...all, [current.id]: [x, y] }))
  }
  const endDrag = e => {
    e.stopPropagation()
    if (drag.current?.pointerId === e.pointerId) clearDrag(drag)
  }
  const spring = id => {
    const [x, y] = offsets[id] ?? [0, 0]
    return {
      'data-flight-layout-key': id,
      style: { '--flight-touch-x': `${x}px`, '--flight-touch-y': `${y}px` },
      ...(editing ? {
        onPointerDownCapture: e => beginDrag(id, e),
        onPointerMoveCapture: moveDrag,
        onPointerUpCapture: endDrag,
        onPointerCancelCapture: endDrag,
        onLostPointerCaptureCapture: endDrag,
        onClickCapture: e => { e.stopPropagation(); e.preventDefault() },
      } : {}),
    }
  }

  return <div ref={consoleRef} className="flight-touch-console" role="group" aria-label="掌机触控" data-editing={String(editing)} onPointerDown={stop} onPointerMove={stop} onPointerUp={stop}>
    {editing && <div className="flight-touch-editor" role="status">
      <span>拖动按钮调整位置</span>
      <button type="button" {...instant(() => { clearDrag(drag); fitControls(consoleRef.current, 0); setOffsets({}) })}>重置</button>
      <button type="button" {...instant(() => { clearDrag(drag); setEditing(false) })}>完成</button>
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
