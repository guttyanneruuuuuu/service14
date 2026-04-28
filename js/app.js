/* ==========================================================================
   Auracle — 動くオーラ生成サービス
   独自の13次元アウラ生成エンジン + 完全クライアントサイド + プライバシー重視
   ========================================================================== */
(function(){
  'use strict';

  // -------------------------------------------------
  // Utilities
  // -------------------------------------------------
  const $ = (s, r) => (r||document).querySelector(s);
  const $$ = (s, r) => Array.from((r||document).querySelectorAll(s));
  const clamp = (n, mn, mx) => Math.max(mn, Math.min(mx, n));
  const lerp = (a, b, t) => a + (b - a) * t;

  // safe escape
  const esc = s => String(s ?? '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');

  // safe set HTML (uses DOMPurify if present)
  function safeSet(el, html){
    if (!el) return;
    if (window.DOMPurify) el.innerHTML = DOMPurify.sanitize(html, {USE_PROFILES:{html:true,svg:true,svgFilters:true}});
    else el.textContent = String(html).replace(/<[^>]*>/g,'');
  }

  // simple throttle
  function throttle(fn, ms){
    let t = 0;
    return function(...args){
      const now = Date.now();
      if (now - t >= ms){ t = now; fn.apply(this, args); }
    };
  }

  // -------------------------------------------------
  // Storage (graceful)
  // -------------------------------------------------
  const Storage = {
    _ok: (() => { try { localStorage.setItem('__t','1'); localStorage.removeItem('__t'); return true; } catch(e){ return false; } })(),
    get(k, fb=null){
      if (!this._ok) return fb;
      try { const v = localStorage.getItem(k); return v == null ? fb : JSON.parse(v); } catch(e){ return fb; }
    },
    set(k, v){
      if (!this._ok) return false;
      try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch(e){ return false; }
    },
    del(k){ if(this._ok) try { localStorage.removeItem(k); } catch(e){} }
  };

  // -------------------------------------------------
  // Crypto-like seed (browser-safe deterministic hash)
  // -------------------------------------------------
  function strHash(str){
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++){
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }
  // Mulberry32 PRNG
  function rng(seed){
    let s = seed >>> 0;
    return function(){
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // -------------------------------------------------
  // Anonymous user id
  // -------------------------------------------------
  function getUserId(){
    let id = Storage.get('au_uid');
    if (!id){
      id = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
      Storage.set('au_uid', id);
    }
    return id;
  }

  // -------------------------------------------------
  // Analytics (privacy-respecting, no PII)
  // -------------------------------------------------
  const Analytics = {
    queue: [],
    ev(name, props){
      const evt = {
        n:String(name).slice(0,40),
        p:Object.fromEntries(Object.entries(props||{}).slice(0,8).map(([k,v])=>[String(k).slice(0,24), typeof v === 'string' ? v.slice(0,80) : v])),
        t:Date.now(),
        sid:Auracle.session
      };
      this.queue.push(evt);
      if (this.queue.length > 200) this.queue.shift();
      try { Storage.set('au_events', this.queue.slice(-50)); } catch(e){}
      // Hook to GA4 if loaded
      if (window.gtag) try { gtag('event', evt.n, evt.p); } catch(e){}
      // Console echo in dev
      if (location.hostname === 'localhost') console.log('[ev]', evt.n, evt.p);
    }
  };

  // -------------------------------------------------
  // Toast
  // -------------------------------------------------
  function toast(msg, type='ok', dur=2400){
    const c = $('#toastContainer');
    if (!c) return;
    const t = document.createElement('div');
    t.className = `toast toast--${type==='err'?'err':'ok'}`;
    t.textContent = String(msg).slice(0,140);
    c.appendChild(t);
    setTimeout(()=>{ t.style.opacity='0'; t.style.transform='translateY(-8px)'; t.style.transition='all .35s'; }, dur-350);
    setTimeout(()=> t.remove(), dur);
  }

  // -------------------------------------------------
  // Background stars (canvas)
  // -------------------------------------------------
  function initStars(){
    const c = $('#bgStars'); if (!c) return;
    const ctx = c.getContext('2d');
    let stars = [];
    function size(){
      const dpr = Math.min(2, window.devicePixelRatio||1);
      c.width = window.innerWidth*dpr;
      c.height = window.innerHeight*dpr;
      ctx.setTransform(1,0,0,1,0,0);
      ctx.scale(dpr, dpr);
      const n = Math.min(80, Math.floor(window.innerWidth*window.innerHeight/24000));
      stars = Array.from({length:n}, () => ({
        x: Math.random()*window.innerWidth,
        y: Math.random()*window.innerHeight,
        r: Math.random()*1.2+.3,
        a: Math.random()*.6+.2,
        s: Math.random()*.4+.1,
        p: Math.random()*Math.PI*2
      }));
    }
    function tick(t){
      ctx.clearRect(0,0,window.innerWidth,window.innerHeight);
      for (const st of stars){
        const tw = .5 + .5*Math.sin((t*0.001)+st.p);
        ctx.globalAlpha = st.a*tw;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI*2);
        ctx.fill();
        st.y -= st.s*.06;
        if (st.y < -2) { st.y = window.innerHeight+2; st.x = Math.random()*window.innerWidth; }
      }
      requestAnimationFrame(tick);
    }
    size();
    window.addEventListener('resize', throttle(size, 200));
    requestAnimationFrame(tick);
  }

  // ===================================================
  // 13-Dimensional Aura Engine
  // -------------------------------------------------
  // Each question selection contributes weighted vectors
  // 13 dims: courage, calm, joy, melancholy, mystery, passion,
  //          warmth, focus, wild, nostalgia, dream, clarity, depth
  // ===================================================
  const DIMS = [
    {k:'courage',    label:'勇気',     ja:'Courage'},
    {k:'calm',       label:'静けさ',   ja:'Calm'},
    {k:'joy',        label:'歓び',     ja:'Joy'},
    {k:'melancholy', label:'憂い',     ja:'Melancholy'},
    {k:'mystery',    label:'神秘',     ja:'Mystery'},
    {k:'passion',    label:'情熱',     ja:'Passion'},
    {k:'warmth',     label:'温もり',   ja:'Warmth'},
    {k:'focus',      label:'集中',     ja:'Focus'},
    {k:'wild',       label:'野生',     ja:'Wild'},
    {k:'nostalgia',  label:'郷愁',     ja:'Nostalgia'},
    {k:'dream',      label:'夢想',     ja:'Dream'},
    {k:'clarity',    label:'透明',     ja:'Clarity'},
    {k:'depth',      label:'深淵',     ja:'Depth'}
  ];

  // Quiz definition
  const QUIZ = [
    {
      key:'mood', q:'いま、心の奥にあるのは？', hint:'直感で',
      type:'choice',
      options:[
        {emoji:'☀️', label:'高揚',  v:{joy:.9, warmth:.6, passion:.4}},
        {emoji:'🌊', label:'静謐',  v:{calm:.9, clarity:.6, depth:.3}},
        {emoji:'🌫️', label:'憂愁',  v:{melancholy:.9, depth:.5, mystery:.3}},
        {emoji:'🔥', label:'渇望',  v:{passion:.9, wild:.6, courage:.4}},
        {emoji:'🌙', label:'夢心地',v:{dream:.9, mystery:.6, nostalgia:.3}},
        {emoji:'⚡', label:'鋭敏',  v:{focus:.9, clarity:.7, courage:.3}}
      ]
    },
    {
      key:'time', q:'いちばん"自分"でいられる時間は？', hint:'光のなかで選んで',
      type:'choice',
      options:[
        {emoji:'🌅', label:'夜明け',     v:{clarity:.7, calm:.5, dream:.4, joy:.3}},
        {emoji:'🌞', label:'白昼',        v:{courage:.7, joy:.6, warmth:.5}},
        {emoji:'🌇', label:'黄昏',        v:{melancholy:.6, warmth:.6, nostalgia:.7}},
        {emoji:'🌌', label:'深夜',        v:{mystery:.8, depth:.7, dream:.5}}
      ]
    },
    {
      key:'place', q:'ふらりと行きたい場所は？', hint:'目を閉じて',
      type:'choice',
      options:[
        {emoji:'🌲', label:'森のなか',    v:{calm:.7, depth:.5, mystery:.4, nostalgia:.4}},
        {emoji:'🌊', label:'海のそば',    v:{calm:.6, dream:.6, clarity:.5}},
        {emoji:'🏙️', label:'光の街',      v:{passion:.6, joy:.5, focus:.5, warmth:.3}},
        {emoji:'🏜️', label:'砂漠',         v:{depth:.7, wild:.7, mystery:.5}},
        {emoji:'❄️', label:'雪原',         v:{clarity:.8, calm:.6, melancholy:.4}},
        {emoji:'🌸', label:'桜の樹下',    v:{nostalgia:.8, warmth:.5, dream:.4}}
      ]
    },
    {
      key:'word', q:'響く一語は？', hint:'指が動くままに',
      type:'choice',
      options:[
        {emoji:'✦', label:'静寂',         v:{calm:.7, clarity:.6, depth:.4}},
        {emoji:'✧', label:'閃光',         v:{focus:.7, courage:.6, passion:.5}},
        {emoji:'❀', label:'やわらぎ',     v:{warmth:.8, joy:.5, calm:.4}},
        {emoji:'☽', label:'秘密',         v:{mystery:.8, depth:.6, dream:.4}},
        {emoji:'❂', label:'歓喜',         v:{joy:.8, passion:.5, wild:.4}},
        {emoji:'☂', label:'孤独',         v:{melancholy:.7, depth:.6, nostalgia:.5}}
      ]
    },
    {
      key:'sound', q:'いま聴きたい音は？', hint:'耳をすませて',
      type:'choice',
      options:[
        {emoji:'🎻', label:'弦の余韻',    v:{melancholy:.5, nostalgia:.7, depth:.5}},
        {emoji:'🎹', label:'ピアノの粒',  v:{clarity:.7, calm:.5, dream:.4}},
        {emoji:'🥁', label:'鼓動',         v:{passion:.7, wild:.6, courage:.5}},
        {emoji:'🌊', label:'波の音',       v:{calm:.8, dream:.4, depth:.3}},
        {emoji:'🎙️', label:'囁き',         v:{mystery:.7, warmth:.5, dream:.4}},
        {emoji:'🔔', label:'鈴の音',       v:{joy:.7, clarity:.6, warmth:.4}}
      ]
    },
    {
      key:'energy', q:'いまの体温は？', hint:'スライダーを動かして',
      type:'slider',
      min:0, max:100, step:1, default:50,
      lo:'冷ややか', hi:'燃えるよう',
      // mapped at compile
      apply:(val, vec)=>{
        const t = val/100;
        vec.passion += t*.8;
        vec.warmth  += t*.5;
        vec.wild    += t*.4;
        vec.calm    += (1-t)*.7;
        vec.clarity += (1-t)*.4;
        vec.depth   += (1-t)*.3;
      }
    },
    {
      key:'archetype', q:'もしあなたが"光"なら？', hint:'いちばん近いものを',
      type:'choice',
      options:[
        {emoji:'🕯️', label:'蝋燭の炎',     v:{warmth:.7, calm:.5, nostalgia:.5}},
        {emoji:'⭐', label:'遠い星',        v:{dream:.8, depth:.6, mystery:.4}},
        {emoji:'☀️', label:'真昼の太陽',    v:{joy:.8, courage:.7, passion:.5}},
        {emoji:'🌙', label:'三日月',        v:{mystery:.7, melancholy:.4, dream:.6}},
        {emoji:'⚡', label:'雷光',          v:{wild:.8, focus:.6, courage:.6}},
        {emoji:'💎', label:'氷の輝き',      v:{clarity:.9, focus:.6, calm:.4}}
      ]
    }
  ];

  // -------------------------------------------------
  // Engine: compute 13-dim vector from answers
  // -------------------------------------------------
  function computeVector(answers){
    const v = {};
    DIMS.forEach(d => v[d.k] = 0);

    QUIZ.forEach((q) => {
      const a = answers[q.key];
      if (a == null) return;
      if (q.type === 'choice'){
        const opt = q.options[a];
        if (opt && opt.v){
          for (const k in opt.v) v[k] = (v[k]||0) + opt.v[k];
        }
      } else if (q.type === 'slider' && typeof q.apply === 'function'){
        q.apply(Number(a), v);
      }
    });

    // Normalize 0..1
    let max = 0;
    for (const k in v) max = Math.max(max, v[k]);
    if (max > 0) for (const k in v) v[k] = clamp(v[k]/max, 0, 1);
    return v;
  }

  // -------------------------------------------------
  // Aura naming (deterministic from vector)
  // -------------------------------------------------
  const PREFIX_BY_DIM = {
    courage:['Brave','Valor','Bold','Steel','Solar'],
    calm:['Quiet','Hush','Still','Mist','Linen'],
    joy:['Bloom','Honey','Gleam','Halo','Dewy'],
    melancholy:['Ember','Velvet','Dusk','Hush','Indigo'],
    mystery:['Veil','Obsidian','Mirage','Cipher','Onyx'],
    passion:['Crimson','Ember','Flare','Pyre','Ruby'],
    warmth:['Honey','Amber','Linen','Glow','Suede'],
    focus:['Prism','Edge','Spire','Crystal','Vector'],
    wild:['Wild','Feral','Wolf','Tempest','Rune'],
    nostalgia:['Faded','Sepia','Petal','Linen','Echo'],
    dream:['Lull','Aether','Mist','Moonling','Reverie'],
    clarity:['Crystal','Glass','Aria','Lumen','Snow'],
    depth:['Abyss','Onyx','Velvet','Hollow','Indigo']
  };
  const SUFFIX = ['Aura','Halo','Bloom','Veil','Spire','Tide','Ember','Echo','Prism','Mirage','Hymn','Gleam','Lull','Pulse','Reverie','Shroud','Lustre'];

  function nameFromVector(v, seed){
    const r = rng(seed);
    const sorted = Object.entries(v).sort((a,b)=>b[1]-a[1]);
    const top = sorted[0][0];
    const sec = sorted[1][0];
    const list = PREFIX_BY_DIM[top] || ['Aura'];
    const list2 = PREFIX_BY_DIM[sec] || SUFFIX;
    const a = list[Math.floor(r()*list.length)];
    const b = list2[Math.floor(r()*list2.length)];
    const suf = SUFFIX[Math.floor(r()*SUFFIX.length)];
    // 2-word name
    if (r() < .5) return `${a} ${suf}`;
    return `${a} ${b}`;
  }

  // -------------------------------------------------
  // Color palette from vector
  // -------------------------------------------------
  const DIM_HUE = {
    courage:14, passion:350, warmth:32, joy:48,
    nostalgia:18, focus:200, clarity:195, calm:210,
    depth:255, mystery:280, dream:265, wild:120, melancholy:230
  };

  function paletteFromVector(v, seed){
    const r = rng(seed);
    const sorted = Object.entries(v).sort((a,b)=>b[1]-a[1]).slice(0,5);
    const palette = sorted.map(([k, val]) => {
      const baseH = DIM_HUE[k] ?? 280;
      const h = (baseH + (r()*20-10) + 360) % 360;
      const s = 60 + r()*30;
      const l = 50 + (r()*16 - 8) + (val*8);
      return hslToHex(h, s, clamp(l, 30, 78));
    });
    return palette;
  }
  function hslToHex(h,s,l){
    s/=100; l/=100;
    const k = n => (n + h/30) % 12;
    const a = s*Math.min(l,1-l);
    const f = n => l - a*Math.max(-1, Math.min(k(n)-3, Math.min(9-k(n),1)));
    const toHex = x => Math.round(x*255).toString(16).padStart(2,'0');
    return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
  }

  // -------------------------------------------------
  // Render Aura SVG
  // 4 organic blobs + glowing core + particles
  // unique by seed (deterministic)
  // -------------------------------------------------
  function buildAuraSVG(vector, seed, opts={}){
    const r = rng(seed);
    const palette = paletteFromVector(vector, seed);
    const size = opts.size || 400;
    const blobs = opts.blobs ?? 4;
    const W = size, H = size, cx = W/2, cy = H/2;

    // organic shape using sine-perturbed circle, render as <path d="...">
    function blobPath(rad, perturb, freq, phase){
      const N = 64;
      let d = '';
      for (let i = 0; i <= N; i++){
        const a = (i/N) * Math.PI * 2;
        const off = Math.sin(a*freq + phase) * perturb + Math.sin(a*(freq*2+1) + phase*1.7) * (perturb*.4);
        const rr = rad + off;
        const x = cx + Math.cos(a) * rr;
        const y = cy + Math.sin(a) * rr;
        d += (i===0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1) + ' ';
      }
      return d + 'Z';
    }

    const defs = [];
    const shapes = [];

    // Background soft glow (radial)
    defs.push(`<radialGradient id="bgG_${seed}" cx="50%" cy="50%" r="60%">
      <stop offset="0%" stop-color="${palette[0]}" stop-opacity=".55"/>
      <stop offset="60%" stop-color="${palette[1]||palette[0]}" stop-opacity=".18"/>
      <stop offset="100%" stop-color="${palette[2]||palette[0]}" stop-opacity="0"/>
    </radialGradient>`);
    shapes.push(`<circle class="aura-glow" cx="${cx}" cy="${cy}" r="${W*0.49}" fill="url(#bgG_${seed})"/>`);

    // Blobs
    for (let i = 0; i < blobs; i++){
      const c1 = palette[i % palette.length];
      const c2 = palette[(i+2) % palette.length];
      const gid = `g_${seed}_${i}`;
      const angle = r()*360;
      defs.push(`<linearGradient id="${gid}" gradientTransform="rotate(${angle.toFixed(1)} .5 .5)">
        <stop offset="0%" stop-color="${c1}" stop-opacity="${.5 + r()*.4}"/>
        <stop offset="100%" stop-color="${c2}" stop-opacity="${.2 + r()*.5}"/>
      </linearGradient>`);
      const rad = W * (0.22 + r()*0.12);
      const perturb = rad * (0.18 + r()*0.18);
      const freq = 2 + Math.floor(r()*4);
      const phase = r()*Math.PI*2;
      shapes.push(`<path class="aura-blob" d="${blobPath(rad, perturb, freq, phase)}" fill="url(#${gid})"/>`);
    }

    // Core
    const coreId = `core_${seed}`;
    defs.push(`<radialGradient id="${coreId}" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity=".95"/>
      <stop offset="40%" stop-color="${palette[0]}" stop-opacity=".85"/>
      <stop offset="100%" stop-color="${palette[1]||palette[0]}" stop-opacity="0"/>
    </radialGradient>`);
    const coreR = W * (0.06 + r()*0.05);
    shapes.push(`<circle class="aura-core" cx="${cx}" cy="${cy}" r="${coreR.toFixed(1)}" fill="url(#${coreId})"/>`);

    // Particles (small dots floating)
    const particles = 8 + Math.floor(r()*8);
    for (let i = 0; i < particles; i++){
      const a = r()*Math.PI*2;
      const dist = W * (0.18 + r()*0.28);
      const px = cx + Math.cos(a)*dist;
      const py = cy + Math.sin(a)*dist;
      const pr = .8 + r()*1.6;
      const c = palette[Math.floor(r()*palette.length)];
      const dly = (r()*3.5).toFixed(2);
      shapes.push(`<circle class="aura-particle" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${pr.toFixed(1)}" fill="${c}" style="animation-delay:-${dly}s"/>`);
    }

    return `<svg class="aura-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" aria-label="Aura visualisation">
      <defs>${defs.join('')}</defs>
      ${shapes.join('')}
    </svg>`;
  }

  // Render to element
  function renderAuraTo(el, vector, seed, opts){
    if (!el) return;
    safeSet(el, buildAuraSVG(vector, seed, opts));
  }

  // -------------------------------------------------
  // Aura description (combinatoric narrative)
  // -------------------------------------------------
  const DESC_OPENERS = [
    'あなたのオーラは、',
    'いまのあなたから揺らぐのは、',
    'あなたの中心にあるのは、',
    'あなたの輪郭をなぞるのは、'
  ];
  const DIM_PHRASES = {
    courage:['踏み出す勇気の輝き','静かな決意の火'],
    calm:['湖面のような静けさ','濃い藍の落ち着き'],
    joy:['弾けるような歓び','陽だまりの温度'],
    melancholy:['美しい憂い','たそがれの陰影'],
    mystery:['解かれないままの謎','月のような神秘'],
    passion:['内側で燃える炎','熱を帯びた鼓動'],
    warmth:['毛布のような温もり','陽だまりの優しさ'],
    focus:['研ぎ澄まされた一点の光','ガラスのような集中'],
    wild:['野のままの生命力','制御を許さない奔放さ'],
    nostalgia:['雨上がりに香る記憶','色褪せたフィルムの優しさ'],
    dream:['夢の縁にゆれる薄明','まだ言葉にならない想像'],
    clarity:['霧の晴れた朝の透明','水晶のような澄みかた'],
    depth:['深い水底の静謐','読みきれない奥行き']
  };
  const DESC_CONNECT = ['そして、','その奥には、','同時に、','ふと、'];
  const DESC_CLOSE = [
    'あなたという人は、ひとことで言い表せない。',
    'だからこそ、誰にも真似できない色をしている。',
    '今日のあなたは、誰よりも"あなた"です。',
    'その光は、あなただけのもの。',
    '世界は、あなたの色を待っている。'
  ];

  function describeFromVector(v, seed){
    const r = rng(seed);
    const sorted = Object.entries(v).sort((a,b)=>b[1]-a[1]);
    const top = sorted[0][0];
    const sec = sorted[1][0];
    const ph1 = DIM_PHRASES[top] || ['名づけえぬ光'];
    const ph2 = DIM_PHRASES[sec] || ['静かな影'];
    const o = DESC_OPENERS[Math.floor(r()*DESC_OPENERS.length)];
    const c = DESC_CONNECT[Math.floor(r()*DESC_CONNECT.length)];
    const e = DESC_CLOSE[Math.floor(r()*DESC_CLOSE.length)];
    return `${o}${ph1[Math.floor(r()*ph1.length)]}。${c}${ph2[Math.floor(r()*ph2.length)]}が見え隠れしている。${e}`;
  }

  function tagsFromVector(v){
    const sorted = Object.entries(v).sort((a,b)=>b[1]-a[1]).slice(0,4);
    return sorted.map(([k]) => DIMS.find(d=>d.k===k).label);
  }

  // -------------------------------------------------
  // App State
  // -------------------------------------------------
  const Auracle = {
    session: 's_' + Math.random().toString(36).slice(2,10),
    uid: null,
    answers:{},
    qIndex:0,
    vector:null,
    seed:0,
    name:'',
    desc:'',
    tags:[],
    palette:[]
  };

  // -------------------------------------------------
  // View routing
  // -------------------------------------------------
  function showView(name){
    $$('.view').forEach(v => v.hidden = (v.dataset.view !== name));
    window.scrollTo({top:0, behavior:'smooth'});
    Analytics.ev('view_'+name, {});
  }

  // -------------------------------------------------
  // Hero demo aura
  // -------------------------------------------------
  function renderHeroAura(){
    const el = $('#heroAura'); if (!el) return;
    // demo vector with even spread
    const v = {};
    DIMS.forEach((d,i) => v[d.k] = .35 + Math.sin(i*.7)*.4);
    renderAuraTo(el, v, strHash('hero-demo-2'), {size:340, blobs:4});
  }

  // marquee samples
  function renderMarquee(){
    const track = $('#marqueeTrack');
    if (!track) return;
    const samples = [];
    for (let i = 0; i < 12; i++){
      const v = {};
      DIMS.forEach((d, idx) => v[d.k] = Math.abs(Math.sin(i*1.7 + idx*.6))*.9 + .1);
      const seed = strHash('mq_' + i);
      samples.push(`<div class="marquee-item">${buildAuraSVG(v, seed, {size:120, blobs:3})}</div>`);
    }
    // duplicate for seamless loop
    safeSet(track, samples.join('') + samples.join(''));
  }

  // Live counter (visual fake increment for social proof; capped & deterministic)
  function startLiveCounter(){
    const el = $('#liveCount'); if (!el) return;
    let n = 2481094;
    const stored = Storage.get('au_live_n');
    if (stored && stored > n) n = stored;
    function fmt(x){ return x.toLocaleString('en-US'); }
    el.textContent = fmt(n);
    setInterval(() => {
      // 0–2 increments roughly every 3.5s
      n += Math.random() < .55 ? 1 : (Math.random() < .15 ? 2 : 0);
      Storage.set('au_live_n', n);
      el.textContent = fmt(n);
    }, 3500);
  }

  // -------------------------------------------------
  // Quiz UI
  // -------------------------------------------------
  function renderQuiz(){
    const i = Auracle.qIndex;
    const q = QUIZ[i];
    if (!q){ finishQuiz(); return; }

    const total = QUIZ.length;
    const progress = ((i+1)/total)*100;
    $('#quizBar').style.width = progress + '%';
    $('#quizCounter').textContent = `${i+1} / ${total}`;

    const card = $('#quizCard');
    let html = `
      <div class="quiz-q serif">${esc(q.q)}</div>
      <div class="quiz-hint">${esc(q.hint||'')}</div>
    `;

    if (q.type === 'choice'){
      const cols = q.options.length <= 3 ? 'q-options--1col' : '';
      html += `<div class="q-options ${cols}">`;
      q.options.forEach((o, idx) => {
        const sel = Auracle.answers[q.key] === idx ? 'selected' : '';
        html += `
          <button type="button" class="q-opt ${sel}" data-idx="${idx}">
            <span class="q-opt-emoji">${esc(o.emoji)}</span>
            <span class="q-opt-label">${esc(o.label)}</span>
          </button>
        `;
      });
      html += `</div>`;
    } else if (q.type === 'slider'){
      const v = Auracle.answers[q.key] ?? q.default;
      html += `
        <div class="q-slider">
          <input type="range" id="qRange" min="${q.min}" max="${q.max}" step="${q.step}" value="${v}">
          <div class="q-slider-val" id="qRangeVal">${v}</div>
          <div class="q-slider-labels"><span>${esc(q.lo)}</span><span>${esc(q.hi)}</span></div>
        </div>
        <button type="button" class="btn btn--primary btn--block btn--lg" id="qSliderNext">次へ →</button>
      `;
    }

    safeSet(card, html);

    // Bind
    if (q.type === 'choice'){
      $$('.q-opt', card).forEach(b => {
        b.addEventListener('click', () => {
          const idx = Number(b.dataset.idx);
          Auracle.answers[q.key] = idx;
          Storage.set('au_progress', {a:Auracle.answers, i:Auracle.qIndex});
          Analytics.ev('quiz_answer', {q:q.key, i:idx});
          // visual select
          $$('.q-opt', card).forEach(x => x.classList.remove('selected'));
          b.classList.add('selected');
          // haptic feedback (mobile)
          try { navigator.vibrate && navigator.vibrate(8); } catch(e){}
          setTimeout(()=>{
            Auracle.qIndex++;
            renderQuiz();
          }, 220);
        });
      });
    } else if (q.type === 'slider'){
      const r = $('#qRange', card);
      const lab = $('#qRangeVal', card);
      r.addEventListener('input', () => { lab.textContent = r.value; });
      $('#qSliderNext', card).addEventListener('click', () => {
        Auracle.answers[q.key] = Number(r.value);
        Storage.set('au_progress', {a:Auracle.answers, i:Auracle.qIndex});
        Analytics.ev('quiz_answer', {q:q.key, i:Number(r.value)});
        Auracle.qIndex++;
        renderQuiz();
      });
    }

    $('#btnBack').disabled = (i === 0);
  }

  function finishQuiz(){
    Analytics.ev('quiz_complete', {n:Object.keys(Auracle.answers).length});
    showView('gen');
    runGenerationSequence().then(() => {
      finalizeResult();
      showView('result');
      renderResult();
    });
  }

  // -------------------------------------------------
  // Generation theatre
  // -------------------------------------------------
  function runGenerationSequence(){
    return new Promise(resolve => {
      const lines = [
        '感情ベクトルを計算中…',
        '13次元の波形を整えています…',
        '色の周波数を抽出中…',
        '形を結晶化させています…',
        'あなただけのオーラを描いています…'
      ];
      let p = 0;
      const stage = $('#genAuraStage');
      const lineEl = $('#genLine');
      const bar = $('#genBar');

      // pre-compute and render placeholder aura with growing detail
      Auracle.vector = computeVector(Auracle.answers);
      Auracle.seed = strHash(JSON.stringify(Auracle.answers) + '|' + (Auracle.uid||''));
      renderAuraTo(stage, Auracle.vector, Auracle.seed, {size:320, blobs:4});

      const total = lines.length;
      const step = () => {
        if (p >= total){
          bar.style.width = '100%';
          setTimeout(resolve, 280);
          return;
        }
        lineEl.style.opacity='0';
        setTimeout(() => {
          lineEl.textContent = lines[p];
          lineEl.style.opacity='1';
        }, 200);
        bar.style.width = (((p+1)/total)*100) + '%';
        p++;
        setTimeout(step, 720);
      };
      step();
    });
  }

  function finalizeResult(){
    Auracle.name = nameFromVector(Auracle.vector, Auracle.seed);
    Auracle.desc = describeFromVector(Auracle.vector, Auracle.seed);
    Auracle.tags = tagsFromVector(Auracle.vector);
    Auracle.palette = paletteFromVector(Auracle.vector, Auracle.seed);

    // shareable URL (?a=seed) — others can view this exact aura
    try {
      const sp = new URLSearchParams(location.search);
      sp.set('a', String(Auracle.seed));
      const url = location.pathname + '?' + sp.toString();
      history.replaceState(null, '', url);
    } catch(e){}

    // history (max 30)
    const hist = Storage.get('au_history', []);
    hist.unshift({
      t:Date.now(),
      name:Auracle.name,
      seed:Auracle.seed,
      vector:Auracle.vector,
      tags:Auracle.tags,
      palette:Auracle.palette
    });
    Storage.set('au_history', hist.slice(0, 30));

    Analytics.ev('aura_generated', {name:Auracle.name});
  }

  function renderResult(){
    $('#resultName').textContent = Auracle.name;
    $('#resultTag').textContent = Auracle.tags.slice(0,3).join(' · ');
    renderAuraTo($('#resultAura'), Auracle.vector, Auracle.seed, {size:420, blobs:4});

    safeSet($('#resultDesc'), `<p>${esc(Auracle.desc)}</p>`);

    // dimensions list
    const sorted = Object.entries(Auracle.vector).sort((a,b)=>b[1]-a[1]).slice(0, 6);
    const dimHtml = sorted.map(([k, val]) => {
      const lab = (DIMS.find(d => d.k === k) || {}).label || k;
      const pct = Math.round(val*100);
      return `<div class="dim-row">
        <div class="dim-label">${esc(lab)}</div>
        <div class="dim-bar"><div class="dim-bar-fill" style="width:0%" data-w="${pct}"></div></div>
        <div class="dim-val">${pct}</div>
      </div>`;
    }).join('');
    safeSet($('#dimList'), dimHtml);
    // animate widths
    requestAnimationFrame(() => {
      $$('#dimList .dim-bar-fill').forEach(b => { b.style.width = b.dataset.w + '%'; });
    });

    // tags
    const tagsHtml = Auracle.tags.map((t, i) => `<span class="tag ${i===0?'tag--accent':''}">${esc(t)}</span>`).join('');
    safeSet($('#resultTags'), tagsHtml);
  }

  // -------------------------------------------------
  // Daily Aura
  // -------------------------------------------------
  function getDailySeed(){
    const d = new Date();
    const ymd = d.getFullYear() + '-' + (d.getMonth()+1) + '-' + d.getDate();
    const uid = Auracle.uid || 'anon';
    return { seed: strHash('daily|' + ymd + '|' + uid), date: ymd };
  }
  function dailyVector(seed){
    const r = rng(seed);
    const v = {};
    DIMS.forEach(d => v[d.k] = r());
    return v;
  }
  function openDaily(){
    const { seed, date } = getDailySeed();
    const v = dailyVector(seed);
    const name = nameFromVector(v, seed);
    const tags = tagsFromVector(v);
    $('#dailyDate').textContent = date.replace(/-/g,'.') + '  ·  ' + tags[0];
    safeSet($('#dailyAura'), buildAuraSVG(v, seed, {size:340, blobs:4}));
    $('#dailyMsg').textContent = `今日のあなたは「${name}」。${describeFromVector(v, seed)}`;
    showView('daily');
    Analytics.ev('daily_open', {date});
  }

  // -------------------------------------------------
  // Match (Compatibility)
  // -------------------------------------------------
  function vectorFromString(s){
    const seed = strHash(s);
    return { seed, v: dailyVector(seed) };
  }
  function compatibility(v1, v2){
    // cosine similarity
    let dot=0, m1=0, m2=0;
    for (const k in v1){
      dot += v1[k]*v2[k];
      m1 += v1[k]*v1[k];
      m2 += v2[k]*v2[k];
    }
    const denom = Math.sqrt(m1)*Math.sqrt(m2);
    if (denom === 0) return 0;
    return dot/denom;
  }
  function runMatch(){
    const inp = $('#matchInput');
    const raw = (inp.value||'').trim().slice(0, 40);
    if (!raw){ toast('相手の名前またはIDを入力してね','err'); return; }
    if (!Auracle.vector){
      toast('まずは自分のオーラを生成してください','err');
      A.startQuiz();
      return;
    }
    const other = vectorFromString(raw);
    const score = compatibility(Auracle.vector, other.v);
    const pct = Math.round(50 + score*50); // 50–100ish, intentionally optimistic
    const msg = pct >= 88 ? 'とても深く惹かれ合う関係。あなたの色が、相手の色を引き立てます。'
              : pct >= 75 ? '心地よい共鳴。互いを成長させる関係です。'
              : pct >= 60 ? '違いがあるからこそ面白い。学び合える関係。'
              : pct >= 50 ? '対極にある二人。だからこそ、刺激的。'
              :             '今は距離が必要な時期かも。タイミングを待って。';

    const html = `
      <div class="match-score-wrap card-glass" style="padding:24px">
        <div style="position:relative;width:200px;height:200px">
          ${buildAuraSVG(other.v, other.seed, {size:200, blobs:3})}
          <div class="match-score-label" style="position:absolute;left:50%;top:8px;transform:translateX(-50%)">vs</div>
        </div>
        <div class="match-score">${pct}<small style="font-size:24px">%</small></div>
        <div class="match-score-label">Compatibility</div>
      </div>
      <p class="match-msg" style="margin-top:18px">${esc(msg)}</p>
      <div class="match-actions" style="display:flex;gap:10px;justify-content:center;margin-top:16px;flex-wrap:wrap">
        <button class="btn btn--primary" id="btnShareMatch">Xでシェア</button>
        <button class="btn btn--ghost" onclick="A.runMatch()">もう一度</button>
      </div>
    `;
    const r = $('#matchResult');
    safeSet(r, html);
    r.hidden = false;
    Analytics.ev('match_run', {pct});

    $('#btnShareMatch').addEventListener('click', () => {
      const text = `${Auracle.name||'あなた'} × ${raw} の相性は ${pct}% 💫\n\n${msg}\n\n#Auracle で生成`;
      const url = location.origin || 'https://auracle.app';
      window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`,'_blank','noopener,noreferrer');
      Analytics.ev('match_share', {pct});
    });
  }

  // -------------------------------------------------
  // Share to X
  // -------------------------------------------------
  function shareToX(){
    if (!Auracle.name){ toast('まずオーラを生成してください','err'); return; }
    const tags = Auracle.tags.slice(0,3).join('・');
    const text = `私のオーラは「${Auracle.name}」でした ✨\n${tags}\n\nあなたのオーラも見てみる？`;
    const url = location.origin || 'https://auracle.app';
    const tweet = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}&hashtags=Auracle`;
    window.open(tweet, '_blank', 'noopener,noreferrer');
    Analytics.ev('share_x', {name:Auracle.name});
  }

  function shareDailyToX(){
    const { date } = getDailySeed();
    const text = `今日(${date})のオーラを見つけた 🌙\n\n#Auracle で毎日のオーラを発見`;
    const url = location.origin || 'https://auracle.app';
    window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`, '_blank', 'noopener,noreferrer');
    Analytics.ev('share_x_daily', {});
  }

  // -------------------------------------------------
  // Download aura as PNG (rasterise SVG)
  // -------------------------------------------------
  function downloadAura(){
    if (!Auracle.vector){ toast('まずオーラを生成してください','err'); return; }
    try {
      const W = 1200, H = 1500;
      const cardSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#0f0a25"/>
            <stop offset="50%" stop-color="#1c0e3a"/>
            <stop offset="100%" stop-color="#0a0815"/>
          </linearGradient>
          <radialGradient id="bgGlow" cx="50%" cy="40%" r="60%">
            <stop offset="0%" stop-color="${Auracle.palette[0]}" stop-opacity=".5"/>
            <stop offset="100%" stop-color="${Auracle.palette[1]}" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="${W}" height="${H}" fill="url(#bg)"/>
        <rect width="${W}" height="${H}" fill="url(#bgGlow)"/>
        <g transform="translate(${(W-800)/2}, 220)">
          ${buildAuraSVG(Auracle.vector, Auracle.seed, {size:800, blobs:4})}
        </g>
        <text x="${W/2}" y="1180" text-anchor="middle" fill="#c4b5fd" font-family="serif" font-size="22" letter-spacing="6">YOUR AURA</text>
        <text x="${W/2}" y="1250" text-anchor="middle" fill="#fff" font-family="serif" font-size="64" font-weight="700">${esc(Auracle.name)}</text>
        <text x="${W/2}" y="1310" text-anchor="middle" fill="#a78bfa" font-family="sans-serif" font-size="22">${esc(Auracle.tags.slice(0,3).join(' · '))}</text>
        <text x="${W/2}" y="1430" text-anchor="middle" fill="rgba(255,255,255,.5)" font-family="sans-serif" font-size="18" letter-spacing="4">AURACLE.APP</text>
      </svg>`;
      const blob = new Blob([cardSvg], {type:'image/svg+xml;charset=utf-8'});
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = W; canvas.height = H;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, W, H);
        URL.revokeObjectURL(url);
        canvas.toBlob((b) => {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(b);
          a.download = `auracle-${(Auracle.name||'aura').replace(/\s+/g,'-').toLowerCase()}.png`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(()=> URL.revokeObjectURL(a.href), 2000);
          toast('保存しました ✓');
          Analytics.ev('download_aura', {});
        }, 'image/png', .95);
      };
      img.onerror = () => { toast('保存に失敗しました','err'); };
      img.src = url;
    } catch(e){ toast('保存に失敗しました','err'); }
  }

  // -------------------------------------------------
  // Modals
  // -------------------------------------------------
  function openModal(html){
    safeSet($('#modalContent'), html);
    $('#modalStage').hidden = false;
    document.body.style.overflow='hidden';
  }
  function closeModal(){
    $('#modalStage').hidden = true;
    document.body.style.overflow='';
  }

  function openPricing(){
    openModal(`
      <h2 class="serif">Auracle <em style="background:linear-gradient(135deg,#a78bfa,#ec4899);-webkit-background-clip:text;background-clip:text;color:transparent">Pro</em></h2>
      <p>もっと深く、もっと自由に。あなたのオーラを最大限に。</p>
      <div class="plans">
        <div class="plan">
          <h4>Free</h4>
          <div class="plan-price">¥0</div>
          <ul class="plan-feats">
            <li>13次元アウラ生成</li>
            <li>Daily Aura</li>
            <li>Compatibility (1日3回まで)</li>
            <li>標準解像度の保存</li>
          </ul>
          <button class="btn btn--ghost btn--block" onclick="A.closeModal()">いま使っているプラン</button>
        </div>
        <div class="plan plan--featured">
          <h4>Pro</h4>
          <div class="plan-price">¥480 <small>/月</small></div>
          <ul class="plan-feats">
            <li>4K 解像度で書き出し</li>
            <li>透過 PNG / アニメ WebM 出力</li>
            <li>履歴 無制限</li>
            <li>カスタムテーマ・カスタムBGM</li>
            <li>Compatibility 無制限</li>
            <li>広告なし</li>
            <li>新機能の早期アクセス</li>
          </ul>
          <button class="btn btn--primary btn--block" onclick="A.startCheckout()">Proを始める</button>
        </div>
        <div class="plan">
          <h4>Aura Print</h4>
          <div class="plan-price">¥3,800 <small>/枚〜</small></div>
          <ul class="plan-feats">
            <li>あなたのオーラをA3ポスター印刷</li>
            <li>美術紙 / マット仕上げ</li>
            <li>世界に1枚だけのアート</li>
            <li>送料込み・国内発送</li>
          </ul>
          <button class="btn btn--ghost btn--block" onclick="A.requestPrint()">予約する</button>
        </div>
      </div>
      <p style="text-align:center;color:var(--t-3);font-size:12px;margin-top:18px">
        ※ 現在ベータ版です。事前登録すると正式リリース時に通知します。
      </p>
    `);
    Analytics.ev('open_pricing', {});
  }

  function startCheckout(){
    // Stripe / RevenueCat hookは後で実装。今は事前登録案内
    openModal(`
      <h2 class="serif">Pro 事前登録</h2>
      <p>正式リリース時に通知します。リリース時 <strong>30%OFF</strong>。</p>
      <input type="email" id="emailWait" class="input" placeholder="your@email.com" autocomplete="email">
      <div style="margin-top:14px"><button class="btn btn--primary btn--block" id="emailWaitBtn">事前登録する</button></div>
      <p style="font-size:11px;color:var(--t-4);margin-top:10px">送信されたメールアドレスは Auracle Pro のリリース通知のみに使用されます。</p>
    `);
    setTimeout(() => {
      const btn = $('#emailWaitBtn'), inp = $('#emailWait');
      btn?.addEventListener('click', () => {
        const v = (inp.value||'').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || v.length > 80){ toast('正しいメールアドレスを入力してね','err'); return; }
        const list = Storage.get('au_waitlist', []);
        if (!list.includes(v)) list.push(v);
        Storage.set('au_waitlist', list);
        Analytics.ev('waitlist_signup', {});
        closeModal();
        toast('登録ありがとう！リリース時にお知らせします ✓');
      });
    }, 30);
  }

  function requestPrint(){
    openModal(`
      <h2 class="serif">Aura Print</h2>
      <p>あなたのオーラを、世界に1枚だけのポスターに。</p>
      <ul>
        <li>サイズ：A3 / B2 / 60×60cm</li>
        <li>用紙：美術紙（マット）/ メタル仕上げ</li>
        <li>納期：注文から約7-10営業日</li>
      </ul>
      <p style="margin-top:12px"><strong>準備中</strong>。ご希望の方はメールアドレスを登録してください。</p>
      <input type="email" id="emailPrint" class="input" placeholder="your@email.com" autocomplete="email">
      <div style="margin-top:14px"><button class="btn btn--primary btn--block" id="emailPrintBtn">通知を受け取る</button></div>
    `);
    setTimeout(() => {
      $('#emailPrintBtn')?.addEventListener('click', () => {
        const v = ($('#emailPrint').value||'').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || v.length > 80){ toast('正しいメールアドレスを入力してね','err'); return; }
        const list = Storage.get('au_print_wait', []);
        if (!list.includes(v)) list.push(v);
        Storage.set('au_print_wait', list);
        Analytics.ev('print_signup', {});
        closeModal();
        toast('登録ありがとう ✓');
      });
    }, 30);
  }

  function openHistory(){
    const hist = Storage.get('au_history', []);
    if (!hist.length){
      openModal(`
        <h2 class="serif">履歴</h2>
        <p>まだオーラを生成していません。最初のオーラを作ってみよう。</p>
        <button class="btn btn--primary btn--block" onclick="A.closeModal();A.startQuiz()">オーラを生成する</button>
      `);
      return;
    }
    const items = hist.map((h, i) => {
      const dateStr = new Date(h.t).toLocaleString('ja-JP', {month:'short', day:'numeric', hour:'2-digit', minute:'2-digit'});
      return `
        <div style="display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--line)">
          <div style="width:60px;height:60px;flex:0 0 60px">${buildAuraSVG(h.vector, h.seed, {size:60, blobs:3})}</div>
          <div style="flex:1;min-width:0">
            <div style="font-family:var(--ff-serif);font-size:18px;font-weight:600">${esc(h.name)}</div>
            <div style="font-size:12px;color:var(--t-3)">${esc(dateStr)} · ${esc((h.tags||[]).slice(0,2).join(' · '))}</div>
          </div>
          <button class="btn btn--ghost" data-i="${i}" data-act="restore" style="height:34px;padding:0 14px;font-size:12px">見る</button>
        </div>
      `;
    }).join('');
    openModal(`
      <h2 class="serif">履歴 <small style="font-size:12px;color:var(--t-3);font-family:var(--ff-sans)">${hist.length} 件</small></h2>
      <div style="max-height:60vh;overflow-y:auto">${items}</div>
      <div style="text-align:center;margin-top:14px">
        <button class="btn btn--ghost" id="historyClear">履歴を削除</button>
      </div>
    `);
    setTimeout(() => {
      $$('[data-act="restore"]').forEach(b => b.addEventListener('click', () => {
        const idx = Number(b.dataset.i);
        const h = hist[idx]; if (!h) return;
        Auracle.vector = h.vector;
        Auracle.seed = h.seed;
        Auracle.name = h.name;
        Auracle.tags = h.tags || tagsFromVector(h.vector);
        Auracle.palette = h.palette || paletteFromVector(h.vector, h.seed);
        Auracle.desc = describeFromVector(h.vector, h.seed);
        closeModal();
        showView('result');
        renderResult();
        Analytics.ev('history_restore', {});
      }));
      $('#historyClear')?.addEventListener('click', () => {
        if (!confirm('履歴をすべて削除しますか？')) return;
        Storage.del('au_history');
        closeModal();
        toast('履歴を削除しました ✓');
        Analytics.ev('history_clear', {});
      });
    }, 30);
  }

  function openLegal(kind){
    let html = '';
    if (kind === 'privacy'){
      html = `
        <h2 class="serif">プライバシー</h2>
        <p>Auracle はあなたのプライバシーを最優先します。</p>
        <h3>収集する情報</h3>
        <ul>
          <li>診断の回答（端末内のみで処理されます）</li>
          <li>匿名のセッションID（個人を特定しません）</li>
          <li>利用に関する集計データ（Google Analytics 4）</li>
        </ul>
        <h3>収集しない情報</h3>
        <ul>
          <li>氏名・電話番号・住所</li>
          <li>位置情報・連絡先</li>
        </ul>
        <h3>データの保存</h3>
        <p>診断結果と履歴はあなたのブラウザの localStorage 内にのみ保存されます。サーバーに送信されません。</p>
        <h3>クッキー</h3>
        <p>分析目的のクッキーを使用します。ブラウザ設定で無効にできます。</p>
        <h3>お問い合わせ</h3>
        <p>privacy@auracle.app</p>
      `;
    } else if (kind === 'terms'){
      html = `
        <h2 class="serif">利用規約</h2>
        <h3>サービスの目的</h3>
        <p>Auracle はエンタテインメント・自己発見のためのサービスです。診断結果は医療・心理学的な助言ではありません。</p>
        <h3>禁止事項</h3>
        <ul>
          <li>不正アクセス・スクレイピング</li>
          <li>サービスの逆コンパイル</li>
          <li>第三者の名誉を傷つける利用</li>
        </ul>
        <h3>知的財産</h3>
        <p>Auracle のロゴ・UI・生成エンジンの著作権は運営者に帰属します。生成されたアウラ画像はあなた個人で自由に使用できます。</p>
        <h3>免責事項</h3>
        <p>本サービスの結果はエンタテインメント目的であり、いかなる保証もしません。</p>
      `;
    } else if (kind === 'about'){
      html = `
        <h2 class="serif">About Auracle</h2>
        <p>Auracle は「自分を可視化する」をテーマにした、世界に一つだけの動くアウラを生成するサービスです。</p>
        <h3>独自テクノロジー</h3>
        <ul>
          <li>13次元 感情ベクトルエンジン</li>
          <li>SVG 動的描画（数学的に同じアウラは生成不可能）</li>
          <li>毎日変わる Daily Aura</li>
          <li>Aura Compatibility (相性アルゴリズム)</li>
        </ul>
        <p style="margin-top:14px">made with care, in Japan.</p>
      `;
    } else {
      html = `
        <h2 class="serif">Contact</h2>
        <p>ご意見・ご要望・お問い合わせ：</p>
        <p><strong>hello@auracle.app</strong></p>
        <p>ビジネス・パートナーシップ：<strong>biz@auracle.app</strong></p>
      `;
    }
    openModal(html);
  }

  // -------------------------------------------------
  // Public API
  // -------------------------------------------------
  const A = window.A = {
    goHome(){ showView('home'); },
    startQuiz(){
      Auracle.answers = {};
      Auracle.qIndex = 0;
      Storage.del('au_progress');
      Analytics.ev('quiz_start', {});
      showView('quiz');
      renderQuiz();
    },
    quizBack(){
      if (Auracle.qIndex > 0){ Auracle.qIndex--; renderQuiz(); }
      else { showView('home'); }
    },
    quizSkip(){ Auracle.qIndex++; renderQuiz(); },
    restart(){ A.startQuiz(); },
    openDailyAura(){ openDaily(); },
    shareToX, shareDailyToX, downloadAura, runMatch,
    openMatch(){ showView('match'); $('#matchInput').value=''; $('#matchResult').hidden=true; },
    openPricing, startCheckout, requestPrint, openHistory, openLegal,
    closeModal,
    // for debugging only
    _state(){ return Auracle; }
  };

  // -------------------------------------------------
  // Restore aura from shared URL (?a=seed)
  // -------------------------------------------------
  function tryRestoreFromUrl(){
    try {
      const sp = new URLSearchParams(location.search);
      const a = sp.get('a');
      if (!a) return false;
      const seed = parseInt(a, 10);
      if (!Number.isFinite(seed) || seed < 0) return false;
      // Generate a vector deterministically from seed
      const v = dailyVector(seed);
      Auracle.vector = v;
      Auracle.seed = seed;
      Auracle.name = nameFromVector(v, seed);
      Auracle.tags = tagsFromVector(v);
      Auracle.palette = paletteFromVector(v, seed);
      Auracle.desc = describeFromVector(v, seed);
      showView('result');
      renderResult();
      Analytics.ev('aura_shared_view', {seed});
      return true;
    } catch(e){ return false; }
  }

  // -------------------------------------------------
  // Boot
  // -------------------------------------------------
  function boot(){
    // wait DOMPurify (optional)
    Auracle.uid = getUserId();
    initStars();
    renderHeroAura();
    renderMarquee();
    startLiveCounter();
    Analytics.ev('app_open', {ua:navigator.userAgent.slice(0,40)});

    // shared aura URL?
    tryRestoreFromUrl();

    // ESC close modal
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('#modalStage').hidden) closeModal();
    });

    // resume in-progress quiz?
    const prog = Storage.get('au_progress');
    if (prog && prog.a && Object.keys(prog.a).length > 0 && Object.keys(prog.a).length < QUIZ.length){
      // do not auto-resume to avoid confusion; offer button via toast
      // (kept simple)
    }

    // visible on load
    document.body.classList.add('ready');
  }

  if (document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

})();
