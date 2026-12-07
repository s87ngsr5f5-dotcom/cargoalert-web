# Design System: CargoAlert — 國道救星輕工業精密監控系統 (Light Industrial Precision)

## 1. Visual Theme & Atmosphere
Modern Light Industrial precision instrumentation inspired by Braun / Dieter Rams, German workshop metrology, and Teenage Engineering hardware consoles: bright matte brushed-aluminum housings (`#F9FAF8`) over warm architectural concrete (`#E9ECEF`), crisp 1px machined borders (`#C7CFD6`), sharp mechanical corners (`8px` panels / `6px` controls / `4px` badges), tactile mechanical keycap buttons, and recessed dark-slate telemetry screens (`#141B23`) strictly for the 3.5T truck model and dual-sensor oscilloscope waveforms.

- **Default Mode:** Light Industrial Daylight (`data-theme="light"`), switchable to Dark Carbon Industrial Night Mode (`data-theme="dark"`).
- **Preserved Core Components (Zero Feature Loss):** Classic dual SVG circular dial gauges, 3.5T commercial flatbed truck model (top-down + interactive 3D), dual-sensor angle trend waveforms (`#trendSvg` & `#remoteTrend`), independent 3-state alarm/mute/LINE acknowledgment, 4-item pre-trip checklist with single calibration gate, 30-day remembered read-only session, split 4-column LINE event log, and collapsible advanced diagnostics.

## 2. Color Palette & Roles
### Light Industrial (Default)
- **Architectural Concrete Canvas** (`#E9ECEF`) — Matte neutral light-industrial backdrop (glare-free outdoors and on projectors).
- **Anodized Matte Housing** (`#F9FAF8` / `#FFFFFF`) — Primary instrument cards with `1px solid #C7CFD6` machined hairlines and subtle top-edge specular highlight.
- **Recessed Aluminum Slot** (`#F1F3F5`) — Secondary grouped panels, summary cells, and sidebar slots.
- **Cast Iron Ink** (`#181C20`) — Primary headings, labels, and dial needles (never pure `#000000`).
- **Machined Steel Ink** (`#525B66`) — Secondary captions, metadata, and axis labels.
- **Industrial Blueprint Cobalt** (`#1E5AA8` / hover `#174787`) — Single restrained primary action color.
- **Recessed Instrument Screen** (`#141B23`) — High-contrast embedded viewport strictly for the 3.5T truck model canvas (with 20px micro-grid) and dual-sensor oscilloscope waveforms.

### Semantic Safety & Sensor Identity Colors (Always Paired with Text)
- **Verified Safe Green** (`#15803D`) — Normal strap tension & confirmed acknowledgments.
- **Safety Caution Amber** (`#B45309`) — Confirming drift, muted state, pending checks.
- **Emergency Stop Crimson** (`#C81E1E`) — Active loose alarm, paired with a crisp 3px industrial hazard-stripe top edge on active alert banners.
- **Offline / Stale Neutral Slate** (`#64748B`) — Offline, stale last-known telemetry, unknown LINE dispatch.
- **Sensor #1 Front-Left Sky Blue** (`#0284C7` / screen `#38BDF8`) & **Sensor #2 Rear-Right Steel Indigo** (`#4F46E5` / screen `#818CF8`) — **Orange is strictly banned on Sensor #2.**

### Dark Carbon Industrial (Toggleable Night Mode)
- **Forged Carbon Canvas** (`#12161B`), **Brushed Dark Housing** (`#1A2028`), **Recessed Dark Slot** (`#141920`), **Machined Dark Border** (`#2D3642`), maintaining full industrial restraint without neon glow or glassmorphism blur.

## 3. Typography & Craft
- **Display & UI:** `Geist`, `SF Pro Display`, `Segoe UI Variable`, `Noto Sans TC`, sans-serif — tight tracking, clean structural weight.
- **Telemetry Readouts & Badges:** `JetBrains Mono`, `Cascadia Mono`, monospace with `tabular-nums` on all angles, thresholds, timestamps, and event IDs.
- **Tactile Controls:** Subtle bottom mechanical edge (`0 1px 0 rgba(24,28,32,0.14)`) with 1px physical press feedback; zero emojis, zero neon glows, zero glassmorphism blur, zero horizontal overflow at `375px`.
