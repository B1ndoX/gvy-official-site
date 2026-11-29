import { useEffect, useRef, useState } from 'react'
import { readScores, saveScore, topScores } from '../ranking.js'

const endpoint = '/api/flight-leaderboard'
const date = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

export default function FlightLeaderboard({ ranked, sortie, onClose }) {
  const dialog = useRef(null)
  const request = useRef(null)
  const [local] = useState(readScores)
  const [shared, setShared] = useState(null)
  const [panel, setPanel] = useState('local')
  const [pilot, setPilot] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const best = local[0]

  useEffect(() => {
    const element = dialog.current
    element.showModal()
    if (sortie) void sync()
    return () => { request.current?.abort(); element.close() }
  }, [])

  async function sync(score) {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setStatus(score ? '正在提交…' : '正在读取总排行榜…')
    try {
      const options = { cache: 'no-store', signal: controller.signal }
      if (score) {
        options.method = 'POST'
        options.headers = { 'Content-Type': 'application/json' }
        options.body = JSON.stringify(score)
      }
      const response = await fetch(endpoint, options)
      if (!response.ok) throw new Error('Leaderboard request failed')
      const { scores } = await response.json()
      if (!Array.isArray(scores)) throw new Error('Invalid leaderboard')
      setShared(topScores(scores))
      if (score) setSubmitted(true)
      setStatus(score ? '战绩已提交。' : '')
    } catch {
      if (!controller.signal.aborted) setStatus(score ? '暂时无法提交，请稍后重试。' : '当前入口未连接总排行榜。')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  const openShared = () => {
    setPanel('shared')
    void sync()
  }
  const submit = (event) => {
    event.preventDefault()
    if (best && pilot.trim() && !busy) void sync({ ...best, pilot: pilot.trim() })
  }
  const registerSortie = (event) => {
    event.preventDefault()
    if (!pilot.trim()) return
    saveScore({ ...sortie, pilot: pilot.trim() })
    onClose()
  }
  const shareSortie = () => {
    if (!pilot.trim() || busy) return
    const score = { ...sortie, pilot: pilot.trim() }
    saveScore(score)
    void sync(score)
  }
  const entries = panel === 'local' ? local : shared ?? []

  return <dialog ref={dialog} className="flight-rank" aria-labelledby="flight-rank-title" onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === dialog.current) onClose() }}>
    <section className="flight-rank-panel">
      <header><h2 id="flight-rank-title">{sortie ? '出击结束' : '飞行排行榜'}</h2><button type="button" className="flight-rank-close" aria-label={sortie ? '继续飞行' : '关闭排行榜'} onClick={onClose}>×</button></header>
      {sortie ? <>
        <p className="flight-sortie-score">本次击落 <strong>{sortie.kills}</strong> 架敌机</p>
        <p>进入最佳纪录前十。可以留下呼号，也可以跳过。</p>
        {!submitted && <form onSubmit={registerSortie}>
          <label htmlFor="flight-pilot">呼号</label>
          <input id="flight-pilot" value={pilot} onChange={e => setPilot(e.target.value)} maxLength={24} required autoComplete="off" autoFocus />
          <button type="submit" disabled={!pilot.trim() || busy}>登记本机</button>
        </form>}
        <div className="flight-sortie-actions">
          <button type="button" onClick={onClose}>{submitted ? '继续救援' : '跳过并继续'}</button>
          {shared && !submitted && <button type="button" disabled={!pilot.trim() || busy} onClick={shareSortie}>提交总排行榜</button>}
        </div>
        <p role="status">{status}</p>
      </> : <>
      <div className="flight-rank-tabs" aria-label="榜单来源">
        <button type="button" aria-pressed={panel === 'local'} onClick={() => setPanel('local')}>最佳纪录</button>
        <button type="button" aria-pressed={panel === 'shared'} onClick={openShared}>总排行榜</button>
      </div>
      {panel === 'local' && <p>{ranked ? '按单次出击的击落数排名。教学和自定义空战规则不计入。' : '当前为空战练习设置，恢复默认空战规则后可记录战绩。'}</p>}
      {panel === 'shared' && <p role="status">{status}</p>}
      {entries.length > 0 ? <table>
        <thead><tr><th scope="col">排名</th><th scope="col">{panel === 'local' ? '呼号或时间' : '呼号'}</th><th scope="col">击落</th></tr></thead>
        <tbody>{entries.map((score, index) => <tr key={score.id}><td>{index + 1}</td><td>{score.pilot || date.format(score.achievedAt)}</td><td>{score.kills}</td></tr>)}</tbody>
      </table> : (panel === 'local' || shared) && <p className="flight-rank-empty">{panel === 'local' ? '完成一次击落即可入榜。' : '还没有提交的战绩。'}</p>}
      {panel === 'shared' && shared && best && <form onSubmit={submit}>
        <label htmlFor="flight-pilot">呼号</label>
        <input id="flight-pilot" value={pilot} onChange={e => setPilot(e.target.value)} maxLength={24} required autoComplete="off" />
        <button type="submit" disabled={busy || !pilot.trim()}>提交最佳纪录</button>
      </form>}
      </>}
    </section>
  </dialog>
}
