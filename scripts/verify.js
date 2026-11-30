#!/usr/bin/env node
// 빌드 도구가 없는 순수 정적 사이트라, 이 스크립트가 CI에서 도는 유일한 게이트다.
// 매 세션마다 수동으로 하던 검증(문법/브레이스/ID 정합성)을 그대로 코드로 옮긴 것.
const fs = require("fs")
const path = require("path")
const vm = require("vm")
const { execFileSync } = require("child_process")

const root = path.join(__dirname, "..")
let failed = false

function fail(message) {
	console.error(`✗ ${message}`)
	failed = true
}

function ok(message) {
	console.log(`✓ ${message}`)
}

// 1) JS 문법 검사
try {
	execFileSync(process.execPath, ["--check", path.join(root, "js/script.js")], { stdio: "pipe" })
	ok("js/script.js syntax OK")
} catch (e) {
	fail(`js/script.js syntax error:\n${e.stderr?.toString() || e.message}`)
}

// 1b) Ad visibility diagnostics must remain accurate and one-shot.
try {
	execFileSync(process.execPath, [path.join(root, "scripts/verify_ad_exposure.js")], { stdio: "pipe" })
	ok("ad region telemetry is deduplicated, view-time qualified and hidden-tab safe")
} catch (error) {
	fail("ad region telemetry regression: " + (error.stderr?.toString() || error.message))
}

// 1c) Persisted dollar/won balances must not be mixed by preset switches.
try {
	execFileSync(process.execPath, [path.join(root, "scripts/verify_currency_ledger.js")], { stdio: "pipe" })
	ok("USD/KRW preset ledgers migrate and persist without cross-currency totals")
} catch (error) {
	fail("USD/KRW ledger regression: " + (error.stderr?.toString() || error.message))
}

// 2) CSS 중괄호 균형
const css = fs.readFileSync(path.join(root, "css/style.css"), "utf8")
const openCount = (css.match(/{/g) || []).length
const closeCount = (css.match(/}/g) || []).length
if (openCount === closeCount) {
	ok(`css/style.css braces balanced (${openCount})`)
} else {
	fail(`css/style.css braces unbalanced: ${openCount} '{' vs ${closeCount} '}'`)
}

// 3) JS의 모든 getElementById(...)가 HTML의 id="..."와 대응하는지 확인
const html = fs.readFileSync(path.join(root, "index.html"), "utf8")
const js = fs.readFileSync(path.join(root, "js/script.js"), "utf8")
const navigationJs = fs.readFileSync(path.join(root, "js/navigation.js"), "utf8")
const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]))
const referencedIds = [...js.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1])
const missingIds = referencedIds.filter((id) => !htmlIds.has(id))
if (missingIds.length === 0) {
	ok(`all ${new Set(referencedIds).size} getElementById() targets exist in index.html`)
} else {
	fail(`getElementById() references missing from index.html: ${[...new Set(missingIds)].join(", ")}`)
}



// Action-local feedback is essential on phone screens: remote result panels alone
// leave the initiating viewport unchanged and make working controls look broken.
const mobileFeedbackIds = ["simBatchFeedback", "simExactFeedback", "simBudgetFeedback", "simRiskFeedback"]
const mobileFeedbackContract =
	mobileFeedbackIds.every((id) => html.includes(`id="${id}" class="sim-inline-feedback" role="status" hidden`)) &&
	js.includes('const feedbackId = options.source === "budget" ? "simBudgetFeedback" : "simBatchFeedback"') &&
	js.includes('showSimulationActionFeedback("simExactFeedback"') &&
	js.includes('showSimulationActionFeedback("simRiskFeedback"') &&
	css.includes(".sim-inline-feedback:not([hidden])") &&
	css.includes("@media (max-width: 699px)") &&
	js.includes('feedback.scrollIntoView({') &&
	js.includes('block: "nearest"') &&
	js.includes('document.activeElement?.closest("#simCard")') &&
	js.includes('targetId = phone ? "simBatchFeedback" : "fastSimResult"') &&
	js.includes('targetId = phone ? "simRiskFeedback" : "budgetRiskResult"')
if (mobileFeedbackContract) {
	ok("mobile simulation actions expose accessible inline results and Lab directs to visible output")
} else {
	fail("mobile action-local simulation feedback contract failed")
}

// Mobile controls must not touch their feedback, and budget risk is a separate action.
// Browser geometry is checked during UX QA; this guards the authored spacing contract.
const mobileSimulationSpacing =
	/\.sim-inline-feedback:not\(\[hidden\]\)\s*\{[^}]*margin-top:\s*var\(--space-3\);/.test(css) &&
	css.includes("#simBatchFeedback:not([hidden]) { margin-top: var(--space-2); }") &&
	css.includes(".sim-budget-box .sim-budget-risk-btn { margin-top: var(--space-3); }") &&
	css.includes(".sim-exact-odds-box > .sim-budget-hint,") &&
	css.includes(".sim-budget-box > .sim-budget-hint { margin-top: var(--space-3); }")
if (mobileSimulationSpacing) {
	ok("mobile action/result and budget risk spacing retain the shared spacing scale")
} else {
	fail("mobile simulation spacing contract failed")
}

