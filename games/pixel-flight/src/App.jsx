import { useEffect, useRef, useState } from 'react'
import FighterJetEject from './vendor/components/fighter-jet-eject.tsx'
import story from './story.json'
import './shell.css'
import GameSettings from './components/GameSettings.jsx'
import FlightLeaderboard from './components/FlightLeaderboard.jsx'
import { RANKED_RULES, readScores, saveScore } from './ranking.js'
import './components/game-settings.css'
import { ACTIONS, DEFAULT_BINDINGS, BINDINGS_STORAGE_KEY, initialBindings, cleanBindings, validCode, keyLabel, bindingLabel, actionLabel, matches } from './input/keybindings.js'

const STORAGE_KEY = 'gvy.flight-replica.settings.v2'
const LEGACY_STORAGE_KEY = 'gvy.flight-replica.settings.v1'
const SETTINGS_VERSION = 2
const VIRTUAL_PREFS_KEY = 'gvy.flight-replica.virtual-keys.v1'
const PHONE_QUERY = '(max-width: 600px) and (max-height: 1000px), (max-width: 1000px) and (max-height: 600px)'
function initialVirtualPrefs() {
  try { const p = JSON.parse(localStorage.getItem(VIRTUAL_PREFS_KEY) || 'null'); return p?.version === 1 ? Object.fromEntries(Object.entries(p.sizes || {}).filter(([k, v]) => ['phone', 'other'].includes(k) && typeof v === 'boolean')) : {} } catch { return {} }
}
const ORIGINAL = { ...story.values }
// User preferences override the original sound, axis and virtual-controls defaults.
const DEFAULT_VALUES = { ...ORIGINAL, volume: 0.5, effectsVolume: 0.38, invertY: false, touchControls: 'off', music: true, musicVolume: 0.3 }
const MIX_CONTROLS = [
  { prop: 'effectsVolume', label: '音效音量', control: 'slider', min: 0, max: 1, step: 0.01 },
  { prop: 'music', label: '战斗配乐', control: 'switch' },
  { prop: 'musicVolume', label: '配乐音量', control: 'slider', min: 0, max: 1, step: 0.01, visibleWhen: { prop: 'music', equals: true } },
]
const SECTIONS = story.sections.map(section => section.title === 'Sound' ? { ...section, controls: [...section.controls, ...MIX_CONTROLS] } : section)
const CONTROLS = SECTIONS.flatMap(section => section.controls)
const LABELS = {
  showHint: '教程与操作说明', touchControls: '虚拟按键', sound: '游戏声音', volume: '总音量', radio: '救援无线电',
  crash: '坠毁与弹射', speed: '巡航速度', boost: '推进倍率', agility: '转向灵敏度', bank: '侧倾角度',
  altitude: '起始高度', ceiling: '飞行高度上限', clearance: '离地安全距离', wingmen: '僚机数量',
  followPointer: '鼠标指向转向', invertY: '飞行摇杆（反向纵轴）', stunts: '自动特技', weapons: '武器',
  ammo: '机炮弹药', missiles: '导弹数量', reload: '装填时间', enemies: '敌机数量', foeFire: '敌机攻击',
  slowMo: '闪避慢动作', jetScale: '飞机大小', spread: '模型分层间距', pixelSize: '像素大小', intro: '叠层开场',
  view: '视角', transition: '视角过渡时间', cameraFollow: '俯视跟随转向', chaseDistance: '追尾距离',
  chaseAngle: '追尾俯仰角', chaseSize: '追尾飞机占比', ejectZoom: '弹射镜头特写', timeOfDay: '时间氛围',
  land: '岛屿覆盖', clouds: '云量', seed: '世界种子', shadow: '飞机阴影', bloom: '辉光', vivid: '色彩与对比度',
  vignette: '暗角', grain: '胶片颗粒', flameStyle: '推进尾焰', afterburner: '加力尾焰强度', trails: '翼尖尾迹',
  wake: '低空水面扰动', cloudCut: '穿云痕迹', flash: '爆炸闪光', shake: '爆炸震动',
  bodyColor: '机身颜色', accentColor: '涂装颜色', canopyColor: '座舱玻璃',
}
const OPTIONS = {
  auto: '自动', on: '开启', off: '关闭', top: '俯视', chase: '追尾', cockpit: '座舱',
  day: '白天', sunset: '日落', night: '夜晚', pixel: '像素', realistic: '平滑',
}

