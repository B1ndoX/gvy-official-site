// The scene's sound. Four beds that never stop (the engine, its afterburner, open air, the
// dive warning) are mixed from how things stand each frame; everything that happens once (the
// seat firing, the crash, the parachute, the canopy shutting …) is a sound played on top.
// The recordings were made with tools/gen-sounds.mjs.
// Local listening mix: selected CC0 cues and separate music/effects levels.
//
// A browser lets a page make sound only once it has been clicked or a key pressed, so nothing
// is loaded or played until unlock() is called from such a moment.
import engineUrl from '../../assets/sounds/engine.mp3'
import afterburnerUrl from '../../assets/sounds/kenney-boost.mp3'
import manualThrustUrl from '../../assets/sounds/kenney-manual-thrust.mp3'
import windUrl from '../../assets/sounds/wind.mp3'
import alarmUrl from '../../assets/sounds/flight-altitude-cue.mp3'
import rollUrl from '../../assets/sounds/kenney-roll.mp3'
import ejectUrl from '../../assets/sounds/kenney-eject.mp3'
import explosionUrl from '../../assets/sounds/explosion.mp3'
import splashUrl from '../../assets/sounds/splash.mp3'
import chuteUrl from '../../assets/sounds/chute.mp3'
import flybyUrl from '../../assets/sounds/kenney-rescue-approach.mp3'
import seatUrl from '../../assets/sounds/kenney-rescue-seat.mp3'
import canopyUrl from '../../assets/sounds/kenney-rescue-canopy.mp3'
import kickUrl from '../../assets/sounds/kenney-rescue-thrust.mp3'
import swishUrl from '../../assets/sounds/swish.mp3'
import wakeUrl from '../../assets/sounds/wake.mp3'
import gunUrl from '../../assets/sounds/flight-cannon.mp3'
import missileUrl from '../../assets/sounds/kenney-missile.mp3'
import blastUrl from '../../assets/sounds/blast.mp3'
import guntailUrl from '../../assets/sounds/flight-cannon-tail.mp3'
import hitUrl from '../../assets/sounds/hit.mp3'
import cloudUrl from '../../assets/sounds/cloud.mp3'
import slowmoUrl from '../../assets/sounds/slowmo.mp3'
import emptyUrl from '../../assets/sounds/empty.mp3'
import reloadUrl from '../../assets/sounds/reload.mp3'
import radioIn1 from '../../assets/sounds/radio-in1.mp3'
import radioIn2 from '../../assets/sounds/radio-in2.mp3'
import radioIn3 from '../../assets/sounds/radio-in3.mp3'
import radioOut1 from '../../assets/sounds/radio-out1.mp3'
import radioOut2 from '../../assets/sounds/radio-out2.mp3'
import radioOut3 from '../../assets/sounds/radio-out3.mp3'
import musicUrl from '../../assets/sounds/space-battle.mp3'

/** how things stand, as the scene reports it (see its `audio`) */


const BEDS = {
  engine: engineUrl,
  afterburner: afterburnerUrl,
  manualThrust: manualThrustUrl,
  wind: windUrl,
  alarm: alarmUrl,
  wake: wakeUrl,
  gun: gunUrl,
}
// each one-off sound: its recordings (one is picked each time), and how loud it is played
const SHOTS = {
  roll: [[rollUrl], 0.34],
  eject: [[ejectUrl], 0.42],
  explosion: [[explosionUrl], 0.32],
  splash: [[splashUrl], 0.34],
  chute: [[chuteUrl], 0.38],
  flyby: [[flybyUrl], 0.39],
  seat: [[seatUrl], 0.39],
  canopy: [[canopyUrl], 0.4],
  kick: [[kickUrl], 0.42],
  swish: [[swishUrl], 0.22],
  missile: [[missileUrl], 0.30],
  blast: [[blastUrl], 0.38],
  kill: [[explosionUrl], 0.34], // an enemy shot down
  guntail: [[guntailUrl], 0.4], // the cannon's last rounds and their echo, as the trigger is let go
  hit: [[hitUrl], 0.34], // the enemy's rounds striking the jet
  cloud: [[cloudUrl], 0.32], // into a cloud
  empty: [[emptyUrl], 0.35], // the cannon run dry, or a trigger pulled with nothing left to fire
  reload: [[reloadUrl], 0.45], // … and loaded again
  foeMissile: [[missileUrl], 0.17], // the enemy fires one
  evade: [[rollUrl], 0.36], // … and it is thrown off
  slowmo: [[slowmoUrl], 0.29], // … and time slows as it goes by
  // the radio, kept low: the pilot of the jet coming in, then a word once he is aboard
  radioIn: [[radioIn1, radioIn2, radioIn3], 0.28],
  radioOut: [[radioOut1, radioOut2, radioOut3], 0.28],
}