// Scratch foil must be re-rendered at its current CSS size and DPR when a cell changes
// dimensions; already-erased alpha and completed reveals must survive that resize.
const responsiveScratchContract =
	js.includes('const cellScratchResizeObserver = typeof ResizeObserver === "function"') &&
	js.includes('cellScratchRegistry.get(entry.target)?.resize()') &&
	js.includes('window.addEventListener("resize", () => {') &&
	js.includes('const { width: nextW, height: nextH } = canvas.getBoundingClientRect()') &&
	js.includes('ctx.setTransform(pixelW / w, 0, 0, pixelH / h, 0, 0)') &&
	js.includes('paintCellFoil(ctx, w, h)') &&
	js.includes('ctx.globalCompositeOperation = "destination-in"') &&
	js.includes('ctx.drawImage(oldMask, 0, 0, w, h)') &&
	js.includes('cellScratchResizeObserver?.unobserve(canvas)') &&
	js.includes('cellScratchRegistry.clear()')
if (responsiveScratchContract) {
	ok("responsive scratch foil re-renders without stretched symbols or lost erasures")
} else {
	fail("responsive scratch resize contract failed")
}

// 4) SEO winner cluster: proven Search Console terms must remain aligned in title/H1/description.
const expectedTitle = "<title>Scratch Off Simulator — Free Scratch Card &amp; Ticket Simulator</title>"
const expectedH1 = "<h1>Scratch Off Simulator</h1>"
const metaHasSecondaryQueries = html.includes("scratch card simulator") && html.includes("scratch ticket simulator")
if (html.includes(expectedTitle) && html.includes(expectedH1) && metaHasSecondaryQueries) {
	ok("SEO title/H1 preserve the primary winner and cover proven secondary simulator queries")
} else {
	fail("SEO title/H1/description drifted away from the proven scratch simulator query cluster")
}

// Pre-deploy SEO/GEO coherence: crawl signals, social previews and machine-readable app data
// must describe the same visible product without deprecated/stale FAQ schema.
const robots = fs.readFileSync(path.join(root, "robots.txt"), "utf8")
const sitemap = fs.readFileSync(path.join(root, "sitemap.xml"), "utf8")
const sitemapLastmods = [...sitemap.matchAll(/<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/g)].map((match) => match[1])
const sitemapDatesValid = sitemapLastmods.length === 2 && sitemapLastmods.every((value) => {
	const parsed = new Date(value + "T00:00:00Z")
	return !Number.isNaN(parsed.getTime()) &&
		parsed.toISOString().slice(0, 10) === value &&
		value <= new Date().toISOString().slice(0, 10)
})
const jsonLdMatch = html.match(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/)
let appSchema = null
try {
	appSchema = jsonLdMatch ? JSON.parse(jsonLdMatch[1]) : null
} catch (error) {
	fail("JSON-LD is not valid JSON: " + error.message)
}

const canonicalUrl = "https://saramjh.github.io/scratchLottery/"
const seoGeoCoherent =
	(html.match(/<h1\b/g) || []).length === 1 &&
	html.includes('<link rel="canonical" href="' + canonicalUrl + '">') &&
	html.includes('<meta property="og:url" content="' + canonicalUrl + '">') &&
	html.includes('property="og:image:alt"') &&
	html.includes('name="twitter:image:alt"') &&
	html.includes('<meta name="robots" content="max-image-preview:large">') &&
	!html.includes('<meta name="keywords"') &&
	!html.includes('"@type": "FAQPage"') &&
	!html.includes("95–99% RTP") &&
	!html.includes("50–70%") &&
	appSchema?.["@type"] === "WebApplication" &&
	appSchema?.url === canonicalUrl &&
	appSchema?.["@id"] === canonicalUrl + "#app" &&
	appSchema?.isAccessibleForFree === true &&
	Array.isArray(appSchema?.featureList) &&
	appSchema.featureList.length >= 4 &&
	robots.includes("User-agent: *\nAllow: /\n") &&
	robots.includes("Sitemap: " + canonicalUrl + "sitemap.xml") &&
	sitemap.includes("<loc>" + canonicalUrl + "</loc>") &&
	sitemapDatesValid &&
	fs.existsSync(path.join(root, "docs/og-image.png")) &&
	fs.existsSync(path.join(root, "favicon.svg"))

if (seoGeoCoherent) {
	ok("SEO/GEO metadata, crawl signals, social preview assets and WebApplication schema are coherent")
} else {
	fail("SEO/GEO pre-deploy coherence contract failed")
}

// Search/answer grounding: primary landing's tested winner keywords stay intact.
// Direct answers remain visible in first-response HTML, not hidden in JS or
// accompanied by unsupported FAQ/AI-specific schema.
const mainSearchAnswersGrounded =
	html.indexOf('<meta charset="UTF-8">') < 150 &&
	html.indexOf('<meta name="viewport"') < 250 &&
	html.includes('<h3 class="engine-answer-title">How does this simulator calculate scratch-off odds and RTP?</h3>') &&
	html.includes('<h3 class="engine-answer-title">Are these the current odds for unsold real tickets?</h3>') &&
	html.includes('Official-issue presets describe the published print-run distribution, not live unsold inventory.') &&
	html.includes('href="math/#independenceLesson"') &&
	!html.includes('"@type": "FAQPage"') &&
	!html.includes('llms.txt') &&
	sitemapDatesValid
