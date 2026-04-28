/* ============================================================
   Palette（パレット）- Core Application Logic
   Color Psychology Diagnosis + Palette Generator
   Version: 2.0.0
   ============================================================ */

;(function () {
  'use strict'

  /* ========================================================
     0. POLYFILL: Canvas roundRect (Safari < 16, older browsers)
     ======================================================== */
  if (!CanvasRenderingContext2D.prototype.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
      if (typeof r === 'number') r = { tl: r, tr: r, br: r, bl: r }
      this.beginPath()
      this.moveTo(x + r.tl, y)
      this.lineTo(x + w - r.tr, y)
      this.quadraticCurveTo(x + w, y, x + w, y + r.tr)
      this.lineTo(x + w, y + h - r.br)
      this.quadraticCurveTo(x + w, y + h, x + w - r.br, y + h)
      this.lineTo(x + r.bl, y + h)
      this.quadraticCurveTo(x, y + h, x, y + h - r.bl)
      this.lineTo(x, y + r.tl)
      this.quadraticCurveTo(x, y, x + r.tl, y)
      this.closePath()
      return this
    }
  }

  /* ========================================================
     1. SECURITY: Input Sanitization
     ======================================================== */
  const S = {
    sanitize(str) {
      if (typeof str !== 'string') return ''
      let s = str.slice(0, 500)
      s = s.replace(/[<>]/g, '')
      return s
    },
    sanitizeHTML(str) {
      if (typeof DOMPurify !== 'undefined') return DOMPurify.sanitize(str, { ALLOWED_TAGS: [] })
      return String(str).replace(/<[^>]*>/g, '')
    },
    escapeAttr(str) {
      return String(str).replace(/["'&<>]/g, c => ({ '"': '&quot;', "'": '&#39;', '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
    }
  }

  /* ========================================================
     2. ANALYTICS
     ======================================================== */
  const Analytics = {
    events: [],
    initialized: false,
    fbAnalytics: null,

    init() {
      try {
        if (typeof firebase !== 'undefined' && firebase.analytics) {
          this.fbAnalytics = firebase.analytics()
          this.initialized = true
        }
      } catch (e) {
        // gracefully degrade - analytics is non-critical
      }
      this.track('page_view', { page: 'home' })
    },

    track(eventName, params = {}) {
      const safeName = S.sanitize(String(eventName))
      const safeParams = {}
      for (const [k, v] of Object.entries(params)) {
        safeParams[S.sanitize(String(k))] = typeof v === 'string' ? S.sanitize(v) : v
      }
      this.events.push({ name: safeName, params: safeParams, ts: Date.now() })
      if (this.events.length > 200) this.events.shift()
      try {
        if (this.fbAnalytics) this.fbAnalytics.logEvent(safeName, safeParams)
      } catch (e) { /* non-critical */ }
    }
  }

  /* ========================================================
     3. COLOR PALETTE GENERATION ENGINE
     ======================================================== */
  const ColorEngine = {
    /* HSL to Hex */
    hslToHex(h, s, l) {
      h = ((h % 360) + 360) % 360
      s = Math.max(0, Math.min(100, s)) / 100
      l = Math.max(0, Math.min(100, l)) / 100
      const a = s * Math.min(l, 1 - l)
      const f = n => {
        const k = (n + h / 30) % 12
        return l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1)
      }
      return [f(0), f(8), f(4)].map(x => {
        const hex = Math.round(x * 255).toString(16)
        return hex.length === 1 ? '0' + hex : hex
      }).join('')
    },

    /* Generate harmonious palette based on seed */
    generate(seed) {
      const baseH = seed.hue
      const baseS = seed.saturation
      const baseL = seed.lightness
      const harmony = seed.harmony || 'analogous'

      let hues = []
      switch (harmony) {
        case 'analogous':
          hues = [baseH - 25, baseH, baseH + 25, baseH + 50, baseH + 65]
          break
        case 'complementary':
          hues = [baseH, baseH + 30, baseH + 180, baseH + 210, baseH + 220]
          break
        case 'triadic':
          hues = [baseH, baseH + 120, baseH + 240, baseH + 300, baseH + 15]
          break
        case 'monochromatic':
          hues = [baseH, baseH + 8, baseH + 16, baseH + 24, baseH + 32]
          break
        case 'split':
          hues = [baseH, baseH + 150, baseH + 210, baseH + 230, baseH + 10]
          break
        default:
          hues = [baseH, baseH + 20, baseH + 40, baseH + 60, baseH + 80]
      }

      const saturations = [baseS, baseS + 8, baseS - 5, baseS + 15, baseS - 10]
      const lightnesses = [baseL, baseL + 12, baseL - 8, baseL + 20, baseL - 3]

      return hues.map((h, i) => {
        const s = Math.max(20, Math.min(95, saturations[i]))
        const l = Math.max(15, Math.min(85, lightnesses[i]))
        return {
          hex: '#' + this.hslToHex(h, s, l),
          hue: Math.round(((h % 360) + 360) % 360),
          saturation: Math.round(s),
          lightness: Math.round(l)
        }
      })
    },

    /* Analyze palette character */
    analyzePalette(colors) {
      const avgH = colors.reduce((s, c) => s + c.hue, 0) / colors.length
      const avgS = colors.reduce((s, c) => s + c.saturation, 0) / colors.length
      const avgL = colors.reduce((s, c) => s + c.lightness, 0) / colors.length
      const avgHex = '#' + this.hslToHex(avgH, avgS, avgL)

      // Mood detection
      let mood = ''
      let desc = ''
      let tags = []
      const harmonyStr = this.detectHarmony(colors)

      if (avgH >= 0 && avgH < 30) {
        mood = '🔥 パッション'
        desc = 'エネルギーにあふれ、人を惹きつける存在感。リーダー気質で周囲を明るく照らす太陽のような人。'
        tags = ['情熱的', 'リーダー', '行動派']
      } else if (avgH >= 30 && avgH < 60) {
        mood = '🌅 クリエイティブ'
        desc = '好奇心旺盛で独創的な発想の持ち主。アートやデザインに敏感で、新しいものを生み出す才能がある。'
        tags = ['創造的', 'トレンドセッター', '好奇心']
      } else if (avgH >= 60 && avgH < 120) {
        mood = '🌿 ハーモニー'
        desc = '自然体でバランス感覚に優れている。穏やかで安心感を与え、人間関係の潤滑油になれる人。'
        tags = ['穏やか', 'バランサー', '癒し系']
      } else if (avgH >= 120 && avgH < 180) {
        mood = '🌊 カーム'
        desc = '知性と冷静さを兼ね備えた深みのある人。物事を深く考え、洞察力に優れている。'
        tags = ['知的', '冷静', '洞察力']
      } else if (avgH >= 180 && avgH < 240) {
        mood = '💎 ミステリアス'
        desc = '独特の感性と深い精神性を持ち、人の心に響く言葉を紡ぐ。カリスマ的な魅力で印象に残る。'
        tags = ['神秘的', 'カリスマ', '深い']
      } else if (avgH >= 240 && avgH < 300) {
        mood = '🌌 ドリーマー'
        desc = '無限の想像力で理想を描き、直感力に優れたビジョナリー。芸術的センスで世界を彩る人。'
        tags = ['空想的', '芸術家', '直感派']
      } else if (avgH >= 300 && avgH < 340) {
        mood = '🌸 エレガンス'
        desc = '洗練された美的センスで周囲を魅了。繊細な感情表現と優しい気遣いができるハイセンスな人。'
        tags = ['美的', '繊細', '洗練']
      } else {
        mood = '🎭 アバンギャルド'
        desc = '型破りで自由な発想の持ち主。人とは違う視点を持ち、トレンドを作り出すパイオニア。'
        tags = ['革新的', '自由人', 'パイオニア']
      }

      const lightMood = avgL > 55 ? ' ライト' : avgL < 40 ? ' ディープ' : ''
      mood += lightMood
      tags.push(harmonyStr)

      return { mood, desc, tags, avgHex, avgH: Math.round(avgH), avgS: Math.round(avgS), avgL: Math.round(avgL) }
    },

    detectHarmony(colors) {
      const diffs = []
      for (let i = 1; i < colors.length; i++) {
        diffs.push(Math.abs(colors[i].hue - colors[0].hue))
      }
      const maxDiff = Math.max(...diffs)
      if (maxDiff < 40) return 'モノトーン'
      if (maxDiff >= 150 && maxDiff <= 210) return 'コンプリメンタリ'
      return 'アナロガス'
    },

    /* Generate contrasting text color */
    contrastText(hex) {
      const r = parseInt(hex.slice(1, 3), 16)
      const g = parseInt(hex.slice(3, 5), 16)
      const b = parseInt(hex.slice(5, 7), 16)
      return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? '#2d3436' : '#ffffff'
    }
  }

  /* ========================================================
     4. QUIZ CONFIGURATION
     ======================================================== */
  const QuizConfig = {
    moods: [
      { emoji: '⚡', label: 'ハイテンション', value: { hue: 15, saturation: 85, lightness: 55, harmony: 'analogous' } },
      { emoji: '😌', label: 'リラックス', value: { hue: 160, saturation: 40, lightness: 50, harmony: 'analogous' } },
      { emoji: '💭', label: 'もの思い', value: { hue: 260, saturation: 50, lightness: 45, harmony: 'monochromatic' } },
      { emoji: '🔥', label: 'やる気MAX', value: { hue: 5, saturation: 90, lightness: 50, harmony: 'complementary' } },
      { emoji: '🌙', label: 'まったり', value: { hue: 210, saturation: 35, lightness: 42, harmony: 'monochromatic' } },
      { emoji: '🎉', label: 'ワクワク', value: { hue: 45, saturation: 80, lightness: 55, harmony: 'triadic' } },
    ],
    times: [
      { emoji: '🌅', label: '朝焼け', value: { hueShift: 20, satShift: 5, lightShift: 10, harmony: 'analogous' } },
      { emoji: '☀️', label: '真昼', value: { hueShift: 45, satShift: -10, lightShift: 15, harmony: 'complementary' } },
      { emoji: '🌆', label: '夕暮れ', value: { hueShift: 10, satShift: 10, lightShift: -5, harmony: 'triadic' } },
      { emoji: '🌃', label: '深夜', value: { hueShift: 250, satShift: 20, lightShift: -20, harmony: 'monochromatic' } },
      { emoji: '🌤️', label: '午後', value: { hueShift: 30, satShift: -5, lightShift: 5, harmony: 'split' } },
      { emoji: '⛈️', label: '雨の日', value: { hueShift: 200, satShift: -15, lightShift: -15, harmony: 'monochromatic' } },
    ],
    vibes: [
      { emoji: '🦋', label: '自由人', value: { hueShift: -15, satShift: 10, lightShift: 5 } },
      { emoji: '🧙', label: '魔法使い', value: { hueShift: 180, satShift: 15, lightShift: -5 } },
      { emoji: '⚔️', label: '戦士', value: { hueShift: -5, satShift: 20, lightShift: -10 } },
      { emoji: '🌱', label: 'ヒーラー', value: { hueShift: 80, satShift: -15, lightShift: 15 } },
      { emoji: '🔍', label: '探求者', value: { hueShift: 200, satShift: -5, lightShift: -5 } },
      { emoji: '🎪', label: 'エンターテイナー', value: { hueShift: 30, satShift: 15, lightShift: 10 } },
    ],
    tones: [
      { emoji: '🟡', label: 'ビビッド', value: { satShift: 20, lightShift: 5 } },
      { emoji: '🟤', label: 'アース', value: { satShift: -25, lightShift: -10 } },
      { emoji: '⚪', label: 'パステル', value: { satShift: -15, lightShift: 20 } },
      { emoji: '⚫', label: 'ダーク', value: { satShift: 5, lightShift: -25 } },
      { emoji: '🔵', label: 'クール', value: { satShift: 10, lightShift: -10 } },
      { emoji: '🟠', label: 'ウォーム', value: { satShift: 15, lightShift: 5 } },
    ]
  }

  /* ========================================================
     5. UI HELPERS
     ======================================================== */
  const UI = {
    showToast(msg, type = '') {
      const container = document.getElementById('toastContainer')
      if (!container) return
      const toast = document.createElement('div')
      toast.className = 'toast'
      toast.textContent = S.sanitizeHTML(msg)
      container.appendChild(toast)
      setTimeout(() => { if (toast.parentNode) toast.remove() }, 3200)
    },

    showModal(title, body, actions = []) {
      // Remove existing
      const existing = document.getElementById('modalContainer').querySelector('.modal-overlay')
      if (existing) existing.remove()

      const overlay = document.createElement('div')
      overlay.className = 'modal-overlay'
      overlay.onclick = (e) => { if (e.target === overlay) overlay.remove() }

      const modal = document.createElement('div')
      modal.className = 'modal'
      modal.onclick = (e) => e.stopPropagation()

      const h3 = document.createElement('h3')
      h3.textContent = S.sanitizeHTML(title)
      modal.appendChild(h3)

      const p = document.createElement('p')
      p.textContent = S.sanitizeHTML(body)
      modal.appendChild(p)

      const btns = document.createElement('div')
      btns.style.cssText = 'display:flex;gap:10px;justify-content:center;flex-wrap:wrap'
      actions.forEach(a => {
        const btn = document.createElement('button')
        btn.className = 'btn ' + (a.primary ? 'btn--primary' : 'btn--secondary')
        btn.textContent = a.label
        btn.onclick = () => {
          overlay.remove()
          if (a.action) a.action()
        }
        btns.appendChild(btn)
      })
      modal.appendChild(btns)
      overlay.appendChild(modal)
      document.getElementById('modalContainer').appendChild(overlay)
    },

    showSpinner(targetEl) {
      targetEl.innerHTML = '<div class="spinner"></div><p style="text-align:center;color:var(--c-text-soft)">生成中...</p>'
    },

    confetti() {
      const colors = ['#6c5ce7', '#fd79a8', '#00cec9', '#fdcb6e', '#a29bfe', '#e84393', '#00b894', '#e17055']
      for (let i = 0; i < 60; i++) {
        setTimeout(() => {
          const piece = document.createElement('div')
          piece.className = 'confetti-piece'
          piece.style.cssText = `
            left:${Math.random() * 100}vw;top:-20px;
            width:${8 + Math.random() * 12}px;height:${8 + Math.random() * 12}px;
            background:${colors[Math.floor(Math.random() * colors.length)]};
            border-radius:${Math.random() > .5 ? '50%' : '2px'};
            animation-duration:${2 + Math.random() * 3}s;
            animation-delay:${Math.random() * .5}s;
          `
          document.body.appendChild(piece)
          setTimeout(() => { if (piece.parentNode) piece.remove() }, 4000)
        }, i * 25)
      }
    },

    /* Step navigation */
    showStep(index) {
      const steps = document.querySelectorAll('#stepsContainer .step')
      steps.forEach(s => s.classList.remove('active'))
      const target = document.querySelector(`#stepsContainer .step[data-step="${index}"]`)
      if (target) target.classList.add('active')
      window.scrollTo({ top: 160, behavior: 'smooth' })
    },

    /* Render options grid */
    renderOptions(containerId, items, onSelect) {
      const container = document.getElementById(containerId)
      if (!container) return
      container.innerHTML = ''
      items.forEach((item, idx) => {
        const card = document.createElement('div')
        card.className = 'option-card'
        card.innerHTML = `<div class="option-emoji">${item.emoji}</div><div class="option-label">${S.sanitizeHTML(item.label)}</div>`
        card.onclick = () => {
          container.querySelectorAll('.option-card').forEach(c => c.classList.remove('selected'))
          card.classList.add('selected')
          onSelect(item, idx)
        }
        container.appendChild(card)
      })
    }
  }

  /* ========================================================
     6. FIREBASE / BACKEND SERVICE
     ======================================================== */
  const Backend = {
    db: null,
    initialized: false,

    init() {
      try {
        // Check if Firebase is available and configured
        if (typeof firebase !== 'undefined' && firebase.firestore) {
          // In sandbox, use mock data if Firebase isn't fully configured
          if (!firebase.apps.length) {
            // Attempt to initialize if config exists
            try {
              const fbConfig = window.__FB_CONFIG__
              if (fbConfig) {
                firebase.initializeApp(fbConfig)
              }
            } catch (e) {
              // Will use localStorage fallback
            }
          }
          if (firebase.apps.length) {
            this.db = firebase.firestore()
            this.initialized = true
            // Enable offline persistence if available
            this.db.enablePersistence({ synchronizeTabs: true }).catch(() => {})
          }
        }
      } catch (e) {
        // Non-critical – use localStorage fallback
      }
    },

    /* Save palette result */
    async saveResult(result) {
      const data = {
        colors: result.colors.map(c => c.hex),
        mood: S.sanitize(result.mood),
        desc: S.sanitize(result.desc),
        tags: result.tags,
        timestamp: Date.now(),
        avgH: result.avgH || 0,
        avgS: result.avgS || 0,
        avgL: result.avgL || 0
      }

      // Always save to localStorage as fallback
      const localResults = this._getLocalResults()
      localResults.unshift(data)
      if (localResults.length > 50) localResults.length = 50
      localStorage.setItem('palette_results', JSON.stringify(localResults))

      // Try Firestore
      if (this.initialized && this.db) {
        try {
          await this.db.collection('palettes').add(data)
          return true
        } catch (e) {
          // Fallback to localStorage already handled
        }
      }
      return false
    },

    /* Get community gallery */
    async getGallery(limit = 12) {
      const localResults = this._getLocalResults()
      if (this.initialized && this.db) {
        try {
          const snapshot = await this.db.collection('palettes')
            .orderBy('timestamp', 'desc')
            .limit(limit)
            .get()
          const remote = snapshot.docs.map(d => d.data())
          if (remote.length > 0) return remote
        } catch (e) { /* fallback */ }
      }
      return localResults.slice(0, limit)
    },

    _getLocalResults() {
      try {
        return JSON.parse(localStorage.getItem('palette_results') || '[]')
      } catch (e) {
        return []
      }
    }
  }

  /* ========================================================
     7. APP STATE MACHINE
     ======================================================== */
  const State = {
    answers: {
      mood: null,
      time: null,
      vibe: null,
      tone: null,
      energy: 50
    },
    result: null,
    step: 0,

    reset() {
      this.answers = { mood: null, time: null, vibe: null, tone: null, energy: 50 }
      this.result = null
      this.step = 0
    },

    computeSeed() {
      const a = this.answers
      if (!a.mood) return { hue: 200, saturation: 55, lightness: 50, harmony: 'analogous' }

      let seed = { ...a.mood.value }
      if (a.time) {
        seed.hue = ((seed.hue + a.time.value.hueShift) % 360 + 360) % 360
        seed.saturation = Math.max(20, Math.min(95, seed.saturation + a.time.value.satShift))
        seed.lightness = Math.max(15, Math.min(85, seed.lightness + a.time.value.lightShift))
        seed.harmony = a.time.value.harmony
      }
      if (a.vibe) {
        seed.hue = ((seed.hue + a.vibe.value.hueShift) % 360 + 360) % 360
        seed.saturation = Math.max(20, Math.min(95, seed.saturation + a.vibe.value.satShift))
        seed.lightness = Math.max(15, Math.min(85, seed.lightness + a.vibe.value.lightShift))
      }
      if (a.tone) {
        seed.saturation = Math.max(20, Math.min(95, seed.saturation + a.tone.value.satShift))
        seed.lightness = Math.max(15, Math.min(85, seed.lightness + a.tone.value.lightShift))
      }
      // Energy affects contrast/range
      const energyNorm = a.energy / 100
      seed.energy = a.energy
      seed.lightness = seed.lightness + (energyNorm - 0.5) * 15

      return seed
    }
  }

  /* ========================================================
     8. MAIN APP CONTROLLER
     ======================================================== */
  const P = {

    /* ---- Init ---- */
    init() {
      Analytics.init()
      Backend.init()
      this._renderQuizOptions()
      this._loadGallery()
      this._setupKeyboardAccessibility()

      // Check for shared URL params
      const params = new URLSearchParams(window.location.search)
      if (params.get('colors')) {
        this._showSharedPalette(params.get('colors'))
      }

      Analytics.track('app_loaded')
    },

    /* ---- Render all quiz options at boot ---- */
    _renderQuizOptions() {
      UI.renderOptions('moodOptions', QuizConfig.moods, (item) => {
        State.answers.mood = item
        Analytics.track('quiz_select', { step: 'mood', choice: item.label })
        setTimeout(() => { State.step = 2; UI.showStep(2) }, 400)
      })

      UI.renderOptions('timeOptions', QuizConfig.times, (item) => {
        State.answers.time = item
        Analytics.track('quiz_select', { step: 'time', choice: item.label })
        setTimeout(() => { State.step = 3; UI.showStep(3) }, 400)
      })

      UI.renderOptions('vibeOptions', QuizConfig.vibes, (item) => {
        State.answers.vibe = item
        Analytics.track('quiz_select', { step: 'vibe', choice: item.label })
        setTimeout(() => { State.step = 4; UI.showStep(4) }, 400)
      })

      UI.renderOptions('toneOptions', QuizConfig.tones, (item) => {
        State.answers.tone = item
        Analytics.track('quiz_select', { step: 'tone', choice: item.label })
        setTimeout(() => { State.step = 5; UI.showStep(5) }, 400)
      })
    },

    /* ---- Energy slider ---- */
    updateEnergy(value) {
      const v = parseInt(value, 10)
      State.answers.energy = v
      const el = document.getElementById('energyValue')
      if (el) {
        const emoji = v < 25 ? '😴' : v < 50 ? '🙂' : v < 75 ? '⚡' : '🚀'
        el.textContent = emoji + ' ' + v + '%'
      }
    },

    /* ---- Start Diagnosis ---- */
    startDiagnosis() {
      State.reset()
      Analytics.track('diagnosis_start')
      State.step = 1
      UI.showStep(1)
    },

    /* ---- Finish & Generate ---- */
    async finishDiagnosis() {
      if (!State.answers.mood && !State.answers.time && !State.answers.vibe) {
        // Random fallback - ensure something is selected
        State.answers.mood = QuizConfig.moods[Math.floor(Math.random() * QuizConfig.moods.length)]
        State.answers.time = QuizConfig.times[Math.floor(Math.random() * QuizConfig.times.length)]
      }

      Analytics.track('diagnosis_complete', {
        energy: State.answers.energy,
        mood: State.answers.mood ? State.answers.mood.label : 'unknown'
      })

      // Compute seed from answers
      const seed = State.computeSeed()

      // Generate palette
      const colors = ColorEngine.generate(seed)

      // Analyze
      const analysis = ColorEngine.analyzePalette(colors)

      // Store result
      State.result = { colors, ...analysis }

      // Save to backend
      await Backend.saveResult(State.result)

      // Render result
      this._renderResult()

      // Show
      document.getElementById('stepsContainer').style.display = 'none'
      document.getElementById('resultSection').classList.add('show')

      // Confetti!
      UI.confetti()

      // Scroll
      window.scrollTo({ top: 120, behavior: 'smooth' })

      // Reload gallery
      this._loadGallery()
    },

    /* ---- Render result ---- */
    _renderResult() {
      const r = State.result
      if (!r) return

      // Palette strip
      const strip = document.getElementById('paletteStrip')
      strip.innerHTML = ''
      r.colors.forEach(c => {
        const swatch = document.createElement('div')
        swatch.className = 'palette-swatch'
        swatch.style.background = c.hex
        swatch.textContent = c.hex
        swatch.onclick = () => this._copySingleColor(c.hex)
        strip.appendChild(swatch)
      })

      // Mood & description
      document.getElementById('paletteMood').textContent = r.mood
      document.getElementById('paletteDesc').textContent = r.desc

      // Tags
      document.getElementById('paletteTags').innerHTML = r.tags.map(t => `<span class="tag">${S.sanitizeHTML(t)}</span>`).join('')

      // Share card
      this._renderShareCard()
    },

    /* ---- Render share card ---- */
    _renderShareCard() {
      const r = State.result
      if (!r) return

      document.getElementById('shareTitle').textContent = '🎨 ' + r.mood

      // Share dots
      const dotsContainer = document.getElementById('shareDots')
      dotsContainer.innerHTML = ''
      r.colors.forEach(c => {
        const dot = document.createElement('div')
        dot.className = 'share-card-dot'
        dot.style.background = c.hex
        dotsContainer.appendChild(dot)
      })

      // Change share card bg to match average palette
      const card = document.getElementById('shareCardPreview')
      card.style.background = `linear-gradient(135deg, ${r.colors[0].hex}, ${r.colors[Math.floor(r.colors.length / 2)].hex}, ${r.colors[r.colors.length - 1].hex})`
    },

    /* ---- Share to X (Twitter) ---- */
    shareToX() {
      const r = State.result
      if (!r) return

      Analytics.track('share', { platform: 'x' })

      const mood = S.sanitize(r.mood)
      const colors = r.colors.map(c => c.hex).join(',')
      const shareUrl = encodeURIComponent(window.location.origin + window.location.pathname + '?colors=' + colors)
      const text = encodeURIComponent(`🎨 私のカラーパレットは【${mood}】でした！\n\n色の診断であなたの本当の自分を発見しよう👇\n\n#Palette診断 #色彩心理学 #自分発見`)
      const url = `https://twitter.com/intent/tweet?text=${text}&url=${shareUrl}`

      window.open(url, '_blank', 'noopener,noreferrer,width=600,height=400')

      UI.showToast('𝕏 でシェア画面を開きました！')
    },

    /* ---- Copy colors to clipboard ---- */
    async copyColors() {
      const r = State.result
      if (!r) return
      Analytics.track('copy_colors')
      const text = r.colors.map(c => c.hex).join(', ')
      try {
        await navigator.clipboard.writeText(text)
        UI.showToast('📋 カラーコードをコピーしました！')
      } catch (e) {
        // Fallback
        const ta = document.createElement('textarea')
        ta.value = text
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        ta.remove()
        UI.showToast('📋 カラーコードをコピーしました！')
      }
    },

    /* ---- Copy single color ---- */
    async _copySingleColor(hex) {
      Analytics.track('copy_single_color')
      try {
        await navigator.clipboard.writeText(hex)
        UI.showToast('📋 ' + hex + ' をコピーしました！')
      } catch (e) {
        const ta = document.createElement('textarea')
        ta.value = hex
        ta.style.position = 'fixed';ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select();document.execCommand('copy');ta.remove()
        UI.showToast('📋 ' + hex + ' をコピーしました！')
      }
    },

    /* ---- Download share card as image ---- */
    downloadCard() {
      Analytics.track('download_card')
      const r = State.result
      if (!r) return

      // Create a canvas-based export
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')
      const w = 600, h = 800
      canvas.width = w; canvas.height = h

      // White base
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, w, h)

      // Rounded clip path for background gradient
      ctx.save()
      ctx.beginPath()
      ctx.roundRect(0, 0, w, h, 40)
      ctx.clip()

      // Background gradient
      const gradient = ctx.createLinearGradient(0, 0, w * 0.7, h * 0.7)
      r.colors.forEach((c, i) => gradient.addColorStop(i / (r.colors.length - 1), c.hex))
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, w, h)
      ctx.restore()

      // Overlay circles
      ctx.fillStyle = 'rgba(255,255,255,0.06)'
      ctx.beginPath();ctx.arc(w * 0.8, -40, 180, 0, Math.PI * 2);ctx.fill()
      ctx.beginPath();ctx.arc(-40, h * 0.9, 130, 0, Math.PI * 2);ctx.fill()

      // Title
      ctx.fillStyle = '#ffffff'
      ctx.font = 'bold 42px "Segoe UI", "Hiragino Maru Gothic ProN", system-ui'
      ctx.textAlign = 'center'
      ctx.fillText(r.mood, w / 2, h / 2 - 100)

      // Subtitle
      ctx.font = '18px "Segoe UI", system-ui'
      ctx.fillStyle = 'rgba(255,255,255,0.8)'
      ctx.fillText('あなたにぴったりのカラーパレット', w / 2, h / 2 - 60)

      // Color dots
      const dotSize = 56, spacing = 20
      const totalWidth = r.colors.length * (dotSize + spacing) - spacing
      const startX = (w - totalWidth) / 2
      r.colors.forEach((c, i) => {
        const x = startX + i * (dotSize + spacing) + dotSize / 2
        ctx.beginPath()
        ctx.arc(x, h / 2 + 20, dotSize / 2, 0, Math.PI * 2)
        ctx.fillStyle = c.hex
        ctx.fill()
        ctx.strokeStyle = 'rgba(255,255,255,0.6)'
        ctx.lineWidth = 3
        ctx.stroke()

        // Hex label
        ctx.fillStyle = ColorEngine.contrastText(c.hex)
        ctx.font = '11px monospace'
        ctx.textAlign = 'center'
        ctx.fillText(c.hex, x, h / 2 + 20 + dotSize / 2 + 20)
      })

      // Bottom
      ctx.fillStyle = 'rgba(255,255,255,0.7)'
      ctx.font = '16px system-ui'
      ctx.fillText('palette.app で診断する', w / 2, h - 40)

      // Download
      canvas.toBlob(blob => {
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = 'palette_' + Date.now() + '.png'
        a.click()
        URL.revokeObjectURL(url)
        UI.showToast('📸 カードを保存しました！')
      }, 'image/png')
    },

    /* ---- Restart ---- */
    restartDiagnosis() {
      State.reset()
      Analytics.track('restart_diagnosis')
      document.getElementById('resultSection').classList.remove('show')
      document.getElementById('stepsContainer').style.display = 'block'
      // Reset all selections
      document.querySelectorAll('.option-card.selected').forEach(c => c.classList.remove('selected'))
      document.getElementById('energySlider').value = 50
      document.getElementById('energyValue').textContent = '🔥 50%'
      State.step = 0
      UI.showStep(0)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    },

    /* ---- Community Gallery ---- */
    async _loadGallery() {
      const grid = document.getElementById('galleryGrid')
      if (!grid) return

      try {
        const items = await Backend.getGallery(24)
        if (items.length === 0) {
          // Generate some sample palettes for demo
          const demos = this._generateDemoPalettes()
          grid.innerHTML = demos.map(p => this._galleryItemHTML(p)).join('')
          return
        }
        grid.innerHTML = items.map(p => this._galleryItemHTML(p)).join('')
      } catch (e) {
        grid.innerHTML = '<p style="text-align:center;color:var(--c-text-soft);grid-column:1/-1">パレットを読み込めませんでした</p>'
      }
    },

    _generateDemoPalettes() {
      const demos = []
      for (let i = 0; i < 12; i++) {
        const seed = {
          hue: Math.random() * 360,
          saturation: 40 + Math.random() * 50,
          lightness: 30 + Math.random() * 40,
          harmony: ['analogous', 'complementary', 'triadic', 'monochromatic'][Math.floor(Math.random() * 4)]
        }
        const colors = ColorEngine.generate(seed)
        demos.push({
          colors: colors.map(c => c.hex),
          mood: ColorEngine.analyzePalette(colors).mood,
          timestamp: Date.now() - Math.random() * 86400000 * 30
        })
      }
      return demos
    },

    _galleryItemHTML(palette) {
      const colors = (palette.colors || []).slice(0, 5)
      return `
        <div class="gallery-item" onclick="P.loadGalleryPalette('${S.escapeAttr(colors.join(','))}')">
          <div class="gallery-colors">
            ${colors.map(c => `<div class="gallery-color" style="background:${S.escapeAttr(c)}"></div>`).join('')}
          </div>
          <div class="gallery-overlay">${S.sanitizeHTML(palette.mood || 'パレット')}</div>
        </div>
      `
    },

    /* ---- Load palette from gallery ---- */
    loadGalleryPalette(colorsStr) {
      Analytics.track('gallery_load')
      const hexes = colorsStr.split(',')
      const colors = hexes.map(hex => {
        const r = parseInt(hex.slice(1, 3), 16)
        const g = parseInt(hex.slice(3, 5), 16)
        const b = parseInt(hex.slice(5, 7), 16)
        // Convert RGB to HSL
        const max = Math.max(r, g, b), min = Math.min(r, g, b)
        const l = (max + min) / 510 * 100
        let h = 0, s = 0
        if (max !== min) {
          const d = max - min
          s = l > 50 ? d / (510 - max - min) * 100 : d / (max + min) * 100
          if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60
          else if (max === g) h = ((b - r) / d + 2) * 60
          else h = ((r - g) / d + 4) * 60
        }
        return { hex, hue: h, saturation: s, lightness: l }
      })

      const analysis = ColorEngine.analyzePalette(colors)
      State.result = { colors, ...analysis }
      State.answers = { mood: QuizConfig.moods[0], time: null, vibe: null, tone: null, energy: 50 }

      document.getElementById('stepsContainer').style.display = 'none'
      this._renderResult()
      document.getElementById('resultSection').classList.add('show')
      window.scrollTo({ top: 120, behavior: 'smooth' })
      UI.confetti()
    },

    /* ---- Parse shared palette from URL ---- */
    _showSharedPalette(colorsStr) {
      Analytics.track('shared_view')
      setTimeout(() => this.loadGalleryPalette(colorsStr), 800)
    },

    /* ---- Premium Modal ---- */
    showPremiumModal() {
      Analytics.track('premium_view')
      UI.showModal(
        '🎨 Palette Pro',
        'もうすぐリリース！プレミアムプランでは、カスタムパレットテーマ、CSS/PDFエクスポート、広告非表示、AIアシスタントが利用可能になります。',
        [
          { label: '通知を受け取る', primary: true, action: () => { Analytics.track('premium_notify'); UI.showToast('✨ リリース時にお知らせします！') } },
          { label: 'とじる', primary: false, action: () => {} }
        ]
      )
    },

    /* ---- Privacy Modal ---- */
    showPrivacyModal() {
      UI.showModal(
        '🔒 プライバシーポリシー',
        'Paletteは、お客様の診断結果や個人情報を第三者に販売することはありません。診断データは統計分析のために匿名化された形でのみ使用されます。Cookieはサービスの改善目的でのみ使用します。',
        [{ label: 'とじる', primary: true, action: () => {} }]
      )
    },

    /* ---- Terms Modal ---- */
    showTermsModal() {
      UI.showModal(
        '📜 利用規約',
        '本サービスはエンターテインメント目的で提供されています。診断結果は色彩心理学に基づいたものであり、医学的・心理学的診断ではありません。生成されたパレットの著作権は利用者に帰属します。',
        [{ label: '同意する', primary: true, action: () => {} }]
      )
    },

    /* ---- Keyboard accessibility ---- */
    _setupKeyboardAccessibility() {
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          const overlay = document.querySelector('.modal-overlay')
          if (overlay) overlay.remove()
        }
        // Enter key on option cards
        if (e.key === 'Enter' && document.activeElement && document.activeElement.classList.contains('option-card')) {
          document.activeElement.click()
        }
      })
    }
  }

  /* ========================================================
     9. GLOBAL EXPOSURE
     ======================================================== */
  window.P = P

  /* ---- Boot on DOM ready ---- */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => P.init())
  } else {
    P.init()
  }

})()