// Bring the quieter soundtrack up to the same reference level as the effects.
const MUSIC_REFERENCE_GAIN = 3.3

export function createSound() {
  let ctx = null
  let master = null
  let effects = null
  let mix = null
  let muffle = null // the jet heard from inside its cockpit
  let deep = null // everything, heard as if from under water, while time is slowed
  let over = null // what is heard over that: the sound of time slowing itself
  let level = 0.6
  let effectsLevel = 0.6
  let on = true
  let paused = false
  let dead = false // there is no sound here (no Web Audio, or the files would not load)
  let tone = null // the sights' tone: pips while locking on to an enemy, a steady warble once locked
  let toneGain = null
  let gunOn = 0 // when the player's cannon began firing (0 while it is not)
  let chatter = true // the radio calls
  let musicLevel = 0
  let musicGain = null
  let musicLoading = false
  let suspendTimer = null
  const said = {} // which recording of each was played last, so the next is another
  const shots = new Map()
  const beds = new Map()

  const load = async (c, url) => {
    const res = await fetch(url)
    if (!res.ok) throw new Error('sound ' + res.status)
    return await c.decodeAudioData(await res.arrayBuffer())
  }

  /**
   * A bed: the recording played twice over, half its length apart, each voice faded to nothing
   * where it wraps round and full where the other does. The seam of the loop is never heard,
   * whatever the file's ends are like, and the two together are as loud all the way through.
   */
  function bed(c, buffer, to) {
    const out = c.createGain()
    out.gain.value = 0
    out.connect(to)
    const t0 = c.currentTime + 0.05
    const fold = c.createWaveShaper()
    const curve = new Float32Array(1025)
    for (let i = 0; i < 1025; i++) curve[i] = Math.abs(i / 512 - 1)
    fold.curve = curve
    for (let v = 0; v < 2; v++) {
      const src = c.createBufferSource()
      src.buffer = buffer
      src.loop = true
      const g = c.createGain()
      g.gain.value = 0
      // |sin| for the first voice, |cos| for the second, once round per play of the recording
      const lfo = c.createOscillator()
      lfo.frequency.value = 1 / (2 * buffer.duration)
      if (v === 1) lfo.setPeriodicWave(c.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0])))
      const shape = v === 0 ? fold : c.createWaveShaper()
      if (v === 1) shape.curve = curve
      lfo.connect(shape)
      shape.connect(g.gain)
      src.connect(g)
      g.connect(out)
      lfo.start(t0)
      src.start(t0, v === 0 ? 0 : buffer.duration / 2)
    }
    return out
  }

  function start() {
    const AC = window.AudioContext || (window ).webkitAudioContext
    if (!AC) { dead = true; return }
    const c = new AC()
    ctx = c
    master = c.createGain()
    master.gain.value = on ? level : 0
    effects = c.createGain()
    effects.gain.value = effectsLevel
    // Catch stacked combat peaks while leaving the quieter flight bed alone.
    const limit = c.createDynamicsCompressor()
    limit.threshold.value = -12
    limit.knee.value = 9
    limit.ratio.value = 6
    limit.attack.value = 0.003
    limit.release.value = 0.2
    const presence = c.createBiquadFilter()
    presence.type = 'peaking'
    presence.frequency.value = 3800
    presence.Q.value = 1.2
    presence.gain.value = -2.5
    const treble = c.createBiquadFilter()
    treble.type = 'highshelf'
    treble.frequency.value = 6500
    treble.gain.value = -1.5
    deep = c.createBiquadFilter()
    deep.type = 'lowpass'
    deep.frequency.value = 20000
    deep.Q.value = 0.7
    deep.connect(presence)
    presence.connect(treble)
    treble.connect(effects)
    effects.connect(limit)
    over = presence
    mix = limit
    limit.connect(master)
    // Last line of defence: a gentle soft clip, transparent below -3 dB, so a stack of
    // explosions at full volume bends instead of cutting into hard digital edges.
    const guard = c.createWaveShaper()
    const guardCurve = new Float32Array(2049)
    for (let i = 0; i < guardCurve.length; i++) {
      const x = (i / (guardCurve.length - 1)) * 2 - 1
      const a = Math.abs(x)
      const y = a <= 0.7 ? a : 0.7 + 0.3 * Math.tanh((a - 0.7) / 0.3)
      guardCurve[i] = Math.sign(x) * y
    }
    guard.curve = guardCurve
    guard.oversample = '2x'
    master.connect(guard)
    guard.connect(c.destination)
    muffle = c.createBiquadFilter()
    muffle.type = 'lowpass'
    muffle.frequency.value = 18000
    muffle.Q.value = 0.4
    muffle.connect(deep)
    tone = c.createOscillator()
    tone.type = 'sine'
    tone.frequency.value = 660
    toneGain = c.createGain()
    toneGain.gain.value = 0
    const soft = c.createBiquadFilter() // Round cue transients without losing their distinct pitches.
    soft.type = 'lowpass'
    soft.frequency.value = 1400
    tone.connect(soft)
    soft.connect(toneGain)
    toneGain.connect(deep)
    tone.start()
    for (const name of Object.keys(BEDS)) {
      load(c, BEDS[name])
        .then((buffer) => { if (ctx === c) beds.set(name, bed(c, buffer, name === 'alarm' || name === 'gun' ? deep : muffle)) })
        .catch(() => { /* that bed stays silent */ })
    }
    for (const name of Object.keys(SHOTS)) {
      const takes = []
      shots.set(name, takes)
      for (const url of SHOTS[name][0]) {
        load(c, url)
          .then((buffer) => { if (ctx === c) takes.push(buffer) })
          .catch(() => { /* that recording is left out */ })
      }
    }
  }

  const glide = (g, to, c, seconds = 0.12) => {
    if (g) g.gain.setTargetAtTime(to, c.currentTime, seconds)
  }

  function prepareMusic() {
    const c = ctx
    if (!c || !on || paused || !musicLevel || musicLoading || musicGain) return
    musicLoading = true
    load(c, musicUrl).then(buffer => {
      if (ctx !== c) return
      const source = c.createBufferSource()
      source.buffer = buffer
      source.loop = true
      musicGain = c.createGain()
      musicGain.gain.value = 0
      source.connect(musicGain)
      musicGain.connect(mix)
      glide(musicGain, musicLevel * MUSIC_REFERENCE_GAIN, c, 0.2)
      source.start()
    }).catch(() => { /* Retry on the next player interaction if the soundtrack is unavailable. */ })
      .finally(() => { if (ctx === c) musicLoading = false })
  }

  return {
    /** call from a click, a touch or a key: starts the sound if it has not started (or wakes it) */
    unlock() {
      if (dead || !on || paused) return
      if (!ctx) start()
      if (ctx?.state !== 'running') ctx?.resume().catch(() => {})
      prepareMusic()
    },
    /** true once the sound has been started */
    get started() { return !!ctx },
    /** one of the things that happen once */
    play(name) {
      const c = ctx
      const takes = shots.get(name)
      if (!c || !deep || !takes || !takes.length || !on || !effectsLevel || c.state !== 'running') return
      if (!chatter && name.startsWith('radio')) return
      const pick = takes.length > 1 ? ((said[name] ?? -1) + 1 + Math.floor(Math.random() * (takes.length - 1))) % takes.length : 0
      said[name] = pick
      const src = c.createBufferSource()
      src.buffer = takes[pick]
      const g = c.createGain()
      g.gain.value = SHOTS[name][1]
      src.connect(g)
      g.connect(name === 'slowmo' ? over : deep)
      src.start()
    },
    /** mix the beds for how things stand */
    update(s) {
      const c = ctx
      if (!c || !muffle) return
      const inside = Math.min(1, Math.max(0, s.cockpit))
      const speed = Math.min(1.8, Math.max(0, s.speed))
      // while time is slowed, everything sinks to a murmur, and comes back up with it
      if (deep) deep.frequency.setTargetAtTime(20000 * Math.pow(1100 / 20000, Math.min(1, Math.max(0, s.slow))), c.currentTime, 0.04)
      // Make room for a firing burst without letting the cannon dominate the whole mix.
      const mine = s.gun >= 1
      const duck = mine ? 0.5 : 1
      if (mine && !gunOn) gunOn = c.currentTime
      else if (!mine && gunOn) {
        // the trigger let go after a real burst: its last rounds, and the echo rolling away
        if (c.currentTime - gunOn > 0.2) this.play('guntail')
        gunOn = 0
      }
      glide(beds.get('engine'), s.jet * (0.17 + 0.075 * speed) * (1 + 0.18 * inside) * duck, c)
      const boost = Math.min(1, Math.max(0, s.boost))
      const throttle = s.throttle ?? 0
      const jetThrust = s.jet * throttle * (0.68 + 0.21 * boost) * (mine ? 0.8 : 1)
      glide(beds.get('manualThrust'), jetThrust, c, throttle > 0 ? 0.075 : 0.35)
      glide(beds.get('afterburner'), s.jet * Math.pow(boost, 1.3) * 0.23 * duck, c, 0.28)
      // open air past the pilot's ears; a breath of it over the canopy at speed; more of it in cloud
      glide(beds.get('wind'), Math.max(s.air * 0.28, s.jet * (0.065 * speed + 0.11 * s.cloud)) * duck, c, 0.25)
      glide(beds.get('alarm'), s.alarm > 0.5 ? 0.18 : 0, c, 0.06)
      // the sights: pips that quicken as the lock comes, then a higher, steady warble
      // (a missile on its way comes before all that: low pips that quicken as it closes, and a
      // high urgent one for the moment in which a roll will throw it off)
      if (tone && toneGain) {
        if (s.threat > 0) {
          const now = s.threat >= 1
          const rate = now ? 9 : 3 + 5 * s.threat
          const pip = Math.floor(c.currentTime * rate) % 2 === 0
          tone.frequency.setTargetAtTime(now ? 880 : 620, c.currentTime, 0.035)
          toneGain.gain.setTargetAtTime(pip ? (now ? 0.034 : 0.022) : 0, c.currentTime, 0.02)
        } else {
          const locked = s.lock >= 1
          const rate = locked ? 7 : 3 + 4 * s.lock
          const pip = s.lock > 0 && (locked ? Math.floor(c.currentTime * rate) % 3 !== 2 : Math.floor(c.currentTime * rate) % 2 === 0)
          tone.frequency.setTargetAtTime(locked ? 840 : 660, c.currentTime, 0.035)
          toneGain.gain.setTargetAtTime(pip ? 0.018 : 0, c.currentTime, 0.012)
        }
      }
      // the cannon: on with the trigger and off with it, at once
      // (an enemy's is the same gun, heard from as far off as he is)
      glide(beds.get('gun'), mine ? 0.56 : s.gun * 0.36, c, 0.045)
      // the sea torn up under a jet flying low over it
      glide(beds.get('wake'), s.jet * Math.min(1, Math.max(0, s.spray)) * 0.34, c, 0.1)
      muffle.frequency.setTargetAtTime(18000 * Math.pow(2200 / 18000, inside), c.currentTime, 0.15)
    },
    setVolume(v) {
      level = Math.min(1, Math.max(0, v))
      if (ctx) glide(master, on ? level : 0, ctx, 0.05)
    },
    setEffects(v) {
      effectsLevel = Math.min(1, Math.max(0, v))
      if (ctx) glide(effects, effectsLevel, ctx, 0.05)
    },
    setOn(v) {
      on = v
      if (ctx) glide(master, on ? level : 0, ctx, 0.05)
    },
    /** a short rising chime: a step of the tutorial done (three notes when the whole of it is) */
    chime(notes = 2) {
      const c = ctx
      const out = deep
      if (!c || !out || !on || c.state !== 'running') return
      const pitches = notes > 2 ? [440, 660, 880] : [660, 880]
      pitches.forEach((hz, i) => {
        const osc = c.createOscillator()
        osc.type = 'triangle'
        osc.frequency.value = hz
        const g = c.createGain()
        const t0 = c.currentTime + i * 0.09
        g.gain.setValueAtTime(0, t0)
        g.gain.linearRampToValueAtTime(0.09, t0 + 0.025)
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3)
        osc.connect(g)
        g.connect(out)
        osc.start(t0)
        osc.stop(t0 + 0.32)
      })
    },
    /** the radio calls during a rescue, on or off */
    setRadio(v) {
      chatter = v
    },
    setMusic(enabled, level) {
      musicLevel = enabled ? Math.min(1, Math.max(0, level)) : 0
      if (ctx) glide(musicGain, musicLevel * MUSIC_REFERENCE_GAIN, ctx)
      prepareMusic()
    },
    /** the page has gone out of sight, or come back */
    pause(hidden) {
      paused = hidden
      if (!ctx) return
      clearTimeout(suspendTimer)
      if (hidden) {
        // Let whatever is playing ring out instead of cutting it dead mid-sample.
        glide(master, 0, ctx, 0.06)
        suspendTimer = setTimeout(() => { if (paused && ctx) ctx.suspend().catch(() => {}) }, 180)
        return
      }
      if (master) glide(master, on ? level : 0, ctx, 0.08)
      if (on) this.unlock()
    },
    dispose() {
      const c = ctx
      ctx = null
      master = null
      effects = null
      mix = null
      muffle = null
      beds.clear()
      shots.clear()
      tone = null
      toneGain = null
      deep = null
      over = null
      musicGain = null
      musicLoading = false
      clearTimeout(suspendTimer)
      if (c) c.close().catch(() => {})
    },
  }
}