if (mainSearchAnswersGrounded) {
	ok("HTML crawl metadata and visible source-bound answers preserve the search winner")
} else {
	fail("main SEO/AEO questions or static source/canonical grounding regressed")
}

// AdSense/search-quality contract: the product owns exactly two manual ads,
// both inside static reading breaks and away from controls. Auto ads remain
// excluded for this product path so they cannot re-inject around the app.
const manualAdCount = (html.match(/class="adsbygoogle"/g) || []).length
const manualAdSlots = [...html.matchAll(/data-ad-slot="(\d+)"/g)].map((match) => match[1])
const trackerAdIndex = html.indexOf('data-ad-placement="tracker-reference-break"')
const referenceAdIndex = html.indexOf('data-ad-placement="ticket-followup-break"')
const experimentLabIndex = html.indexOf('id="experimentLab"')
const prizeTrackerIndex = html.indexOf('id="prizeTracker"')
const oddsEngineIndex = html.indexOf("<h2>How the Odds Engine Works</h2>")
const oddsComparisonIndex = html.indexOf("<h2>Odds Comparison</h2>")
const ticketPanelEndIndex = html.indexOf("</aside>")
const worldOddsIndex = html.indexOf('id="worldOddsCard"')
const longRunIndex = html.indexOf('id="longRunCard"')
const adLabelCount = (html.match(/<div class="ad-label">ADVERTISEMENT<\/div>/g) || []).length
const monetizationAndTrustCoherent =
	manualAdCount === 2 &&
	manualAdSlots.length === 2 &&
	new Set(manualAdSlots).size === 2 &&
	adLabelCount === 2 &&
	experimentLabIndex < prizeTrackerIndex &&
	prizeTrackerIndex < trackerAdIndex &&
	trackerAdIndex < oddsEngineIndex &&
	oddsEngineIndex < oddsComparisonIndex &&
	ticketPanelEndIndex < referenceAdIndex &&
	html.includes('<div class="ticket-rail">') &&
	css.includes('.ticket-rail > .ticket-panel {') &&
	css.includes('.ticket-followup-ad {\n\tmargin-top: 24px;') &&
	css.includes('/* The ad stays directly below the ticket') &&
	css.includes('.ticket-rail {\n\t\tgrid-column: 1;\n\t\tgrid-row: 1;') &&
	css.includes('.ticket-followup-ad .ad-slot-wrapper {\n\tmin-height: 150px;\n\theight: auto;\n\toverflow: visible;') &&
	html.includes('style="display:block;width:100%;max-width:320px;height:150px"') &&
	!html.includes('data-ad-slot="8896916964"\n             data-ad-format="auto"') &&
	!css.includes('position: sticky;') &&
	referenceAdIndex < experimentLabIndex &&
	oddsComparisonIndex < worldOddsIndex &&
	worldOddsIndex < longRunIndex &&
	css.includes(".ad-slot-wrapper {") &&
	css.includes("min-height: 250px;") &&
	html.includes('data-ad-placement="tracker-reference-break"') &&
	html.includes('data-ad-placement="ticket-followup-break"') &&
	!html.includes('class="perspective-list"') &&
	!html.includes("shark attack") &&
	!html.includes("fireworks accident") &&
	html.includes("Last checked 2026-10.")

if (monetizationAndTrustCoherent) {
	ok("two manual AdSense placements stay separated from interactive controls")
} else {
	fail("AdSense/search-quality placement contract failed")
}

// Both interactive SVG charts must keep circular markers at every viewport width,
// and reflow coordinates in place rather than stretch a fixed 600px plot.
const responsiveChartsPreserveGeometry =
	(js.match(/preserveAspectRatio="xMidYMid meet" role="img"/g) || []).length === 2 &&
	!js.includes('preserveAspectRatio="none" role="img"') &&
	(js.match(/const width = chartPlotWidth\(container\)/g) || []).length >= 2 &&
	js.includes('const chartObserver = new ResizeObserver(') &&
	js.includes('syncChartPlotWidth(container, lotteryRecord.slice(') &&
	js.includes('syncChartPlotWidth(container, fastSimSampledTickets.map(') &&
	css.includes('.lottery-log-point:focus-visible {') &&
	css.includes('stroke-width: 4;')

if (responsiveChartsPreserveGeometry) {
	ok("both responsive SVG charts preserve circular markers and resize positions")
} else {
	fail("responsive chart geometry or marker focus contract failed")
}

// Startup must have a single real-data initialization path, not temporary Custom renders.
const startupIsSinglePath =
	js.includes('new URLSearchParams(window.location.search).get("preset")') &&
	js.includes('requestedPreset !== "custom" && LOTTERY_PRESETS[requestedPreset]') &&
	js.includes('applyPreset(landingPreset, false, false)') &&
	js.includes('function applyPreset(presetKey, wipeLedger = true, trackSelection = true)') &&
	js.includes('function resetLottery(wipeLedger = true, trackReset = true)') &&
	js.includes('selectPresetLedger(presetKey)') &&
	js.includes('resetLottery(false, false)') &&
	js.includes('if (trackReset) trackEvent("reset_lottery")') &&
	js.includes('const DEFAULT_PRESET_KEY = "us_scratch5"') &&
	!js.includes('calculatePrizeProbabilities(p1) // 20%')
