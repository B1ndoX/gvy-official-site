import { useMemo, useState } from 'react'
import { ACTIONS, actionLabel, keyLabel } from '../input/keybindings.js'

const CATEGORIES = [
  { id: 'controls', title: '操作与键位', sections: ['Helpers'], description: '点击键位后按下新按键，Esc 取消；退格 / Delete 清除。' },
  { id: 'flight', title: '飞行与辅助', sections: ['Flight'], description: '调整飞行手感、鼠标操纵与安全辅助。' },
  { id: 'visuals', title: '画面与镜头', sections: ['Camera', 'Sprite stack', 'Look', 'Effects'], description: '调整视角、像素画面与视觉效果。' },
  { id: 'audio', title: '声音', sections: ['Sound'], description: '调整音量与无线电，保留当前柔和清晰混音。' },
  { id: 'combat', title: '空战规则', sections: ['Combat'], description: '调整敌机、武器与装填等本地练习规则。' },
  { id: 'world', title: '世界与外观', sections: ['World', 'Jet colours'], description: '调整岛屿、天气氛围与飞机涂装。' },
]
const GROUPS = { Helpers: '屏幕辅助', Flight: '飞行参数', Camera: '镜头', 'Sprite stack': '像素模型', Look: '画面', Effects: '特效', Sound: '声音选项', Combat: '空战参数', World: '世界', 'Jet colours': '飞机涂装' }

export default function GameSettings({ sections, values, bindings, renderSetting, labelFor, capturing, bindingMessage, onCapture, onResetKeys, onResetCategory, onClose, onResetAll }) {
  const [category, setCategory] = useState('controls')
  const [query, setQuery] = useState('')
  const current = CATEGORIES.find(c => c.id === category)
  const search = query.trim().toLowerCase()
  const groups = useMemo(() => sections.filter(s => search || current.sections.includes(s.title)).map(s => ({ ...s, controls: s.controls.filter(c => (!c.visibleWhen || values[c.visibleWhen.prop] === c.visibleWhen.equals) && (!search || `${labelFor(c)} ${c.label} ${c.prop}`.toLowerCase().includes(search))) })).filter(s => s.controls.length), [sections, current, search, values, labelFor])
  const keys = ACTIONS.filter(a => !search || `${actionLabel(a, values.invertY)} ${a.id} ${bindings[a.id].map(keyLabel).join(' ')}`.toLowerCase().includes(search))
  const showBindings = (category === 'controls' || search) && keys.length > 0
  const resetCategory = () => onResetCategory(current.sections)
  const focusTrap = e => {
    if (e.key !== 'Tab') return
    const nodes = [...e.currentTarget.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex="0"]')].filter(n => n.getClientRects().length)
    if (e.shiftKey && document.activeElement === nodes[0]) { e.preventDefault(); nodes.at(-1)?.focus() }
    else if (!e.shiftKey && document.activeElement === nodes.at(-1)) { e.preventDefault(); nodes[0]?.focus() }
  }
  return <>
    <button className="game-settings-backdrop" type="button" aria-label="关闭游戏设置" tabIndex={-1} onClick={onClose} />
    <section id="flight-settings" className="game-settings" role="dialog" aria-modal="true" aria-labelledby="game-settings-title" onKeyDown={focusTrap}>
      <header className="game-settings-header"><div><h1 id="game-settings-title">游戏设置</h1><p>调整操控、画面与声音</p></div><button type="button" data-close-settings aria-label="关闭设置" onClick={onClose}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg></button></header>
      <div className="game-settings-body">
        <nav className="game-settings-nav" aria-label="设置分类">{CATEGORIES.map(c => <button key={c.id} type="button" aria-current={category === c.id ? 'page' : undefined} onClick={() => { setCategory(c.id); setQuery(''); onCapture(null) }}>{c.title}</button>)}</nav>
        <div className="game-settings-main">
          <div className="game-settings-heading"><div><h2>{search ? '搜索结果' : current.title}</h2><p>{search ? '搜索全部分类和键位' : current.description}</p></div><input type="search" aria-label="查找游戏设置" placeholder="搜索设置" value={query} onChange={e => setQuery(e.target.value)} /></div>
          <div className="game-settings-scroll" key={category}>
            {showBindings && <div className="game-keybindings">
              <div className="game-keybindings-head"><span>动作</span><span>主键位</span><span>备用键位</span></div>
              {keys.map(a => <div className="game-keybinding" data-action={a.id} key={a.id}><span>{actionLabel(a, values.invertY)}{a.id === 'fire' && <small>鼠标左键也可开火</small>}{a.id === 'missile' && <small>鼠标右键也可发射</small>}</span>{[0, 1].map(slot => <button key={slot} type="button" className={capturing?.action === a.id && capturing.slot === slot ? 'is-listening' : ''} aria-label={`修改${actionLabel(a, values.invertY)}${slot ? '备用' : '主'}键位`} onClick={() => onCapture({ action: a.id, slot })}>{capturing?.action === a.id && capturing.slot === slot ? '请按键…' : keyLabel(bindings[a.id][slot])}</button>)}</div>)}
              <p className="game-settings-tip">鼠标左键按住机炮、右键点按导弹；翻滚使用上方左右翻滚键。推进只需按住推进键，松开即停止；Esc 固定用于返回。</p>
              <p className="game-settings-tip">手机尺寸默认展开虚拟按键，其他尺寸默认隐藏；都可手动切换。十字键控制方向，按住 A 机炮，B 导弹，松开“推进”即停止。无需按钮也能拖动画面转向、按住画面射击，松开停火。</p>
            </div>}
            {bindingMessage && <p className="game-binding-message" role="status">{bindingMessage}</p>}
            {groups.map(group => <section className="game-setting-group" key={group.title}><h3>{GROUPS[group.title]}</h3>{group.controls.map(renderSetting)}</section>)}
            {!groups.length && !showBindings && <p className="game-settings-tip">没有找到对应设置。</p>}
          </div>
        </div>
      </div>
      <footer className="game-settings-footer"><div><span>设置自动保存 · 打开设置时暂停</span><button type="button" className="game-reset-all" onClick={onResetAll}>恢复游戏参数</button></div><div className="game-settings-actions"><button type="button" onClick={category === 'controls' ? onResetKeys : resetCategory}>{category === 'controls' ? '恢复默认键位' : '恢复此类默认'}</button><button type="button" className="game-settings-return" onClick={onClose}>返回游戏</button></div></footer>
    </section>
  </>
}
