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

function sortieId() {
  if (crypto.randomUUID) return crypto.randomUUID()
  // HTTP LAN previews have getRandomValues but no secure-context randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return Array.from(bytes, (byte, i) =>
    ([4, 6, 8, 10].includes(i) ? '-' : '') + byte.toString(16).padStart(2, '0')
  ).join('')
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
      id: sortie?.id ?? sortieId(),
      kills: (sortie?.kills ?? 0) + gained,
      achievedAt: Date.now(),
    }
    onScore(sortie)
  }
}