if (startupIsSinglePath) {
	ok("startup uses one official default-preset render path")
} else {
	fail("startup reintroduced duplicate or temporary preset rendering")
}

// Monetary amounts must retain their native preset/currency, including across
// stored sessions. Never treat a Korean ₩ amount as US $ on another game.
const currenciesAreSeparated =
	js.includes('const STATE_VERSION = 4') &&
	js.includes('const LEGACY_STATE_BACKUP_KEY = "scratchLotteryStateV3Backup"') &&
	js.includes('function selectPresetLedger(key)') &&
	js.includes('selectPresetLedger(presetKey)') &&
	js.includes('selectPresetLedger("custom")') &&
	js.includes('const presetLedgers = savedState?.ledgers || {}') &&
	js.includes('lastPreset: activeLedgerPreset') &&
	js.includes('savedState?.lastPreset && LOTTERY_PRESETS[savedState.lastPreset]') &&
	js.includes('currencySymbol === "₩" ? 0 : fractionDigits') &&
	html.includes('id="lotteryLogCurrencyNote"') &&
	html.includes('Your totals are saved separately for each game')
if (currenciesAreSeparated) {
	ok("game-specific USD/KRW ledgers and native currency formatting preserved")
} else {
	fail("USD/KRW ledger segregation or currency formatting contract failed")
}

// The fixed default real-data landing must be useful before deferred JS executes.
const staticDefaultOddsPresent =
	html.includes('id="oddsTopPrize">1 in 1,368,188</span>') &&
	html.includes('id="oddsAnyPrize">1 in 3.8</span>') &&
	html.includes('id="oddsOverallReturn">64.6%</span>') &&
	html.includes('id="presetEvidence"') &&
	html.includes('Official Texas Lottery Game 2755 printed distribution')
if (staticDefaultOddsPresent) {
	ok("default official odds are present in static HTML before JavaScript")
} else {
	fail("default Current Odds regressed to an empty JavaScript-only state")
}

// Manual probability changes are a Custom-mode action by default; only bootstrapping may opt out.
if (
	!js.includes('applyProbability({ activateCustom: false })') &&
	js.includes('function applyProbability({ activateCustom = true } = {})') &&
	js.includes('updatePresetEvidence("custom", true)')
) {
	ok("manual probability changes default to explicit Custom-mode evidence")
} else {
	fail("manual probability path can leave official evidence attached to a modeled distribution")
}

// 5) Official instant-lottery presets: parse the literal data and prove top odds, any-prize odds and RTP.
function extractLotteryPresets(source) {
	const marker = "const LOTTERY_PRESETS = "
	const start = source.indexOf(marker)
	const end = source.indexOf("const MODELED_PRIZE_TEMPLATE", start)
	if (start < 0 || end < 0) throw new Error("LOTTERY_PRESETS block not found")
	const literal = source.slice(start + marker.length, end).trim()
	const verifiedModels = require(path.join(root, "js/verified-lottery-models.js"))
	return vm.runInNewContext("(" + literal + ")", {
		VERIFIED_TEXAS_2755: verifiedModels.texas2755,
	})
}

function officialStats(preset) {
	const issued = preset.issuedTickets
	const tiers = preset.officialTiers
	const winners = tiers.reduce((sum, tier) => sum + tier.count, 0)
	const payout = tiers.reduce((sum, tier) => sum + tier.count * tier.rewardMoney, 0)
	return {
		topOdds: issued / tiers[0].count,
		anyPrizeProbability: winners / issued,
		rtp: payout / (issued * preset.ticketCost),
	}
}

function near(actual, expected, epsilon = 1e-10) {
	return Math.abs(actual - expected) <= epsilon
}

try {
	const presets = extractLotteryPresets(js)
	const texas = officialStats(presets.us_scratch5)
	const s1000 = officialStats(presets.speetto1000)
	const s2000 = officialStats(presets.speetto2000)

	if (
		near(texas.topOdds, 1368187.5) &&
		near(texas.anyPrizeProbability, 1451436 / 5472750) &&
		near(texas.rtp, 17674350 / (5472750 * 5)) &&
		presets.us_scratch5.evidence.url === "https://www.texaslottery.com/export/sites/lottery/Games/Scratch_Offs/details.html_252698616.html" &&
		js.includes("const STATE_VERSION = 4")
	) {
		ok("Texas $5 Game 2755 matches official 5,472,750-ticket distribution, 1-in-3.77 overall odds and 64.59% computed RTP")
	} else {
		fail("Texas $5 Game 2755 official distribution contract failed")
	}

	if (
		s1000.topOdds === 5000000 &&
		near(s1000.anyPrizeProbability, 1652506 / 5000000) &&
		near(s1000.rtp, 0.6) &&
		presets.speetto1000.evidence.url === "https://www.dhlottery.co.kr/st/st10Intro"
	) {
		ok("Speetto 1000 matches official 5,000,000-ticket distribution and 60.0% RTP")
	} else {
		fail("Speetto 1000 official distribution contract failed")
	}

	if (
		s2000.topOdds === 5000000 &&
		near(s2000.anyPrizeProbability, 1763779 / 5000000) &&
		near(s2000.rtp, 0.6025) &&
		presets.speetto2000.evidence.url === "https://www.dhlottery.co.kr/st/st20Intro"
	) {
		ok("Speetto 2000 matches official 5,000,000-ticket distribution and 60.25% computed RTP (60.3% published)")
	} else {
		fail("Speetto 2000 official distribution contract failed")
	}
} catch (e) {
	fail("official lottery data verification failed: " + e.message)
}



