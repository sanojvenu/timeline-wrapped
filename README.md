# Timeline Wrapped — Instagram Travel Recap Generator

A **100% client-side, privacy-first** static webpage that turns any Google Maps `Timeline.json` export into an animated **1080×1920 Instagram Reel**, matching **Cover Photo**, and ready-to-post **captions & hashtags**.

No backend server. No API keys. **User files never leave their browser.**

## Features
- Drag-and-drop `Timeline.json` (supports both modern on-device `semanticSegments` and legacy Takeout `timelineObjects`)
- Year selector (auto-detects all available years)
- Two built-in themes: **Dark Cinematic** & **Warm Editorial Atlas**
- Offline Natural Earth world coastlines (`world-map.json`, 210 countries)
- Optional city auto-naming via OpenStreetMap Nominatim + editable/hideable location labels
- Built-in Web Audio soundtracks (120 BPM synth / 104 BPM acoustic), Silent mode (for Instagram's native audio library), or custom audio upload + trim
- One-click **Video Export** (MP4 when supported by browser, WebM fallback) and **Cover PNG** export
- Auto-generated Instagram captions (Short, Story, Minimal, Stats) & hashtags with copy buttons

## Deploy to GitHub Pages (2 minutes)
1. Create a new public repository on GitHub (e.g. `timeline-wrapped`).
2. Upload **only the contents of this `web/` folder** to the root of that repository (`index.html`, `style.css`, `app.js`, `parser.js`, `audio.js`, `engine.js`, `world-map.json`, `README.md`).
   - ⚠️ **Do NOT upload your personal `Timeline.json`!**
3. On GitHub, go to **Settings → Pages → Build and deployment**.
4. Under **Source**, choose **Deploy from a branch**, select **`main`** and **`/ (root)`**, then click **Save**.
5. Wait ~60 seconds and share your live `https://<username>.github.io/timeline-wrapped/` link!

## Privacy
- Your `Timeline.json` and any trip photos stay **100% locally in your browser** and are never uploaded to any server.
- Anonymous usage counts (page views & button events) may be collected via Google Analytics 4 once configured — never any GPS coordinates, place names, or filenames.
- A lightweight unique-browser visitor counter badge uses `abacus.jasoncameron.dev` with a local flag (`localStorage`).

## Browser Notes
- Video export works best in desktop **Chrome**, **Edge**, or **Safari**.
- Keep the tab active (and phone screen awake) during the 36-second recording so frames stay smooth at 30 fps.
- Newer Safari & Chrome versions export `.mp4` natively; browsers without MP4 `MediaRecorder` support export `.webm` (which can be converted to MP4 before uploading to Instagram).

## Developer
Developed by [Sanoj V](https://www.instagram.com/sanoj.venugopalan/)