function cleanValues(input) {
  const values = { ...DEFAULT_VALUES }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return values
  for (const control of CONTROLS) {
    const value = input[control.prop]
    if (control.control === 'switch' && typeof value === 'boolean') values[control.prop] = value
    else if (control.control === 'segmented' && control.options.includes(value)) values[control.prop] = value
    else if (control.control === 'color' && typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) values[control.prop] = value
    else if (['number', 'slider'].includes(control.control) && typeof value === 'number' && Number.isFinite(value)) {
      values[control.prop] = Math.min(control.max ?? Infinity, Math.max(control.min ?? -Infinity, value))
    }
  }
  if (values.touchControls === 'auto') values.touchControls = 'off'
  return values
}

function initialValues() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    if (saved?.version === SETTINGS_VERSION && saved?.revision === 44) return cleanValues(saved.values)
    const legacy = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || 'null')
    if (legacy?.version === 1 && legacy?.revision === 44) {
      const migrated = cleanValues(legacy.values)
      return { ...migrated, volume: Math.min(migrated.volume, DEFAULT_VALUES.volume), invertY: false }
    }
  } catch { /* Storage may be unavailable; the original settings remain usable. */ }
  return { ...DEFAULT_VALUES }
}

function isTyping(target) {
  return target instanceof Element && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'))
}

function Icon({ name }) {
  const paths = {
    settings: <><path d="M4 7h16M4 17h16" /><path d="M8 4v6M16 14v6" /></>,
    pause: <><path d="M8 5v14M16 5v14" /></>,
    play: <path d="m9 5 11 7-11 7z" />,
    restart: <><path d="M4 10a8 8 0 1 1 .7 7" /><path d="M4 4v6h6" /></>,
    fullscreen: <><path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5" /></>,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    gamepad: <><path d="M7 7h10c3 0 5 10 3 11-1 1-4-3-5-3H9c-1 0-4 4-5 3-2-1 0-11 3-11Z" /><path d="M8 9v5M5.5 11.5h5M15.5 10v.1M18 12.5v.1" /></>,
    trophy: <><path d="M8 4h8v6a4 4 0 0 1-8 0V4Zm0 2H5v2a3 3 0 0 0 3 3m8-5h3v2a3 3 0 0 1-3 3m-4 3v5m-4 1h8" /></>,
  }
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>
}

function Setting({ control, value, onChange }) {
  const label = LABELS[control.prop] || control.label
  const inputId = `flight-setting-${control.prop}`
  const changeNumber = (event) => {
    if (event.target.value === '') return
    const next = Number(event.target.value)
    if (Number.isFinite(next)) onChange(Math.min(control.max ?? Infinity, Math.max(control.min ?? -Infinity, next)))
  }
  return <div className={`flight-setting flight-setting--${control.control}`} data-setting={control.prop} title={label}>
    <label className="flight-setting-label" htmlFor={control.control === 'segmented' ? undefined : inputId}>{label}</label>
    {control.control === 'switch' && <input id={inputId} className="flight-switch" type="checkbox" role="switch" checked={Boolean(value)} onChange={(event) => onChange(event.target.checked)} />}
    {control.control === 'segmented' && <div className="flight-segmented" role="group" aria-label={label}>
      {control.options.filter(option => control.prop !== 'touchControls' || option !== 'auto').map((option) => <button key={String(option)} type="button" aria-pressed={value === option} onClick={() => onChange(option)}>{OPTIONS[option] || String(option)}</button>)}
    </div>}
    {control.control === 'slider' && <div className="flight-range-row">
      <input id={inputId} type="range" min={control.min} max={control.max} step={control.step} value={value} onChange={changeNumber} />
      <input className="flight-number flight-range-number" type="number" aria-label={`${label}数值`} min={control.min} max={control.max} step={control.step} value={value} onChange={changeNumber} />
    </div>}
    {control.control === 'number' && <input id={inputId} className="flight-number" type="number" min={control.min} max={control.max} step={control.step ?? 1} value={value} onChange={changeNumber} />}
    {control.control === 'color' && <div className="flight-color-row"><input id={inputId} type="color" value={value} onChange={(event) => onChange(event.target.value)} /><span>{value.toUpperCase()}</span></div>}
  </div>
}