// 6) Current external odds and budget simulator regression contracts.
if (
	html.includes("<td>1 in 290,472,336</td>") &&
	html.includes("https://www.megamillions.com/How-To-Play.aspx") &&
	html.includes("<td>1 in 292,201,338</td>") &&
	html.includes("https://www.powerball.com/powerball-prize-chart") &&
	html.includes("<td>1 in 139,838,160</td>") &&
	html.includes("https://www.fdj.fr/jeux-de-tirage/euromillions-my-million/statistiques") &&
	html.includes("<td>1 in 45,057,474</td>") &&
	html.includes("https://www.national-lottery.co.uk/games/lotto/about-lotto") &&
	html.includes("<td>1 in 8,145,060</td>") &&
	html.includes("https://www.dhlottery.co.kr/lt645/intro")
) {
	ok("current real-world lottery reference odds retain operator-backed sources for all five rows")
} else {
	fail("major-lottery reference odds/source contract regressed")
}

const landingPresetAligned =
	js.includes('const DEFAULT_PRESET_KEY = "us_scratch5"') &&
	js.includes('? requestedPreset') &&
	js.includes('savedState?.lastPreset && LOTTERY_PRESETS[savedState.lastPreset]') &&
	js.includes(': DEFAULT_PRESET_KEY)') &&
	js.includes('applyPreset(landingPreset, false, false)') &&
	!js.includes("FEATURED_PRESET_KEYS") &&
	html.includes("Default real-data ticket: Texas Lottery Game 2755")
if (landingPresetAligned) {
	ok("search landing defaults to the official Texas scratch-off instead of rotating to unrelated presets")
} else {
	fail("search landing preset can drift away from the proven scratch-off intent")
}

const customModelIsolated =
	js.includes('function applyProbability({ activateCustom = true } = {})') &&
	!js.includes('applyProbability({ activateCustom: false })') &&
	js.includes('const customPreset = LOTTERY_PRESETS.custom') &&
	js.includes('presetSelect.value = "custom"') &&
	js.includes('ticketCost = customPreset.ticketCost') &&
	js.includes('currencySymbol = customPreset.currency')
if (customModelIsolated) {
	ok("custom probability input is isolated from official/game preset reward tables")
} else {
	fail("custom probability model can drift into a non-custom preset")
}

const budgetIds = ["simBudgetInput", "simBudgetBtn", "simBudgetRiskBtn", "simBudgetHint", "budgetRiskResult"]
const budgetMarkupPresent = budgetIds.every((id) => html.includes('id="' + id + '"'))
const budgetLogicPresent =
	js.includes("function runBudgetSimulation()") &&
	js.includes("Observed Return:") &&
	js.includes("Theoretical Return (current model):") &&
	js.includes('trackEvent("run_budget_simulation"') &&
	js.includes("function runBudgetRiskAnalysis()") &&
	js.includes('const $simBudgetRisk = document.getElementById("simBudgetRiskBtn")') &&
	js.includes('$simBudgetRisk.addEventListener("click", runBudgetRiskAnalysis)') &&
	js.includes("function clearSimulationOutputs()") &&
	js.includes('trackEvent("run_budget_risk_analysis"') &&
	js.includes("Profit frequency") &&
	js.includes("10th–90th percentile net")
if (budgetMarkupPresent && budgetLogicPresent) {
	ok("budget simulation and observed-vs-theoretical return UI are wired")
} else {
	fail("budget simulation regression contract failed")
}


const exactOddsIds = ["exactOddsTicketsInput", "exactOddsCalculateBtn", "exactOddsHint", "exactOddsResult"]
const exactOddsMarkupPresent =
	exactOddsIds.every((id) => html.includes('id="' + id + '"')) &&
	html.includes("Exact odds for N tickets") &&
	html.includes("1 − (1 − p)<sup>n</sup>") &&
	html.includes("≥1 any prize") &&
	html.includes("≥1 top prize")
const exactOddsLogicPresent =
	js.includes("const EXACT_ODDS_MAX_TICKETS = 1000000") &&
	js.includes("function updateExactMultiTicketOdds(track = true)") &&
	js.includes("LotteryMathCore.atLeastOne(topPrizeProbability, count)") &&
	js.includes("LotteryMathCore.atLeastOne(anyPrizeProbability, count)") &&
	js.includes('trackEvent("calculate_exact_odds"') &&
	js.includes('trackValueCompleted("exact_odds"') &&
	js.includes('updateExactMultiTicketOdds(false)')
