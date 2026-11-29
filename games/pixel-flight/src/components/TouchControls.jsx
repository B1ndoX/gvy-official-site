import { useEffect, useRef, useState } from 'react'

export default function TouchControls({ disabled, armed, ammo, boosting, shooting, onDirection, onBoostDown, onBoostUp, onGunDown, onGunUp, onMissile, onView, onLoop }) {
  const dpad = useRef(null)
  const pointer = useRef(null)
  const [direction, setDirection] = useState([0, 0])
  const release = () => { pointer.current = null; setDirection([0, 0]); onDirection(0, 0) }
  useEffect(() => { if (disabled) release() }, [disabled])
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
  return <div className="flight-touch-console" role="group" aria-label="掌机触控" onPointerDown={stop} onPointerMove={stop} onPointerUp={stop}>
    <div ref={dpad} className="flight-dpad" role="group" aria-label="十字方向键" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onContextMenu={e => e.preventDefault()}>
      <svg className="flight-dpad-plate" viewBox="0 0 120 120" aria-hidden="true"><polygon points="40,2 80,2 80,40 118,40 118,80 80,80 80,118 40,118 40,80 2,80 2,40 40,40" /></svg>
      {[[0, 1, '上', 'up'], [-1, 0, '左', 'left'], [1, 0, '右', 'right'], [0, -1, '下', 'down']].map(([x, y, label, name]) => <button key={name} type="button" tabIndex={-1} aria-label={`方向${label}`} aria-pressed={(x ? direction[0] === x : direction[1] === y)} className={`flight-dpad-${name}`} disabled={disabled}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3 14 12H2Z" /></svg></button>)}
      <span className="flight-dpad-center" aria-hidden="true" />
    </div>
    <div className="flight-touch-actions">
      <button type="button" className="flight-touch-loop" {...instant(onLoop)} disabled={disabled}>筋斗</button>
      <button type="button" className="flight-touch-view" {...instant(onView)} disabled={disabled}>视角</button>
      <button type="button" className="flight-touch-boost" aria-label="推进，按住开启，松开停止" aria-pressed={boosting} disabled={disabled} onPointerDown={onBoostDown} onPointerUp={onBoostUp} onPointerCancel={onBoostUp} onLostPointerCapture={onBoostUp} onContextMenu={e => e.preventDefault()}>按住推进</button>
      {armed && <>
        <button type="button" className="flight-face flight-face-a" aria-label={`机炮，按住开火，剩余${ammo.rounds}发`} aria-pressed={shooting} disabled={disabled} onPointerDown={onGunDown} onPointerUp={onGunUp} onPointerCancel={onGunUp} onLostPointerCapture={onGunUp} onContextMenu={e => e.preventDefault()}><b>A</b><span>机炮</span><small>{ammo.gunLoad > 0 ? '装填' : ammo.roundsMax > 0 ? ammo.rounds : '∞'}</small></button>
        <button type="button" className="flight-face flight-face-b" aria-label={`导弹，点击发射，剩余${ammo.missiles}枚`} disabled={disabled} onPointerDown={onMissile} onPointerUp={stop} onContextMenu={e => e.preventDefault()}><b>B</b><span>导弹</span><small>{ammo.missileLoad > 0 ? '装填' : ammo.missilesMax > 0 ? ammo.missiles : '∞'}</small></button>
      </>}
    </div>
  </div>
}
