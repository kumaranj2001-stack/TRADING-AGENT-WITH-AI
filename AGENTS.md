# AGENTS.md — Modular Context & Targeted Audit Protocol

This workspace uses strict **scope-first context budgeting** so small fixes never trigger full-repository scans.

## 1. Mandatory AI Workflow Rules (Zero Full-Repo Scans)
1. **Start with changed files only**: Run `git diff --name-only` (or inspect only the file path named in the request). Do **not** grep or read unrelated directories.
2. **Search before reading**: Use `git grep -n <symbol>` inside the owning directory below, then read only `StartLine..EndLine` slices (`<= 120` lines). Never read entire 500+ line files for localized edits.
3. **Verify strictly by scope**: Run `npm run check:targeted` (or `npx tsc --noEmit`) rather than heavy end-to-end suites unless UI layout/DOM or multi-module contracts changed.

## 2. Modular Domain Ownership Map

| Domain | Exact Target Files (Inspect ONLY These) | Targeted Check |
|---|---|---|
| **Global Freeze & Sessions** | `lib/marketSessionManager.ts`, `components/Header.tsx`, `components/MarketCloseFreezeBanner.tsx`, `components/TickerBar.tsx`, `app/page.tsx` (lines `208-245`, `525-560`, `1295-1335`), `lib/streaming/HighFrequencyStreamEngine.ts`, `app/api/*/stream/route.ts` | `npm run typecheck` |
| **Symbol Switching & Price Bus** | `lib/liveMarketFeed.ts`, `lib/canonicalMarketStore.ts`, `lib/realMarketDataService.ts`, `lib/serverMarketHydrator.ts`, `lib/unifiedEventBus.ts`, `lib/ssotPriceSyncEngine.ts`, `lib/multiAssetIngestionEngine.ts`, `lib/liveMarketAnchorConstraintEngine.ts`, `lib/autonomousSwarmEngine.ts`, `lib/stateLatchingEngine.ts`, `app/api/market/stream/route.ts`, `app/page.tsx` (`handleSelectPair` & `triggerSwarm`), `components/OrderFlowDesk.tsx`, `components/TradingResearchEngineDashboard.tsx`, `components/institutional/InstitutionalWorkspace.tsx` | `npm run test:unification` |
| **Firebase Rules & Storage** | `firestore.rules`, `lib/firebase.ts`, `lib/firebaseStore.ts`, `lib/browserStorage.ts`, `lib/journalStorage.ts`, `lib/newsMemoryStorage.ts`, `lib/diagnosticReasoningEngine.ts` (sync calls only), `components/FirebaseStatusModal.tsx` | `npm run typecheck` |
| **UI, Drawer & Light/Dark Theme** | `app/globals.css`, `components/Header.tsx`, `components/LeftNavigationDrawer.tsx`, `components/TickerBar.tsx`, `components/MarketCloseFreezeBanner.tsx` | `npm run build` |
| **Risk Governance & Math** | `lib/governance/*`, `lib/ledger/*`, `lib/agents/ChiefReviewer.ts`, `lib/agents/RiskManager.ts`, `lib/backtest/*`, `lib/knowledge/StrategyCorpusBacktester.ts`, `app/api/backtest/route.ts`, `app/api/var/route.ts` | `npm run test:unification` |
| **Institutional Suite (16–24)** | `lib/institutional/*`, `app/api/institutional/*`, `components/institutional/InstitutionalWorkspace.tsx` | `npm run test:institutional` |
| **News, Calendar & Research** | `lib/newsEngine.ts`, `lib/forexFactoryIngestionEngine.ts`, `lib/macroCalendarIngestionEngine.ts`, `lib/macroPdfRuleBank.ts`, `lib/preEventDeepResearchEngine.ts`, `lib/structuralLevelsEngine.ts`, `lib/macroIntelligenceEngine.ts`, `lib/eventDrivenRiskProtocols.ts`, `app/api/macro-intelligence/route.ts`, `components/MacroIntelligenceDesk.tsx`, `lib/research/*` | `npm run typecheck` |
| **Vision Tools & Chart Plugins** | `lib/research/VisionStrategiesEngine.ts`, `app/api/vision-atlas/route.ts`, `components/infinity-vision/VisionToolsDropdown.tsx`, `components/infinity-vision/InfinityVisionToolbar.tsx`, `components/infinity-vision/InfinityVisionWorkspace.tsx`, `components/infinity-vision/InfinityVisionChart.tsx`, `components/infinity-vision/VisionAtlasLabSidebar.tsx`, `components/infinity-vision/ScenariosAndZonesSidebar.tsx`, `components/infinity-vision/LiquidityHeatmapModal.tsx`, `components/research/TradingViewLiveChart.tsx`, `lib/chartjs/plugins/VisionAtlasOverlayPlugin.ts`, `lib/chartjs/plugins/TradePlanOverlayPlugin.ts`, `lib/chartjs/types.ts` | `npm run check:targeted` |
| **Vercel Deployment** | `vercel.json`, `next.config.mjs`, `package.json`, `.github/workflows/deploy.yml`, `app/api/*/route.ts` (`runtime`, `maxDuration`, `dynamic`) | `npm run build` |
| **Unified MTF Gate & Zero-Slip Dispatch** | `lib/unifiedMtfValidationEngine.ts`, `lib/macroTelemetryBridge.ts`, `lib/preExecutionVerificationEngine.ts`, `lib/execution/InstitutionalBrokerBridge.ts`, `app/api/mtf-validation/route.ts` | `npm run check:targeted` |
| **Module 25: MT5 Bridge, WhatsApp & 24/7 Autopilot** | `lib/mt5/MT5BridgeEngine.ts`, `lib/autopilot/WhatsAppNotificationService.ts`, `lib/autopilot/FullAutopilotController.ts`, `components/MT5BridgeAutopilotDesk.tsx`, `app/api/mt5-bridge/route.ts`, `app/api/whatsapp/notify/route.ts`, `components/LeftNavigationDrawer.tsx`, `app/page.tsx` (Module 25 & Autopilot handlers) | `npm run check:targeted` |