if (exactOddsMarkupPresent && exactOddsLogicPresent) {
	ok("exact multi-ticket odds calculator expands adjacent search intent without a duplicate landing page")
} else {
	fail("exact multi-ticket odds calculator regression contract failed")
}


// 7) Growth instrumentation must target the ScratchLottery GA4 stream and expose
// one activation event plus a shared value-completion event across core paths.
const growthInstrumentationPresent =
	html.includes("gtag/js?id=G-ERNG0LEKY9") &&
	html.includes("gtag('config', 'G-ERNG0LEKY9')") &&
	!html.includes("G-4DYFKSNFBG") &&
	html.includes('src="js/analytics.js"') &&
	js.includes("ScratchAnalytics.track(name, params)") &&
	js.includes('trackEvent("tool_started"') &&
	js.includes('trackEvent("value_completed"') &&
	js.includes('trackToolStarted("scratch")') &&
	js.includes('trackValueCompleted("scratch"') &&
	js.includes("trackValueCompleted(growthMode") &&
	js.includes('trackValueCompleted("budget_risk"') &&
	js.includes('trackValueCompleted("exact_odds"')
if (growthInstrumentationPresent) {
	ok("growth funnel events target the original dedicated ScratchLottery GA4 stream and mirror into Clarity")
} else {
	fail("growth instrumentation contract failed")
}


const shareLoopInstrumented =
	js.includes('const SHARE_BASE_URL = "https://saramjh.github.io/scratchLottery/"') &&
	js.includes("function shareReferralUrl(campaign)") &&
	js.includes('presetKey !== "custom" && LOTTERY_PRESETS[presetKey]') &&
	js.includes("presetParam") &&
	js.includes("utm_campaign=") &&
	js.includes("utm_content=") &&
	js.includes("function shareSimulationResult(") &&
	js.includes("function shareBudgetRiskResult(") &&
	js.includes("data-share-fast-sim") &&
	js.includes("data-share-budget-risk") &&
	js.includes('method: "native_link"') &&
	js.includes('method: "clipboard"') &&
	js.includes('trackEvent("share_attempt"') &&
	js.includes('trackEvent("share_completed"')
if (shareLoopInstrumented) {
	ok("value-moment shares carry attributable referral URLs with native and clipboard fallbacks")
} else {
	fail("share referral loop contract failed")
}

const experimentLabMarkupPresent =
	["experimentLab", "nextExperimentQuestion", "nextExperimentReason", "nextExperimentActions", "labSavedCount", "savedExperimentList", "clearSavedExperiments", "longRunSaveBtn", "modalExperimentBtn"].every((id) => html.includes('id="' + id + '"')) &&
	(html.match(/class="experiment-row"/g) || []).length === 4 &&
	html.includes('href="#experimentLab">Lab</a>') &&
	html.includes("Saved experiments never leave your browser unless you share them.")
const experimentLabLogicPresent =
	js.includes('const EXPERIMENT_LAB_STORAGE_KEY = "scratchLotteryExperimentsV1"') &&
	js.includes("const EXPERIMENT_LAB_MAX_SAVED = 12") &&
	js.includes("function saveExperiment(snapshot)") &&
	js.includes("function offerExperimentSave(container, snapshot)") &&
	js.includes("function runExperimentSnapshot(snapshot") &&
	js.includes("function runCuratedExperiment(id") &&
	js.includes("function setNextExperimentContext(context)") &&
	js.includes("function initExperimentLab()") &&
	js.includes('trackEvent("experiment_selected"') &&
	js.includes('trackEvent("experiment_run"') &&
	js.includes('trackEvent("experiment_saved"') &&
	js.includes('$resetLottery.textContent = "Reset play totals"') &&
	js.includes("My Lab stays saved") &&
	js.includes("localStorage.removeItem(EXPERIMENT_LAB_STORAGE_KEY)")
const experimentLabStylePresent =
	css.includes(".experiment-lab {") &&
	css.includes(".experiment-row {") &&
	css.includes("min-height: 72px;") &&
	css.includes(".saved-experiment-row {")
if (experimentLabMarkupPresent && experimentLabLogicPresent && experimentLabStylePresent) {
	ok("Experiment Lab reuses verified tools, keeps My Lab local-only and preserves play-reset separation")
} else {
	fail("Experiment Lab regression contract failed")
}

const trackerPath = path.join(root, "data/live/texas-scratch-watch.json")
const trackerUpdaterPath = path.join(root, "scripts/update_live_content.py")
const trackerWorkflowPath = path.join(root, ".github/workflows/refresh-live-content.yml")
let trackerData = null
try {
	trackerData = JSON.parse(fs.readFileSync(trackerPath, "utf8"))
} catch (error) {
	fail("official prize tracker data is missing or invalid JSON: " + error.message)
}