export default function App() {
  const [values, setValues] = useState(initialValues)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [leaderboardOpen, setLeaderboardOpen] = useState(false)
  const [completedSortie, setCompletedSortie] = useState(null)
  const [bindings, setBindings] = useState(initialBindings)
  const [capturing, setCapturing] = useState(null)
  const [bindingMessage, setBindingMessage] = useState('')
  const [phoneSize, setPhoneSize] = useState(() => matchMedia(PHONE_QUERY).matches)
  const [virtualPrefs, setVirtualPrefs] = useState(initialVirtualPrefs)
  const sizeClass = phoneSize ? 'phone' : 'other'
  const virtualOn = virtualPrefs[sizeClass] ?? phoneSize
  const visibleValues = { ...values, touchControls: virtualOn ? 'on' : 'off' }
  const [paused, setPaused] = useState(false)
  const [session, setSession] = useState(0)
  const [fullscreen, setFullscreen] = useState(false)
  const [notice, setNotice] = useState('')
  // Phones held sideways lose most of the screen to the toolbar and the view hint,
  // so those hide by default and a small button in the corner brings them back.
  const [touchLandscape, setTouchLandscape] = useState(false)
  const [hudOpen, setHudOpen] = useState(false)
  useEffect(() => {
    const mq = matchMedia('(pointer: coarse) and (orientation: landscape)')
    const update = () => setTouchLandscape(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  const ranked = RANKED_RULES.every(key => values[key] === DEFAULT_VALUES[key])
  const stopped = paused || settingsOpen || leaderboardOpen
  const rootRef = useRef(null)
  const stageRef = useRef(null)
  const settingsButtonRef = useRef(null)
  const continueButtonRef = useRef(null)

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: SETTINGS_VERSION, revision: 44, values })) }
    catch { /* Private browsing and quota limits do not prevent play. */ }
  }, [values])

  useEffect(() => {
    try { localStorage.setItem(BINDINGS_STORAGE_KEY, JSON.stringify({ version: 1, bindings })) } catch { /* Play remains available without storage. */ }
  }, [bindings])
  useEffect(() => {
    const mq = matchMedia(PHONE_QUERY)
    const resize = () => setPhoneSize(mq.matches)
    mq.addEventListener('change', resize)
    return () => mq.removeEventListener('change', resize)
  }, [])
  useEffect(() => {
    try { localStorage.setItem(VIRTUAL_PREFS_KEY, JSON.stringify({ version: 1, sizes: virtualPrefs })) } catch { /* Layout defaults remain available. */ }
  }, [virtualPrefs])

  useEffect(() => {
    const onFullscreen = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFullscreen)
    return () => document.removeEventListener('fullscreenchange', onFullscreen)
  }, [])

  useEffect(() => {
    const onKey = (event) => {
      if (leaderboardOpen) return
      if (capturing) {
        if (event.repeat) return
        if (event.metaKey || event.ctrlKey || event.altKey) return
        event.preventDefault()
        event.stopPropagation()
        if (event.code === 'Escape') { setCapturing(null); setBindingMessage('已取消改键'); return }
        const code = ['Backspace', 'Delete'].includes(event.code) ? '' : event.code
        if (code && !validCode(code)) { setBindingMessage('此按键保留给系统，请使用字母、数字、方向键或 Shift。'); return }
        const conflict = code && ACTIONS.find(a => bindings[a.id].some((k, slot) => k === code && !(a.id === capturing.action && slot === capturing.slot)))
        if (conflict) { setBindingMessage(`${keyLabel(code)} 已用于“${actionLabel(conflict, values.invertY)}”，请先更换该键位。`); return }
        setBindings(current => ({ ...current, [capturing.action]: current[capturing.action].map((k, slot) => slot === capturing.slot ? code : k) }))
        setCapturing(null)
        setBindingMessage(code ? `已设为 ${keyLabel(code)}，设置已保存。` : '已清除该键位。')
        return
      }
      if (settingsOpen) {
        if (event.code === 'Escape') { event.preventDefault(); event.stopPropagation(); setSettingsOpen(false) }
        return
      }
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return
      if (event.code === 'Escape' && settingsOpen) {
        event.preventDefault()
        event.stopPropagation()
        setSettingsOpen(false)
      } else if (matches(bindings, 'pause', event.code) || event.code === 'Escape') {
        // Intel and the original tutorial keep their own Escape-to-close behavior.
        if (event.code === 'Escape' && !paused && stageRef.current?.querySelector('[role="dialog"], [role="status"]')) return
        event.preventDefault()
        event.stopPropagation()
        setPaused((current) => !current)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [settingsOpen, leaderboardOpen, paused, bindings, capturing, values.invertY])

  useEffect(() => {
    if (!settingsOpen) return
    rootRef.current?.querySelector('[data-close-settings]')?.focus({ preventScroll: true })
    return () => settingsButtonRef.current?.focus({ preventScroll: true })
  }, [settingsOpen])

  useEffect(() => {
    if (paused && !settingsOpen) continueButtonRef.current?.focus({ preventScroll: true })
    else if (!settingsOpen) stageRef.current?.querySelector('[tabindex="0"]')?.focus({ preventScroll: true })
  }, [paused, settingsOpen, session])

  const change = (prop, next) => prop === 'touchControls' ? setVirtualPrefs(current => ({ ...current, [sizeClass]: next === 'on' })) : setValues(current => ({ ...current, [prop]: next }))
  const restart = () => { setSession((current) => current + 1); setPaused(false); setSettingsOpen(false) }
  const restoreDefaults = () => { setValues((current) => ({ ...DEFAULT_VALUES, volume: current.volume })); setVirtualPrefs({}); setSession((current) => current + 1) }
  const resetCategory = titles => setValues(current => ({ ...current, ...Object.fromEntries(SECTIONS.filter(s => titles.includes(s.title)).flatMap(s => s.controls.map(c => [c.prop, DEFAULT_VALUES[c.prop]]))) }))
  const closeSettings = () => { setSettingsOpen(false); setCapturing(null); setBindingMessage('') }
  const showSortie = (score) => {
    if (!readScores().some(record => record.id === score.id)) return
    setCompletedSortie(score)
    setLeaderboardOpen(true)
  }
  const closeRanking = () => {
    setLeaderboardOpen(false)
    setCompletedSortie(null)
  }
  const key = id => bindingLabel(bindings, id)
  const flightKeys = ['up', 'left', 'down', 'right'].map(key).join('')
  // Long press on the virtual-key toggle opens the draggable layout editor.
  const holdTimer = useRef(0)
  const holdFired = useRef(false)
  const virtualPress = () => ({
    onPointerDown: event => {
      if (event.button !== 0) return
      event.preventDefault()
      holdFired.current = false
      clearTimeout(holdTimer.current)
      holdTimer.current = setTimeout(() => {
        holdFired.current = true
        if (!virtualOn) change('touchControls', 'on')
        window.setTimeout(() => window.dispatchEvent(new Event('gvy-touch-layout-edit')), 60)
      }, 550)
    },
    onPointerUp: () => {
      clearTimeout(holdTimer.current)
      if (!holdFired.current) change('touchControls', virtualOn ? 'off' : 'on')
    },
    onPointerCancel: () => clearTimeout(holdTimer.current),
    onPointerLeave: () => clearTimeout(holdTimer.current),
    onContextMenu: event => event.preventDefault(),
    onClick: event => { if (event.detail === 0) change('touchControls', virtualOn ? 'off' : 'on') },
  })
  const pressAction = action => ({
    onPointerDown: event => { if (event.button !== 0) return; event.preventDefault(); action() },
    onClick: event => { if (event.detail === 0) action() },
  })
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else if (rootRef.current?.requestFullscreen) await rootRef.current.requestFullscreen()
      else setNotice('此浏览器暂不支持全屏，可横屏获得更大的视野。')
    } catch { setNotice('未能进入全屏，可以继续在当前窗口游玩。') }
  }
  const hudHidden = touchLandscape && !hudOpen
  return <main className="flight-shell" ref={rootRef} data-virtual-keys={virtualOn ? 'true' : 'false'} data-hud={touchLandscape ? (hudHidden ? 'hidden' : 'shown') : undefined}>
    {touchLandscape && <button type="button" className="flight-hud-toggle" aria-label={hudOpen ? '隐藏界面按钮' : '显示界面按钮'} aria-expanded={hudOpen} aria-controls="flight-toolbar" onClick={() => setHudOpen(open => !open)}><Icon name={hudOpen ? 'close' : 'settings'} /></button>}
    <div className="flight-stage" ref={stageRef} data-paused={String(stopped)}>
      <FighterJetEject key={session} {...visibleValues} bindings={bindings} paused={stopped} ranked={ranked} onSortieScore={saveScore} onSortieEnd={showSortie} />
    </div>
    <nav className="flight-toolbar" id="flight-toolbar" aria-label="飞行游戏工具">
      <button ref={settingsButtonRef} type="button" aria-label="设置" title="设置" aria-expanded={settingsOpen} aria-controls="flight-settings" className={settingsOpen ? 'is-active' : ''} {...pressAction(() => setSettingsOpen(open => !open))}><Icon name="settings" /><span>设置</span></button>
      <button type="button" aria-label={paused ? '继续' : '暂停'} aria-pressed={paused} title={`暂停 / 继续（${key('pause')}）`} {...pressAction(() => setPaused(current => !current))}><Icon name={paused ? 'play' : 'pause'} /><span>{paused ? '继续' : '暂停'}</span></button>
      <button type="button" aria-label="重开" title="重新开始" onClick={restart}><Icon name="restart" /><span>重开</span></button>
      <button type="button" className="flight-fullscreen-toggle" aria-label={fullscreen ? '退出' : '全屏'} title={fullscreen ? '退出全屏' : '全屏'} aria-pressed={fullscreen} onClick={toggleFullscreen}><Icon name="fullscreen" /><span>{fullscreen ? '退出' : '全屏'}</span></button>
      <button type="button" className="flight-virtual-toggle" aria-label="虚拟按键" title={virtualOn ? '长按自定义按键位置' : '展开虚拟按键（手机 / 平板）'} aria-pressed={virtualOn} {...virtualPress()}><Icon name="gamepad" /><span>虚拟按键</span></button>
      <button type="button" className="flight-rank-toggle" aria-label="排行榜" title="排行榜" aria-haspopup="dialog" onClick={() => { setSettingsOpen(false); setLeaderboardOpen(true) }}><Icon name="trophy" /><span>榜单</span></button>
    </nav>
    <div className="flight-controls-hint" aria-label="中文操作提示">
      <div className="flight-controls-keyboard">
        <span><kbd>{values.followPointer ? `鼠标/${flightKeys}` : flightKeys}</kbd> 飞行</span>
        <span><kbd>{key('boost')}</kbd> 推进</span><span><kbd>{key('rollLeft')}/{key('rollRight')}</kbd> 左右翻滚</span>
        <span><kbd>{key('view')}</kbd> 视角</span><span><kbd>左键/{key('fire')}</kbd> 机炮</span><span><kbd>右键/{key('missile')}</kbd> 导弹</span>
        <span><kbd>{key('backflip')}/{key('frontflip')}</kbd> 筋斗</span><span><kbd>{key('pause')}</kbd> 暂停</span>
      </div>
      <div className="flight-controls-touch">
        {virtualOn ? <><span><kbd>十字键</kbd> 飞行</span><span><kbd>按住 A</kbd> 机炮</span><span><kbd>B</kbd> 导弹</span><span><kbd>按住推进</kbd> 松开停止</span></> : <span>拖动方向 · 按住画面射击 · 可手动展开“虚拟按键”</span>}
      </div>
    </div>
    {notice && <div className="flight-notice" role="status"><span>{notice}</span><button type="button" aria-label="关闭提示" onClick={() => setNotice('')}><Icon name="close" /></button></div>}
    {paused && <div className="flight-pause" role="dialog" aria-label="游戏已暂停">
      <div className="flight-pause-card"><h1>飞行已暂停</h1><p>画面和当前进度已保留</p><button ref={continueButtonRef} type="button" onClick={() => setPaused(false)}><Icon name="play" />继续飞行</button><small>按 {key('pause')} 或 Esc 继续</small></div>
    </div>}
    {settingsOpen && <GameSettings
      sections={SECTIONS} values={visibleValues} bindings={bindings}
      labelFor={control => LABELS[control.prop] || control.label}
      renderSetting={control => <Setting key={control.prop} control={control} value={visibleValues[control.prop]} onChange={next => change(control.prop, next)} />}
      capturing={capturing} bindingMessage={bindingMessage}
      onCapture={next => { setCapturing(next); setBindingMessage(next ? '请按下新按键，Esc 取消。' : '') }}
      onResetKeys={() => { setBindings(cleanBindings(DEFAULT_BINDINGS)); setCapturing(null); setBindingMessage('已恢复默认键位。') }}
      onResetCategory={resetCategory} onResetAll={restoreDefaults} onClose={closeSettings}
    />}
    {leaderboardOpen && <FlightLeaderboard ranked={ranked} sortie={completedSortie} onClose={closeRanking} />}
  </main>
}
