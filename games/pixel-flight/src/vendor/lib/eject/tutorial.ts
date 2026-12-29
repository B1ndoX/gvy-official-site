





/** what is flying the jet: a pointer and keys, fingers, a PlayStation controller, or another controller */




import { DEFAULT_BINDINGS, bindingLabel } from '../../../input/keybindings.js'

const STEPS = [
  { id: 'turn', group: 'Fly', drill: 'calm' },
  { id: 'climb', group: 'Fly', drill: 'calm' },
  { id: 'dive', group: 'Fly', drill: 'calm' },
  { id: 'thrust', group: 'Fly', drill: 'calm' },
  { id: 'view', group: 'Fly', drill: 'calm' },
  { id: 'roll', group: 'Tricks', drill: 'calm' },
  { id: 'backflip', group: 'Tricks', drill: 'calm' },
  { id: 'frontflip', group: 'Tricks', drill: 'calm' },
  { id: 'lock', group: 'Fight', drill: 'target' },
  { id: 'cannon', group: 'Fight', drill: 'target' },
  { id: 'missile', group: 'Fight', drill: 'target' },
  { id: 'dodge', group: 'Fight', drill: 'attack' },
  { id: 'counter', group: 'Fight', drill: 'attack' },
  { id: 'eject', group: 'Bail out', drill: 'calm' },
]

/** where the tutorial has got to, for the card on screen (null while it is not running) */














/** the words of a step, for whatever is flying the jet (stick: down climbs and up dives, like a flight stick) */
export function lessonWords(id, flyer, stick, view, bindings = DEFAULT_BINDINGS, buttons = true) {
  const pad = flyer === 'ps' || flyer === 'pad'
  const ps = flyer === 'ps'
  const touch = flyer === 'touch'
  const overhead = view === 'top'
  const gestures = touch && !buttons
  const altitudeControl = climb => {
    const up = climb !== stick
    if (!gestures) return `按住方向键“${up ? '上' : '下'}”。`
    if (overhead) return `请先开启虚拟按键，再按住方向键“${up ? '上' : '下'}”。`
    return `将手指拖到飞机${up ? '上方' : '下方'}并保持。`
  }
  const key = id => bindingLabel(bindings, id)
  const climbKey = key(stick ? 'down' : 'up')
  const diveKey = key(stick ? 'up' : 'down')
  const rollWith = pad ? (ps ? '按 ✕' : '按 A') : touch ? '轻点画面' : `按 ${key('rollLeft')} 或 ${key('rollRight')}`
  const missileWith = pad ? (ps ? '按 ○' : '按 B') : touch ? '点击 B“导弹”' : `点按鼠标右键或 ${key('missile')}`
  switch (id) {
    case 'turn':
      return {
        title: '转向',
        how: pad ? '左右移动左摇杆。' : gestures ? '左右拖动画面转向。' : touch ? '按住十字方向键左 / 右，也可斜向操纵。' : `移动鼠标转向，或按住 ${key('left')} / ${key('right')}。`,
      }
    case 'climb':
      return {
        title: '爬升',
        how: pad
          ? stick ? '向后拉摇杆。' : '向前推摇杆。'
          : touch
            ? altitudeControl(true)
            : overhead ? `按住 ${climbKey}；俯视模式下鼠标只控制转向。` : `将鼠标移到飞机${stick ? '下方' : '上方'}，或按住 ${climbKey}。`,
      }
    case 'dive':
      return {
        title: '俯冲',
        how:
          (pad
            ? stick ? '向前推摇杆。' : '向后拉摇杆。'
            : touch
              ? altitudeControl(false)
              : overhead ? `按住 ${diveKey}。` : `将鼠标移到飞机${stick ? '上方' : '下方'}，或按住 ${diveKey}。`) + ' 接近地面前及时改平。',
      }
    case 'thrust':
      return { title: '推进', how: pad ? `按住 ${ps ? 'R2' : 'RT'}，松开停止。` : touch ? '按住“推进”按钮开启推进，松开立即停止。' : `按住 ${key('boost')}，松开即停止推进。` }
    case 'view':
      return {
        title: '切换视角',
        how: `${pad ? `按 ${ps ? '△' : 'Y'}。` : touch ? '点击“视角”按钮。' : `按 ${key('view')}。`} 每次切换依次经过俯视、追尾和座舱视角。`,
      }
    case 'roll':
      return { title: '翻滚', how: pad ? `按 ${ps ? '✕' : 'A'}。` : touch ? '轻点画面。' : `按 ${key('rollLeft')} 向左翻滚，${key('rollRight')} 向右翻滚。` }
    case 'backflip':
      return {
        title: '后筋斗',
        how: `开启推进并持续最大爬升，直到翻转一周；也可用 ${pad ? (ps ? 'L1' : 'LB') : touch ? '“筋斗”按钮' : key('backflip')} 自动完成。`,
      }
    case 'frontflip':
      return {
        title: '前筋斗',
        how: `开启推进并持续最大俯冲，直到翻转一周。先预留足够高度。${touch ? '' : `也可用 ${pad ? (ps ? 'R1' : 'RB') : key('frontflip')} 自动完成。`}`,
      }
    case 'cannon':
      return { title: '机炮', how: `${pad ? `按住 ${ps ? '□' : 'X'}` : gestures ? '长按画面' : touch ? '按住 A“机炮”' : `按住鼠标左键或 ${key('fire')}`}开火。命中五次可击落敌机。` }
    case 'lock':
      return { title: '锁定目标', how: '训练靶机已出现在前方侧面。转向并将它保持在正前方，直到瞄准框变红。' }
    case 'missile':
      return { title: '发射导弹', how: `瞄准框变红后，${missileWith}，导弹将自动追踪靶机。` }
    case 'dodge':
      return { title: '闪避导弹', how: `敌机即将发射导弹。两个提示圆环重合时翻滚（${rollWith}）。训练中不会受伤。` }
    case 'counter':
      return { title: '三连反击', how: `再次闪避后立即${missileWith}，一次发射三枚反击导弹。` }
    case 'eject':
      return { title: '弹射救援', how: pad ? `松开 ${ps ? 'R2' : 'RT'}，${stick ? '前推' : '后拉'}左摇杆，持续俯冲撞地。` : touch ? `松开“推进”，按住方向键“${stick ? '上' : '下'}”俯冲撞地。` : `松开 ${key('boost')}，再按住 ${diveKey} 俯冲撞地，体验弹射救援。` }
  }
}