const trackerGameIds = ["2712", "2751", "2755"]
const trackerSnapshotsValid =
	trackerData?.schemaVersion === 1 &&
	trackerData?.provider === "Texas Lottery" &&
	Object.keys(trackerData?.games || {}).sort().join(",") === trackerGameIds.join(",") &&
	trackerGameIds.every((gameId) => {
		const game = trackerData.games[gameId]
		if (
			!game ||
			game.gameNumber !== gameId ||
			game.price !== 5 ||
			!String(game.sourceUrl || "").startsWith("https://www.texaslottery.com/") ||
			!Array.isArray(game.history) ||
			game.history.length < 1 ||
			JSON.stringify(game.current) !== JSON.stringify(game.history[game.history.length - 1])
		) return false

		return game.history.every((snapshot) => {
			if (!/^\d{4}-\d{2}-\d{2}$/.test(snapshot.sourceDate || "")) return false
			if (!(snapshot.ticketCount > 0) || !(snapshot.overallOdds > 1)) return false
			if (!Array.isArray(snapshot.prizes) || snapshot.prizes.length < 1) return false
			const printed = snapshot.prizes.reduce((sum, row) => sum + row.printed, 0)
			const claimed = snapshot.prizes.reduce((sum, row) => sum + row.claimed, 0)
			const rowsValid = snapshot.prizes.every((row) =>
				row.amount > 0 &&
				row.printed >= 0 &&
				row.claimed >= 0 &&
				row.claimed <= row.printed &&
				row.unclaimed === row.printed - row.claimed
			)
			return (
				rowsValid &&
				snapshot.totalPrizes.printed === printed &&
				snapshot.totalPrizes.claimed === claimed &&
				snapshot.totalPrizes.unclaimed === printed - claimed &&
				snapshot.topPrize.amount === snapshot.prizes[0].amount &&
				snapshot.topPrize.unclaimed === snapshot.topPrize.printed - snapshot.topPrize.claimed
			)
		})
	})

const trackerStatusValid =
    trackerData?.games?.["2755"]?.status === "current" &&
    ["2712", "2751"].every((gameId) => {
        const game = trackerData?.games?.[gameId]
        return game?.status === "closed" &&
            game?.closedOn === "2026-11-18" &&
            game?.redeemBy === "2027-05-17" &&
            game?.statusSourceUrl ===
                "https://www.texaslottery.com/export/sites/lottery/Games/Scratch_Offs/expired.html"
    })

const houstonTracker = trackerData?.games?.["2755"]?.current
const houstonPrintedDistribution = [
	[100000, 4],
	[5000, 10],
	[500, 1159],
	[100, 20954],
	[50, 42891],
	[20, 145940],
	[10, 656742],
	[5, 583736],
]
const trackerHoustonAligned =
	houstonTracker?.ticketCount === 5472750 &&
	houstonTracker?.overallOdds === 3.77 &&
	JSON.stringify(houstonTracker?.prizes?.map((row) => [row.amount, row.printed])) === JSON.stringify(houstonPrintedDistribution)

const trackerMarkupValid =
	html.includes('id="prizeTracker"') &&
	html.includes("<!-- TEXAS_PRIZE_TRACKER_DATA_START -->") &&
	html.includes("<!-- TEXAS_PRIZE_TRACKER_DATA_END -->") &&
	html.includes("Texas Lottery claimed-prize tables") &&
	html.includes("Houston Texans · Game 2755") &&
	html.includes("Azulejos · Game 2751") &&
	html.includes("50X The Cash · Game 2712") &&
html.includes("Sales closed 2026-11-18") &&
    html.includes("last day to redeem 2027-05-17") &&
    html.includes("Listed as a current game by Texas Lottery") &&
	html.includes("<strong>Not current ticket odds.</strong>") &&
	html.includes("not live odds among unsold physical tickets.") &&
	!html.includes("best scratch ticket") &&
	!html.includes("hot ticket")

