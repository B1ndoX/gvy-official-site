export const RANKING_KEY = 'gvy.flight-replica.rankings.v1'
export const RANKED_RULES = ['crash', 'weapons', 'ammo', 'missiles', 'reload', 'enemies', 'foeFire', 'wingmen', 'slowMo']

export function topScores(records) {
  return records.filter(record =>
    record && typeof record.id === 'string' && Number.isSafeInteger(record.kills) &&
    record.kills > 0 && Number.isFinite(record.achievedAt)
  ).sort((a, b) => b.kills - a.kills || a.achievedAt - b.achievedAt).slice(0, 10)
}

export function readScores() {
  try {
    const records = JSON.parse(localStorage.getItem(RANKING_KEY) || '[]')
    return Array.isArray(records) ? topScores(records) : []
  } catch {
    return []
  }
}

export function saveScore(score) {
  const scores = topScores([...readScores().filter(record => record.id !== score.id), score])
  try { localStorage.setItem(RANKING_KEY, JSON.stringify(scores)) } catch { /* Play remains available. */ }
}

export function createSortieTracker({ onScore, onEnd }) {
  let previousDowned = 0
  let sortie = null
  return (downed, eligible, out) => {
    const gained = Math.max(0, downed - previousDowned)
    previousDowned = downed
    if (!eligible) {
      sortie = null
      return
    }
    if (out) {
      const completed = sortie
      sortie = null
      if (completed) onEnd(completed)
      return
    }
    if (!gained) return
    sortie = {
      id: sortie?.id ?? crypto.randomUUID(),
      kills: (sortie?.kills ?? 0) + gained,
      achievedAt: Date.now(),
    }
    onScore(sortie)
  }
}
