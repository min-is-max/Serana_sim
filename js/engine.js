/* 오라클의 밤 — Visual Novel Engine (vanilla, no build) */
(function () {
  'use strict';

  const VN = window.VN;
  const A = window.ASSETS;
  const $ = (s, r = document) => r.querySelector(s);
  const LS = {
    save:  'oracle-night-v1:save',
    auto:  'oracle-night-v1:auto',
    prog:  'oracle-night-v1:progress',
    read:  'oracle-night-v1:read',
    set:   'oracle-night-v1:settings'
  };
  const readJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const writeJSON = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  /* ── 자산 경로 ── */
  const ROOM = { ext:'observatory_exterior', hub:'observatory_interior_hub', sky:'room_sky_observing',
    birth:'room_birth_sky', lunar:'room_lunar_calendar', orrery:'room_planet_orrery', archive:'room_cosmic_archive' };
  function art(id) {
    if (!id) return null;
    if (ROOM[id]) return 'assets/rooms/' + ROOM[id] + '.webp';
    let m = /^mv(\d+)$/.exec(id);
    if (m && A.mv[String(parseInt(m[1], 10))]) return A.mv[String(parseInt(m[1], 10))];
    m = /^il(\d+)$/.exec(id);
    if (m && A.il[String(parseInt(m[1], 10))]) return A.il[String(parseInt(m[1], 10))];
    if (id === 'ext' || id === 'hub') return null;
    return null;
  }
  const IL_LABEL = {
    1:'천문대의 첫 인사',2:'운명의 실',3:'듣는 사람',4:'타로의 현재',5:'궤도 리딩',
    6:'따뜻한 미소',7:'깃펜으로',8:'망원경의 시선',9:'비밀스러운 속삭임',
    10:'시간의 나침반',11:'차 한 잔의 휴식',12:'조심스러운 경고',13:'놀란 눈',
    14:'축복의 오브',15:'달 아래의 작별'
  };

  /* ── 상태 ── */
  const state = { scene:null, idx:0, a:0, t:0, r:0, flags:{}, chapter:0, extra:[], log:[], ending:null };
  let mx = { a:1, t:1, r:1 };
  let typing = false, typeTimer = null, fullText = '', autoTimer = null, autoOn = false, skipOn = false;
  let busy = false, endingShown = false, currentArtId = null;

  const progress = readJSON(LS.prog, { unlocked: [0], endings: {}, gallery: [] });
  let settings = readJSON(LS.set, { mute: false });
  const readSet = new Set(readJSON(LS.read, []));

  /* ── 최대 스탯 계산 (엔딩 임계값 정규화) ── */
  (function calcMax() {
    mx = { a:0, t:0, r:0 };
    for (const key in VN.scenes) {
      const lines = VN.scenes[key].lines || [];
      for (const ln of lines) {
        if (ln[0] === 'choice') {
          let ba = 0, bt = 0, br = 0;
          for (const o of ln[1]) { ba = Math.max(ba, o.a || 0); bt = Math.max(bt, o.tr || 0); br = Math.max(br, o.r || 0); }
          mx.a += ba; mx.t += bt; mx.r += br;
        }
      }
    }
    mx.a = Math.max(mx.a, 1); mx.t = Math.max(mx.t, 1); mx.r = Math.max(mx.r, 1);
  })();

  /* ── 오디오 ── */
  const Audio2 = (function () {
    let ctx = null, master = null, ambGain = null, started = false;
    function init() {
      if (ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = settings.mute ? 0 : 0.5; master.connect(ctx.destination);
    }
    function ambient() {
      if (!ctx || started) return; started = true;
      ambGain = ctx.createGain(); ambGain.gain.value = 0.0; ambGain.connect(master);
      ambGain.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 6);
      [55, 82.5, 110].forEach((f, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
        o.type = i === 2 ? 'sine' : 'triangle'; o.frequency.value = f;
        g.gain.value = i === 2 ? 0.06 : 0.12;
        lfo.frequency.value = 0.03 + i * 0.017; lg.gain.value = 0.05;
        lfo.connect(lg); lg.connect(g.gain);
        o.connect(g); g.connect(ambGain); o.start(); lfo.start();
      });
      const buf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.3;
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 620; bp.Q.value = 0.7;
      const ng = ctx.createGain(); ng.gain.value = 0.05;
      src.connect(bp); bp.connect(ng); ng.connect(ambGain); src.start();
    }
    function blip(freq, dur, gain, type) {
      if (!ctx || settings.mute) return;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.value = 0; o.connect(g); g.connect(master);
      const t0 = ctx.currentTime;
      g.gain.linearRampToValueAtTime(gain, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.start(t0); o.stop(t0 + dur + 0.02);
    }
    return {
      start() {
        init();
        if (ctx && ctx.state === 'suspended') ctx.resume();
        ambient();
      },
      click() { blip(1180, 0.06, 0.05, 'triangle'); },
      choice() { blip(760, 0.16, 0.06, 'sine'); setTimeout(() => blip(1140, 0.2, 0.035, 'sine'), 60); },
      unlock() { blip(880, 0.5, 0.05, 'sine'); setTimeout(() => blip(1320, 0.6, 0.03, 'sine'), 110); },
      setMute(m) { if (master) master.gain.value = m ? 0 : 0.5; }
    };
  })();

  /* ── 배경 ── */
  let bgFront = $('#bgA'), bgBack = $('#bgB');
  function setBg(url, instant) {
    if (!url) return;
    if (bgFront.dataset.url === url) return;
    if (instant) {
      bgFront.style.backgroundImage = `url("${url}")`;
      bgFront.dataset.url = url; bgFront.classList.add('on');
      return;
    }
    const nxt = bgFront.classList.contains('on') ? bgBack : bgFront;
    const cur = nxt === bgFront ? bgBack : bgFront;
    nxt.style.backgroundImage = `url("${url}")`;
    nxt.dataset.url = url;
    nxt.classList.remove('on');
    void nxt.offsetWidth;
    nxt.classList.add('on');
    cur.classList.remove('on');
  }

  /* ── UI ── */
  const ui = {
    title: $('#title'), game: $('#game'), text: $('#dialogText'), name: $('#nameplate'),
    choices: $('#choices'), card: $('#chapterCard'), modal: $('#modal'),
    mTitle: $('#modalTitle'), mBody: $('#modalBody'), toast: $('#toast'), cue: $('#nextCue')
  };
  /* 대화창 높이 → 선택지 위치 계산 */
  (function trackDialog() {
    const el = document.getElementById('dialog');
    const set = () => document.documentElement.style.setProperty('--dlg-h', Math.round(el.offsetHeight) + 'px');
    if (window.ResizeObserver) new ResizeObserver(set).observe(el);
    addEventListener('resize', set); set();
  })();

  function toast(msg) {
    ui.toast.textContent = msg; ui.toast.classList.remove('hidden');
    clearTimeout(toast._t); toast._t = setTimeout(() => ui.toast.classList.add('hidden'), 1800);
  }
  function setName(who) {
    if (!who) { ui.name.classList.add('hide'); return; }
    ui.name.classList.remove('hide', 'narr');
    ui.name.innerHTML = '<span>' + who + '</span>';
    if (who === '나레이션') { ui.name.classList.add('narr'); }
  }
  function updateStats() {
    $('#barA').style.width = Math.min(100, Math.round(state.a / mx.a * 100)) + '%';
    $('#barT').style.width = Math.min(100, Math.round(state.t / mx.t * 100)) + '%';
    $('#barR').style.width = Math.min(100, Math.round(state.r / mx.r * 100)) + '%';
  }

  /* ── 타자기 ── */
  function typeText(str, narr) {
    clearInterval(typeTimer);
    fullText = str;
    typing = true;
    ui.cue.classList.remove('on');
    ui.text.classList.toggle('narr', !!narr);
    ui.text.textContent = '';
    const instant = skipOn;
    if (instant) { ui.text.textContent = str; finishType(); return; }
    let i = 0;
    const speed = 17;
    typeTimer = setInterval(() => {
      i += 1 + (i % 7 === 0 ? 1 : 0);
      ui.text.textContent = str.slice(0, i);
      if (i >= str.length) finishType();
    }, speed);
  }
  function finishType() {
    clearInterval(typeTimer);
    ui.text.textContent = fullText;
    typing = false;
    ui.cue.classList.add('on');
    if (autoOn) {
      clearTimeout(autoTimer);
      autoTimer = setTimeout(() => { if (autoOn && !typing && ui.choices.classList.contains('hidden')) advance(); },
        900 + fullText.length * 26);
    }
    if (skipOn) {
      clearTimeout(autoTimer);
      if (!readSet.has(state.scene + ':' + state.idx + (state.extra.length ? ':x' : ''))) {
        skipOn = false; document.getElementById('btnSkip').classList.remove('active');
        toast('읽지 않은 대사입니다 · 스킵을 멈춥니다');
        return;
      }
      autoTimer = setTimeout(() => { if (skipOn) advance(); }, 45);
    }
  }

  /* ── 진행 ── */
  function scene() { return VN.scenes[state.scene]; }
  function curLine() { return state.extra.length ? state.extra[0] : (scene().lines || [])[state.idx]; }

  function enterScene(id, opts) {
    if (!VN.scenes[id]) { console.warn('missing scene', id); return; }
    if (id === 'END') { goEnding(); return; }
    if (id === 'CREDIT') { /* 그대로 진행 */ }
    if (id === 'EOF') { showEndingCard(); return; }
    state.scene = id; state.idx = 0; state.extra = [];
    ui.choices.classList.add('hidden'); ui.choices.innerHTML = '';
    const ch = VN.chapters.findIndex(c => c.start === id);
    if (ch >= 0) {
      state.chapter = ch;
      if (!progress.unlocked.includes(ch)) { progress.unlocked.push(ch); writeJSON(LS.prog, progress); }
      if (!opts || !opts.noCard) showChapterCard(VN.chapters[ch]);
    }
    $('#chapterTag').textContent = (VN.chapters[state.chapter].day + ' · ' + VN.chapters[state.chapter].title);
    if (scene().bg) setBg(art(scene().bg));
    play();
    if (!opts || !opts.noSave) autoSave();
  }

  function showChapterCard(ch) {
    ui.game.classList.add('card-on');
    ui.card.classList.remove('hidden');
    $('#ccEyebrow').textContent = ch.day;
    $('#ccTitle').textContent = ch.title;
    $('#ccSub').textContent = ch.sub || '';
    setTimeout(() => { ui.card.classList.add('hidden'); ui.game.classList.remove('card-on'); }, 2000);
  }

  function play() {
    busy = false;
    const ln = curLine();
    if (!ln) { goNextScene(); return; }
    const type = ln[0];
    if (type === 'n' || type === 'me' || type === 's') {
      if (!ui.choices.classList.contains('hidden')) { ui.choices.classList.add('hidden'); ui.choices.innerHTML = ''; }
      let who = null;
      if (type === 's') who = '세레나';
      else if (type === 'me') who = '나';
      setName(who);
      if (type !== 's') { /* narration keeps no art change */ }
      if (ln[2]) { const u = art(ln[2]); if (u) { setBg(u); unlockCG(ln[2]); } }
      state.count = (state.count || 0) + 1;
      pushLog(who, ln[1]);
      typeText(ln[1], type !== 's' && type !== 'me');
      markRead();
      return;
    }
    if (type === 'art' || type === 'bg') {
      const u = art(ln[1]); if (u) { setBg(u); unlockCG(ln[1]); }
      advance(); return;
    }
    if (type === 'flag') { state.flags[ln[1]] = true; advance(); return; }
    if (type === 'choice') { showChoices(ln[1]); return; }
    if (type === 'go') { goNextScene(ln[1]); return; }
    advance();
  }

  function advance() {
    if (!ui.choices.classList.contains('hidden')) return;
    if (typing) { clearInterval(typeTimer); ui.text.textContent = fullText; typing = false; ui.cue.classList.add('on'); return; }
    clearTimeout(autoTimer);
    if (state.extra.length) state.extra.shift(); else state.idx++;
    play();
  }

  function goNextScene(nextId) {
    const ln = curLine();
    const target = nextId || (ln && ln[0] === 'go' ? ln[1] : null);
    if (!target) { showEndingCard(); return; }
    if (state.extra.length) state.extra = [];
    if (target === 'END') { goEnding(); return; }
    enterScene(target);
  }

  function markRead() {
    const k = state.scene + ':' + state.idx + (state.extra.length ? ':x' : '');
    if (!readSet.has(k)) { readSet.add(k); if (readSet.size % 12 === 0) writeJSON(LS.read, [...readSet]); }
  }
  function isRead() {
    return readSet.has(state.scene + ':' + state.idx + (state.extra.length ? ':x' : ''));
  }

  function pushLog(who, text) {
    state.log.push({ who, text });
    if (state.log.length > 240) state.log.shift();
  }

  /* ── 선택지 ── */
  function showChoices(opts) {
    document.documentElement.style.setProperty('--dlg-h', Math.round(ui.dialog ? ui.dialog.offsetHeight : document.getElementById('dialog').offsetHeight) + 'px');
    ui.choices.innerHTML = '';
    ui.choices.classList.remove('hidden');
    ui.cue.classList.remove('on');
    opts.forEach((o, i) => {
      const b = document.createElement('button');
      b.style.animationDelay = (i * 70) + 'ms';
      b.innerHTML = o.t + (o.hint ? `<span class="hint">${o.hint}</span>` : '');
      b.addEventListener('click', (e) => { e.stopPropagation(); pick(o); });
      ui.choices.appendChild(b);
    });
    clearTimeout(autoTimer);
    autoOn = false; $('#btnAuto').classList.remove('active');
    skipOn = false; $('#btnSkip').classList.remove('active');
  }

  function pick(o) {
    Audio2.choice();
    ui.choices.classList.add('hidden');
    ui.choices.innerHTML = '';
    state.a += o.a || 0; state.t += o.tr || 0; state.r += o.r || 0;
    if (o.flag) state.flags[o.flag] = true;
    updateStats();
    state.log.push({ who: null, text: '▶ ' + o.t, choice: true });
    const react = (o.re || []).map(l => Array.isArray(l) ? l : ['n', l]);
    state.idx++; // 선택지 라인 통과
    state.extra = react;
    autoSave();
    play();
  }

  /* ── 엔딩 ── */
  function decideEnding() {
    const a = state.a / mx.a, t = state.t / mx.t, r = state.r / mx.r;
    const f = state.flags;
    if (f.open) return r >= 0.5 ? 'secret' : 'bad';
    if (f.forbidden && r >= 0.75 && t >= 0.28) return 'secret';
    if (a >= 0.85 && t >= 0.6 && r >= 0.35) return 'true';
    if (a >= 0.6 && t >= 0.32) return 'lover';
    if (t >= 0.28) return 'friend';
    return 'bad';
  }
  function goEnding() {
    if (endingShown) return;
    const key = decideEnding();
    state.ending = key;
    progress.endings[key] = (progress.endings[key] || 0) + 1;
    writeJSON(LS.prog, progress);
    clearTimeout(autoTimer); autoOn = false; skipOn = false;
    enterScene(VN.endings[key].scene, { noCard: true });
  }
  function showEndingCard() {
    if (endingShown) return;
    endingShown = true;
    const e = VN.endings[state.ending] || VN.endings.bad;
    openModal(e.kind, `
      <div class="ending-wrap">
        <div class="e-name">${e.name}</div>
        <p class="e-body">당신의 일곱 번째 밤이 기록되었습니다.<br>호감 ${state.a} · 신뢰 ${state.t} · 공명 ${state.r}</p>
        <p class="e-req">다른 밤은 다른 선택에서 시작됩니다. 챕터 선택으로 원하는 밤부터 다시 관측할 수 있어요.<br>엔딩 ${Object.keys(progress.endings).length} / 5 수집</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px">
          <button class="btn-ghost" data-act="title">타이틀로</button>
          <button class="btn-ghost" data-act="chapters">챕터 선택</button>
        </div>
      </div>`);
    Audio2.unlock();
    updateTitleProgress();
  }

  /* ── 저장 · 로드 ── */
  function snapshot() {
    const ln = curLine();
    return {
      scene: state.scene, idx: state.idx, a: state.a, t: state.t, r: state.r,
      flags: state.flags, chapter: state.chapter, log: state.log.slice(-40),
      extra: state.extra,
      preview: (ln && ln[1]) ? String(ln[1]).slice(0, 60) : '',
      ts: Date.now()
    };
  }
  function autoSave() { writeJSON(LS.auto, snapshot()); }
  function restore(s) {
    if (!s || !VN.scenes[s.scene]) { toast('저장된 기록이 없습니다'); return; }
    state.scene = s.scene; state.idx = s.idx; state.a = s.a; state.t = s.t; state.r = s.r;
    state.flags = s.flags || {}; state.chapter = s.chapter || 0; state.log = s.log || []; state.extra = s.extra || [];
    endingShown = false;
    ui.title.classList.add('hidden'); ui.game.classList.remove('hidden');
    $('#chapterTag').textContent = VN.chapters[state.chapter].day + ' · ' + VN.chapters[state.chapter].title;
    const bgId = scene().bg; const u = art(bgId); if (u) setBg(u, true);
    updateStats(); closeModal();
    const ln = curLine();
    if (ln && (ln[0] === 'n' || ln[0] === 's' || ln[0] === 'me')) { /* 재생 */ }
    play();
  }
  function saveTo(slot) {
    const all = readJSON(LS.save, {});
    all[slot] = snapshot();
    writeJSON(LS.save, all);
    toast(slot === 'auto' ? '자동 저장되었습니다' : `슬롯 ${slot}에 저장되었습니다`);
    Audio2.unlock();
  }

  /* ── 모달 ── */
  function openModal(title, html) {
    ui.mTitle.textContent = title;
    ui.mBody.innerHTML = html;
    ui.modal.classList.remove('hidden');
  }
  function closeModal() { ui.modal.classList.add('hidden'); ui.mBody.innerHTML = ''; }
  document.getElementById('modal').addEventListener('click', (e) => {
    if (e.target.id === 'modal') closeModal();
  });

  function slotsHTML(mode) {
    const all = readJSON(LS.save, {});
    const auto = readJSON(LS.auto, null);
    let h = '<div class="slots">';
    if (mode === 'load') {
      h += slotCard('auto', auto, mode);
    }
    for (let i = 1; i <= 3; i++) h += slotCard(i, all[i], mode);
    h += '</div>';
    return h;
  }
  function slotCard(slot, data, mode) {
    const ch = data ? VN.chapters[data.chapter] : null;
    const isAuto = slot === 'auto';
    const label = isAuto ? 'AUTO' : 'SLOT ' + slot;
    if (!data) return `<button class="slot empty" data-slot="${slot}" data-mode="${mode}">
      <div class="s-no">${label}</div><div class="s-ch">빈 기록</div>
      ${mode === 'save' ? '<div class="s-time">여기를 눌러 저장</div>' : ''}</button>`;
    const d = new Date(data.ts);
    const p = n => String(n).padStart(2, '0');
    return `<button class="slot" data-slot="${slot}" data-mode="${mode}">
      <div class="s-no">${label}</div>
      <div class="s-ch">${ch ? ch.day + ' · ' + ch.title : ''}</div>
      <div class="s-time">${d.getMonth() + 1}.${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())} · 호감 ${data.a} / 신뢰 ${data.t}</div>
      <div class="s-preview">${(data.preview || '').replace(/</g, '&lt;')}</div>
    </button>`;
  }

  function galleryList() {
    const items = [];
    for (let i = 1; i <= 15; i++) items.push({ id: 'il' + i, label: IL_LABEL[i] || ('일러스트 ' + i), group: 'illustration' });
    for (let i = 1; i <= 100; i++) items.push({ id: 'mv' + i, label: '장면 ' + String(i).padStart(2, '0'), group: 'mv' });
    return items;
  }
  function canonCG(id) {
    if (!id) return null;
    let m = /^mv(\d+)$/.exec(id);
    if (m) return 'mv' + parseInt(m[1], 10);
    m = /^il(\d+)$/.exec(id);
    if (m) return 'il' + parseInt(m[1], 10);
    return null;
  }
  function unlockCG(id) {
    const c = canonCG(id);
    if (!c) return;
    if (progress.gallery.includes(c)) return;
    progress.gallery.push(c); writeJSON(LS.prog, progress);
  }
  function openGallery() {
    const items = galleryList();
    const html = `<div class="gal-grid">` + items.map(it => {
      const on = progress.gallery.includes(it.id);
      const url = art(it.id);
      return on
        ? `<button class="gal-item" data-cg="${it.id}"><img src="${url}" alt="${it.label}" loading="lazy"><span class="lbl">${it.label}</span></button>`
        : `<button class="gal-item locked" data-cg=""><span class="lbl">${it.label}</span></button>`;
    }).join('') + `</div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:18px;gap:12px;flex-wrap:wrap">
      <span class="ending-badge">${items.filter(it => progress.gallery.includes(it.id)).length} / ${items.length} 해금</span>
      <button class="btn-ghost" data-act="unlockAll">전부 보기 (테스트)</button>
    </div>`;
    openModal('CG 갤러리', html);
  }

  function openChapters() {
    const h = '<div class="chap-list">' + VN.chapters.map((c, i) => {
      const on = progress.unlocked.includes(i);
      return `<button data-chapter="${i}" ${on ? '' : 'disabled'}>
        <span class="num">${c.day}</span>
        <span style="flex:1">${c.title}</span>
        <span class="${on ? 'ending-badge' : 'locked'}">${on ? '관측' : '잠김'}</span></button>`;
    }).join('') + '</div>' +
    '<p class="e-req" style="margin-top:14px">챕터부터 시작하면 스탯과 선택 기록이 초기화됩니다. 엔딩 해금은 유지됩니다.</p>';
    openModal('챕터 선택', h);
  }

  function openSettings() {
    const h = `<div class="sheet-row"><span class="k">소리</span>
        <button class="toggle ${settings.mute ? '' : 'on'}" data-act="mute"><i></i></button></div>
      <div class="sheet-row"><span class="k">텍스트 속도</span><span style="color:var(--mute);font-size:11.5px">빠름 (고정)</span></div>
      <div class="sheet-row"><span class="k">엔딩</span><span style="color:var(--gold);font-size:11.5px">${Object.keys(progress.endings).length} / 5</span></div>
      <div class="sheet-row"><span class="k">타이틀</span><button class="btn-ghost" data-act="title">타이틀로 돌아가기</button></div>
      <div class="sheet-row"><span class="k">기록 초기화</span><button class="btn-ghost" data-act="reset">모든 저장 지우기</button></div>`;
    openModal('설정', h);
  }

  function openLog() {
    const items = state.log.slice(-120);
    const h = items.length ? '<div class="log-list">' + items.map(l => l.choice
      ? `<div class="log-item" style="color:var(--gold);opacity:.75">${l.text.replace(/</g, '&lt;')}</div>`
      : `<div class="log-item"><span class="who">${l.who || '나레이션'}</span>${l.text.replace(/</g, '&lt;')}</div>`).join('') + '</div>'
      : '<p class="log-empty">아직 기록이 없습니다.</p>';
    openModal('대사 기록', h);
    setTimeout(() => { ui.mBody.scrollTop = ui.mBody.scrollHeight; }, 20);
  }

  /* ── 시작 ── */
  function newGame() {
    Object.assign(state, { scene:null, idx:0, a:0, t:0, r:0, flags:{}, chapter:0, extra:[], log:[], ending:null });
    endingShown = false;
    ui.title.classList.add('hidden');
    ui.game.classList.remove('hidden');
    ui.game.classList.remove('ui-hidden');
    updateStats();
    Audio2.start();
    enterScene(VN.chapters[0].start);
  }
  function updateTitleProgress() {
    const n = Object.keys(progress.endings).length;
    $('#titleProgress').textContent = n + ' / 5 엔딩';
    $('#btnContinue').disabled = !readJSON(LS.auto, null);
  }

  /* ── 이벤트 ── */
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act],[data-slot],[data-chapter],[data-cg]');
    if (!t) return;
    if (t.dataset.cg) { openCGView(t.dataset.cg); return; }
    if (t.dataset.chapter !== undefined) {
      const i = +t.dataset.chapter;
      const ch = VN.chapters[i];
      Object.assign(state, { scene:null, idx:0, a:0, t:0, r:0, flags:{}, chapter:i, extra:[], log:[], ending:null });
      endingShown = false;
      ui.title.classList.add('hidden'); ui.game.classList.remove('hidden'); ui.game.classList.remove('ui-hidden');
      updateStats(); closeModal(); Audio2.start();
      enterScene(ch.start);
      return;
    }
    if (t.dataset.slot) {
      const mode = t.dataset.mode, slot = t.dataset.slot;
      if (mode === 'save') { if (slot === 'auto') return; saveTo(slot); openModal('저장', slotsHTML('save')); }
      else {
        const all = readJSON(LS.save, {});
        const data = slot === 'auto' ? readJSON(LS.auto, null) : all[slot];
        if (data) restore(data); else toast('빈 기록입니다');
      }
      return;
    }
    const act = t.dataset.act;
    if (act === 'new') newGame();
    else if (act === 'continue') { const s = readJSON(LS.auto, null); if (s) restore(s); }
    else if (act === 'chapters') { openChapters(); if (!ui.title.classList.contains('hidden')) { /* keep */ } }
    else if (act === 'gallery') openGallery();
    else if (act === 'close') closeModal();
    else if (act === 'title') {
      closeModal();
      ui.game.classList.add('hidden'); ui.title.classList.remove('hidden');
      endingShown = false; updateTitleProgress();
      Audio2.start();
    } else if (act === 'log') openLog();
    else if (act === 'save') openModal('저장', slotsHTML('save'));
    else if (act === 'load') openModal('불러오기', slotsHTML('load'));
    else if (act === 'auto') {
      autoOn = !autoOn; $('#btnAuto').classList.toggle('active', autoOn);
      if (autoOn) { skipOn = false; $('#btnSkip').classList.remove('active'); if (!typing) advance2(); }
      else clearTimeout(autoTimer);
    } else if (act === 'skip') {
      skipOn = !skipOn; $('#btnSkip').classList.toggle('active', skipOn);
      if (skipOn) { autoOn = false; $('#btnAuto').classList.remove('active'); if (!typing) advance(); }
    } else if (act === 'hide') ui.game.classList.toggle('ui-hidden');
    else if (act === 'menu') openSettings();
    else if (act === 'mute') {
      settings.mute = !settings.mute; writeJSON(LS.set, settings);
      Audio2.setMute(settings.mute);
      const tg = ui.mBody.querySelector('[data-act="mute"]');
      if (tg) tg.classList.toggle('on', !settings.mute);
      const sb = $('#btnSound'); if (sb) sb.classList.toggle('off', settings.mute);
    } else if (act === 'reset') {
      [LS.save, LS.auto, LS.prog, LS.read].forEach(k => localStorage.removeItem(k));
      progress.unlocked = [0]; progress.endings = {}; progress.gallery = [];
      readSet.clear(); updateTitleProgress(); closeModal(); toast('기록을 지웠습니다');
    } else if (act === 'unlockAll') {
      galleryList().forEach(it => { if (!progress.gallery.includes(it.id)) progress.gallery.push(it.id); });
      writeJSON(LS.prog, progress); openGallery(); toast('모든 CG를 열었습니다');
    } else if (act === 'audioStart') Audio2.start();
  });

  // 자동모드에서 타이핑 중이 아니라면 다음으로
  function advance2() { if (typing) { clearInterval(typeTimer); ui.text.textContent = fullText; typing = false; ui.cue.classList.add('on'); } advance(); }

  function openCGView(id) {
    const url = art(id);
    const d = document.createElement('div');
    d.className = 'gal-view';
    d.innerHTML = `<img src="${url}" alt=""><button class="modal-close" style="top:20px;right:22px">✕</button>`;
    d.addEventListener('click', (ev) => { if (ev.target.tagName !== 'IMG' || ev.target === d) d.remove(); });
    ui.modal.appendChild(d);
  }

  ui.game.addEventListener('click', (e) => {
    if (e.target.closest('.dialog-controls, .choices, .modal, .chapter-card, .topbar')) return;
    if (ui.game.classList.contains('hidden') || !ui.card.classList.contains('hidden')) return;
    if (!ui.modal.classList.contains('hidden')) return;
    if (!ui.game.classList.contains('ui-hidden')) advance();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (!ui.modal.classList.contains('hidden')) closeModal(); }
    else if (e.key === ' ' || e.key === 'Enter') {
      if (!ui.modal.classList.contains('hidden')) return;
      if (ui.game.classList.contains('hidden') || !ui.card.classList.contains('hidden')) return;
      e.preventDefault(); advance();
    } else if (e.key === 'h') ui.game.classList.toggle('ui-hidden');
  });

  /* ── 별가루 캔버스 ── */
  (function dust() {
    const c = $('#dust'), g = c.getContext('2d');
    let stars = [], w, h;
    function resize() {
      w = c.width = innerWidth * devicePixelRatio; h = c.height = innerHeight * devicePixelRatio;
      c.style.width = '100%'; c.style.height = '100%';
      stars = Array.from({ length: Math.min(120, Math.round(innerWidth / 9)) }, () => ({
        x: Math.random() * w, y: Math.random() * h, r: (Math.random() * 1.5 + .3) * devicePixelRatio,
        s: Math.random() * .22 + .04, o: Math.random() * .6 + .15, p: Math.random() * Math.PI * 2
      }));
    }
    resize(); addEventListener('resize', resize);
    (function loop(t) {
      g.clearRect(0, 0, w, h);
      for (const s of stars) {
        s.y -= s.s * devicePixelRatio; s.p += .014;
        if (s.y < -6) { s.y = h + 6; s.x = Math.random() * w; }
        const a = s.o * (0.55 + 0.45 * Math.sin(s.p));
        g.beginPath(); g.arc(s.x, s.y, s.r, 0, 6.2832);
        g.fillStyle = `rgba(226,205,158,${a})`; g.fill();
      }
      requestAnimationFrame(loop);
    })(0);
  })();

  /* ── 초기 ── */
  $('#btnSound') && $('#btnSound').addEventListener('click', (e) => {
    e.stopPropagation();
    settings.mute = !settings.mute; writeJSON(LS.set, settings);
    Audio2.start(); Audio2.setMute(settings.mute);
    $('#btnSound').classList.toggle('off', settings.mute);
  });
  $('#btnSound').classList.toggle('off', settings.mute);
  updateTitleProgress();
  updateStats();

  // 디버그/테스트 훅
  window.__VN = { state, advance, enterScene, mx, decideEnding, get line(){ return curLine(); }, pickOption:(i)=>{ const ln=curLine(); if(ln&&ln[0]==='choice'){ pick(ln[1][i]); return true;} return false; } };

  // 이미지 프리로드 (배경 후보)
  Object.values(ROOM).forEach(r => { const i = new Image(); i.src = 'assets/rooms/' + r + '.webp'; });
})();