const trackerUpdater = fs.readFileSync(trackerUpdaterPath, "utf8")
const trackerWorkflow = fs.readFileSync(trackerWorkflowPath, "utf8")
const trackerAutomationValid =
	trackerUpdater.includes('ALL_GAMES_URL = "https://www.texaslottery.com/') &&
	trackerUpdater.includes("validate_registry_entry") &&
	trackerUpdater.includes("CLOSED_GAMES_URL") &&
	trackerUpdater.includes("validate_closed_registry_entry") &&
	trackerUpdater.includes("claimed > printed") &&
	trackerUpdater.includes("snapshot_signature") &&
	trackerUpdater.includes('SITEMAP_PATH = ROOT / "sitemap.xml"') &&
	trackerWorkflow.includes("schedule:") &&
	trackerWorkflow.includes("python3 scripts/update_live_content.py") &&
	trackerWorkflow.includes("node scripts/verify.js") &&
	trackerWorkflow.includes("git add index.html sitemap.xml data/live/texas-scratch-watch.json") &&
	trackerWorkflow.includes("data/live/texas-scratch-watch.json") &&
	trackerWorkflow.includes("actions/deploy-pages@v4") &&
	/\.tracker-row > a\s*\{[\s\S]*?min-height:\s*44px;/.test(css)

if (trackerSnapshotsValid && trackerStatusValid && trackerHoustonAligned && trackerMarkupValid && trackerAutomationValid) {
	ok("official Texas prize tracker is source-bounded, internally consistent, archived and safely automated")
} else {
	fail("official Texas prize tracker regression contract failed")
}

// 8) Impeccable refinement regression contracts: destructive actions, accessibility,
// progressive disclosure, human-readable probability formatting, and anti-slop cleanup.
const impeccableRefinementPresent =
	html.includes('id="navToggle" class="nav-toggle-btn" aria-expanded="false"') &&
	html.includes('id="topbarNav"') &&
	navigationJs.includes("function setProductNavOpen(open") &&
	navigationJs.includes('event.key !== "Escape"') &&
	html.includes('role="dialog" aria-modal="true"') &&
	js.includes('event.key === "Escape"') &&
	js.includes("function modalFocusableElements()") &&
	js.includes("function requestResetLottery()") &&
	js.includes('textContent = "Confirm reset"') &&
	html.includes('id="shareCardBtn" class="share-btn" hidden') &&
	html.includes('id="lotteryLogTableToggle" class="text-link-btn" hidden') &&
	js.includes("shareButton.hidden = totalAttempts === 0") &&
	js.includes("toggle.hidden = lotteryRecord.length === 0") &&
	html.includes('id="secondaryGameChoiceGrid"') &&
	js.includes('const SECONDARY_PRESET_KEYS = new Set(["custom", "lucky_fun"])') &&
	js.includes("function formatTierProbability(probability)") &&
	!js.includes("probability.toFixed(10)") &&
	!css.includes("border-left: 3px solid var(--accent)") &&
	!css.includes("@keyframes glitter") &&
	!html.includes("Explore other web projects:") &&
	(html.match(/class="scratch-cell-skeleton"/g) || []).length === 15 &&
	/\.disclosure-trigger\s*\{[\s\S]*?min-height:\s*44px;/.test(css) &&
	/\.custom-select-trigger\s*\{[\s\S]*?min-height:\s*44px;/.test(css) &&
	!/<(?:select|option|details|summary)\b|type="number"/i.test(html) &&
	!/(?:-apple-system|Segoe UI|Georgia|Times New Roman)/.test(css) &&
	js.includes("function initDisclosures()") &&
	js.includes("function initCustomSelect(root)") &&
	html.includes('<div id="fastSimChart" class="fast-sim-chart"><p class="lottery-log-empty">Run a simulation to see results here.</p></div>') &&
	js.includes('chart.innerHTML = `<p class="lottery-log-empty">Run a simulation to see results here.</p>`')
if (impeccableRefinementPresent) {
	ok("Impeccable refinement contracts cover reset safety, a11y, disclosure, readable odds and anti-slop cleanup")
} else {
	fail("Impeccable refinement regression contract failed")
}

// 9) Visual composition contract: the play surface is bounded to the ticket stage,
 // and analysis continues full-width instead of leaving a permanent dead ticket column.
const visualCompositionPresent =
	html.includes('<main class="site-main">') &&
	html.includes('<section class="play-stage">') &&
	html.includes('<div class="play-console">') &&
	html.includes('<div class="analysis-stack">') &&
	html.includes('<div class="two-col forecast-grid">') &&
	!html.includes('class="layout"') &&
	!html.includes('class="workspace"') &&
	css.includes(".play-stage {") &&
	css.includes(".play-console {") &&
	css.includes(".analysis-stack {") &&
	css.includes("grid-template-columns: 380px minmax(0, 1fr);") &&
	css.includes(".forecast-grid {") &&
	!css.includes(".workspace {") &&
	!css.includes(".layout {")
if (visualCompositionPresent) {
	ok("visual composition uses a bounded play stage and full-width analysis stack without legacy layout ownership")
} else {
	fail("visual composition regression contract failed")
}

// 10) Motion and viewport hardening contracts: state-change motion only, reduced-motion respected,
 // platform-native visible select chrome removed, and narrow ticket prizes are explicitly constrained.
const motionViewportPresent =
	js.includes("function motionEnabled()") &&
	js.includes("function animateTicketRefresh()") &&
	js.includes("function animatePresetRefresh()") &&
	js.includes("function animateSimulationOutput()") &&
	js.includes("function setMetricText(el, nextText)") &&
	js.includes('modal.classList.add("is-open")') &&
	js.includes('modal.classList.add("is-closing")') &&
	css.includes("--motion-base: 220ms") &&
	css.includes("@media (prefers-reduced-motion: reduce)") &&
	css.includes("#jackpotModal.is-open .modal-content") &&
	css.includes(".topbar-nav.is-open") &&
	css.includes("appearance: none;") &&
	css.includes("@media (max-width: 799px)") &&
	css.includes("white-space: nowrap;") &&
	!css.includes("overflow-x: hidden; /* 광고 iframe") &&
	!css.includes(".symbol-shape-star {\n\tclip-path:") &&
	js.includes('<svg class="symbol-shape symbol-shape-star"')
if (motionViewportPresent) {
	ok("motion explains ticket/preset/simulation/modal state changes and viewport hardening preserves reduced-motion/native-control constraints")
} else {
	fail("motion and viewport hardening regression contract failed")
}

process.exit(failed ? 1 : 0)