/**
 * `change` is told whenever what the card should show changes (null: the tutorial is over);
 * `chime` when a step has been done (2) or all of them (3).
 */
export function createTutorial(scene, tell) {
  let steps = []
  let at = -1 // the step it is on (-1: not running)
  let phase = 'do'
  let wait = 0 // seconds until it moves on
  let flyer = 'pointer'
  // how things stood when the step began, and what has been done in it since
  const base = { rolls: 0, back: 0, fwd: 0, rounds: 0, launched: 0, downed: 0, struck: 0, evades: 0, counters: 0 }
  let turned = 0
  let rose = 0
  let fell = 0
  let held = 0
  let lastYaw = 0
  let lastZ = 0
  let view0 = 'top'
  let bailed = false
  let hitT = 0 // seconds since a missile last got through
  let shown = ''

  const mark = () => {
    const d = scene.did
    base.rolls = d.rolls
    base.back = d.back
    base.fwd = d.fwd
    base.rounds = d.rounds
    base.launched = d.launched
    base.downed = d.downed
    base.struck = d.struck
    base.evades = d.evades
    base.counters = d.counters
  }
  const enter = (n) => {
    at = n
    phase = 'do'
    turned = 0
    rose = 0
    fell = 0
    held = 0
    bailed = false
    hitT = 99
    const d = scene.did
    lastYaw = d.yaw
    lastZ = d.z
    view0 = scene.view
    scene.drill(steps[n].drill)
  }
  const next = () => {
    if (at + 1 < steps.length) enter(at + 1)
    else {
      // that was the last: the sky fills up again
      phase = 'end'
      wait = 4
      scene.drill('')
      tell.chime(3)
    }
  }
  const send = (progress, hint) => {
    const s = steps[at]
    const view = scene.view
    const p = Math.round(Math.min(1, Math.max(0, progress)) * 40) / 40
    const sig = `${at}|${phase}|${p}|${hint}|${view}`
    if (sig === shown) return
    shown = sig
    tell.change({ index: at, count: steps.length, id: s.id, group: s.group, phase, progress: p, hint, view })
  }
  const over = () => phase === 'end' // (asked through a function: the compiler loses track of it across next())
  const stop = () => {
    if (at < 0) return
    at = -1
    shown = ''
    scene.drill('')
    tell.change(null)
  }

  return {
    get on() { return at >= 0 },
    /** who is flying (it changes which things can be asked for, and a hint or two) */
    setFlyer(f) { flyer = f },
    /** begin, with the steps that can be done as things are set up: `armed` with weapons, `crash` with crashes on */
    start(o) {
      steps = STEPS.filter((s) => {
        if (s.group === 'Fight') return o.armed
        if (s.id === 'eject') return o.crash
        return true
      })
      shown = ''
      mark()
      enter(0)
      send(0, '')
    },
    stop,
    /** on to the next step without doing this one */
    skip() {
      if (at < 0 || phase === 'end') return
      mark()
      next()
      send(over() ? 1 : 0, '')
    },
    /** once a frame, with the time that has really passed */
    tick(dt) {
      if (at < 0) return
      const d = scene.did
      if (phase === 'end') {
        wait -= dt
        if (wait <= 0) stop()
        else send(1, '')
        return
      }
      if (phase === 'done') {
        wait -= dt
        if (wait <= 0) next()
        send(over() || phase === 'done' ? 1 : 0, '')
        return
      }
      const id = steps[at].id
      let progress = 0
      let hint = ''
      const turn = Math.atan2(Math.sin(d.yaw - lastYaw), Math.cos(d.yaw - lastYaw))
      const dz = d.z - lastZ
      lastYaw = d.yaw
      lastZ = d.z
      if (d.struck > base.struck) { base.struck = d.struck; hitT = 0 }
      hitT += dt
      const flat = '' // The mobile D-pad can control climb and dive in every camera view.
      if (d.out && id !== 'eject') hint = '救援飞机正在接近，请稍候。'
      else {
        switch (id) {
          case 'turn':
            if (d.hands && Math.abs(turn) < 0.5) turned += Math.abs(turn)
            progress = turned / 1.3
            break
          case 'climb':
            if (d.hands && dz > 0 && dz < 30) rose += dz
            progress = rose / 45
            hint = flat
            break
          case 'dive':
            if (d.hands && dz < 0 && dz > -30) fell -= dz
            progress = fell / 45
            hint = flat || (d.height < 50 ? '当前高度太低，请先爬升再俯冲。' : '')
            break
          case 'thrust':
            if (d.boost > 0.6) held += dt
            progress = held / 1.5
            break
          case 'view':
            progress = scene.view !== view0 ? 1 : 0
            break
          case 'roll':
            progress = d.rolls > base.rolls ? 1 : 0
            break
          case 'backflip':
            progress = d.back > base.back ? 1 : 0
            hint = flat
            break
          case 'frontflip':
            progress = d.fwd > base.fwd ? 1 : 0
            hint = flat || (d.height < 170 ? '请先爬升，为前筋斗预留足够高度。' : '')
            break
          case 'cannon':
            progress = (d.rounds - base.rounds) / 24
            hint = d.gunDry ? '机炮弹药耗尽，正在装填。' : ''
            break
          case 'lock':
            progress = d.lock
            hint = d.foe ? '' : '新的训练靶机正在接近。'
            break
          case 'missile':
            progress = d.downed > base.downed ? 1 : 0
            hint = !d.foe ? '新的训练靶机正在接近。' : d.missilesDry ? '导弹耗尽，正在装填。' : d.lock < 1 && d.launched === base.launched ? '请先锁定：将目标保持在前方，直到瞄准框变红。' : ''
            break
          case 'dodge':
            progress = d.evades > base.evades ? 1 : 0
            hint = d.threat < 90 ? '导弹来袭！两个提示圆环重合时翻滚。' : hitT < 3.5 ? '本次未能避开，下一枚导弹即将到来。' : '敌机正从后方接近。'
            break
          case 'counter':
            progress = d.counters > base.counters ? 1 : 0
            hint = d.counterOpen ? '就是现在，发射导弹！' : d.threat < 90 ? '导弹来袭，请先闪避。' : '等待下一枚来袭导弹。'
            break
          case 'eject':
            if (d.out) bailed = true
            progress = bailed ? (d.out ? 0.5 : 1) : 0
            hint = bailed ? '弹射成功，救援飞机正在接近。' : d.boost > 0.3 ? (flyer === 'touch' ? '松开“推进”按钮后再俯冲。' : flyer === 'pointer' ? '松开推进键，保持俯冲。' : '松开推进扳机，保持俯冲。') : ''
            break
        }
      }
      if (progress >= 1) {
        phase = 'done'
        wait = id === 'dodge' ? 0.3 : 1
        hint = ''
        mark() // (what is done from here on counts towards the next step: a counter fired at once, say)
        tell.chime(2)
      }
      send(progress, hint)
    },
  }
}
