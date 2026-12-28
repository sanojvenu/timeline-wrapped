/* Unified 1080x1920 Canvas Engine — Supports Dark Cinematic & Warm Editorial Atlas */
window.ReelEngine = (function () {
  const W = 1080, H = 1920, DURATION = 36.0;

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutCubic = t => 1 - Math.pow(1 - clamp(t), 3);
  const easeOutQuart = t => 1 - Math.pow(1 - clamp(t), 4);
  const easeInOutCubic = t => {
    t = clamp(t);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  };
  const prog = (t, s, e) => clamp((t - s) / (e - s));
  const fadeWin = (t, s, e, fi = 0.45, fo = 0.45) => (t < s || t > e) ? 0 : Math.min(1, (t - s) / fi, (e - t) / fo);

  const SERIF = 'Georgia, "Palatino Linotype", serif';
  const SANS = '"Segoe UI", system-ui, -apple-system, sans-serif';
  const MONO = 'Consolas, "Courier New", monospace';

  function mercY(lat) {
    const r = clamp(lat, -82, 82) * Math.PI / 180;
    return Math.log(Math.tan(Math.PI / 4 + r / 2));
  }

  function fitCamera(bounds, padFactor = 1.45, cy = H * 0.44, minLngSpan = 2.0, minMerc = 0.035) {
    const lngSpan = Math.max(minLngSpan, (bounds.maxLng - bounds.minLng) * padFactor);
    const latSpanMerc = Math.max(minMerc, (mercY(bounds.maxLat) - mercY(bounds.minLat)) * padFactor);
    const maxMercPx = H * 0.46;
    const spanFromLat = (latSpanMerc * W / maxMercPx) * (180 / Math.PI);
    const spanLng = Math.min(190, Math.max(lngSpan, spanFromLat));
    return {
      lng: (bounds.minLng + bounds.maxLng) / 2,
      lat: (bounds.minLat + bounds.maxLat) / 2,
      spanLng,
      cx: W / 2,
      cy,
    };
  }

  function lerpCam(a, b, k) {
    return {
      lng: lerp(a.lng, b.lng, k),
      lat: lerp(a.lat, b.lat, k),
      spanLng: Math.exp(lerp(Math.log(a.spanLng), Math.log(b.spanLng), k)),
      cx: lerp(a.cx, b.cx, k),
      cy: lerp(a.cy, b.cy, k),
    };
  }

  function makeProj(cam) {
    const scale = W / (cam.spanLng * Math.PI / 180);
    const x0 = cam.lng * Math.PI / 180;
    const y0 = mercY(cam.lat);
    return (lng, lat) => [
      cam.cx + (lng * Math.PI / 180 - x0) * scale,
      cam.cy - (mercY(lat) - y0) * scale,
    ];
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function spaced(ctx, text, x, y, sp = 0) {
    if (!sp) { ctx.fillText(text, x, y); return; }
    const chars = [...text];
    const ws = chars.map(c => ctx.measureText(c).width);
    const tot = ws.reduce((a, b) => a + b, 0) + sp * (chars.length - 1);
    let cx = ctx.textAlign === 'center' ? x - tot / 2 : (ctx.textAlign === 'right' ? x - tot : x);
    const old = ctx.textAlign;
    ctx.textAlign = 'left';
    chars.forEach((c, i) => { ctx.fillText(c, cx, y); cx += ws[i] + sp; });
    ctx.textAlign = old;
  }

  function arcPts(a, b, steps = 70) {
    const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const bulge = Math.min(12, dist * 0.16);
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      pts.push([lerp(a[0], b[0], u), lerp(a[1], b[1], u) + Math.sin(Math.PI * u) * bulge]);
    }
    return pts;
  }

  function themePalette(theme) {
    if (theme === 'gmaps') {
      return {
        isDark: false,
        isGmaps: true,
        bg0: '#F8F9FA', bg1: '#E8EAED',
        ocean0: '#B5DFFF', ocean1: '#98CEFA',
        land: '#F1F3F4', landStroke: '#C5CAD0',
        ink: '#202124', muted: '#5F6368', soft: '#80868B',
        accent: '#1A73E8', accent2: '#EA4335', green: '#34A853', moto: '#F9AB00', other: '#A142F4',
        cardBg: '#FFFFFF', cardBorder: '#E0E3E7',
        fontDisplay: SANS, fontLabel: SANS, fontBody: SANS,
      };
    }
    if (theme === 'editorial') {
      return {
        isDark: false,
        bg0: '#FAF6EE', bg1: '#E8DFCF',
        ocean0: '#E6EEEC', ocean1: '#CEDCD7',
        land: '#EDE5D6', landStroke: 'rgba(99,90,80,0.42)',
        ink: '#1E1B18', muted: '#635A50', soft: '#968B7E',
        accent: '#C8553D', accent2: '#1D5E6B', green: '#2E6F56', moto: '#B88424', other: '#8E4B62',
        cardBg: '#FCF9F2', cardBorder: '#1E1B18',
        fontDisplay: SERIF, fontLabel: MONO, fontBody: SERIF,
      };
    }
    return {
      isDark: true,
      bg0: '#0F1C3A', bg1: '#040710',
      ocean0: '#0D1730', ocean1: '#040710',
      land: 'rgba(20,34,62,0.88)', landStroke: 'rgba(245,166,35,0.42)',
      ink: '#F8FAFC', muted: '#CBD5E1', soft: '#94A3B8',
      accent: '#F5A623', accent2: '#38BDF8', green: '#34D399', moto: '#FB7185', other: '#A78BFA',
      cardBg: 'rgba(10,16,30,0.86)', cardBorder: 'rgba(255,255,255,0.16)',
      fontDisplay: SANS, fontLabel: SANS, fontBody: SANS,
    };
  }

  function drawBg(ctx, pal, isMap) {
    const g = ctx.createRadialGradient(W * 0.5, H * 0.42, 60, W * 0.5, H * 0.5, H * 0.78);
    g.addColorStop(0, isMap ? pal.ocean0 : pal.bg0);
    g.addColorStop(1, isMap ? pal.ocean1 : pal.bg1);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (pal.isDark) {
      for (let i = 0; i < 95; i++) {
        const s = (n) => { const v = Math.sin(n) * 43758.5453; return v - Math.floor(v); };
        ctx.fillStyle = `rgba(226,232,240,${0.12 + s(i * 19.3) * 0.35})`;
        ctx.beginPath();
        ctx.arc(s(i * 12.9 + 7) * W, s(i * 93.9 + 3) * H, 0.7 + s(i * 45.1) * 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const OCEAN_LABELS = [
    ['ARABIAN SEA', 64.5, 14.5],
    ['BAY OF BENGAL', 88.5, 13.5],
    ['INDIAN OCEAN', 72.0, -4.0],
    ['PERSIAN GULF', 51.4, 26.8],
    ['RED SEA', 38.6, 20.5],
    ['MEDITERRANEAN SEA', 18.0, 35.5],
    ['SOUTH CHINA SEA', 113.5, 13.0],
    ['ATLANTIC OCEAN', -36.0, 26.0],
    ['PACIFIC OCEAN', -145.0, 18.0],
  ];

  function drawPlaneIcon(ctx, x, y, angle, pal, size = 28) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    if (pal.isDark) {
      ctx.shadowColor = pal.accent2;
      ctx.shadowBlur = 22;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(size, 0);
      ctx.lineTo(size * 0.25, -size * 0.16);
      ctx.lineTo(-size * 0.25, -size * 0.9);
      ctx.lineTo(-size * 0.48, -size * 0.9);
      ctx.lineTo(-size * 0.18, -size * 0.16);
      ctx.lineTo(-size * 0.78, -size * 0.14);
      ctx.lineTo(-size * 0.96, -size * 0.42);
      ctx.lineTo(-size * 1.08, -size * 0.42);
      ctx.lineTo(-size * 0.92, 0);
      ctx.lineTo(-size * 1.08, size * 0.42);
      ctx.lineTo(-size * 0.96, size * 0.42);
      ctx.lineTo(-size * 0.78, size * 0.14);
      ctx.lineTo(-size * 0.18, size * 0.16);
      ctx.lineTo(-size * 0.48, size * 0.9);
      ctx.lineTo(-size * 0.25, size * 0.9);
      ctx.lineTo(size * 0.25, size * 0.16);
      ctx.closePath();
      ctx.fill();
    } else if (pal.isGmaps) {
      ctx.shadowColor = 'rgba(32,33,36,0.28)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = '#1A73E8';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(size, 0);
      ctx.lineTo(size * 0.25, -size * 0.18);
      ctx.lineTo(-size * 0.25, -size * 0.9);
      ctx.lineTo(-size * 0.48, -size * 0.9);
      ctx.lineTo(-size * 0.18, -size * 0.16);
      ctx.lineTo(-size * 0.78, -size * 0.14);
      ctx.lineTo(-size * 0.96, -size * 0.42);
      ctx.lineTo(-size * 1.08, -size * 0.42);
      ctx.lineTo(-size * 0.92, 0);
      ctx.lineTo(-size * 1.08, size * 0.42);
      ctx.lineTo(-size * 0.96, size * 0.42);
      ctx.lineTo(-size * 0.78, size * 0.14);
      ctx.lineTo(-size * 0.18, size * 0.16);
      ctx.lineTo(-size * 0.48, size * 0.9);
      ctx.lineTo(-size * 0.25, size * 0.9);
      ctx.lineTo(size * 0.25, size * 0.18);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    } else {
      // Classic folded paper airplane for Editorial Atlas
      ctx.shadowColor = 'rgba(30,27,24,0.24)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = pal.accent2;
      ctx.beginPath();
      ctx.moveTo(size, 0);
      ctx.lineTo(-size * 0.85, -size * 0.65);
      ctx.lineTo(-size * 0.45, 0);
      ctx.lineTo(-size * 0.85, size * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#FAF6EE';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(size, 0);
      ctx.lineTo(-size * 0.45, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawOceanLabels(ctx, proj, cam, pal, alpha = 1) {
    if (cam.spanLng < 12 || alpha <= 0.05) return;
    ctx.save();
    ctx.globalAlpha *= alpha * (pal.isDark ? 0.24 : 0.42);
    ctx.font = `italic 600 ${cam.spanLng > 60 ? 18 : 22}px ${pal.fontBody}`;
    ctx.fillStyle = pal.isGmaps ? '#1967D2' : (pal.isDark ? '#93C5FD' : '#1D5E6B');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [name, lng, lat] of OCEAN_LABELS) {
      const [x, y] = proj(lng, lat);
      if (x < 90 || x > W - 90 || y < 240 || y > 1340) continue;
      spaced(ctx, name, x, y, 3.2);
    }
    ctx.restore();
  }

  function drawPhotoOverlays(ctx, photos, t, sStart, sEnd, pal) {
    if (!photos?.length) return;
    const win = fadeWin(t, sStart, sEnd, 0.45, 0.45);
    if (win <= 0.01) return;
    const slots = [
      { x: 185, y: 380, r: -0.10, w: 230, h: 270 },
      { x: 895, y: 405, r: 0.09,  w: 220, h: 260 },
      { x: 880, y: 1255, r: -0.07, w: 205, h: 245 },
    ];
    photos.slice(0, 3).forEach((img, i) => {
      if (!img || !img.complete || !img.naturalWidth) return;
      const sl = slots[i];
      const stagger = clamp((t - (sStart + i * 0.22)) / 0.5);
      const a = win * easeOutCubic(stagger);
      if (a <= 0.01) return;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(sl.x, sl.y + (1 - stagger) * 24);
      ctx.rotate(sl.r);
      ctx.shadowColor = 'rgba(0,0,0,0.34)';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 8;
      // Polaroid frame
      ctx.fillStyle = pal.isDark ? '#F8FAFC' : '#FFFFFF';
      roundRect(ctx, -sl.w / 2, -sl.h / 2, sl.w, sl.h, 8);
      ctx.fill();
      ctx.shadowBlur = 0;
      const pad = 12, iw = sl.w - pad * 2, ih = sl.h - pad * 2 - 26;
      ctx.save();
      ctx.beginPath();
      ctx.rect(-iw / 2, -sl.h / 2 + pad, iw, ih);
      ctx.clip();
      const scale = Math.max(iw / img.naturalWidth, ih / img.naturalHeight);
      const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
      ctx.drawImage(img, -dw / 2, -sl.h / 2 + pad + (ih - dh) / 2, dw, dh);
      ctx.restore();
      ctx.restore();
    });
  }

  function drawMap(ctx, world, proj, pal, alpha = 1) {
    if (!world || alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.strokeStyle = pal.isDark ? 'rgba(148,163,184,0.08)' : 'rgba(29,94,107,0.12)';
    ctx.lineWidth = 1;
    for (let lng = -180; lng <= 180; lng += 10) {
      const a = proj(lng, -60), b = proj(lng, 75);
      if (a[0] < -40 || a[0] > W + 40) continue;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    for (let lat = -60; lat <= 75; lat += 10) {
      const a = proj(-180, lat), b = proj(180, lat);
      if (a[1] < -40 || a[1] > H + 40) continue;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }

    ctx.fillStyle = pal.land;
    ctx.strokeStyle = pal.landStroke;
    ctx.lineWidth = pal.isDark ? 1.4 : 1.5;
    for (const c of world) {
      ctx.beginPath();
      for (const ring of c.r) {
        for (let i = 0; i < ring.length; i++) {
          const [x, y] = proj(ring[i][0], ring[i][1]);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawEdges(ctx, proj, edges, p, pal, alpha = 1) {
    if (!edges?.length || p <= 0) return;
    const count = Math.floor(edges.length * clamp(p));
    ctx.save();
    ctx.globalAlpha *= alpha * (pal.isDark ? 0.65 : 0.7);
    ctx.lineCap = 'round';
    ctx.lineWidth = pal.isDark ? 2.6 : 2.2;
    if (pal.isDark) { ctx.shadowColor = pal.accent; ctx.shadowBlur = 10; }
    if (pal.isDark) {
      ctx.strokeStyle = pal.accent;
    } else if (pal.isGmaps) {
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 6.2;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const e = edges[i];
        const [x1, y1] = proj(e.a[0], e.a[1]);
        const [x2, y2] = proj(e.b[0], e.b[1]);
        ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      }
      ctx.stroke();
      ctx.globalAlpha = alpha * 0.92;
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = '#1A73E8';
    } else {
      ctx.strokeStyle = pal.accent;
    }
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const e = edges[i];
      const [x1, y1] = proj(e.a[0], e.a[1]);
      const [x2, y2] = proj(e.b[0], e.b[1]);
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawFlights(ctx, proj, flights, p, pal, alpha = 1) {
    if (!flights?.length || p <= 0) return;
    flights.forEach((f, idx) => {
      const pts = arcPts(f.from, f.to, 65);
      const fp = clamp((p * (flights.length * 0.45 + 0.55)) - idx * 0.14);
      if (fp <= 0) return;
      const full = Math.floor(fp * (pts.length - 1));
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i <= full; i++) {
        const [x, y] = proj(pts[i][0], pts[i][1]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      if (pal.isDark) {
        ctx.strokeStyle = pal.accent2;
        ctx.lineWidth = 4.6;
        ctx.shadowColor = pal.accent2;
        ctx.shadowBlur = 18;
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else if (pal.isGmaps) {
        ctx.strokeStyle = 'rgba(255,255,255,0.92)';
        ctx.lineWidth = 8;
        ctx.stroke();
        ctx.setLineDash([12, 9]);
        ctx.strokeStyle = '#1A73E8';
        ctx.lineWidth = 4.5;
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.setLineDash([12, 9]);
        ctx.strokeStyle = pal.accent2;
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Moving plane icon rotated tangent to flight arc
      const prevIdx = Math.max(0, full - 2);
      const [hx, hy] = proj(pts[full][0], pts[full][1]);
      const [px, py] = proj(pts[prevIdx][0], pts[prevIdx][1]);
      const ang = (full > prevIdx) ? Math.atan2(hy - py, hx - px) : -0.6;
      if (fp > 0.04 && fp < 0.99) {
        drawPlaneIcon(ctx, hx, hy, ang, pal, 28);
      } else {
        ctx.fillStyle = pal.isDark ? '#FFFFFF' : (pal.isGmaps ? '#1A73E8' : pal.accent2);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(hx, hy, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    });
  }

  function drawPins(ctx, proj, places, pal, alpha = 1) {
    if (!places?.length || alpha <= 0.01) return;
    const vis = places.filter(p => p.visible);
    // Prioritize furthest/major hubs and home base so labels never overlap when zoomed out
    const ordered = [...vis].sort((a, b) => (b.isHome ? 1 : 0) - (a.isHome ? 1 : 0) || b.distFromHomeKm - a.distFromHomeKm);
    const placedBoxes = [];
    ordered.forEach((p, idx) => {
      const [x, y] = proj(p.lng, p.lat);
      if (x < -80 || x > W + 80 || y < -80 || y > H + 80) return;
      const col = pal.isDark ? p.color : (pal.isGmaps ? (p.isHome ? '#1A73E8' : '#EA4335') : (p.isHome ? pal.accent : (idx % 2 ? pal.accent2 : pal.green)));
      ctx.save();
      ctx.globalAlpha *= alpha;
      if (pal.isGmaps) {
        if (p.isHome) {
          // Iconic Google Maps blue location dot + translucent accuracy halo
          ctx.fillStyle = 'rgba(26,115,232,0.22)';
          ctx.beginPath(); ctx.arc(x, y, 22, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#1A73E8';
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else {
          // Classic Google Maps red teardrop pin with soft ground shadow
          ctx.fillStyle = 'rgba(32,33,36,0.24)';
          ctx.beginPath(); ctx.ellipse(x, y + 2, 10, 4, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#EA4335';
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.bezierCurveTo(x - 16, y - 16, x - 16, y - 34, x, y - 34);
          ctx.bezierCurveTo(x + 16, y - 34, x + 16, y - 16, x, y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath(); ctx.arc(x, y - 22, 5.5, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        ctx.fillStyle = pal.isDark ? col : '#FCF9F2';
        ctx.strokeStyle = col;
        ctx.lineWidth = 3;
        if (pal.isDark) { ctx.shadowColor = col; ctx.shadowBlur = 14; }
        ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.shadowBlur = 0;
      }

      ctx.font = `700 20px ${pal.fontLabel}`;
      const w = ctx.measureText(p.label.toUpperCase()).width + 24;
      const h = 36;
      const align = x > W * 0.54 ? 'right' : 'left';
      const dx = align === 'right' ? -20 : 20;
      const bx = align === 'right' ? x + dx - w : x + dx;
      const by = pal.isGmaps && !p.isHome ? y - 38 : y - 18;
      const overlaps = placedBoxes.some(b => bx < b.x + b.w + 8 && bx + w + 8 > b.x && by < b.y + b.h + 8 && by + h + 8 > b.y);
      if (!overlaps) {
        placedBoxes.push({ x: bx, y: by, w, h });
        if (pal.isDark) {
          roundRect(ctx, bx, by, w, h, 10);
          ctx.fillStyle = 'rgba(7,11,22,0.88)';
          ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        } else if (pal.isGmaps) {
          ctx.save();
          ctx.shadowColor = 'rgba(60,64,67,0.28)';
          ctx.shadowBlur = 10;
          ctx.shadowOffsetY = 3;
          roundRect(ctx, bx, by, w, h, 18);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.restore();
          ctx.strokeStyle = '#DADCE0';
          ctx.lineWidth = 1.2;
          roundRect(ctx, bx, by, w, h, 18);
          ctx.stroke();
        } else {
          ctx.fillStyle = '#FCF9F2';
          ctx.fillRect(bx, by, w, h);
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.8;
          ctx.strokeRect(bx, by, w, h);
        }
        ctx.fillStyle = pal.isGmaps ? '#202124' : pal.ink;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.label.toUpperCase(), bx + w / 2, by + 19);
      }
      ctx.restore();
    });
  }

  function drawCard(ctx, x, y, w, h, pal, r = 28) {
    ctx.save();
    if (pal.isDark) {
      roundRect(ctx, x, y, w, h, r);
      ctx.fillStyle = pal.cardBg;
      ctx.fill();
      ctx.strokeStyle = pal.cardBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else if (pal.isGmaps) {
      ctx.save();
      ctx.shadowColor = 'rgba(60,64,67,0.20)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 8;
      roundRect(ctx, x, y, w, h, r);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.restore();
      roundRect(ctx, x, y, w, h, r);
      ctx.strokeStyle = '#E0E3E7';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // Subtle 4-color Google-style top stripe clipped cleanly to card corner radius
      ctx.save();
      roundRect(ctx, x, y, w, h, r);
      ctx.clip();
      const seg = w / 4;
      ['#4285F4', '#EA4335', '#FBBC04', '#34A853'].forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.fillRect(x + i * seg, y, seg + 1, 7);
      });
      ctx.restore();
    } else {
      ctx.fillStyle = 'rgba(30,27,24,0.12)';
      ctx.fillRect(x + 8, y + 8, w, h);
      ctx.fillStyle = pal.cardBg;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = pal.cardBorder;
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = pal.accent;
      ctx.fillRect(x, y, w, 8);
    }
    ctx.restore();
  }

  function drawHud(ctx, t, pal, year, idx) {
    ctx.save();
    if (!pal.isDark && !pal.isGmaps) {
      ctx.strokeStyle = 'rgba(30,27,24,0.22)';
      ctx.lineWidth = 2;
      ctx.strokeRect(42, 92, W - 84, H - 184);
    }
    const bx = 74, bw = W - 148;
    const pct = clamp(t / DURATION);
    ctx.fillStyle = pal.isDark ? 'rgba(255,255,255,0.16)' : 'rgba(30,27,24,0.15)';
    ctx.fillRect(bx, 118, bw, 5);
    ctx.fillStyle = pal.accent;
    ctx.fillRect(bx, 118, bw * pct, 5);

    ctx.font = `700 20px ${pal.fontLabel}`;
    ctx.fillStyle = pal.muted;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    spaced(ctx, `${year} TIMELINE WRAPPED`, bx, 154, 2.2);
    ctx.textAlign = 'right';
    ctx.fillStyle = pal.accent;
    spaced(ctx, `0${idx + 1} / 07`, W - bx, 154, 2);
    ctx.restore();
  }

  function renderFrame(ctx, t, state) {
    const { data, world, theme = 'dark', handle = '', photos = [], showWatermark = true } = state;
    const pal = themePalette(theme);
    const wideCam = fitCamera(data.bounds, 1.5, H * 0.42);
    const regCam = fitCamera(data.regionalBounds, 1.45, H * 0.43);
    const ht = data.highlightTrip;
    const hiCam = ht ? fitCamera(ht.bounds, 1.65, H * 0.42, 0.35, 0.0065) : wideCam;

    let cam = wideCam;
    if (t >= 9.0 && t < 11.0) cam = lerpCam(wideCam, regCam, easeInOutCubic(prog(t, 9.0, 11.0)));
    else if (t >= 11.0 && t < 14.5) cam = regCam;
    else if (t >= 14.5 && t < 16.5) cam = lerpCam(regCam, wideCam, easeInOutCubic(prog(t, 14.5, 16.5)));
    else if (t >= 16.5 && t < 20.0) cam = wideCam;
    else if (t >= 20.0 && t < 21.8) cam = lerpCam(wideCam, hiCam, easeInOutCubic(prog(t, 20.0, 21.8)));
    else if (t >= 21.8 && t < 26.5) cam = hiCam;
    else if (t >= 26.5 && t < 28.0) cam = lerpCam(hiCam, wideCam, easeInOutCubic(prog(t, 26.5, 28.0)));

    const proj = makeProj(cam);
    const isMap = t >= 9.0 && t < 26.5;
    drawBg(ctx, pal, isMap);
    drawMap(ctx, world, proj, pal, isMap ? 0.96 : (t >= 31.0 ? 0.72 : 0.25));
    drawOceanLabels(ctx, proj, cam, pal, isMap ? 0.95 : (t >= 31.0 ? 0.7 : 0.2));

    const names = data.places.filter(p => p.visible).map(p => p.label);

    // 1. INTRO (0 - 4.5s)
    if (t < 4.7) {
      const a = fadeWin(t, 0, 4.7, 0.45, 0.45);
      const p = easeOutQuart(prog(t, 0.2, 1.3));
      drawFlights(ctx, proj, data.flights, easeOutCubic(prog(t, 0.2, 3.8)), pal, a * 0.55);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = pal.accent;
      ctx.font = `700 24px ${pal.fontLabel}`;
      spaced(ctx, 'GOOGLE TIMELINE • WRAPPED', W / 2, 690, 3.5);
      ctx.fillStyle = pal.ink;
      ctx.font = `900 ${pal.isDark ? 245 : 250}px ${pal.fontDisplay}`;
      if (pal.isDark) { ctx.shadowColor = 'rgba(245,166,35,0.45)'; ctx.shadowBlur = 45; }
      ctx.fillText(String(data.year), W / 2, 875 + (1 - p) * 35);
      ctx.shadowBlur = 0;
      ctx.fillStyle = pal.muted;
      ctx.font = `${pal.isDark ? '700' : 'italic'} 46px ${pal.fontBody}`;
      spaced(ctx, pal.isDark ? 'A YEAR IN MOTION' : 'A Year in Motion', W / 2, 1050, pal.isDark ? 8 : 1);
      ctx.fillStyle = pal.accent2;
      ctx.font = `700 24px ${pal.fontLabel}`;
      spaced(ctx, `${data.stats.totalKm.toLocaleString()} KM  •  ${data.stats.trips} TRIPS  •  ${data.stats.activeDays} DAYS`, W / 2, 1155, 2.2);
      ctx.restore();
    }

    // 2. STATS + MODES (4.5 - 9.0s)
    if (t >= 4.4 && t < 9.2) {
      const a = fadeWin(t, 4.4, 9.2, 0.4, 0.45);
      const cp = easeOutQuart(prog(t, 4.6, 6.4));
      ctx.save();
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.fillStyle = pal.accent2;
      ctx.font = `700 22px ${pal.fontLabel}`;
      spaced(ctx, 'DISTANCE TRAVELED', W / 2, 290, 3.5);
      ctx.fillStyle = pal.ink;
      ctx.font = `900 148px ${pal.fontDisplay}`;
      ctx.fillText(Math.round(data.stats.totalKm * cp).toLocaleString(), W / 2, 435);
      ctx.fillStyle = pal.accent;
      ctx.font = `700 30px ${pal.fontBody}`;
      spaced(ctx, `KILOMETERS • ${data.stats.earthRatio}× AROUND EARTH`, W / 2, 535, 2.2);

      // 2x2 grid
      const cards = [
        [Math.round(data.stats.activeDays * cp), 'ACTIVE DAYS', pal.ink],
        [Math.round(data.stats.trips * cp), 'LOGGED TRIPS', pal.green],
        [Math.round(data.stats.gpsPoints * cp).toLocaleString(), 'GPS POINTS', pal.accent2],
        [data.stats.flightsCount || names.length, data.stats.flightsCount ? 'FLIGHTS' : 'TOP HUBS', pal.accent],
      ];
      cards.forEach((c, i) => {
        const x = 84 + (i % 2) * 476, y = 630 + Math.floor(i / 2) * 238;
        drawCard(ctx, x, y, 436, 200, pal, 28);
        ctx.fillStyle = c[2];
        ctx.font = `900 70px ${pal.fontDisplay}`;
        ctx.textAlign = 'center';
        ctx.fillText(String(c[0]), x + 218, y + 88);
        ctx.fillStyle = pal.muted;
        ctx.font = `700 20px ${pal.fontLabel}`;
        spaced(ctx, c[1], x + 218, y + 150, 2.4);
      });

      // Mode bars
      const by = 1155;
      drawCard(ctx, 84, by, W - 168, 455, pal, 30);
      ctx.textAlign = 'left';
      ctx.fillStyle = pal.accent;
      ctx.font = `700 21px ${pal.fontLabel}`;
      spaced(ctx, 'HOW YOU MOVED', 124, by + 48, 2.6);
      const maxKm = Math.max(1, ...data.stats.modes.map(m => m.km));
      data.stats.modes.slice(0, 5).forEach((m, i) => {
        const bp = easeOutQuart(prog(t, 5.2 + i * 0.1, 6.2 + i * 0.1));
        const ry = by + 104 + i * 68;
        const col = pal.isDark ? m.color : [pal.accent, pal.accent2, pal.green, pal.moto, pal.other][i];
        ctx.fillStyle = pal.ink;
        ctx.font = `700 20px ${pal.fontLabel}`;
        ctx.textAlign = 'left';
        ctx.fillText(m.label, 124, ry);
        ctx.fillStyle = col;
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(m.km * bp).toLocaleString()} km`, W - 124, ry);
        ctx.fillStyle = pal.isDark ? 'rgba(255,255,255,0.09)' : 'rgba(30,27,24,0.09)';
        ctx.fillRect(124, ry + 16, W - 248, 13);
        ctx.fillStyle = col;
        ctx.fillRect(124, ry + 16, Math.max(6, (W - 248) * (m.km / maxKm) * bp), 13);
      });
      ctx.restore();
    }

    // 3. HOME / REGIONAL MAP (9.0 - 15.0s)
    if (t >= 9.0 && t < 15.2) {
      const a = fadeWin(t, 9.0, 15.2, 0.45, 0.45);
      drawEdges(ctx, proj, data.edges, easeOutCubic(prog(t, 9.6, 13.5)), pal, a);
      drawPins(ctx, proj, data.places.filter(p => p.distFromHomeKm < 900), pal, a * easeOutCubic(prog(t, 10.2, 11.2)));
      drawCard(ctx, 72, 1430, W - 144, 240, pal, 30);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.textAlign = 'left';
      ctx.fillStyle = pal.accent;
      ctx.font = `700 20px ${pal.fontLabel}`;
      spaced(ctx, `${data.year} HOME REGION`, 116, 1480, 2.5);
      ctx.fillStyle = pal.ink;
      ctx.font = `800 50px ${pal.fontDisplay}`;
      ctx.fillText(names[0] || 'Your Journeys', 116, 1545);
      ctx.fillStyle = pal.muted;
      ctx.font = `500 24px ${pal.fontBody}`;
      ctx.fillText(`${data.stats.activeDays} active days • ${data.edges.length.toLocaleString()} route segments`, 116, 1605);
      ctx.restore();
    }

    // 4. FULL JOURNEY / FLIGHTS MAP (14.5 - 20.0s)
    if (t >= 14.4 && t < 20.2) {
      const a = fadeWin(t, 14.4, 20.2, 0.45, 0.45);
      drawEdges(ctx, proj, data.edges, 1, pal, a * 0.5);
      drawFlights(ctx, proj, data.flights, easeInOutCubic(prog(t, 15.2, 19.2)), pal, a);
      drawPins(ctx, proj, data.places, pal, a * easeOutCubic(prog(t, 15.6, 16.5)));
      drawCard(ctx, 72, 1430, W - 144, 240, pal, 30);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.textAlign = 'left';
      ctx.fillStyle = pal.accent2;
      ctx.font = `700 20px ${pal.fontLabel}`;
      spaced(ctx, 'LONGEST REACH', 116, 1480, 2.5);
      ctx.fillStyle = pal.ink;
      ctx.font = `800 48px ${pal.fontDisplay}`;
      ctx.fillText(data.stats.flightsCount ? `${data.stats.longestFlightKm.toLocaleString()} km Flight` : `${data.stats.furthestKm.toLocaleString()} km From Home`, 116, 1545);
      ctx.fillStyle = pal.muted;
      ctx.font = `500 24px ${pal.fontBody}`;
      ctx.fillText(names.slice(0, 5).join(' • '), 116, 1605);
      ctx.restore();
    }

    // 5. HIGHLIGHT TRIP CLOSE-UP ZOOM (20.0 - 26.5s) — shows ALL visited places inside Kuwait / furthest trip!
    if (t >= 20.0 && t < 26.7) {
      const a = fadeWin(t, 20.0, 26.7, 0.45, 0.45);
      if (ht) {
        const ep = easeOutCubic(prog(t, 21.3, 25.0));
        drawEdges(ctx, proj, ht.localEdges, ep, pal, a);
        const visSubs = ht.subPlaces.filter(s => s.visible !== false);
        drawPins(ctx, proj, visSubs, pal, a * easeOutCubic(prog(t, 21.8, 22.8)));
        drawPhotoOverlays(ctx, photos, t, 21.8, 26.2, pal);
        const subList = visSubs.map(s => s.label).filter(Boolean);
        drawCard(ctx, 72, 1430, W - 144, 248, pal, 30);
        ctx.save();
        ctx.globalAlpha = a;
        ctx.textAlign = 'left';
        ctx.fillStyle = pal.accent2;
        ctx.font = `700 20px ${pal.fontLabel}`;
        spaced(ctx, `HIGHLIGHT TRIP  •  ${ht.dateRange}`, 116, 1478, 2.4);
        ctx.fillStyle = pal.ink;
        ctx.font = `800 50px ${pal.fontDisplay}`;
        ctx.fillText(ht.title || 'Destination Zoom', 116, 1542);
        ctx.fillStyle = pal.muted;
        ctx.font = `500 22px ${pal.fontBody}`;
        ctx.fillText(subList.length ? subList.slice(0, 4).join(' • ') : `${ht.days} days • ${ht.distKm.toLocaleString()} km from home`, 116, 1608);
        ctx.restore();
      } else {
        drawEdges(ctx, proj, data.edges, 1, pal, a * 0.8);
        drawPins(ctx, proj, data.places, pal, a);
      }
    }

    // 6. MONTHLY CHART (26.5 - 31.0s)
    if (t >= 26.4 && t < 31.2) {
      const a = fadeWin(t, 26.4, 31.2, 0.4, 0.4);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.fillStyle = pal.accent;
      ctx.font = `700 21px ${pal.fontLabel}`;
      spaced(ctx, 'MONTHLY DISTANCE', W / 2, 295, 3.5);
      ctx.fillStyle = pal.ink;
      ctx.font = `800 68px ${pal.fontDisplay}`;
      ctx.fillText(`Your ${data.year} Rhythm`, W / 2, 385);
      ctx.fillStyle = pal.muted;
      ctx.font = `600 25px ${pal.fontBody}`;
      ctx.fillText(`Peak: ${data.stats.peakMonth.label} • ${data.stats.peakMonth.km.toLocaleString()} km`, W / 2, 448);

      drawCard(ctx, 68, 520, W - 136, 940, pal, 34);
      const maxM = Math.max(100, ...data.monthly.map(m => m.total));
      const px = 114, pw = W - 228, baseY = 1320, maxH = 660;
      const slot = pw / 12, bw = slot * 0.62;
      data.monthly.forEach((m, i) => {
        const bp = easeOutQuart(prog(t, 26.6 + i * 0.08, 27.7 + i * 0.08));
        const x = px + i * slot + (slot - bw) / 2;
        const th = (m.total / maxM) * maxH * bp;
        let cy = baseY;
        const segs = [
          [m.drive, pal.accent], [m.moto, pal.moto], [m.train, pal.green], [m.fly, pal.accent2],
        ];
        segs.forEach(([v, col]) => {
          if (v <= 0 || m.total <= 0) return;
          const sh = (v / m.total) * th;
          ctx.fillStyle = col;
          ctx.fillRect(x, cy - sh, bw, Math.max(1, sh));
          cy -= sh;
        });
        ctx.fillStyle = pal.muted;
        ctx.font = `700 17px ${pal.fontLabel}`;
        ctx.textAlign = 'center';
        ctx.fillText(m.label, x + bw / 2, baseY + 34);
        if (bp > 0.7 && m.label === data.stats.peakMonth.label) {
          ctx.fillStyle = pal.accent2;
          ctx.fillText(`${(m.total / 1000).toFixed(1)}k`, x + bw / 2, cy - 16);
        }
      });
      // Legend
      [['Road', pal.accent], ['Rail', pal.green], ['Flight', pal.accent2], ['Moto', pal.moto]].forEach(([lbl, col], i) => {
        const lx = 178 + i * 195, ly = 1405;
        ctx.fillStyle = col;
        ctx.fillRect(lx, ly - 9, 18, 18);
        ctx.fillStyle = pal.ink;
        ctx.font = `600 22px ${pal.fontBody}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl, lx + 28, ly + 1);
      });
      ctx.restore();
    }

    // 7. FINALE (31.0 - 36.0s)
    if (t >= 30.9) {
      const a = fadeWin(t, 30.9, 36.0, 0.5, 0.5);
      drawEdges(ctx, proj, data.edges, 1, pal, a * 0.75);
      drawFlights(ctx, proj, data.flights, 1, pal, a * 0.95);
      drawCard(ctx, 84, 1080, W - 168, 520, pal, 38);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = pal.accent;
      ctx.font = `700 22px ${pal.fontLabel}`;
      spaced(ctx, `${data.year} WRAPPED`, W / 2, 1165, 3.2);
      ctx.fillStyle = pal.ink;
      ctx.font = `900 116px ${pal.fontDisplay}`;
      ctx.fillText(`${data.stats.totalKm.toLocaleString()} KM`, W / 2, 1278);
      ctx.fillStyle = pal.muted;
      ctx.font = `600 25px ${pal.fontBody}`;
      const uniqNames = [...new Set(names)].slice(0, 8);
      if (uniqNames.length > 4) {
        ctx.fillText(uniqNames.slice(0, 4).join(' • '), W / 2, 1368);
        ctx.fillText(uniqNames.slice(4).join(' • '), W / 2, 1408);
      } else {
        ctx.fillText(uniqNames.join(' • ') || 'Every Mile Counted', W / 2, 1385);
      }
      ctx.fillStyle = pal.accent2;
      ctx.font = `700 25px ${pal.fontLabel}`;
      spaced(ctx, handle ? `${handle.toUpperCase()}  •  SEE YOU IN ${data.year + 1}` : `HERE'S TO ${data.year + 1} ✦`, W / 2, 1495, 2.2);
      if (showWatermark) {
        ctx.fillStyle = pal.soft;
        ctx.font = `600 18px ${pal.fontLabel}`;
        spaced(ctx, 'MADE WITH TIMELINE WRAPPED', W / 2, 1658, 2.0);
      }
      ctx.restore();
    }

    const cuts = [0, 4.5, 9.0, 14.5, 20.0, 26.5, 31.0, 36.1];
    let idx = 0;
    for (let i = 0; i < 7; i++) if (t >= cuts[i] && t < cuts[i + 1]) idx = i;
    drawHud(ctx, t, pal, data.year, idx);
  }

  function renderCover(ctx, state) {
    const { data, world, theme = 'dark', handle = '' } = state;
    const pal = themePalette(theme);
    const cam = fitCamera(data.bounds, 1.55, 760);
    const proj = makeProj(cam);
    drawBg(ctx, pal, true);
    drawMap(ctx, world, proj, pal, 0.92);
    drawEdges(ctx, proj, data.edges, 1, pal, 0.65);
    drawFlights(ctx, proj, data.flights, 1, pal, 0.95);

    const fade = ctx.createLinearGradient(0, 740, 0, 1500);
    if (pal.isDark) {
      fade.addColorStop(0, 'rgba(5,8,17,0)');
      fade.addColorStop(0.55, 'rgba(5,8,17,0.72)');
      fade.addColorStop(1, 'rgba(5,8,17,0.95)');
    } else if (pal.isGmaps) {
      fade.addColorStop(0, 'rgba(248,249,250,0)');
      fade.addColorStop(0.55, 'rgba(248,249,250,0.82)');
      fade.addColorStop(1, 'rgba(248,249,250,0.97)');
    } else {
      fade.addColorStop(0, 'rgba(244,239,230,0)');
      fade.addColorStop(0.55, 'rgba(244,239,230,0.78)');
      fade.addColorStop(1, 'rgba(244,239,230,0.96)');
    }
    ctx.fillStyle = fade;
    ctx.fillRect(0, 740, W, H - 740);

    drawPins(ctx, proj, data.places.slice(0, 4), pal, 1);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = pal.accent;
    ctx.font = `700 22px ${pal.fontLabel}`;
    spaced(ctx, 'GOOGLE TIMELINE • WRAPPED', W / 2, 495, 3.2);
    ctx.fillStyle = pal.ink;
    ctx.font = `900 248px ${pal.fontDisplay}`;
    if (pal.isDark) { ctx.shadowColor = 'rgba(245,166,35,0.45)'; ctx.shadowBlur = 46; }
    ctx.fillText(String(data.year), W / 2, 1085);
    ctx.shadowBlur = 0;
    ctx.fillStyle = pal.ink;
    ctx.font = `800 44px ${pal.fontLabel}`;
    spaced(ctx, 'TRAVEL RECAP', W / 2, 1235, 9);
    drawCard(ctx, 110, 1318, W - 220, 92, pal, 46);
    ctx.fillStyle = pal.ink;
    ctx.font = `700 24px ${pal.fontLabel}`;
    spaced(ctx, `${data.stats.totalKm.toLocaleString()} KM  •  ${data.stats.trips} TRIPS  •  ${data.stats.activeDays} DAYS`, W / 2, 1365, 1.8);
    if (handle) {
      ctx.fillStyle = pal.muted;
      ctx.font = `600 24px ${pal.fontLabel}`;
      spaced(ctx, handle.toUpperCase(), W / 2, 1585, 2.5);
    }
    ctx.restore();
  }

  return { DURATION, renderFrame, renderCover };
})();
