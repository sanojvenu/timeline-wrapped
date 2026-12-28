/* Timeline.json Parser, Clustering, Demo Data & Caption Generator */
window.TimelineParser = (function () {
  function parseLatLng(str) {
    if (!str) return null;
    if (typeof str === 'object') {
      if (str.lat != null && str.lng != null) return [Number(str.lng), Number(str.lat)];
      if (str.latitudeE7 != null && str.longitudeE7 != null) return [str.longitudeE7 / 1e7, str.latitudeE7 / 1e7];
    }
    const s = String(str).trim().replace(/^geo:/i, '').replace(/°/g, '');
    const parts = s.split(',').map(v => parseFloat(v.trim()));
    if (parts.length !== 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return null;
    return [parts[1], parts[0]]; // [lng, lat]
  }

  function haversineKm(a, b) {
    const R = 6371;
    const dLat = (b[1] - a[1]) * Math.PI / 180;
    const dLng = (b[0] - a[0]) * Math.PI / 180;
    const x = Math.sin(dLat / 2) ** 2 +
      Math.cos(a[1] * Math.PI / 180) * Math.cos(b[1] * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
  }

  function simplify(pts, minKm = 2.0, maxPts = 250) {
    if (pts.length <= 2) return pts;
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      if (haversineKm(out[out.length - 1], pts[i]) >= minKm) out.push(pts[i]);
    }
    out.push(pts[pts.length - 1]);
    if (out.length <= maxPts) return out;
    const step = Math.ceil(out.length / maxPts);
    const res = [];
    for (let i = 0; i < out.length; i += step) res.push(out[i]);
    if (res[res.length - 1] !== out[out.length - 1]) res.push(out[out.length - 1]);
    return res;
  }

  function getSegmentsArray(raw) {
    // Android export: { semanticSegments: [...] }
    // iPhone export: top-level array [...]
    if (Array.isArray(raw)) return raw;
    if (raw && Array.isArray(raw.semanticSegments)) return raw.semanticSegments;
    return null;
  }

  function getAvailableYears(raw) {
    const counts = {};
    const segs = getSegmentsArray(raw);
    if (segs) {
      for (const s of segs) {
        const y = (s.startTime || s.endTime || '').slice(0, 4);
        if (/^20\d\d$/.test(y)) counts[y] = (counts[y] || 0) + 1;
      }
    } else if (raw && Array.isArray(raw.timelineObjects)) {
      for (const o of raw.timelineObjects) {
        const ts = o.placeVisit?.duration?.startTimestamp || o.activitySegment?.duration?.startTimestamp || '';
        const y = ts.slice(0, 4);
        if (/^20\d\d$/.test(y)) counts[y] = (counts[y] || 0) + 1;
      }
    }
    return Object.entries(counts)
      .filter(([, c]) => c >= 1)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([y]) => Number(y));
  }

  function normalizeActivityType(t) {
    const s = String(t || '').toUpperCase();
    if (s.includes('FLY')) return 'fly';
    if (s.includes('TRAIN') || s.includes('RAIL') || s.includes('SUBWAY') || s.includes('TRAM')) return 'train';
    if (s.includes('MOTORCYCL')) return 'moto';
    if (s.includes('PASSENGER') || s.includes('DRIV') || s.includes('CAR') || s.includes('TAXI')) return 'drive';
    return 'other';
  }

  function parseYear(raw, year) {
    const yr = String(year);
    const modeKm = { drive: 0, fly: 0, train: 0, moto: 0, other: 0 };
    const monthly = Array.from({ length: 12 }, (_, i) => ({
      label: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][i],
      drive: 0, fly: 0, train: 0, moto: 0, other: 0, total: 0,
    }));
    const activeDays = new Set();
    const rawLocalEdges = [];
    const localEdgeSet = new Set();
    const visitPoints = [];
    const flights = [];
    const edgeSet = new Set();
    const edges = [];
    const dayKm = {};
    let weekendKm = 0;
    let weekdayKm = 0;
    let trips = 0;
    let gpsPoints = 0;

    // Normalize Android { semanticSegments }, iPhone top-level [...], & legacy timelineObjects
    const segs = getSegmentsArray(raw);
    if (segs) {
      for (const s of segs) {
        const st = s.startTime || '';
        const en = s.endTime || '';
        if (!st.startsWith(yr) && !en.startsWith(yr)) continue;
        if (st.startsWith(yr)) activeDays.add(st.slice(0, 10));

        if (s.timelineMemory) trips++;

        if (s.activity && st.startsWith(yr)) {
          const cat = normalizeActivityType(s.activity.topCandidate?.type);
          const km = (parseFloat(s.activity.distanceMeters) || 0) / 1000;
          modeKm[cat] += km;
          const dayKey = st.slice(0, 10);
          dayKm[dayKey] = (dayKm[dayKey] || 0) + km;
          const dow = new Date(dayKey + 'T12:00:00Z').getUTCDay();
          if (dow === 0 || dow === 6) weekendKm += km; else weekdayKm += km;
          const m = parseInt(st.slice(5, 7), 10) - 1;
          if (m >= 0 && m < 12) {
            monthly[m][cat] += km;
            monthly[m].total += km;
          }
          const a = parseLatLng(s.activity.start?.latLng || s.activity.start);
          const b = parseLatLng(s.activity.end?.latLng || s.activity.end);
          if (a && b) {
            if (cat === 'fly' && km > 150) {
              flights.push({ from: a, to: b, km: Math.round(km), date: st.slice(0, 10) });
            } else {
              const d = haversineKm(a, b);
              if (d > 1.2 && d < 900) {
                const key = [a[0].toFixed(1), a[1].toFixed(1), b[0].toFixed(1), b[1].toFixed(1)].join(',');
                if (!edgeSet.has(key) && edges.length < 3200) {
                  edgeSet.add(key);
                  edges.push({ a, b, cat });
                }
              }
            }
          }
        }

        if (s.visit && st.startsWith(yr)) {
          const ll = parseLatLng(s.visit.topCandidate?.placeLocation?.latLng || s.visit.topCandidate?.placeLocation);
          const durMin = (en && st) ? Math.max(0, (new Date(en) - new Date(st)) / 60000) : 60;
          if (ll) visitPoints.push({ ll, day: st.slice(0, 10), month: st.slice(5, 7), durMin });
        }

        if (s.timelinePath) {
          let prev = null;
          let prevLocal = null;
          for (const p of s.timelinePath) {
            // Android includes p.time; iPhone uses durationMinutesOffsetFromStartTime relative to s.startTime
            if (p.time ? !p.time.startsWith(yr) : !st.startsWith(yr)) continue;
            const ll = parseLatLng(p.point);
            if (!ll) continue;
            gpsPoints++;
            if (prev) {
              const d = haversineKm(prev, ll);
              if (d > 1.5 && d < 250) {
                const key = [prev[0].toFixed(1), prev[1].toFixed(1), ll[0].toFixed(1), ll[1].toFixed(1)].join(',');
                if (!edgeSet.has(key) && edges.length < 3200) {
                  edgeSet.add(key);
                  edges.push({ a: prev, b: ll, cat: 'drive' });
                }
              }
            }
            if (prevLocal) {
              const dl = haversineKm(prevLocal, ll);
              if (dl > 0.35 && dl < 60) {
                const lk = [prevLocal[0].toFixed(2), prevLocal[1].toFixed(2), ll[0].toFixed(2), ll[1].toFixed(2)].join(',');
                if (!localEdgeSet.has(lk) && rawLocalEdges.length < 8000) {
                  localEdgeSet.add(lk);
                  rawLocalEdges.push({ a: prevLocal, b: ll });
                }
              }
            }
            prev = ll;
            prevLocal = ll;
          }
        }
      }
    } else if (raw && Array.isArray(raw.timelineObjects)) {
      for (const o of raw.timelineObjects) {
        if (o.activitySegment) {
          const aSeg = o.activitySegment;
          const st = aSeg.duration?.startTimestamp || '';
          if (!st.startsWith(yr)) continue;
          activeDays.add(st.slice(0, 10));
          const cat = normalizeActivityType(aSeg.activityType || aSeg.activities?.[0]?.activityType);
          const km = (aSeg.distance || 0) / 1000;
          modeKm[cat] += km;
          const m = parseInt(st.slice(5, 7), 10) - 1;
          if (m >= 0 && m < 12) { monthly[m][cat] += km; monthly[m].total += km; }
          const a = parseLatLng(aSeg.startLocation);
          const b = parseLatLng(aSeg.endLocation);
          if (a && b) {
            if (cat === 'fly' && km > 150) flights.push({ from: a, to: b, km: Math.round(km), date: st.slice(0, 10) });
            else if (edges.length < 3200) edges.push({ a, b, cat });
          }
        } else if (o.placeVisit) {
          const pv = o.placeVisit;
          const st = pv.duration?.startTimestamp || '';
          if (!st.startsWith(yr)) continue;
          activeDays.add(st.slice(0, 10));
          gpsPoints++;
          const ll = parseLatLng(pv.location);
          const durMin = pv.duration?.endTimestamp ? Math.max(0, (new Date(pv.duration.endTimestamp) - new Date(st)) / 60000) : 60;
          if (ll) visitPoints.push({ ll, day: st.slice(0, 10), month: st.slice(5, 7), durMin });
        }
      }
    }

    // Cluster visit points into city hubs (~35 km merge radius)
    // Track total stay minutes so brief railway/airport layovers don't crowd out real trips!
    const clusters = [];
    for (const vp of visitPoints) {
      let hit = null;
      for (const c of clusters) {
        if (haversineKm(c.center, vp.ll) < 35) { hit = c; break; }
      }
      if (!hit) {
        hit = { center: [...vp.ll], count: 0, totalMin: 0, days: new Set(), months: new Set(), first: vp.day, last: vp.day };
        clusters.push(hit);
      }
      hit.count++;
      hit.totalMin += (vp.durMin || 0);
      hit.days.add(vp.day);
      hit.months.add(vp.month);
      if (vp.day < hit.first) hit.first = vp.day;
      if (vp.day > hit.last) hit.last = vp.day;
      hit.center[0] = (hit.center[0] * (hit.count - 1) + vp.ll[0]) / hit.count;
      hit.center[1] = (hit.center[1] * (hit.count - 1) + vp.ll[1]) / hit.count;
    }

    clusters.sort((a, b) => b.days.size - a.days.size);
    const homeCenter = clusters[0]?.center || (edges[0]?.a || [0, 20]);

    // Filter out ultra-brief transit layovers (< 45 min total stay) for main-destination list
    const realStays = clusters.filter((c, i) => i === 0 || c.totalMin >= 45 || c.days.size >= 2);
    const byDays = realStays.slice(0, 6);
    const byNotableTrips = realStays
      .filter(c => haversineKm(homeCenter, c.center) > 45 && (c.totalMin >= 180 || c.days.size >= 2))
      .sort((a, b) => (b.days.size * 500 + haversineKm(homeCenter, b.center)) - (a.days.size * 500 + haversineKm(homeCenter, a.center)));
    const byDist = realStays
      .filter(c => haversineKm(homeCenter, c.center) > 100 && c.totalMin >= 90)
      .sort((a, b) => haversineKm(homeCenter, b.center) - haversineKm(homeCenter, a.center));

    const PALETTE = ['#F5A623', '#38BDF8', '#34D399', '#FB7185', '#A78BFA', '#FDE68A', '#2DD4BF', '#FB923C', '#818CF8', '#F472B6', '#4ADE80', '#60A5FA'];
    const chosen = [];
    for (const c of [...byDays, ...byNotableTrips, ...byDist]) {
      if (chosen.some(x => haversineKm([x.lng, x.lat], c.center) < 42)) continue;
      if (chosen.length >= 12) break;
      const distKm = Math.round(haversineKm(homeCenter, c.center));
      chosen.push({
        id: `p_${chosen.length}`,
        lng: +c.center[0].toFixed(2),
        lat: +c.center[1].toFixed(2),
        days: c.days.size,
        hours: Math.round(c.totalMin / 60),
        isHome: chosen.length === 0,
        distFromHomeKm: distKm,
        dateRange: c.first === c.last ? c.first.slice(5) : `${c.first.slice(5)} – ${c.last.slice(5)}`,
        label: chosen.length === 0 ? 'HOME BASE' : `STOP ${chosen.length}`,
        sub: chosen.length === 0 ? 'Home Base' : (distKm > 150 ? `${distKm.toLocaleString()} km away` : `${c.days.size} days`),
        visible: true,
        color: PALETTE[chosen.length % PALETTE.length],
        rawMonths: [...c.months],
      });
    }

    // Fallback trips count if timelineMemory wasn't present
    if (trips === 0) {
      trips = clusters.filter(c => haversineKm(homeCenter, c.center) > 60).reduce((s, c) => s + Math.min(c.days.size, 3), 0);
    }

    // Deduplicate flight arcs (keep outbound unique routes, up to 6)
    const uniqueFlights = [];
    for (const f of flights.sort((a, b) => b.km - a.km)) {
      const dup = uniqueFlights.some(u =>
        (haversineKm(u.from, f.from) < 120 && haversineKm(u.to, f.to) < 120) ||
        (haversineKm(u.from, f.to) < 120 && haversineKm(u.to, f.from) < 120)
      );
      if (!dup) uniqueFlights.push(f);
      if (uniqueFlights.length >= 6) break;
    }

    const totalKm = Math.round(Object.values(modeKm).reduce((a, b) => a + b, 0));
    const peak = monthly.reduce((b, m) => (m.total > b.total ? m : b), monthly[0]);

    // Compute geographic bounds covering all routes + flights
    let minLng = 180, maxLng = -180, minLat = 90, maxLat = -90;
    const expand = (p) => {
      if (!p) return;
      if (p[0] < minLng) minLng = p[0];
      if (p[0] > maxLng) maxLng = p[0];
      if (p[1] < minLat) minLat = p[1];
      if (p[1] > maxLat) maxLat = p[1];
    };
    chosen.forEach(p => expand([p.lng, p.lat]));
    edges.forEach(e => { expand(e.a); expand(e.b); });
    uniqueFlights.forEach(f => { expand(f.from); expand(f.to); });
    if (minLng > maxLng) { minLng = 45; maxLng = 80; minLat = 5; maxLat = 30; }

    // Regional bounds (exclude extreme outlier flights so local home cluster looks awesome!)
    let rMinLng = homeCenter[0] - 1.2, rMaxLng = homeCenter[0] + 1.2;
    let rMinLat = homeCenter[1] - 1.2, rMaxLat = homeCenter[1] + 1.2;
    for (const c of chosen) {
      if (c.distFromHomeKm < 900) {
        rMinLng = Math.min(rMinLng, c.lng - 0.6);
        rMaxLng = Math.max(rMaxLng, c.lng + 0.6);
        rMinLat = Math.min(rMinLat, c.lat - 0.6);
        rMaxLat = Math.max(rMaxLat, c.lat + 0.6);
      }
    }

    const modes = [
      { key: 'drive', label: 'CAR / DRIVE', km: Math.round(modeKm.drive), color: '#F5A623' },
      { key: 'fly', label: 'FLIGHTS', km: Math.round(modeKm.fly), color: '#38BDF8' },
      { key: 'train', label: 'TRAINS', km: Math.round(modeKm.train), color: '#34D399' },
      { key: 'moto', label: 'MOTORCYCLE', km: Math.round(modeKm.moto), color: '#FB7185' },
      { key: 'other', label: 'OTHER', km: Math.round(modeKm.other), color: '#A78BFA' },
    ].filter(m => m.km > 0 || m.key === 'drive');

    const furthest = [...chosen].sort((a, b) => b.distFromHomeKm - a.distFromHomeKm)[0];

    // Extra milestones: longest single day & weekend share
    let bestDay = { date: '', km: 0 };
    for (const [d, k] of Object.entries(dayKm)) {
      if (k > bestDay.km) bestDay = { date: d.slice(5), km: Math.round(k) };
    }
    const weekendShare = (weekendKm + weekdayKm) > 0
      ? Math.round((weekendKm / (weekendKm + weekdayKm)) * 100)
      : 0;

    // Build selectable Highlight Trips for ALL notable non-home destinations (> 50 km away)
    function buildTripDetail(place) {
      if (!place || place.isHome) return null;
      const pCenter = [place.lng, place.lat];
      const radius = place.distFromHomeKm > 400 ? 110 : 48;
      const localVisits = visitPoints.filter(vp => haversineKm(pCenter, vp.ll) < radius);
      const subClusters = [];
      for (const vp of localVisits) {
        let hit = null;
        for (const sc of subClusters) {
          if (haversineKm(sc.center, vp.ll) < (radius > 60 ? 5.5 : 3.2)) { hit = sc; break; }
        }
        if (!hit) {
          hit = { center: [...vp.ll], count: 0, totalMin: 0, days: new Set() };
          subClusters.push(hit);
        }
        hit.count++;
        hit.totalMin += (vp.durMin || 0);
        hit.days.add(vp.day);
        hit.center[0] = (hit.center[0] * (hit.count - 1) + vp.ll[0]) / hit.count;
        hit.center[1] = (hit.center[1] * (hit.count - 1) + vp.ll[1]) / hit.count;
      }
      subClusters.sort((a, b) => b.totalMin - a.totalMin);
      const subPlaces = subClusters
        .filter(sc => sc.totalMin >= 15 || sc.count >= 2)
        .slice(0, 5)
        .map((sc, i) => ({
          id: `${place.id}_sub_${i}`,
          lng: +sc.center[0].toFixed(3),
          lat: +sc.center[1].toFixed(3),
          hours: Math.round(sc.totalMin / 60),
          days: sc.days.size,
          isHome: i === 0,
          distFromHomeKm: 0,
          label: `AREA ${i + 1}`,
          visible: true,
          color: ['#1A73E8', '#EA4335', '#34A853', '#FBBC04', '#A142F4'][i % 5],
        }));

      const localEdges = rawLocalEdges.filter(e =>
        haversineKm(pCenter, e.a) < radius && haversineKm(pCenter, e.b) < radius
      ).slice(0, 1200);

      if (subPlaces.length < 1 && localEdges.length < 3) return null;
      let hMinLng = 180, hMaxLng = -180, hMinLat = 90, hMaxLat = -90;
      const expH = p => {
        if (p[0] < hMinLng) hMinLng = p[0];
        if (p[0] > hMaxLng) hMaxLng = p[0];
        if (p[1] < hMinLat) hMinLat = p[1];
        if (p[1] > hMaxLat) hMaxLat = p[1];
      };
      subPlaces.forEach(p => expH([p.lng, p.lat]));
      localEdges.forEach(e => { expH(e.a); expH(e.b); });
      if (hMaxLng - hMinLng < 0.22) { const mid = (hMinLng + hMaxLng) / 2; hMinLng = mid - 0.13; hMaxLng = mid + 0.13; }
      if (hMaxLat - hMinLat < 0.22) { const mid = (hMinLat + hMaxLat) / 2; hMinLat = mid - 0.13; hMaxLat = mid + 0.13; }

      return {
        parentId: place.id,
        title: place.label,
        dateRange: place.dateRange,
        days: place.days,
        distKm: place.distFromHomeKm,
        subPlaces,
        localEdges,
        bounds: { minLng: hMinLng, maxLng: hMaxLng, minLat: hMinLat, maxLat: hMaxLat },
      };
    }

    const highlightTrips = [];
    for (const p of chosen) {
      if (p.isHome || p.distFromHomeKm < 50) continue;
      const detail = buildTripDetail(p);
      if (detail) highlightTrips.push(detail);
    }
    // Default highlight trip: furthest trip with meaningful local detail
    const highlightTrip = highlightTrips.length
      ? [...highlightTrips].sort((a, b) => b.distKm - a.distKm)[0]
      : null;

    return {
      year: Number(year),
      stats: {
        totalKm,
        earthRatio: +(totalKm / 40075).toFixed(2),
        activeDays: activeDays.size,
        trips,
        gpsPoints: gpsPoints || visitPoints.length,
        modes,
        peakMonth: { label: peak.label, km: Math.round(peak.total) },
        flightsCount: flights.length,
        longestFlightKm: uniqueFlights[0]?.km || 0,
        furthestKm: furthest?.distFromHomeKm || 0,
        bestDay,
        weekendShare,
      },
      monthly: monthly.map(m => ({
        ...m,
        drive: Math.round(m.drive),
        train: Math.round(m.train),
        fly: Math.round(m.fly),
        moto: Math.round(m.moto),
        other: Math.round(m.other),
        total: Math.round(m.total),
      })),
      places: chosen,
      edges,
      flights: uniqueFlights,
      highlightTrip,
      highlightTrips,
      bounds: { minLng, maxLng, minLat, maxLat },
      regionalBounds: { minLng: rMinLng, maxLng: rMaxLng, minLat: rMinLat, maxLat: rMaxLat },
    };
  }

  function generateCaptions(data, handle = '') {
    const names = data.places.filter(p => p.visible).map(p => p.label.replace(/\b\w+/g, w => w[0] + w.slice(1).toLowerCase()));
    const listStr = names.length ? names.slice(0, 10).join(' • ') : `${data.year} Adventures`;
    const kmStr = data.stats.totalKm.toLocaleString('en-US');
    const tagLine = handle ? `\n\n${handle}` : '';
    const modeBits = data.stats.modes.filter(m => m.km > 0).map(m => `${m.km.toLocaleString()} km ${m.label.toLowerCase().replace('car / drive', 'by road').replace('flights', 'flying').replace('trains', 'by rail').replace('motorcycle', 'riding')}`).slice(0, 4).join(', ');
    const longest = data.stats.longestFlightKm ? `\nFurthest flight: ${data.stats.longestFlightKm.toLocaleString()} km ✈️` : '';
    const bestDayLine = data.stats.bestDay?.km ? `\nBiggest travel day: ${data.stats.bestDay.km.toLocaleString()} km (${data.stats.bestDay.date})` : '';
    const wkndLine = data.stats.weekendShare ? `\nWeekend miles: ${data.stats.weekendShare}%` : '';

    const short = `${kmStr} km. ${data.stats.trips} trips. 1 unforgettable year. ✈️🚆🛣️\n\nHighlights: ${listStr}.\nWhere should ${data.year + 1} take me next? 👇${tagLine}`;

    const story = `${data.year}, mapped. 🧭\n\n${data.stats.activeDays} days in motion — ${modeBits}.\n\nFrom familiar home routes to ${names.slice(1, 5).join(', ') || 'new horizons'}, every mile added up to ${data.stats.earthRatio}× around the Earth.\n\nHere’s to more stamps and new roads in ${data.year + 1}. ✦${tagLine}`;

    const minimal = `A year in motion. ${data.year} ✦\n${listStr}\n${kmStr} km and counting.${tagLine}`;

    const dataNerd = `Wrapped ${data.year} with Google Timeline instead of just music 📊🌍\n\nDistance: ${kmStr} km (${data.stats.earthRatio}× around Earth)\nActive days: ${data.stats.activeDays} / 365\nPeak month: ${data.stats.peakMonth.label} (${data.stats.peakMonth.km.toLocaleString()} km)\nGPS points: ${data.stats.gpsPoints.toLocaleString()}${bestDayLine}${wkndLine}${longest}\n\nDrop your biggest ${data.year} trip below!${tagLine}`;

    const baseTags = [
      `#${data.year}Recap`, '#TravelRecap', '#YearInMotion', '#GoogleTimeline',
      '#TravelReels', '#TravelJournal', '#Wanderlust', '#MapMyYear',
    ];
    const cityTags = names
      .filter(n => !/home base|stop \d/i.test(n))
      .slice(0, 6)
      .map(n => '#' + n.replace(/[^a-zA-Z0-9]/g, '') + 'Diaries');
    const hashtags = [...new Set([...baseTags, ...cityTags])].slice(0, 14).join(' ');

    return { short, story, minimal, data: dataNerd, hashtags };
  }

  function createDemoData() {
    return {
      year: 2026,
      stats: {
        totalKm: 28450,
        earthRatio: 0.71,
        activeDays: 342,
        trips: 38,
        gpsPoints: 36840,
        modes: [
          { key: 'drive', label: 'CAR / DRIVE', km: 11240, color: '#F5A623' },
          { key: 'fly', label: 'FLIGHTS', km: 9850, color: '#38BDF8' },
          { key: 'train', label: 'TRAINS', km: 5120, color: '#34D399' },
          { key: 'moto', label: 'MOTORCYCLE', km: 1940, color: '#FB7185' },
          { key: 'other', label: 'OTHER', km: 300, color: '#A78BFA' },
        ],
        peakMonth: { label: 'NOV', km: 6310 },
        flightsCount: 4,
        longestFlightKm: 4925,
        furthestKm: 4925,
        bestDay: { date: '10-12', km: 2790 },
        weekendShare: 44,
      },
      monthly: [
        { label: 'JAN', drive: 820, train: 310, fly: 0, moto: 150, other: 20, total: 1300 },
        { label: 'FEB', drive: 910, train: 420, fly: 0, moto: 200, other: 10, total: 1540 },
        { label: 'MAR', drive: 1100, train: 520, fly: 0, moto: 220, other: 30, total: 1870 },
        { label: 'APR', drive: 780, train: 310, fly: 0, moto: 180, other: 20, total: 1290 },
        { label: 'MAY', drive: 1250, train: 460, fly: 0, moto: 240, other: 40, total: 1990 },
        { label: 'JUN', drive: 1140, train: 980, fly: 0, moto: 120, other: 60, total: 2300 },
        { label: 'JUL', drive: 720, train: 280, fly: 0, moto: 90, other: 10, total: 1100 },
        { label: 'AUG', drive: 980, train: 450, fly: 0, moto: 180, other: 20, total: 1630 },
        { label: 'SEP', drive: 840, train: 390, fly: 0, moto: 150, other: 20, total: 1400 },
        { label: 'OCT', drive: 890, train: 280, fly: 4925, moto: 10, other: 15, total: 6120 },
        { label: 'NOV', drive: 920, train: 320, fly: 4925, moto: 120, other: 25, total: 6310 },
        { label: 'DEC', drive: 890, train: 400, fly: 0, moto: 280, other: 30, total: 1600 },
      ],
      places: [
        { id: 'p_0', lng: 76.27, lat: 9.93, days: 220, isHome: true, distFromHomeKm: 0, dateRange: '01-01 – 12-28', label: 'KOCHI', sub: 'Home Base', visible: true, color: '#F5A623' },
        { id: 'p_1', lng: 77.59, lat: 12.97, days: 24, isHome: false, distFromHomeKm: 365, dateRange: '03-14 – 11-22', label: 'BENGALURU', sub: '24 days', visible: true, color: '#34D399' },
        { id: 'p_2', lng: 73.83, lat: 15.50, days: 5, isHome: false, distFromHomeKm: 675, dateRange: '06-02 – 06-06', label: 'GOA', sub: '675 km away', visible: true, color: '#FB7185' },
        { id: 'p_3', lng: 55.27, lat: 25.20, days: 12, isHome: false, distFromHomeKm: 2790, dateRange: '10-12 – 10-23', label: 'DUBAI', sub: '2,790 km away', visible: true, color: '#38BDF8' },
        { id: 'p_4', lng: 100.50, lat: 13.75, days: 8, isHome: false, distFromHomeKm: 2660, dateRange: '11-05 – 11-12', label: 'BANGKOK', sub: '2,660 km away', visible: true, color: '#A78BFA' },
      ],
      edges: [
        { a: [76.27, 9.93], b: [76.65, 10.78], cat: 'train' },
        { a: [76.65, 10.78], b: [77.59, 12.97], cat: 'drive' },
        { a: [76.27, 9.93], b: [75.78, 11.25], cat: 'train' },
        { a: [75.78, 11.25], b: [74.86, 12.91], cat: 'train' },
        { a: [74.86, 12.91], b: [73.83, 15.50], cat: 'train' },
        { a: [76.27, 9.93], b: [77.05, 10.09], cat: 'moto' },
        { a: [76.27, 9.93], b: [76.94, 8.52], cat: 'drive' },
      ],
      flights: [
        { from: [76.39, 10.15], to: [55.36, 25.25], km: 2790, date: '2026-10-12' },
        { from: [76.39, 10.15], to: [100.75, 13.69], km: 2660, date: '2026-11-05' },
      ],
      highlightTrip: {
        parentId: 'p_3',
        title: 'DUBAI',
        dateRange: '10-12 – 10-23',
        days: 12,
        distKm: 2790,
        subPlaces: [
          { id: 'd_0', lng: 55.274, lat: 25.197, hours: 18, days: 4, isHome: true, label: 'DOWNTOWN', visible: true, color: '#1A73E8' },
          { id: 'd_1', lng: 55.140, lat: 25.080, hours: 12, days: 3, isHome: false, label: 'MARINA', visible: true, color: '#EA4335' },
          { id: 'd_2', lng: 55.364, lat: 25.253, hours: 4, days: 2, isHome: false, label: 'DXB AIRPORT', visible: true, color: '#34A853' },
        ],
        localEdges: [
          { a: [55.364, 25.253], b: [55.274, 25.197] },
          { a: [55.274, 25.197], b: [55.140, 25.080] },
          { a: [55.140, 25.080], b: [55.118, 25.112] },
        ],
        bounds: { minLng: 55.02, maxLng: 55.44, minLat: 24.98, maxLat: 25.34 },
      },
      highlightTrips: [],
      bounds: { minLng: 52, maxLng: 104, minLat: 6, maxLat: 28 },
      regionalBounds: { minLng: 72.5, maxLng: 78.8, minLat: 7.5, maxLat: 16.5 },
    };
  }

  return { getAvailableYears, parseYear, generateCaptions, createDemoData };
})();
