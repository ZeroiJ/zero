# Zero — Analytics UI prototype (design only)

Re-themed adaptation of the Folio interactive data dashboard template (originally from Google AI Studio), using Zero's ruby/oxblood palette.

- **Status:** design prototype with sample data. Not wired to Zero's SQLite state or HTTP API yet.
- **Themes:** `zero-night` (default), `zero-field`, `zero-press`; switch via the in-page Control panel (persisted in `localStorage`).
- **Dependencies:** none — single self-contained `index.html` with vanilla JS + inline SVG charts.
- **Contrast:** all 30 checked colour pairs pass WCAG 2.2 AA in each of the 3 themes.

## Preview

```sh
cd ui/analytics
python3 -m http.server 8080
# open http://localhost:8080/
```

Or open `index.html` directly in a browser.

## Notes for wiring

- Sample data lives in the inline `DATA` block in `index.html`; replace it with factory metrics from Zero (tasks, attempts, gate failures, providers, durations, review outcomes) once the daemon/API exists.
- The original AI Studio build scaffolding (vite/tsconfig/Gemini config) was removed — only `index.html` is needed.
