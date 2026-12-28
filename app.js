/* App Controller — Upload, Preview, Nominatim Geocoding, Audio, Export & Captions */
(function () {
  const $ = id => document.getElementById(id);

  // Privacy-safe anonymous GA4 event helper (never sends GPS, place names, or filenames)
  function track(eventName, params = {}) {
    if (typeof window.gtag === 'function' && window.GA_MEASUREMENT_ID && window.GA_MEASUREMENT_ID !== 'G-XXXXXXXXXX') {
      window.gtag('event', eventName, params);
    }
  }

  let rawTimeline = null;
  let worldMap = null;
  let parsedData = null;
  let theme = 'gmaps';
  let currentTime = 0;
  let playing = false;
  let rafId = null;
  let lastFrameTs = 0;
  let activeCaptionTab = 'short';
  let customAudioBuffer = null;
  let customAudioFile = null;
  let tripPhotos = [];
  let exporting = false;
  let geocodeRunId = 0;
  const geocodeCache = new Map();

  // Show gentle mobile export reminder on touch / narrow screens
  if (window.innerWidth <= 768 || 'ontouchstart' in window) {
    $('mobileWarn').classList.remove('hidden');
  }

  const canvas = $('reelCanvas');
  const ctx = canvas.getContext('2d');
  const coverCanvas = $('coverCanvas');
  const coverCtx = coverCanvas.getContext('2d');

  // Load offline world coastlines immediately
  fetch('world-map.json')
    .then(r => r.json())
    .then(d => { worldMap = d; if (parsedData) draw(); })
    .catch(() => console.warn('Could not load world-map.json; rendering without borders.'));

  // Unique browser visitor counter (Abacus API — free CORS counter, zero signup)
  // Increments once per browser via localStorage; read-only on localhost so testing won't inflate count.
  (function initVisitorCounter() {
    const isLocal = /^(localhost|127\.0\.0\.1)$/i.test(location.hostname);
    const key = 'tw_unique_visitor_v1';
    const base = 'https://abacus.jasoncameron.dev';
    const ns = 'sanojvenu-timeline-wrapped';
    const name = 'unique-visitors';
    const alreadyCounted = !!localStorage.getItem(key);
    const endpoint = (!isLocal && !alreadyCounted)
      ? `${base}/hit/${ns}/${name}`
      : `${base}/get/${ns}/${name}`;

    fetch(endpoint)
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (!d || typeof d.value !== 'number') return;
        if (!isLocal && !alreadyCounted) localStorage.setItem(key, '1');
        $('visitorCount').textContent = d.value.toLocaleString('en-US');
        $('visitorPill').classList.remove('hidden');
      })
      .catch(() => { /* Keep hidden gracefully if offline or blocked */ });
  })();

  function setStatus(msg, isError = false) {
    const el = $('parseStatus');
    el.textContent = msg;
    el.classList.toggle('error', isError);
    el.classList.remove('hidden');
  }

  function formatSec(s) {
    const m = Math.floor(s / 60);
    const r = Math.floor(s % 60);
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function getHandle() {
    const h = $('handleInput').value.trim();
    if (!h) return '';
    return h.startsWith('@') ? h : '@' + h;
  }

  function draw() {
    if (!parsedData) return;
    ReelEngine.renderFrame(ctx, currentTime, {
      data: parsedData,
      world: worldMap,
      theme,
      handle: getHandle(),
      photos: tripPhotos,
      showWatermark: $('watermarkToggle').checked,
    });
    $('scrubber').value = currentTime;
    $('timeLabel').textContent = `${formatSec(currentTime)} / ${formatSec(ReelEngine.DURATION)}`;
  }

  function loop(ts) {
    if (!playing || exporting) return;
    if (!lastFrameTs) lastFrameTs = ts;
    const dt = (ts - lastFrameTs) / 1000;
    lastFrameTs = ts;
    currentTime += dt;
    if (currentTime >= ReelEngine.DURATION) currentTime = 0;
    draw();
    rafId = requestAnimationFrame(loop);
  }

  function setPlaying(val) {
    playing = val;
    $('playBtn').textContent = playing ? '❚❚' : '▶';
    if (playing) {
      lastFrameTs = 0;
      rafId = requestAnimationFrame(loop);
    } else if (rafId) {
      cancelAnimationFrame(rafId);
    }
  }

  function refreshUI() {
    if (!parsedData) return;
    // Mini stats
    $('miniStats').innerHTML = `
      <div class="mini-stat"><strong>${parsedData.stats.totalKm.toLocaleString()}</strong><span>Kilometers</span></div>
      <div class="mini-stat"><strong>${parsedData.stats.activeDays}</strong><span>Active Days</span></div>
      <div class="mini-stat"><strong>${parsedData.stats.trips}</strong><span>Trips</span></div>
      <div class="mini-stat"><strong>${parsedData.stats.peakMonth.label}</strong><span>Peak Month</span></div>
    `;

    // Extra milestones
    const ms = [];
    if (parsedData.stats.bestDay?.km) ms.push(`⚡ Biggest day: ${parsedData.stats.bestDay.km.toLocaleString()} km (${parsedData.stats.bestDay.date})`);
    if (parsedData.stats.weekendShare) ms.push(`📅 ${parsedData.stats.weekendShare}% weekend miles`);
    if (parsedData.stats.furthestKm) ms.push(`🧭 Furthest: ${parsedData.stats.furthestKm.toLocaleString()} km`);
    $('milestonesRow').innerHTML = ms.map(m => `<span class="milestone-chip">${m}</span>`).join('');

    // Zoom Trip selector
    const trips = (parsedData.highlightTrips && parsedData.highlightTrips.length)
      ? parsedData.highlightTrips
      : (parsedData.highlightTrip ? [parsedData.highlightTrip] : []);
    const tripRow = $('highlightTripRow');
    const tripSel = $('highlightTripSelect');
    if (trips.length) {
      tripRow.classList.remove('hidden');
      tripSel.innerHTML = trips.map(tr => {
        const parent = parsedData.places.find(p => p.id === tr.parentId);
        const label = parent ? parent.label : tr.title;
        return `<option value="${tr.parentId}" ${parsedData.highlightTrip?.parentId === tr.parentId ? 'selected' : ''}>${label} (${tr.days}d)</option>`;
      }).join('');
    } else {
      tripRow.classList.add('hidden');
    }

    // Editable places
    const list = $('placesList');
    list.innerHTML = '';
    parsedData.places.forEach((p, i) => {
      const row = document.createElement('div');
      row.className = 'place-item';
      row.innerHTML = `
        <span class="place-dot" style="background:${p.color}"></span>
        <input type="text" value="${p.label}" data-idx="${i}" aria-label="Location name" />
        <span class="place-days">${p.isHome ? 'HOME' : `${p.days}d`}</span>
        <input type="checkbox" ${p.visible ? 'checked' : ''} data-vis="${i}" title="Show on map" />
      `;
      row.querySelector('input[type="text"]').addEventListener('input', e => {
        parsedData.places[i].label = e.target.value;
        if (parsedData.highlightTrip && parsedData.highlightTrip.parentId === parsedData.places[i].id) {
          parsedData.highlightTrip.title = e.target.value;
        }
        const opt = document.querySelector(`#highlightTripSelect option[value="${parsedData.places[i].id}"]`);
        if (opt) opt.textContent = `${e.target.value} (${parsedData.places[i].days}d)`;
        updateCaptions();
        draw();
      });
      row.querySelector('input[type="checkbox"]').addEventListener('change', e => {
        parsedData.places[i].visible = e.target.checked;
        updateCaptions();
        draw();
      });
      list.appendChild(row);
    });

    renderSubPlacesList();
    updateCaptions();
    draw();
  }

  function renderSubPlacesList() {
    const wrap = $('subPlacesWrap');
    const subList = $('subPlacesList');
    const ht = parsedData?.highlightTrip;
    if (!ht || !ht.subPlaces?.length) {
      wrap.classList.add('hidden');
      return;
    }
    wrap.classList.remove('hidden');
    $('subPlacesTitle').textContent = `Inside ${ht.title || 'Highlight Trip'} (Close-Up Scene)`;
    subList.innerHTML = '';
    ht.subPlaces.forEach((sp, j) => {
      const r = document.createElement('div');
      r.className = 'place-item';
      r.innerHTML = `
        <span class="place-dot" style="background:${sp.color}"></span>
        <input type="text" value="${sp.label}" data-sub-idx="${j}" aria-label="Area name" />
        <span class="place-days">${sp.hours}h</span>
        <input type="checkbox" ${sp.visible !== false ? 'checked' : ''} title="Show inside close-up" />
      `;
      r.querySelector('input[type="text"]').addEventListener('input', e => {
        sp.label = e.target.value;
        draw();
      });
      r.querySelector('input[type="checkbox"]').addEventListener('change', e => {
        sp.visible = e.target.checked;
        draw();
      });
      subList.appendChild(r);
    });
  }

  function updateCaptions() {
    if (!parsedData) return;
    const caps = TimelineParser.generateCaptions(parsedData, getHandle());
    $('captionOutput').value = caps[activeCaptionTab] || caps.short;
    $('hashtagsOutput').textContent = caps.hashtags;
  }

  function loadParsed(data, years = null, shouldAutoName = false) {
    parsedData = data;
    currentTime = 1.8; // land on eye-catching title frame
    $('uploadSection').classList.add('hidden');
    $('studio').classList.remove('hidden');

    const sel = $('yearSelect');
    const yrList = years && years.length ? years : [data.year];
    sel.innerHTML = yrList.map(y => `<option value="${y}" ${y === data.year ? 'selected' : ''}>${y}</option>`).join('');

    refreshUI();
    if (shouldAutoName) autoNamePlaces();
  }

  async function handleFile(file) {
    if (!file) return;
    setStatus(`Reading ${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB) locally in your browser...`);
    try {
      const text = await file.text();
      setStatus('Parsing location segments...');
      await new Promise(r => setTimeout(r, 20));
      const raw = JSON.parse(text);
      const years = TimelineParser.getAvailableYears(raw);
      if (!years.length) {
        setStatus('No valid Google Timeline segments found. Please export Timeline.json from Google Maps.', true);
        return;
      }
      rawTimeline = raw;
      const data = TimelineParser.parseYear(raw, years[0]);
      $('parseStatus').classList.add('hidden');
      track('timeline_uploaded', { year: years[0], years_count: years.length });
      loadParsed(data, years, true);
    } catch (err) {
      setStatus(`Could not parse file: ${err.message}`, true);
    }
  }

  // Polite Nominatim reverse geocoding — runs automatically on file load & year switch
  async function autoNamePlaces() {
    if (!parsedData) return;
    const runId = ++geocodeRunId;
    const btn = $('geocodeBtn');
    const total = parsedData.places.length;
    btn.disabled = true;
    btn.textContent = `Naming 0/${total}...`;

    for (let i = 0; i < total; i++) {
      if (runId !== geocodeRunId || !parsedData) return;
      const p = parsedData.places[i];
      const cacheKey = `${p.lat.toFixed(1)},${p.lng.toFixed(1)}`;
      btn.textContent = `Naming ${i + 1}/${total}...`;

      try {
        let city = geocodeCache.get(cacheKey);
        if (!city) {
          const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${p.lat}&lon=${p.lng}&zoom=10&accept-language=en`);
          if (res.ok) {
            const j = await res.json();
            const addr = j.address || {};
            const SMALL_COUNTRIES = /^(kuwait|qatar|bahrain|singapore|luxembourg|monaco|malta|maldives|brunei)$/i;
            if (p.distFromHomeKm > 800 && addr.country && SMALL_COUNTRIES.test(addr.country)) {
              city = addr.country;
            } else {
              city = addr.city || addr.town || addr.state_district || addr.state || addr.county || addr.country || j.name;
            }
            if (city) geocodeCache.set(cacheKey, city);
          }
          // Keep polite spacing only when we actually hit the network
          if (i < total - 1) await new Promise(r => setTimeout(r, 1050));
        }
        if (runId !== geocodeRunId || !parsedData) return;
        if (city) {
          p.label = String(city).toUpperCase().slice(0, 18);
          // Update input box, zoom dropdown, preview canvas & captions live as each city resolves
          const inp = document.querySelector(`#placesList input[data-idx="${i}"]`);
          if (inp && document.activeElement !== inp) inp.value = p.label;
          const opt = document.querySelector(`#highlightTripSelect option[value="${p.id}"]`);
          if (opt) opt.textContent = `${p.label} (${p.days}d)`;
          if (parsedData.highlightTrip && parsedData.highlightTrip.parentId === p.id) {
            parsedData.highlightTrip.title = p.label;
            $('subPlacesTitle').textContent = `Inside ${p.label} (Close-Up Scene)`;
          }
          updateCaptions();
          draw();
        }
      } catch (_) {
        // Silently skip if offline/rate-limited
      }
    }

    if (runId === geocodeRunId && parsedData.highlightTrip) {
      // Also keep highlight trip title in sync with parent place name
      const parent = parsedData.places.find(p => p.id === parsedData.highlightTrip.parentId);
      if (parent) parsedData.highlightTrip.title = parent.label;

      const subs = parsedData.highlightTrip.subPlaces || [];
      for (let j = 0; j < subs.length; j++) {
        if (runId !== geocodeRunId || !parsedData) return;
        const sp = subs[j];
        const skey = `sub:${sp.lat.toFixed(2)},${sp.lng.toFixed(2)}`;
        btn.textContent = `Sub-places ${j + 1}/${subs.length}...`;
        try {
          let area = geocodeCache.get(skey);
          if (!area) {
            const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${sp.lat}&lon=${sp.lng}&zoom=13&accept-language=en`);
            if (res.ok) {
              const json = await res.json();
              const a = json.address || {};
              area = a.suburb || a.neighbourhood || a.city_district || a.town || a.city || a.county || json.name;
              // Clean out Arabic/non-ASCII or overly long strings nicely
              if (area) {
                area = String(area).replace(/Block\s*\d+/i, '').trim().slice(0, 18);
                geocodeCache.set(skey, area);
              }
            }
            if (j < subs.length - 1) await new Promise(r => setTimeout(r, 1050));
          }
          if (runId !== geocodeRunId || !parsedData) return;
          if (area) {
            sp.label = area.toUpperCase();
            const subInp = document.querySelector(`#subPlacesList input[data-sub-idx="${j}"]`);
            if (subInp && document.activeElement !== subInp) subInp.value = sp.label;
            draw();
          }
        } catch (_) {}
      }
    }

    if (runId === geocodeRunId) {
      btn.disabled = false;
      btn.textContent = 'Auto-name via map';
    }
  }

  // Pick best MediaRecorder MIME supported by this browser
  function getBestMime() {
    const candidates = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    for (const m of candidates) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
    }
    return '';
  }

  async function exportVideo() {
    if (exporting || !parsedData) return;
    exporting = true;
    setPlaying(false);

    const btn = $('exportVideoBtn');
    btn.disabled = true;
    $('recPill').classList.remove('hidden');
    $('exportProgressWrap').classList.remove('hidden');
    $('exportProgressLabel').textContent = 'Preparing audio & video encoder...';

    try {
      const duration = ReelEngine.DURATION;
      const stream = canvas.captureStream(30);
      const audioMode = $('audioSelect').value;

      let audioCtx = null;
      let audioSource = null;

      if (audioMode !== 'silent') {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') await audioCtx.resume();
        const dest = audioCtx.createMediaStreamDestination();
        let buffer = null;

        if (audioMode === 'custom' && customAudioBuffer) {
          buffer = customAudioBuffer;
        } else {
          $('exportProgressLabel').textContent = 'Synthesizing soundtrack...';
          buffer = await ReelAudio.createBuiltinBuffer(theme, duration);
        }

        const src = audioCtx.createBufferSource();
        src.buffer = buffer;
        const gain = audioCtx.createGain();
        const startOffset = audioMode === 'custom' ? Number($('audioStartRange').value || 0) : 0;
        const playLen = Math.min(duration, Math.max(1, buffer.duration - startOffset));
        gain.gain.setValueAtTime(0.001, audioCtx.currentTime);
        gain.gain.linearRampToValueAtTime(1.0, audioCtx.currentTime + 0.8);
        gain.gain.setValueAtTime(1.0, audioCtx.currentTime + Math.max(1, playLen - 1.5));
        gain.gain.linearRampToValueAtTime(0.001, audioCtx.currentTime + playLen);

        src.connect(gain).connect(dest);
        dest.stream.getAudioTracks().forEach(tr => stream.addTrack(tr));
        audioSource = { src, startOffset };
      }

      const mime = getBestMime();
      const recorder = new MediaRecorder(stream, {
        ...(mime ? { mimeType: mime } : {}),
        videoBitsPerSecond: 6_000_000,
      });
      const chunks = [];
      recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };

      const donePromise = new Promise(resolve => { recorder.onstop = resolve; });

      // Real-time deterministic render loop for smooth 30 fps recording
      recorder.start(250);
      if (audioSource) audioSource.src.start(0, audioSource.startOffset, duration);
      const t0 = performance.now();

      await new Promise(resolve => {
        function step() {
          const elapsed = (performance.now() - t0) / 1000;
          const clamped = Math.min(duration, elapsed);
          currentTime = clamped;
          draw();
          const pct = Math.round((clamped / duration) * 100);
          $('exportProgressFill').style.width = `${pct}%`;
          $('exportProgressLabel').textContent = `Rendering video... ${pct}%`;
          $('recText').textContent = `Recording ${pct}%`;
          if (elapsed < duration) requestAnimationFrame(step);
          else resolve();
        }
        requestAnimationFrame(step);
      });

      recorder.stop();
      if (audioSource) { try { audioSource.src.stop(); } catch (_) {} }
      await donePromise;
      if (audioCtx) audioCtx.close();

      const actualMime = recorder.mimeType || mime || 'video/webm';
      const ext = actualMime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunks, { type: actualMime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${parsedData.year}_Timeline_Recap_${theme}.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);

      $('exportProgressLabel').textContent = `Done! Downloaded ${a.download} (${(blob.size / 1024 / 1024).toFixed(1)} MB)`;
      const kit = $('shareKit');
      kit.classList.remove('hidden');
      kit.innerHTML = ext === 'mp4'
        ? '✅ <strong>Instagram-ready MP4!</strong> Upload straight to Reels, then tap <em>Edit cover</em> to add your Cover PNG.'
        : 'ℹ️ Your browser exported <strong>.webm</strong>. Upload on desktop Chrome/Safari for native MP4, or convert WebM → MP4 with any free converter before posting on Instagram.';
      track('video_generated', { theme, audio_mode: audioMode, format: ext, year: parsedData.year });
    } catch (err) {
      $('exportProgressLabel').textContent = `Export failed: ${err.message}`;
    } finally {
      exporting = false;
      btn.disabled = false;
      $('recPill').classList.add('hidden');
    }
  }

  function exportCover() {
    if (!parsedData) return;
    ReelEngine.renderCover(coverCtx, {
      data: parsedData,
      world: worldMap,
      theme,
      handle: getHandle(),
    });
    coverCanvas.toBlob(blob => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${parsedData.year}_Timeline_Cover_${theme}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      track('cover_downloaded', { theme, year: parsedData.year });
    }, 'image/png');
  }

  // Wire UI Events
  const dropzone = $('dropzone');
  $('browseBtn').addEventListener('click', e => { e.preventDefault(); $('fileInput').click(); });
  $('fileInput').addEventListener('change', e => handleFile(e.target.files[0]));
  ['dragenter', 'dragover'].forEach(ev => dropzone.addEventListener(ev, e => { e.preventDefault(); dropzone.classList.add('dragover'); }));
  ['dragleave', 'drop'].forEach(ev => dropzone.addEventListener(ev, e => { e.preventDefault(); dropzone.classList.remove('dragover'); }));
  dropzone.addEventListener('drop', e => handleFile(e.dataTransfer.files[0]));

  $('demoBtn').addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    rawTimeline = null;
    track('demo_started');
    loadParsed(TimelineParser.createDemoData(), [2026]);
  });

  $('changeFileBtn').addEventListener('click', () => {
    geocodeRunId++;
    setPlaying(false);
    $('studio').classList.add('hidden');
    $('uploadSection').classList.remove('hidden');
    $('fileInput').value = '';
  });

  $('yearSelect').addEventListener('change', e => {
    if (!rawTimeline) return;
    parsedData = TimelineParser.parseYear(rawTimeline, Number(e.target.value));
    track('year_switched', { year: Number(e.target.value) });
    refreshUI();
    autoNamePlaces();
  });

  $('handleInput').addEventListener('input', () => { updateCaptions(); draw(); });
  $('watermarkToggle').addEventListener('change', draw);

  $('highlightTripSelect').addEventListener('change', e => {
    if (!parsedData?.highlightTrips?.length) return;
    const picked = parsedData.highlightTrips.find(tr => tr.parentId === e.target.value);
    if (!picked) return;
    parsedData.highlightTrip = picked;
    const parent = parsedData.places.find(p => p.id === picked.parentId);
    if (parent) picked.title = parent.label;
    renderSubPlacesList();
    currentTime = 23.0;
    draw();
    autoNamePlaces();
  });

  $('photoInput').addEventListener('change', async e => {
    const files = [...(e.target.files || [])].slice(0, 3);
    tripPhotos = [];
    const thumbs = $('photoThumbs');
    thumbs.innerHTML = '';
    for (const f of files) {
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.src = url;
      await new Promise(res => { img.onload = res; img.onerror = res; });
      tripPhotos.push(img);
      const th = document.createElement('img');
      th.src = url;
      thumbs.appendChild(th);
    }
    $('clearPhotosBtn').classList.toggle('hidden', tripPhotos.length === 0);
    draw();
  });

  $('clearPhotosBtn').addEventListener('click', () => {
    tripPhotos = [];
    $('photoThumbs').innerHTML = '';
    $('photoInput').value = '';
    $('clearPhotosBtn').classList.add('hidden');
    draw();
  });

  document.querySelectorAll('.theme-card').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.theme-card').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      theme = btn.dataset.theme;
      track('theme_switched', { theme });
      draw();
    });
  });

  $('audioSelect').addEventListener('change', e => {
    $('customAudioBox').classList.toggle('hidden', e.target.value !== 'custom');
  });

  $('audioFileInput').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (!f) return;
    customAudioFile = f;
    try {
      const ctxTmp = new (window.AudioContext || window.webkitAudioContext)();
      const arr = await f.arrayBuffer();
      customAudioBuffer = await ctxTmp.decodeAudioData(arr);
      ctxTmp.close();
      $('audioFileName').textContent = `${f.name} (${formatSec(customAudioBuffer.duration)})`;
      const maxStart = Math.max(0, Math.floor(customAudioBuffer.duration - ReelEngine.DURATION));
      $('audioStartRange').max = maxStart;
      $('audioStartRange').value = 0;
      $('audioStartLabel').textContent = '0:00';
      $('customAudioMeta').classList.remove('hidden');
    } catch (err) {
      alert('Could not decode that audio file. Please try an MP3, WAV, or M4A.');
    }
  });

  $('audioStartRange').addEventListener('input', e => {
    $('audioStartLabel').textContent = formatSec(Number(e.target.value));
  });

  $('playBtn').addEventListener('click', () => setPlaying(!playing));
  $('scrubber').addEventListener('input', e => {
    setPlaying(false);
    currentTime = Number(e.target.value);
    draw();
  });

  $('geocodeBtn').addEventListener('click', autoNamePlaces);
  $('exportVideoBtn').addEventListener('click', exportVideo);
  $('exportCoverBtn').addEventListener('click', exportCover);

  document.querySelectorAll('#captionTabs .tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('#captionTabs .tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      activeCaptionTab = tab.dataset.tab;
      updateCaptions();
    });
  });

  $('copyCaptionBtn').addEventListener('click', () => {
    navigator.clipboard.writeText($('captionOutput').value);
    track('caption_copied', { style: activeCaptionTab });
    $('copyCaptionBtn').textContent = 'Copied ✓';
    setTimeout(() => $('copyCaptionBtn').textContent = 'Copy Caption', 1500);
  });

  $('copyTagsBtn').addEventListener('click', () => {
    navigator.clipboard.writeText($('hashtagsOutput').textContent);
    track('hashtags_copied');
    $('copyTagsBtn').textContent = 'Copied ✓';
    setTimeout(() => $('copyTagsBtn').textContent = 'Copy Hashtags', 1500);
  });
})();
