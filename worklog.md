---
Task ID: 1
Agent: Main Agent
Task: Fix data loading, add column customizability, GitHub push button, improve chart features and UI

Work Log:
- Verified existing API proxy routes at `/api/binance` and `/api/binance/scan` - both working (returning 200)
- Confirmed data loading is working via Binance proxy (ticker/24hr, klines, scan)
- Read all existing project files to understand the codebase architecture
- Added column customizability features:
  - Added `toggleColumnVisibility()` and `moveColumn()` methods to Zustand store (cryptoStore.ts)
  - Rewrote table header/body rendering to use `custom.columnOrder` and `custom.columnVisibility`
  - Added column drag-to-reorder with visual feedback (drag highlights, drop zones)
  - Added column visibility toggles with custom switch components
- Added GitHub push functionality:
  - Created `/api/github/push/route.ts` API route with GET (status) and POST (push) handlers
  - Added `.env.local` with `NEXT_PUBLIC_ENABLE_GIT_PUSH=true` for local-only visibility
  - Push button only renders when env var is set (won't show in GitHub repo)
  - Green gradient "Push to GitHub" button with status display and error handling
- Improved chart features:
  - Enhanced crosshair tooltip now shows Volume data and % change
  - Added volume scale on the price axis when hovering over volume panel
  - Improved chart info display
- Improved UI design:
  - Enhanced customization panel with scrollable body, section headers, and responsive layout
  - Added timeframe tab visibility toggles in settings
  - Updated CSS for column drag interactions, hover effects, and GitHub button styling
  - Changed secondary button hover from red to accent color for consistency

Stage Summary:
- All three user requests implemented: column customizability, GitHub push button, chart/UI improvements
- ESLint passes with no errors
- Compilation successful (✓ Compiled)
- Data loading confirmed working via Binance API proxy
- GitHub push button is local-only (controlled by .env.local, gitignored by Next.js)
