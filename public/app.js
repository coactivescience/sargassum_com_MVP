import { html, mount } from "./html.js";
import { findDestination, loadAlerts, loadDestinations, loadOutlook, loadValidation } from "./data.js";
import { drawAlertMap, drawBeachMap, drawOverviewMap } from "./map.js";
import { seascape, STEP_ART } from "./illustrations.js";
import { addDays, countAlertEpisodes, crewPlan, nextArrival } from "./outlook.js";

const app = document.getElementById("app");
const ALERTS_KEY = "sargassum-outlook.alerts";

// ------------------------------------------------------------------ helpers

const formatDate = (iso, options) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
const weekday = (iso) => formatDate(iso, { weekday: "short" });
const shortDate = (iso) => formatDate(iso, { weekday: "short", day: "numeric", month: "short" });
const dayOfMonth = (iso) => formatDate(iso, { day: "numeric" });

const WAVE = html`<svg class="wave" viewBox="0 0 32 32" aria-hidden="true"><path d="M5 13c3.5-3.5 7.5 3.5 11 0s7.5 3.5 11 0M5 20c3.5-3.5 7.5 3.5 11 0s7.5 3.5 11 0" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`;
const LOCK = html`<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>`;
const ARROW = html`<span class="arrow" aria-hidden="true">→</span>`;

// Company and contact details, from https://www.coactive.science/
const COMPANY = {
  name: "Coactive Science",
  site: "https://www.coactive.science/",
  email: "info@coactive.science",
  phone: "(662) 506-3964",
  phoneHref: "tel:+16625063964",
  offices: "Seattle, WA · Washington, DC · Ouray, CO · Reno, NV",
  youtube: "https://www.youtube.com/@CoactiveScience",
};
const mailto = (subject) => `mailto:${COMPANY.email}?subject=${encodeURIComponent(subject)}`;

const sampleBadge = (sample) => sample ? html`<span class="badge badge-sample">Sample data</span>` : "";
const statusPill = (status) => html`<span class="pill pill-${status.key}"><i></i>${status.label}</span>`;
const dayChip = (entry) => html`
  <div class="day-chip chip-${entry.status.key}">
    <span class="day-chip-day">${weekday(entry.date)}</span>
    <span class="day-chip-status">${entry.status.label}</span>
  </div>`;

function header() {
  return html`
    <header class="site-header">
      <div class="container header-row">
        <a class="brand" href="/" data-link>
          <span class="brand-mark">${WAVE}</span>
          <span class="brand-name">Sargassum Outlook</span>
        </a>
        <nav class="nav">
          <a href="/#map" data-link>Live map</a>
          <a href="/destinations" data-link>Destinations</a>
          <a href="/alerts" data-link>Alerts</a>
          <a href="/business" data-link>For business</a>
          <a href="/pricing" data-link>Pricing</a>
        </nav>
        <div class="header-actions">
          <a class="btn btn-ghost btn-sm" href="/signup" data-link>Sign up</a>
          <a class="btn btn-dark btn-sm" href="/signup?plan=free" data-link>Get free alerts</a>
        </div>
      </div>
    </header>`;
}

function footer() {
  return html`
    <footer class="container site-footer">
      <div class="footer-slab">
        <div class="footer-brand">
          <span class="brand-mark brand-mark-light">${WAVE}</span>
          <p class="footer-wordmark">Sargassum Outlook</p>
          <p>Beach-by-beach sargassum forecasts, by Coactive Science.</p>
        </div>
        <div class="footer-cols">
          <div><h4>Product</h4><a href="/#map" data-link>Live map</a><a href="/destinations" data-link>Destinations</a><a href="/track-record" data-link>Track record</a><a href="/pricing" data-link>Pricing</a></div>
          <div><h4>For business</h4><a href="/business" data-link>Resort view</a><a href="${mailto("Sargassum Outlook demo")}">Book a demo</a></div>
          <div><h4>Company</h4><a href="${COMPANY.site}" target="_blank" rel="noopener">About ${COMPANY.name}</a><a href="mailto:${COMPANY.email}">${COMPANY.email}</a><a href="${COMPANY.phoneHref}">${COMPANY.phone}</a><a href="${COMPANY.youtube}" target="_blank" rel="noopener">YouTube</a></div>
        </div>
        <div class="footer-base">
          <span>© ${new Date().getFullYear()} ${COMPANY.name} · ${COMPANY.offices}</span>
          <span>Forecasts are probabilities, not guarantees. Coverage: Mexican Caribbean, Dominican Republic, Puerto Rico, Virgin Islands, Lesser Antilles, Florida and Texas.</span>
        </div>
      </div>
    </footer>`;
}

function page(...sections) {
  return html`${header()}<main>${sections}</main>${footer()}`;
}

const SITE_NAME = "Sargassum Outlook";
const DEFAULT_DESCRIPTION = "Beach-by-beach sargassum forecasts up to three weeks out for the Caribbean, Mexico, Florida and the Gulf.";

/** Per-page title, description and Open Graph tags, so shared links and search results read well. */
function setMeta(title, description = DEFAULT_DESCRIPTION) {
  document.title = title ? `${title} · ${SITE_NAME}` : `${SITE_NAME} · Know before you go`;
  const tags = { "meta[name=description]": description, "meta[property='og:title']": document.title, "meta[property='og:description']": description, "meta[property='og:url']": location.href };
  for (const [selector, content] of Object.entries(tags)) document.head.querySelector(selector)?.setAttribute("content", content);
}

function toast(message) {
  const element = document.createElement("div");
  element.className = "toast";
  element.textContent = message;
  document.body.append(element);
  setTimeout(() => element.remove(), 3500);
}

async function withOutlooks(destinations) {
  return Promise.all(destinations.map(async (destination) => ({ destination, ...(await loadOutlook(destination)) })));
}

// ------------------------------------------------------------------ home

const FAQ = [
  ["What do Clear, Patchy and Heavy mean?",
    "Clear: no mats expected on the sand. Patchy: scattered mats, most of the beach is swimmable. Heavy: thick mats along the shore, often with closures and a sulphur smell. Forecast days use the arrival odds for that day."],
  ["How far ahead can you see?",
    "Free shows today and the next 3 days for the zone. Plus and Business show day-by-day arrival odds up to 21 days out, beach by beach."],
  ["Where does the data come from?",
    "Daily satellite imagery (Copernicus Sentinel-3 and higher-resolution passes) detects floating sargassum. Copernicus Marine currents and NOAA GFS winds drive our drift model, which follows each patch to the coast."],
  ["What happens when it's cloudy?",
    "The forecast keeps moving each patch on the currents until the next clear satellite pass, so a cloudy week doesn't leave you blind. In our Puerto Rico pilot the beaching we forecast landed under 97% cloud."],
  ["How accurate is it?",
    "Forecasts are probabilities, not guarantees. In the 2025 Puerto Rico pilot the alert went out 10 days ahead and the landing came within a day of the forecast peak. We publish arrival odds so you can judge the risk yourself."],
  ["Which beaches do you cover?",
    "The Mexican Caribbean, Dominican Republic, Puerto Rico, the Virgin Islands, the Lesser Antilles, Florida and Texas, with more being added. Areas marked satellite-monitored on the map get our closest tracking."],
];

function beachCard({ destination, outlook }) {
  if (!outlook) {
    return html`<a class="card beach-card" href="/beach/${destination.slug}" data-link>
      <div class="beach-card-head"><div><h3>${destination.name}</h3><p class="muted">${destination.region}</p></div></div>
      <p class="muted">Outlook unavailable.</p></a>`;
  }
  return html`
    <a class="card beach-card" href="/beach/${destination.slug}" data-link>
      <div class="beach-card-head">
        <div><h3>${destination.name}</h3><p class="muted">${destination.region}</p></div>
        ${statusPill(outlook.today.status)}
      </div>
      <div class="day-chips">${outlook.free.map(dayChip)}</div>
      <p class="card-foot">${LOCK} 21-day outlook with Plus ${ARROW}</p>
    </a>`;
}

async function home() {
  const destinations = await loadDestinations();
  const entries = await withOutlooks(destinations);
  const popular = entries.filter((entry) => entry.destination.popular);
  const today = entries.find((entry) => entry.outlook)?.outlook.today.date;
  const anySample = entries.some((entry) => entry.sample);
  setMeta();

  mount(app, page(
    html`
    <section class="container hero">
      <div class="hero-copy">
        <p class="eyebrow">Caribbean · Mexico · Florida · Gulf</p>
        <h1>Know before<br>you <mark>go.</mark></h1>
        <p class="lead">Beach-by-beach sargassum forecasts up to three weeks out. We track every patch from space each day and follow it on the currents to your shore, even when clouds hide the water.</p>
        <form class="search" id="search">
          <input name="q" list="destination-list" placeholder="Search a beach, town or resort" autocomplete="off" aria-label="Search a beach">
          <datalist id="destination-list">${destinations.map((d) => html`<option value="${d.name}">`)}</datalist>
          <button class="btn btn-dark" type="submit">Check my beach</button>
        </form>
        <p class="search-message" id="search-message" hidden></p>
        <div class="popular">
          ${popular.slice(0, 6).map(({ destination }) => html`<a class="chip" href="/beach/${destination.slug}" data-link>${destination.name}</a>`)}
        </div>
      </div>
      <div class="map-slab" id="map">
        <div class="map" id="overview-map"></div>
        <div class="map-float map-float-top">
          <span class="mono">Today · ${today ? formatDate(today, { day: "numeric", month: "short" }) : "—"} · 06:00 AST</span>
          ${anySample ? html`<span class="badge badge-sample">Sample data</span>` : ""}
        </div>
        <div class="map-float map-float-bottom legend">
          <span><i class="dot dot-clear"></i>Clear</span>
          <span><i class="dot dot-patchy"></i>Patchy</span>
          <span><i class="dot dot-heavy"></i>Heavy</span>
          <span><i class="dot dot-spot"></i>Detected at sea</span>
          <span><i class="swatch-aoi"></i>Satellite-monitored</span>
        </div>
      </div>
    </section>`,
    html`
    <section class="container">
      <div class="slab slab-sage">
        <div class="section-head">
          <div>
            <p class="eyebrow">This week</p>
            <h2>Popular beaches, at a glance</h2>
          </div>
          <p class="muted">Free: today and the next 3 days. <a href="/pricing" data-link>Plus</a> unlocks 21 days, beach by beach.</p>
        </div>
        <div class="grid grid-4">${popular.map(beachCard)}</div>
        ${anySample ? html`<p class="fine muted">Statuses on this page are sample data for the concept.</p>` : ""}
      </div>
    </section>`,
    html`
    <section class="container section">
      <div class="section-head">
        <div>
          <p class="eyebrow">How it works</p>
          <h2>From a satellite pass<br>to your beach towel.</h2>
        </div>
      </div>
      <div class="grid grid-3">
        <div class="card step">${STEP_ART[0]}<span class="step-num">01</span><h3>Satellites scan the open ocean daily</h3><p class="muted">Public and commercial Earth-observation imagery flags floating sargassum across the Atlantic approach and the Caribbean.</p></div>
        <div class="card step">${STEP_ART[1]}<span class="step-num">02</span><h3>Each patch is followed for 21 days</h3><p class="muted">Daily ocean-current forecasts carry every detection forward. When clouds block the view, the forecast keeps moving it until the next clear pass.</p></div>
        <div class="card step">${STEP_ART[2]}<span class="step-num">03</span><h3>You get the odds for your beach</h3><p class="muted">Alerts fire on what will reach shore, not on bloom size. A big bloom drifting away from your coast stays quiet.</p></div>
      </div>
    </section>`,
    html`
    <section class="container">
      <div class="slab slab-forest pilot">
        <div>
          <p class="eyebrow eyebrow-light">Pilot · South coast of Puerto Rico · 2025</p>
          <h2>The alert went out on May 18. The seaweed landed on May 28, under 97% cloud.</h2>
          <p class="pilot-copy">Higher-resolution imagery confirmed the beaching within a day of the forecast peak, on a day the daily satellite could not see the coast. Thirteen days later another large bloom drifted toward the Mona Passage instead, and no alert fired.</p>
        </div>
        <div class="stats">
          <div class="stat"><strong>10</strong><span>days of warning before beaching</span></div>
          <div class="stat"><strong>±1</strong><span>day from forecast peak to landfall</span></div>
          <div class="stat"><strong>1</strong><span>alert for 2 large blooms, the one that hit</span></div>
        </div>
      </div>
    </section>`,
    html`
    <section class="container section">
      <div class="section-head">
        <div>
          <p class="eyebrow">Who it's for</p>
          <h2>Built for everyone the seaweed costs money.</h2>
        </div>
      </div>
      <div class="grid grid-5">
        <div class="card audience"><span class="tag">Free + Plus</span><h3>Travelers</h3><p class="muted">Pick dates and beaches with less seaweed. Get a heads-up before you fly.</p></div>
        <div class="card audience"><span class="tag">Business</span><h3>Hotels and resorts</h3><p class="muted">Plan crews and barriers on the days they matter. Answer guests with facts.</p></div>
        <div class="card audience"><span class="tag">Enterprise</span><h3>Cruise lines and ports</h3><p class="muted">Choose beach days and shore excursions that will be clear when ships call.</p></div>
        <div class="card audience"><span class="tag">Enterprise</span><h3>Utilities and desal plants</h3><p class="muted">Protect seawater intakes days before mats reach them.</p></div>
        <div class="card audience"><span class="tag">Data license</span><h3>Insurers and travel brands</h3><p class="muted">Beach-condition data for trip products, refunds and parametric cover.</p></div>
      </div>
    </section>`,
    html`
    <section class="container section faq-section">
      <div>
        <p class="eyebrow">FAQ</p>
        <h2>Questions, answered.</h2>
        <p class="muted">Something else? <a href="mailto:${COMPANY.email}">Get in touch</a>.</p>
      </div>
      <div class="faq">
        ${FAQ.map(([question, answer], i) => html`<details ${i === 0 ? html`open` : ""}><summary>${question}</summary><p>${answer}</p></details>`)}
      </div>
    </section>`,
    html`
    <section class="container" id="alerts">
      <div class="slab slab-mint cta">
        <div>
          <h2>Running a resort, port or plant?</h2>
          <p>See arrivals for your own shoreline 1 to 3 weeks out. Schedule crews and barrier checks on the days that need them, and tell guests before they ask.</p>
        </div>
        <div class="cta-actions">
          <a class="btn btn-dark" href="/business" data-link>See the resort view ${ARROW}</a>
          <a class="btn btn-ghost" href="${mailto("Sargassum Outlook demo")}">Book a demo</a>
        </div>
      </div>
    </section>`,
  ));

  drawOverviewMap(document.getElementById("overview-map"), entries);
  document.getElementById("search").addEventListener("submit", (event) => {
    event.preventDefault();
    const query = new FormData(event.target).get("q").toString().trim().toLowerCase();
    const match = query && destinations.find((d) => `${d.name} ${d.region}`.toLowerCase().includes(query));
    if (match) return navigate(`/beach/${match.slug}`);
    const message = document.getElementById("search-message");
    message.hidden = false;
    message.textContent = query ? `We don't cover "${query}" yet. Try one of the popular beaches below.` : "Type a beach, town or resort.";
  });
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
}

// ------------------------------------------------------------------ beach detail

const distanceKm = (a, b) => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

async function beach(slug) {
  const destination = await findDestination(slug);
  if (!destination) return notFound();
  const { outlook, sample } = await loadOutlook(destination);
  if (!outlook) {
    mount(app, page(html`<section class="container narrow section"><h1>${destination.name}</h1><p class="muted">The outlook for this beach is unavailable right now.</p></section>`));
    return;
  }
  setMeta(`${destination.name} sargassum forecast`, `Today ${outlook.today.status.label.toLowerCase()} at ${destination.name}, ${destination.region}. Sargassum outlook for the next 3 days free, 21 days with Plus.`);
  const others = await withOutlooks((await loadDestinations()).filter((d) => d.slug !== slug));
  const clearNearby = others.filter((entry) => entry.outlook?.today.status.key === "clear" && distanceKm(destination, entry.destination) < 400).length;
  const alerts = destination.aoi_id ? await loadAlerts(slug) : null;
  const radius = alerts && arrivalRadius(destination, alerts.day);

  mount(app, page(html`
    <section class="container narrow beach-page">
      <a class="back" href="/" data-link>← All beaches</a>
      <div class="beach-title">
        <p class="eyebrow">${destination.region}</p>
        ${sampleBadge(sample)}
      </div>
      <h1>${destination.name}</h1>
      <p>${alerts
        ? html`<a class="btn btn-dark" href="/alerts/${slug}" data-link>View alerts ${ARROW}</a>`
        : html`<a class="btn btn-ghost" href="/alerts" data-link>See areas with alerts ${ARROW}</a> <span class="muted small">No alerts for this beach yet.</span>`}</p>

      <div class="card today-card">
        <div class="seascape-wrap">${seascape(outlook.today.status.key)}</div>
        <div class="row-between mono muted"><span>Today · ${shortDate(outlook.today.date)}</span><span>Updated 06:00</span></div>
        <div class="today today-${outlook.today.status.key}">
          <span class="today-icon">${WAVE}</span>
          <div><strong>${outlook.today.status.label}</strong><p>${outlook.today.status.note}</p></div>
        </div>
        <div class="day-chips">${outlook.free.map(dayChip)}</div>
      </div>

      <div class="card">
        <div class="row-between"><h3>Next 21 days</h3><span class="badge badge-plus">Plus</span></div>
        <div class="locked">
          <div class="locked-bars" aria-hidden="true">
            ${outlook.days.map((_, i) => html`<span style="height:${30 + ((i * 37) % 60)}%"></span>`)}
          </div>
          <div class="locked-overlay">${LOCK}<span>Day-by-day arrival odds and the day it clears</span></div>
        </div>
        <a class="btn btn-dark btn-block" href="/pricing" data-link>Try Plus free for 7 days</a>
      </div>

      <form class="card" id="alert-form">
        <h3>Email me when this beach clears</h3>
        <p class="muted">Free for one destination.</p>
        <div class="inline-field">
          <label for="alert-email" class="sr-only">Email</label>
          <input id="alert-email" name="email" type="email" required placeholder="you@example.com">
          <button class="btn btn-dark" type="submit">Get the alert</button>
        </div>
      </form>

      <a class="card nearby" href="/pricing" data-link>
        <span class="nearby-icon">${LOCK}</span>
        <span><strong>${clearNearby ? `${clearNearby} ${clearNearby === 1 ? "beach" : "beaches"} nearby ${clearNearby === 1 ? "is" : "are"} clear today` : "Find clear beaches nearby"}</strong><u>See which with Plus</u></span>
        ${ARROW}
      </a>

      ${alerts ? html`
      <div class="card coverage">
        <div class="row-between"><h3>Arrival radius</h3><span class="badge badge-sample">Placeholder data</span></div>
        <p class="muted small">${radius ? `90% of forecast landings are within ${radius.km} km of the beach` : "No landings forecast"}, as of ${shortDate(alerts.day.date)}.</p>
        <div class="beach-map" id="beach-map"></div>
      </div>` : ""}

      <p class="fine muted">Free shows today and the next 3 days for the whole zone. Forecasts are probabilities.${sample ? " Sample data for the concept." : ""}</p>
    </section>`));

  if (alerts) drawBeachMap(document.getElementById("beach-map"), { destination, outlook, radiusKm: radius?.km });

  document.getElementById("alert-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const email = new FormData(event.target).get("email").toString();
    const alerts = JSON.parse(localStorage.getItem(ALERTS_KEY) ?? "[]");
    localStorage.setItem(ALERTS_KEY, JSON.stringify([...alerts.filter((a) => a.slug !== slug), { slug, email, created: new Date().toISOString() }]));
    event.target.reset();
    toast(`Saved locally for ${destination.name}. Email delivery isn't connected yet.`);
  });
}

// ------------------------------------------------------------------ destinations list

async function destinationsPage() {
  const entries = await withOutlooks(await loadDestinations());
  setMeta("Destinations", "Today's sargassum status and 3-day outlook for beaches across the Caribbean, Mexico, Florida and the Gulf.");
  mount(app, page(html`
    <section class="container section">
      <p class="eyebrow">Coverage</p>
      <h1 class="page-title">Destinations</h1>
      <div class="grid grid-4">${entries.map((entry) => html`
        <div class="destination-item">
          ${beachCard(entry)}
          ${entry.destination.aoi_id ? html`<a class="btn btn-ghost btn-sm" href="/alerts/${entry.destination.slug}" data-link>View alerts ${ARROW}</a>` : ""}
        </div>`)}</div>
    </section>`));
}

// ------------------------------------------------------------------ pricing

const PLANS = [
  { audience: "Travelers", name: "Free", price: "$0", unit: "forever", cta: "Get free alerts", ctaClass: "btn-ghost", href: "/signup?plan=free",
    features: ["Today's status at every covered destination", "3-day outlook, zone level", "Expected arrival date and radius", "Email alert for 1 destination"] },
  { audience: "Travelers", name: "Plus", price: "$5", unit: "/ month or $39 / year", featured: true, cta: "Try Plus free for 7 days", ctaClass: "btn-accent", href: "/signup?plan=plus",
    features: ["21-day outlook, beach by beach", "Arrival odds by day", "Drift map of what's heading in", "Unlimited alerts: email, SMS, WhatsApp", "Clear beaches nearby finder"] },
  { audience: "NGOs, small businesses, coastal groups", name: "Premium", price: "$15", unit: "/ month or $150 / year", cta: "Start Premium", ctaClass: "btn-dark", href: "/signup?plan=premium",
    features: ["Everything in Plus", "Cleanup crew alerts: when to deploy", "Expected volume and crew size", "Bloom size, stage and growth", "Sargassum type estimate (optional)"] },
  { audience: "Hotels, beach clubs, tour operators", name: "Business", price: "$349", unit: "/ month per property", cta: "See the resort view", ctaClass: "btn-dark", href: "/business",
    features: ["Forecast for your own shoreline", "Barrier timing and placement", "Landing points along your shore", "Staff alerts to WhatsApp or Slack", "Guest widget and two seasons of history"] },
  { audience: "Cruise lines, utilities, insurers, governments", name: "Enterprise & data", price: "Custom", unit: "annual license", cta: "Talk to us", ctaClass: "btn-ghost", href: mailto("Sargassum Outlook Enterprise & data"),
    features: ["Any number of areas: ports, intakes, portfolios", "Downloads: CSV, GeoJSON, full model output", "Historical archive and volume estimates", "Trigger feeds for parametric cover", "Sensor placement planning"] },
];

const FEATURES = [
  ["Today's status, every destination", "Yes", "Yes", "Yes", "Yes", "Yes"],
  ["Outlook horizon", "3 days, zone", "21 days, beach", "21 days, beach", "21 days, your site", "21 days, any area"],
  ["Expected arrival date and arrival radius", "Yes", "Yes", "Yes", "Yes", "Yes"],
  ["Arrival odds by day", "—", "Yes", "Yes", "Yes", "Yes"],
  ["Drift map", "—", "Yes", "Yes", "Yes", "Yes"],
  ["Alerts", "1 destination, email", "Unlimited", "Unlimited", "Staff channels", "Webhooks"],
  ["Cleanup crew timing, volume and crew size", "—", "—", "Yes", "Yes", "Yes"],
  ["Bloom size, stage and biomass", "—", "—", "Yes", "Yes", "Yes"],
  ["Sargassum type estimate (by client type)", "—", "—", "Optional", "Optional", "Optional"],
  ["Barrier timing and placement", "—", "—", "—", "Yes", "Yes"],
  ["Custom alert rules (e.g. over 70% within 7 days)", "—", "—", "—", "Yes", "Yes"],
  ["History", "—", "—", "—", "2 seasons, your site", "Full archive"],
  ["Downloads (CSV, GeoJSON)", "—", "—", "—", "—", "Yes"],
  ["Custom areas (intakes, ports, portfolios)", "—", "—", "—", "1 shoreline", "Unlimited"],
  ["Guest widget for your website", "—", "—", "—", "Yes", "Yes"],
];

const featureCell = (cell) => cell === "Yes" ? html`<span class="tick" aria-label="Yes">✓</span>`
  : cell === "—" || cell === "No" ? html`<span class="dash-cell" aria-label="${cell === "No" ? "No" : "Not included"}">—</span>`
  : cell;

function pricing() {
  setMeta("Pricing", "Free tells you if your beach is OK. Plus, Business and Enterprise plans for 21-day outlooks, alerts, crew planning, APIs and data.");
  mount(app, page(html`
    <section class="container section pricing-hero">
      <p class="eyebrow">Plans · proposed pricing, to test</p>
      <h1 class="page-title">Free tells you if your beach is OK.<br>Paid tells you <mark>everything else.</mark></h1>
      <p class="lead narrow-text">The free tier answers one question for travelers. Anything you need to do a job, like an archive, downloads, volume estimates or your own areas, is licensed.</p>
    </section>
    <section class="container">
      <div class="grid grid-5 plans">
        ${PLANS.map((plan) => html`
          <div class="card plan ${plan.featured ? "plan-featured" : ""}">
            ${plan.featured ? html`<span class="tag tag-mint plan-flag">Most popular</span>` : ""}
            <p class="plan-audience">${plan.audience}</p>
            <h3>${plan.name}</h3>
            <p class="price"><strong>${plan.price}</strong> <span>${plan.unit}</span></p>
            <ul>${plan.features.map((f) => html`<li>${f}</li>`)}</ul>
            ${plan.href
              ? html`<a class="btn ${plan.ctaClass} btn-block" href="${plan.href}" ${plan.href.startsWith("/") ? html`data-link` : ""}>${plan.cta}</a>`
              : html`<button class="btn ${plan.ctaClass} btn-block" data-todo="${plan.cta}">${plan.cta}</button>`}
          </div>`)}
      </div>
    </section>
    <section class="container section">
      <h2>What each plan gets</h2>
      <div class="table-card">
        <table class="compare">
          <thead><tr><th>Feature</th><th>Free</th><th>Plus</th><th>Premium</th><th>Business</th><th>Enterprise &amp; data</th></tr></thead>
          <tbody>${FEATURES.map(([feature, ...cells]) => html`<tr><td>${feature}</td>${cells.map((cell) => html`<td>${featureCell(cell)}</td>`)}</tr>`)}</tbody>
        </table>
      </div>
    </section>
    <section class="container">
      <div class="grid grid-2">
        <div class="slab slab-forest slab-tight">
          <p class="eyebrow eyebrow-light">The line we hold</p>
          <h3>Free is for deciding where to swim, not for running a program.</h3>
          <p>Free shows a zone-level status and three days ahead, on screen only. No history, no downloads, no volumes, no custom areas. A coastal manager, researcher or NGO cannot run monitoring or write a report from it, so their work starts on a license.</p>
        </div>
        <div class="slab slab-aqua slab-tight">
          <p class="eyebrow">Research &amp; NGO license</p>
          <h3>Discounted, not free.</h3>
          <p>Archive and downloads at a reduced rate for non-commercial use, priced per project or grant. Attribution required. Grant-funded programs can budget it as a line item.</p>
          <a class="btn btn-ghost" href="${mailto("Sargassum Outlook research license")}">Ask about a research license ${ARROW}</a>
        </div>
      </div>
    </section>`));
}

// ------------------------------------------------------------------ business

function crewNote(entry, index, rows, arrival, peak) {
  if (arrival && entry.date === addDays(arrival.date, -1)) return "Barrier check, rake at dawn";
  if (arrival && entry.date === arrival.date) return "Clear before 9am, tell guests the night before";
  if (peak && entry.date === peak.date) return "Peak day, book truck for haul-off";
  if (index > 0 && entry.odds < rows[index - 1].odds && entry.status.key !== "clear") return "Tapering";
  return "Normal schedule";
}

async function business() {
  const destinations = await loadDestinations();
  const params = new URLSearchParams(location.search);
  const destination = destinations.find((d) => d.slug === params.get("site")) ?? destinations.find((d) => d.aoi_id) ?? destinations[0];
  const threshold = Math.min(95, Math.max(5, Number(params.get("rule")) || 70));
  const { outlook, release, sample } = await loadOutlook(destination);

  if (!outlook) {
    mount(app, page(html`<section class="container section"><h1>${destination.name}</h1><p class="muted">The outlook for this site is unavailable right now.</p></section>`));
    return;
  }

  const arrival = nextArrival(outlook.days, threshold);
  const arrivalIndex = arrival ? outlook.days.indexOf(arrival) : -1;
  // The crew plan opens on the barrier-check day before the arrival, or tomorrow if none.
  const plan = crewPlan(outlook.days.slice(Math.max(0, arrivalIndex - 1)), destination.beach_m);
  const planPeak = plan.reduce((best, row) => (row.odds > best.odds ? row : best), plan[0]);
  const arrivalRow = arrival && crewPlan([arrival], destination.beach_m)[0];
  const twoDayVolume = arrival ? crewPlan(outlook.days.slice(arrivalIndex, arrivalIndex + 2), destination.beach_m).reduce((sum, r) => sum + r.volumeM3, 0) : 0;
  const withinWeek = arrival && arrivalIndex < 7;
  const episodes = countAlertEpisodes(release.timeline, threshold);
  const peakAfterArrival = arrival ? outlook.days.slice(arrivalIndex).reduce((a, b) => (b.odds > a.odds ? b : a)) : null;
  setMeta("For business", "Sargassum arrivals for your own shoreline 1 to 3 weeks out: crew plans, barrier checks, staff alerts and guest messages.");

  mount(app, html`
    <header class="biz-header">
      <div class="container header-row">
        <a class="brand brand-light" href="/" data-link>
          <span class="brand-mark brand-mark-light">${WAVE}</span>
          <span class="brand-name">Sargassum Outlook</span>
          <span class="tag tag-mint">Business</span>
        </a>
        <div class="biz-site">
          <label for="site-select" class="sr-only">Site</label>
          <select id="site-select">${destinations.map((d) => html`<option value="${d.slug}" ${d.slug === destination.slug ? "selected" : ""}>[Your resort] · ${d.name} shoreline</option>`)}</select>
          ${sampleBadge(sample)}
        </div>
      </div>
    </header>
    <main class="container biz">
      <div class="grid grid-4 kpis">
        <div class="card kpi kpi-lead"><p>Next arrival</p><strong>${arrival ? shortDate(arrival.date) : "None in 21 days"}</strong><p>${arrival ? `${arrival.odds}% odds · peak ${weekday(peakAfterArrival.date)}` : `Nothing over your ${threshold}% rule`}</p></div>
        <div class="card kpi"><p>Expected volume${arrival ? `, ${weekday(arrival.date)}–${weekday(addDays(arrival.date, 1))}` : ""}</p><strong>${arrival ? `≈ ${twoDayVolume} m³` : "—"}</strong><p>On your ${destination.beach_m} m of beach</p></div>
        <div class="card kpi"><p>Crews needed${arrival ? ` ${formatDate(arrival.date, { weekday: "long" })}` : ""}</p><strong>${arrivalRow ? arrivalRow.crews : "—"}</strong><p>${arrivalRow ? "From 6am, 2 more on standby" : "Normal schedule"}</p></div>
        <div class="card kpi"><p>Barrier check</p><strong>${arrival ? formatDate(addDays(arrival.date, -1), { weekday: "long" }) : "Routine"}</strong><p>${arrival ? "Before the first mats arrive" : "No arrival expected"}</p></div>
      </div>

      <div class="biz-grid">
        <div class="card">
          <div class="row-between"><h3>Arrival odds at your beach, next 21 days</h3><span class="muted small"><i class="dash"></i> Your alert rule, ${threshold}%</span></div>
          <div class="odds-chart">
            <div class="threshold" style="bottom:${threshold}%"></div>
            ${outlook.days.map((d) => html`<div class="odds-col"><span class="odds-bar bar-${d.status.key}" style="height:${Math.max(2, d.odds)}%" title="${shortDate(d.date)}: ${d.odds}%"></span></div>`)}
          </div>
          <div class="odds-axis">${outlook.days.map((d) => html`<span>${dayOfMonth(d.date)}</span>`)}</div>

          <h3>Crew plan</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Day</th><th>Arrival odds</th><th>Expected volume</th><th>Crews</th><th>Note</th></tr></thead>
              <tbody>${plan.map((row, i) => html`<tr><td>${formatDate(row.date, { weekday: "short", day: "numeric" })}</td><td>${statusPill({ ...row.status, label: `${row.odds}%` })}</td><td>${row.volumeLabel}</td><td>${row.crews}</td><td>${crewNote(row, i, plan, arrival, planPeak)}</td></tr>`)}</tbody>
            </table>
          </div>
          <p class="fine muted">Volumes and crew sizes use sample assumptions until we calibrate them with your haul-off records.</p>
        </div>

        <aside class="biz-side">
          <div class="card">
            <h3>Alerts</h3>
            ${withinWeek
              ? html`<div class="alert-box"><strong>Would fire today.</strong> Arrival over ${threshold}% within 7 days (${shortDate(arrival.date)}, ${arrival.odds}%). Sent to Beach Ops on WhatsApp and #grounds on Slack.</div>`
              : html`<div class="alert-box alert-quiet">Quiet. No arrival over ${threshold}% in the next 7 days.</div>`}
            <p class="muted small">Rule, in plain English: "Alert me when arrival odds pass ${threshold}% within 7 days." Backtested on the last ${release.timeline.length} days: would have fired ${episodes} ${episodes === 1 ? "time" : "times"}.</p>
            <form id="rule-form" class="rule-form">
              <label for="rule">Alert at</label>
              <input id="rule" name="rule" type="number" min="5" max="95" step="5" value="${threshold}"> %
              <button class="btn btn-ghost btn-sm" type="submit">Save rule</button>
            </form>
          </div>
          <div class="card">
            <h3>Guest message, ready to send</h3>
            <textarea id="guest-message" rows="5">${arrival
              ? `Heads up: seaweed is expected on our beach ${formatDate(arrival.date, { weekday: "long" })}. Our crew starts clearing at 6am. The pool deck and our partner beach club are good options that afternoon.`
              : "Good news: no seaweed is expected on our beach this week. Enjoy the water!"}</textarea>
            <button class="btn btn-dark btn-block" data-todo="Send to app and front desk">Send to app and front desk</button>
          </div>
        </aside>
      </div>
    </main>`);

  const go = (changes) => {
    const next = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(changes)) next.set(key, value);
    navigate(`/business?${next}`);
  };
  document.getElementById("site-select").addEventListener("change", (event) => go({ site: event.target.value }));
  document.getElementById("rule-form").addEventListener("submit", (event) => {
    event.preventDefault();
    go({ site: destination.slug, rule: new FormData(event.target).get("rule") });
  });
}

// ------------------------------------------------------------------ alerts

// Each plan sees its own sections; higher plans include everything below them.
const TIERS = [
  { key: "free", label: "Free" },
  { key: "plus", label: "Plus" },
  { key: "premium", label: "Premium" },
  { key: "business", label: "Business" },
  { key: "enterprise", label: "Enterprise" },
];
const tierRank = (key) => TIERS.findIndex((t) => t.key === key);
const ALERT_LEVELS = {
  warning: { label: "Warning", status: "heavy" },
  watch: { label: "Watch", status: "patchy" },
  none: { label: "No alert", status: "clear" },
};
const alertLevel = (level) => ALERT_LEVELS[level] ?? ALERT_LEVELS.none;
const range = (pair, unit = "") => !pair || !Math.round(pair[1]) ? "—" : `${Math.round(pair[0]).toLocaleString("en-GB")}–${Math.round(pair[1]).toLocaleString("en-GB")}${unit}`;

/** Radius around the beach that holds 90% of the model's forecast landings (by share), and the farthest one. */
function arrivalRadius(destination, record) {
  // Only meaningful when the model forecasts an arrival at the site.
  const sites = record.forecast.days_until_impact ? record.cleanup?.beach_sites : null;
  if (!sites?.length) return null;
  const rows = sites.map((s) => ({ km: distanceKm(destination, s), share: s.share_pct || 0 })).sort((a, b) => a.km - b.km);
  const total = rows.reduce((n, r) => n + r.share, 0) || rows.length;
  let covered = 0;
  const r90 = rows.find((r) => (covered += r.share || total / rows.length) >= 0.9 * total) ?? rows.at(-1);
  return { km: Math.max(1, Math.round(r90.km * 10) / 10), farthestKm: Math.round(rows.at(-1).km * 10) / 10, sites: rows.length };
}

function lockedSection(title, tier) {
  return html`
    <div class="card alert-section locked-section">
      <div class="row-between"><h3>${title}</h3><span class="tag">${tier}</span></div>
      <p class="muted">${LOCK} Included with ${tier}. <a href="/pricing" data-link>Compare plans</a></p>
    </div>`;
}

/** Shows `body` if the previewed plan includes `tier`, otherwise a locked card naming the plan. */
const gated = (plan, tier, title, body) => tierRank(plan) >= tierRank(tier) ? body() : lockedSection(title, TIERS[tierRank(tier)].label);

function downloadFile(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
}

const csvCell = (value) => /[",\n]/.test(String(value ?? "")) ? `"${String(value).replace(/"/g, '""')}"` : String(value ?? "");

function alertGeoJson(record, destination, radius) {
  const point = (lon, lat, properties) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties });
  return {
    type: "FeatureCollection",
    properties: { site: destination.name, aoi_id: destination.aoi_id, date: record.date, arrival_radius_km: radius?.km ?? null },
    features: [
      ...record.hotspots.map((s) => point(s.lon, s.lat, { kind: "detected_patch", ...s })),
      ...(record.cleanup?.beach_sites ?? []).map((s) => point(s.lon, s.lat, { kind: "landing_point", ...s })),
      ...(record.cleanup?.interception_points ?? []).map((s) => point(s.lon, s.lat, { kind: "barrier_point", ...s })),
      ...(record.forecast.sample_trajectories ?? []).map((t) => ({
        type: "Feature", geometry: { type: "LineString", coordinates: t.path.map((p) => [p.lon, p.lat]) },
        properties: { kind: "drift_path", hotspot_id: t.hotspot_id, aoi_arrival_prob: t.aoi_arrival_prob },
      })),
    ],
  };
}

async function alertsIndex() {
  const destinations = (await loadDestinations()).filter((d) => d.aoi_id);
  const entries = await Promise.all(destinations.map(async (destination) => ({ destination, alerts: await loadAlerts(destination.slug) })));
  const validation = await loadValidation();
  setMeta("Alerts", "Sargassum alerts for our satellite-monitored areas: expected arrival date, arrival radius, volumes and where to place barriers.");
  mount(app, page(html`
    <section class="container section">
      <p class="eyebrow">Alerts · satellite-monitored areas</p>
      <h1 class="page-title">When will it land, and where?</h1>
      <p class="lead narrow-text">The drift model follows every patch it detects toward the coast and estimates when it arrives, how far along the shore it spreads, and how much there will be to clear.</p>
      <div class="grid grid-3">
        ${entries.map(({ destination, alerts }) => {
          if (!alerts) return html`<div class="card"><h3>${destination.name}</h3><p class="muted">No alerts published yet.</p></div>`;
          const { day } = alerts;
          const level = alertLevel(day.alert.level);
          const onset = day.forecast.days_until_impact;
          const radius = arrivalRadius(destination, day);
          return html`
          <a class="card beach-card" href="/alerts/${destination.slug}" data-link>
            <div class="beach-card-head">
              <div><h3>${destination.name}</h3><p class="muted">${destination.aoi_id} · ${destination.region}</p></div>
              ${statusPill({ key: level.status, label: level.label })}
            </div>
            <dl class="alert-facts">
              <div><dt>Expected arrival</dt><dd>${onset ? shortDate(addDays(day.date, onset)) : "None in 7 days"}</dd></div>
              <div><dt>Arrival odds</dt><dd>${day.forecast.arrival_probability_pct}%</dd></div>
              <div><dt>Arrival radius</dt><dd>${radius ? `${radius.km} km` : "—"}</dd></div>
            </dl>
            ${(() => {
              const checked = validation.events.filter((e) => e.aoi_id === destination.aoi_id && e.kind !== "quiet" && ["seen", "not_seen"].includes(e.s2?.verdict));
              return checked.length ? html`<p class="muted small">Past landings seen by satellite: ${checked.filter((e) => e.s2.verdict === "seen").length} of ${checked.length}</p>` : "";
            })()}
            <p class="card-foot">As of ${shortDate(day.date)} · see full alert ${ARROW}</p>
          </a>`;
        })}
      </div>
      <p class="fine muted">Placeholder data: replays of past model runs, shown to preview the alerts page. Forecasts are probabilities, not guarantees.</p>
    </section>`));
}

async function alertDetail(slug) {
  const destination = await findDestination(slug);
  if (!destination?.aoi_id) return notFound();
  const params = new URLSearchParams(location.search);
  // There are no accounts yet, so everyone is a Free visitor. Other plans can only be previewed with ?preview=1 (demos).
  const preview = params.get("preview") === "1";
  const plan = preview && TIERS.some((t) => t.key === params.get("plan")) ? params.get("plan") : "free";
  const [alerts, { release }, validation] = await Promise.all([loadAlerts(slug, params.get("date")), loadOutlook(destination), loadValidation()]);
  if (!alerts) {
    mount(app, page(html`<section class="container section"><h1>${destination.name}</h1><p class="muted">No alerts published for this area yet.</p></section>`));
    return;
  }
  const { index, day } = alerts;
  const { forecast, alert, bloom, cleanup, sargassum_types: types } = day;
  const level = alertLevel(alert.level);
  const onsetDate = forecast.days_until_impact ? addDays(day.date, forecast.days_until_impact) : null;
  const peakDate = forecast.days_until_peak_impact ? addDays(day.date, forecast.days_until_peak_impact) : null;
  const radius = arrivalRadius(destination, day);
  const freeDays = 3;
  // Bars are scaled to the largest day so small shares stay readable; labels carry the actual value.
  const impactMax = Math.max(1, ...forecast.impact_by_day.map((d) => d.impact_pct));
  const link = (changes) => {
    const next = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(changes)) next.set(key, value);
    return `/alerts/${slug}?${next}`;
  };
  setMeta(`${destination.name} sargassum alert`, `${level.label} for ${destination.name}: ${onsetDate ? `arrival expected around ${shortDate(onsetDate)}` : "no arrival expected in the next 7 days"}.`);

  mount(app, page(html`
    <section class="container section alerts-page">
      <a class="back" href="/alerts" data-link>← All alerts</a>
      <div class="row-between alerts-title">
        <div><p class="eyebrow">${destination.aoi_id} · ${destination.region}</p><h1>${destination.name}</h1></div>
        <span class="badge badge-sample">Placeholder data</span>
      </div>

      <div class="alerts-controls">
        ${preview ? html`
        <div class="segmented" role="group" aria-label="Preview the page as a plan">
          <span class="mono">Preview as</span>
          ${TIERS.map((t) => html`<a href="${link({ plan: t.key })}" data-link class="${t.key === plan ? "active" : ""}" ${t.key === plan ? html`aria-current="true"` : ""}>${t.label}</a>`)}
        </div>` : ""}
        <label class="date-pick">
          <span class="mono">As of</span>
          <select id="alert-date">${index.days.map((d) => html`<option value="${d.date}" ${d.date === day.date ? "selected" : ""}>${shortDate(d.date)} · ${alertLevel(d.level).label}</option>`)}</select>
        </label>
      </div>

      <div class="card alert-hero alert-${level.status}">
        <div class="row-between">${statusPill({ key: level.status, label: level.label })}<span class="mono muted">Issued ${shortDate(day.date)} · ${alert.confidence} confidence</span></div>
        <div class="grid grid-4 alert-kpis">
          <div><p>Expected arrival</p><strong>${onsetDate ? shortDate(onsetDate) : "None in 7 days"}</strong><p>${onsetDate ? `In about ${forecast.days_until_impact} ${forecast.days_until_impact === 1 ? "day" : "days"}${peakDate ? ` · peak ${weekday(peakDate)}` : ""}` : "Nothing forecast to reach the site"}</p></div>
          <div><p>Arrival odds</p><strong>${forecast.arrival_probability_pct}%</strong><p>That detected mats reach the site within ${forecast.horizon_days} days</p></div>
          <div><p>Arrival radius</p><strong>${radius ? `${radius.km} km` : "—"}</strong><p>${radius ? `90% of forecast landings within this distance of the beach (farthest ${radius.farthestKm} km)` : "No landings forecast"}</p></div>
          <div><p>Arriving</p>${tierRank(plan) >= tierRank("premium")
            ? html`<strong>${alert.evidence?.arriving_km2 != null ? `${alert.evidence.arriving_km2} km²` : "—"}</strong><p>Of ${day.coverage_km2} km² detected offshore</p>`
            : html`<p>${LOCK} Included with Premium</p>`}</div>
        </div>
        ${tierRank(plan) >= tierRank("premium") ? html`<p class="alert-message">${alert.message}</p>` : ""}
      </div>

      <div class="alerts-grid">
        <div class="alerts-main">
          <div class="card alert-section">
            <div class="row-between"><h3>Share of detected mats reaching the site, by day</h3><span class="muted small">${tierRank(plan) >= tierRank("plus") ? `${forecast.horizon_days}-day forecast` : `Free: first ${freeDays} days`}</span></div>
            <div class="odds-chart impact-chart">
              ${forecast.impact_by_day.map((d) => {
                const locked = d.day > freeDays && tierRank(plan) < tierRank("plus");
                return html`<div class="odds-col">${locked
                  ? html`<span class="odds-bar bar-locked" style="height:40%" title="Included with Plus"></span>`
                  : html`<span class="odds-bar bar-model" style="height:${Math.max(2, (d.impact_pct / impactMax) * 88)}%" title="${shortDate(addDays(day.date, d.day))}: ${d.impact_pct}% of detected mats reach the site"><b>${Math.round(d.impact_pct)}%</b></span>`}</div>`;
              })}
            </div>
            <div class="odds-axis">${forecast.impact_by_day.map((d) => html`<span>${weekday(addDays(day.date, d.day))}</span>`)}</div>
            ${tierRank(plan) < tierRank("plus") ? html`<p class="muted small">${LOCK} Days ${freeDays + 1}–${forecast.horizon_days} and arrival odds by day are included with <a href="/pricing" data-link>Plus</a>.</p>` : ""}
          </div>

          <div class="card alert-section">
            <div class="row-between"><h3>Map</h3><span class="muted small">${tierRank(plan) >= tierRank("business") ? "Radius, drift, landing and barrier points" : tierRank(plan) >= tierRank("plus") ? "Radius and drift paths" : "Arrival radius"}</span></div>
            <div class="alert-map" id="alert-map"></div>
            <div class="legend map-key">
              <span><i class="key-radius"></i>Arrival radius</span>
              ${tierRank(plan) >= tierRank("plus") ? html`<span><i class="dot dot-spot"></i>Detected at sea</span><span><i class="key-path"></i>Drift path</span>` : ""}
              ${tierRank(plan) >= tierRank("business") ? html`<span><i class="dot dot-heavy"></i>Landing point</span><span><i class="dot dot-clear"></i>Barrier point</span>` : ""}
            </div>
          </div>

          ${gated(plan, "business", "Barrier placement and landing points", () => html`
          <div class="card alert-section">
            <div class="row-between"><h3>Barrier placement</h3><span class="tag">Business</span></div>
            <p class="muted small">Deploy by <b>${cleanup?.deploy_by ? shortDate(cleanup.deploy_by) : "—"}</b>. Booms at these points catch mats about ${cleanup?.interception_points?.[0]?.hours_before_arrival ?? 24} hours before they land.</p>
            ${cleanup?.interception_points?.length ? html`
            <div class="table-wrap"><table>
              <thead><tr><th>#</th><th>Position</th><th>Share of arrivals</th><th>Mats pass by</th></tr></thead>
              <tbody>${cleanup.interception_points.map((p) => html`<tr><td>${p.rank}</td><td class="mono">${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}</td><td>${p.share_of_arrivals_pct}%</td><td>In about ${Math.round(p.mean_day * 10) / 10} days</td></tr>`)}</tbody>
            </table></div>` : html`<p class="muted">No barrier points: nothing forecast to land.</p>`}
            <h3 class="sub-head">Where it lands</h3>
            ${cleanup?.beach_sites?.length ? html`
            <div class="table-wrap"><table>
              <thead><tr><th>#</th><th>Priority</th><th>Lands</th><th>Expected wet tonnes</th><th>From beach</th></tr></thead>
              <tbody>${cleanup.beach_sites.map((s) => html`<tr><td>${s.rank}</td><td>${s.priority}</td><td>${shortDate(s.arrival_date)}</td><td>${range(s.expected_wet_tonnes, " t")}</td><td>${Math.round(distanceKm(destination, s) * 10) / 10} km</td></tr>`)}</tbody>
            </table></div>` : html`<p class="muted">No landings forecast.</p>`}
          </div>`)}

          ${gated(plan, "business", "Alert history", () => html`
          <div class="card alert-section">
            <div class="row-between"><h3>Alert history</h3><span class="tag">Business</span></div>
            <div class="table-wrap"><table>
              <thead><tr><th>Date</th><th>Alert</th><th>Severity offshore</th></tr></thead>
              <tbody>${index.days.slice().reverse().map((d) => html`<tr><td><a href="${link({ date: d.date })}" data-link>${shortDate(d.date)}</a></td><td>${statusPill({ key: alertLevel(d.level).status, label: alertLevel(d.level).label })}</td><td>${d.severity}</td></tr>`)}</tbody>
            </table></div>
          </div>`)}
        </div>

        <aside class="alerts-side">
          ${gated(plan, "premium", "Cleanup crew", () => html`
          <div class="card alert-section">
            <div class="row-between"><h3>Cleanup crew</h3><span class="tag">Premium</span></div>
            <dl class="alert-facts stacked">
              <div><dt>Have crews ready by</dt><dd>${cleanup?.deploy_by ? shortDate(cleanup.deploy_by) : "—"}</dd></div>
              <div><dt>Expected to clear</dt><dd>${range(cleanup?.expected_wet_tonnes, " t wet")}</dd></div>
              <div><dt>Crew-days</dt><dd>${range(cleanup?.crew_days)}</dd></div>
            </dl>
            <p class="muted small">${cleanup?.basis ?? ""}</p>
          </div>`)}

          ${gated(plan, "premium", "Bloom", () => html`
          <div class="card alert-section">
            <div class="row-between"><h3>Bloom offshore</h3><span class="tag">Premium</span></div>
            <dl class="alert-facts stacked">
              <div><dt>Detected</dt><dd>${day.coverage_km2} km² · ${day.hotspot_count} patches</dd></div>
              <div><dt>Stage</dt><dd>${bloom.stage}, ${bloom.growth_pct_per_day > 0 ? "+" : ""}${bloom.growth_pct_per_day}% a day</dd></div>
              <div><dt>Density</dt><dd>${bloom.density_class}, present ${bloom.persistence_days} days</dd></div>
              <div><dt>Biomass</dt><dd>${range(bloom.biomass_wet_tonnes, " t wet")}</dd></div>
            </dl>
          </div>`)}

          ${gated(plan, "premium", "Sargassum types", () => html`
          <div class="card alert-section">
            <div class="row-between"><h3>Sargassum types</h3><span class="tag">Optional</span></div>
            <div class="split-bar" aria-label="S. natans ${types.natans_pct}%, S. fluitans ${types.fluitans_pct}%">
              <span style="width:${types.natans_pct}%">S. natans ${types.natans_pct}%</span><span style="width:${types.fluitans_pct}%">S. fluitans ${types.fluitans_pct}%</span>
            </div>
            <p class="muted small">Likelihood, ${types.confidence} confidence (${types.method.replace(/_/g, " ")}). Available by client type.</p>
          </div>`)}

          ${gated(plan, "enterprise", "Downloads", () => html`
          <div class="card alert-section">
            <div class="row-between"><h3>Downloads</h3><span class="tag">Enterprise</span></div>
            <div class="download-list">
              <button class="btn btn-ghost btn-sm" data-download="csv">Daily metrics · CSV</button>
              <button class="btn btn-ghost btn-sm" data-download="geojson">Patches, landings, barriers · GeoJSON</button>
              <button class="btn btn-ghost btn-sm" data-download="json">Full model output · JSON</button>
            </div>
          </div>`)}

          <div class="card alert-section">
            <h3>Observation conditions</h3>
            <dl class="alert-facts stacked">
              <div><dt>Cloud cover</dt><dd>${day.cloud_cover_pct}%</dd></div>
              <div><dt>Clear ocean seen</dt><dd>${day.valid_pct}% · ${day.data_quality}</dd></div>
              <div><dt>Drift forcing</dt><dd>Currents ${forecast.forcing.currents_until_day} days${forecast.forcing.winds_until_day ? `, winds ${forecast.forcing.winds_until_day} days` : ", no winds"}</dd></div>
            </dl>
            <p class="muted small">Placeholder: a replay of a past model run (${index.detection}). The model will be revised.</p>
          </div>
        </aside>
      </div>
      ${satelliteCheck(validation, destination)}
    </section>`));

  drawAlertMap(document.getElementById("alert-map"), {
    destination, aoi: release?.aoi, record: day, radiusKm: radius?.km,
    layers: { drift: tierRank(plan) >= tierRank("plus"), landing: tierRank(plan) >= tierRank("business") },
  });
  document.getElementById("alert-date").addEventListener("change", (event) => navigate(link({ date: event.target.value })));
  for (const button of document.querySelectorAll("[data-download]")) {
    button.addEventListener("click", async () => {
      const base = `${slug}-${day.date}`;
      if (button.dataset.download === "json") return downloadFile(`${base}.json`, "application/json", JSON.stringify(day, null, 1));
      if (button.dataset.download === "geojson") return downloadFile(`${base}.geojson`, "application/geo+json", JSON.stringify(alertGeoJson(day, destination, radius), null, 1));
      const days = await Promise.all(index.days.map(async (d) => (await loadAlerts(slug, d.date)).day));
      const header = ["date", "alert_level", "severity", "arrival_probability_pct", "expected_arrival", "arrival_radius_km", "arriving_km2", "coverage_km2", "bloom_stage", "wet_tonnes_low", "wet_tonnes_high", "deploy_by", "cloud_cover_pct"];
      const rows = days.map((r) => [r.date, r.alert.level, r.severity, r.forecast.arrival_probability_pct,
        r.forecast.days_until_impact ? addDays(r.date, r.forecast.days_until_impact) : "", arrivalRadius(destination, r)?.km ?? "",
        r.alert.evidence?.arriving_km2 ?? "", r.coverage_km2, r.bloom.stage, r.cleanup?.expected_wet_tonnes?.[0] ?? "", r.cleanup?.expected_wet_tonnes?.[1] ?? "",
        r.cleanup?.deploy_by ?? "", r.cloud_cover_pct]);
      downloadFile(`${slug}-daily.csv`, "text/csv", [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\n"));
    });
  }
}


const S2_VERDICTS = {
  seen: { label: "Seen by satellite", icon: "✓", status: "forecast" },
  not_seen: { label: "Not seen", icon: "○", status: "no_view" },
  too_cloudy: { label: "Too cloudy", icon: "☁", status: "no_view" },
  no_scene: { label: "No scene", icon: "–", status: "not_run" },
};

/** Reported landings (and clear periods) for this area, each checked against the nearest Sentinel-2 scenes and the drift model. */
function satelliteCheck(validation, destination) {
  const events = validation.events.filter((e) => e.aoi_id === destination.aoi_id).sort((a, b) => b.start_date.localeCompare(a.start_date));
  if (!events.length) return "";
  const checked = events.filter((e) => e.kind !== "quiet" && e.s2 && ["seen", "not_seen"].includes(e.s2.verdict));
  const seen = checked.filter((e) => e.s2.verdict === "seen");
  return html`
    <div class="card alert-section s2-section">
      <div class="row-between">
        <div><h3>Past landings, checked by satellite</h3>
          <p class="muted small">Landings reported in the news and by monitoring networks over the last two years, checked against our Sentinel-2 imagery (20 m) from 3 days either side.${checked.length ? ` Sargassum was visible for ${seen.length} of ${checked.length} reported landings with a clear view.` : ""}</p></div>
        <span class="tag">Sentinel-2</span>
      </div>
      <div class="s2-list">
        ${events.map((e) => {
          const check = e.s2;
          // For a reported clear period the question is reversed: did the satellite agree it was clear?
          const verdict = !check ? null : e.kind === "quiet" && check.verdict === "not_seen" ? { label: "Clear confirmed", icon: "✓", status: "forecast" }
            : e.kind === "quiet" && check.verdict === "seen" ? { label: "Sargassum seen nearby", icon: "!", status: "run_failed" }
            : S2_VERDICTS[check.verdict];
          const best = check?.best;
          return html`
          <div class="s2-row">
            ${best?.quicklook ? html`<a class="s2-thumb" href="${best.quicklook}" target="_blank" rel="noopener" title="Open full image"><img src="${best.quicklook}" alt="Sentinel-2 image of ${destination.name} on ${shortDate(best.date)}, detected sargassum in orange" loading="lazy"></a>` : html`<div class="s2-thumb s2-thumb-empty">No image</div>`}
            <div class="s2-body">
              <p class="s2-when">${eventRange(e)} ${e.kind === "quiet" ? html`<span class="tag">Reported clear</span>` : ""}</p>
              <p>${e.place}${e.severity ? html` · <b>${e.severity}</b>` : ""} <a class="small" href="${e.url}" target="_blank" rel="noopener">${e.source}</a></p>
              <div class="s2-verdicts">
                ${verdict ? html`<span class="pill verdict verdict-${verdict.status}"><b aria-hidden="true">${verdict.icon}</b>${verdict.label}</span>` : html`<span class="pill verdict verdict-not_run">Not checked yet</span>`}
                ${best ? html`<span class="muted small">${shortDate(best.date)}: ${best.sargassum_km2} km² of sargassum, ${best.clear_water_pct}% of the water clear</span>` : ""}
              </div>
              ${e.result && e.result.verdict !== "not_run" ? html`<p class="muted small">Drift model: ${VERDICTS[e.result.verdict]?.label ?? e.result.verdict}${e.result.first_warning ? `, warned ${shortDate(e.result.first_warning.issued)}` : ""}</p>` : ""}
              ${check?.scenes?.length > 1 ? html`<p class="muted small">All scenes: ${check.scenes.map((s) => `${shortDate(s.date)} ${s.clear_water_pct < 20 ? "cloudy" : `${s.sargassum_km2} km²`}`).join(" · ")}</p>` : ""}
            </div>
          </div>`;
        })}
      </div>
      <p class="fine muted">Detection uses the floating algae index (FAI) from Sentinel-2 bands B04, B8A and B11, with cloud and land masked. Orange in the images marks detected sargassum. Shoreline pixels (60 m) are excluded. A landing counts as seen when at least 0.25 km² is detected in a scene with at least 20% of the water clear.</p>
    </div>`;
}

// ------------------------------------------------------------------ track record

const VERDICTS = {
  forecast: { label: "Forecast", icon: "✓", note: "A forecast 1–7 days ahead put the arrival within 2 days of the report." },
  missed: { label: "Missed", icon: "✕", note: "The model had a clear view in the week before but didn't forecast this landing." },
  no_view: { label: "No satellite view", icon: "○", note: "Cloud hid the water on every pass in the week before, so there was nothing to forecast from." },
  quiet_ok: { label: "Correctly quiet", icon: "✓", note: "No forecast in the week before put an arrival on this reported clear period." },
  false_alarm: { label: "False alarm", icon: "✕", note: "A forecast put an arrival on a period that was reported clear." },
  run_failed: { label: "Run failed", icon: "!", note: "The model run for this window didn't complete." },
  not_run: { label: "Not run yet", icon: "…", note: "The drift model hasn't been run for this window yet." },
};
const verdictOf = (event) => event.result?.verdict ?? "not_run";
const verdictPill = (key) => html`<span class="pill verdict verdict-${key}"><b aria-hidden="true">${VERDICTS[key].icon}</b>${VERDICTS[key].label}</span>`;
const eventRange = (event) => event.end_date && event.end_date !== event.start_date
  ? `${shortDate(event.start_date)} – ${shortDate(event.end_date)}` : shortDate(event.start_date);

/** Two-year strip: one tick per Sentinel-2 scene, one marker per reported landing, coloured by verdict and labelled in the table below. */
function trackTimeline(events, scenes, from, to) {
  const span = new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`);
  const x = (iso) => `${((new Date(`${iso}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / span * 100).toFixed(2)}%`;
  const months = [];
  for (let d = new Date(`${from.slice(0, 7)}-01T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 3)) {
    const iso = d.toISOString().slice(0, 10);
    if (iso >= from) months.push(iso);
  }
  return html`
    <div class="track" role="img" aria-label="Reported landings and Sentinel-2 scenes, ${from} to ${to}. Details in the table below.">
      <div class="track-scenes">${scenes.map((s) => html`<i style="left:${x(s.date)}" title="Sentinel-2 scene ${shortDate(s.date)} (${s.tiles.join(", ")})"></i>`)}</div>
      <div class="track-events">${events.map((e) => html`<span class="track-event verdict-${verdictOf(e)}" style="left:${x(e.start_date)}" title="${eventRange(e)}: ${e.place}. ${VERDICTS[verdictOf(e)].label}">${VERDICTS[verdictOf(e)].icon}</span>`)}</div>
      <div class="track-axis">${months.map((m) => html`<span style="left:${x(m)}">${formatDate(m, { month: "short", year: "2-digit" })}</span>`)}</div>
    </div>`;
}

async function trackRecord() {
  const [destinations, { events, method, scenes }] = await Promise.all([loadDestinations(), loadValidation()]);
  setMeta("Track record", "Reported sargassum landings at our satellite-monitored beaches, checked against what the drift model forecast beforehand.");
  const aois = destinations.filter((d) => d.aoi_id);
  const allScenes = Object.values(scenes).flat().map((s) => s.date).sort();
  const from = [allScenes[0], ...events.map((e) => e.start_date)].filter(Boolean).sort()[0];
  const to = [allScenes.at(-1), ...events.map((e) => e.end_date ?? e.start_date)].filter(Boolean).sort().at(-1);
  const landings = events.filter((e) => e.kind !== "quiet");
  const quiet = events.filter((e) => e.kind === "quiet");
  const scored = landings.filter((e) => ["forecast", "missed"].includes(verdictOf(e)));
  const quietScored = quiet.filter((e) => ["quiet_ok", "false_alarm"].includes(verdictOf(e)));
  const falseAlarms = quietScored.filter((e) => verdictOf(e) === "false_alarm");
  const viewed = events.filter((e) => e.result?.view_days);
  const watchShare = viewed.length ? Math.round(100 * viewed.reduce((n, e) => n + e.result.watch_days, 0) / viewed.reduce((n, e) => n + e.result.view_days, 0)) : null;
  const hits = scored.filter((e) => verdictOf(e) === "forecast");
  // How far ahead the first warning itself put the arrival (issue date to predicted onset), not the gap to the report.
  const horizon = (w) => (new Date(w.predicted_onset ?? w.predicted_peak) - new Date(w.issued)) / 864e5;
  const leads = hits.map((e) => e.result.first_warning && horizon(e.result.first_warning)).filter((n) => n != null).sort((a, b) => a - b);

  mount(app, page(html`
    <section class="container section">
      <p class="eyebrow">Track record · Dec 2024 – Dec 2026</p>
      <h1 class="page-title">Did the forecast see it coming?</h1>
      <p class="lead narrow-text">Every sargassum landing reported in the news or by monitoring networks at our three satellite-monitored areas, checked against what the drift model forecast in the week before. Reported clear periods are checked too, for false alarms.</p>
      <div class="grid grid-4 kpis">
        <div class="card kpi kpi-lead"><p>Reported landings</p><strong>${landings.length}</strong><p>Plus ${quiet.length} reported clear periods as checks</p></div>
        <div class="card kpi"><p>Forecast ahead</p><strong>${scored.length ? `${hits.length} of ${scored.length}` : "—"}</strong><p>${scored.length ? "Of landings with a clear satellite view" : "Model runs pending"}</p></div>
        <div class="card kpi"><p>Typical warning</p><strong>${leads.length ? `${leads[Math.floor(leads.length / 2)]} ${leads[Math.floor(leads.length / 2)] === 1 ? "day" : "days"}` : "—"}</strong><p>${leads.length ? "Median gap between a warning and the arrival it predicted" : "Model runs pending"}</p></div>
        <div class="card kpi"><p>False alarms</p><strong>${quietScored.length ? `${falseAlarms.length} of ${quietScored.length}` : "—"}</strong><p>${quietScored.length ? "Reported clear periods the model warned onto" : "Model runs pending"}</p></div>
      </div>
      ${watchShare != null ? html`<p class="fine muted">Read the hit rate with care: across the satellite views checked, the model was at ${method?.watch_pct ?? 30}% odds or more on ${watchShare}% of days. In a heavy season it warns most days, so a hit says less than it would in a quiet one. The false-alarm checks are there for that reason. Most warnings also predict arrival the next day, so a landing counted as forecast several days before the report was usually a next-day warning that fell within the 2-day allowance.</p>` : ""}
      ${events.some((e) => e.result && e.result.verdict !== "not_run") ? "" : html`<p class="fine muted">The drift model hasn't been run against these dates yet. Run <code>python scripts/validate_drift.py</code> and this page fills in.</p>`}
    </section>
    ${aois.map((destination) => {
      const own = events.filter((e) => e.aoi_id === destination.aoi_id).sort((a, b) => a.start_date.localeCompare(b.start_date));
      return html`
      <section class="container section track-section">
        <div class="section-head">
          <div><p class="eyebrow">${destination.aoi_id} · ${destination.region}</p><h2>${destination.name}</h2></div>
          <a class="muted" href="/beach/${destination.slug}" data-link>Today's outlook ${ARROW}</a>
        </div>
        <div class="card">
          ${trackTimeline(own, scenes[destination.aoi_id] ?? [], from, to)}
          <div class="legend track-legend">
            ${Object.keys(VERDICTS).filter((k) => own.some((e) => verdictOf(e) === k)).map((k) => html`<span>${verdictPill(k)}</span>`)}
            <span><i class="track-scene-key"></i>Sentinel-2 scene</span>
          </div>
          ${own.length ? html`
          <div class="table-wrap">
            <table>
              <thead><tr><th>Reported</th><th>Where and what</th><th>Drift model</th><th>Sentinel-2</th></tr></thead>
              <tbody>${own.map((e) => {
                const r = e.result;
                const near = (scenes[destination.aoi_id] ?? []).filter((s) => Math.abs((new Date(s.date) - new Date(e.start_date)) / 864e5) <= 3);
                return html`<tr>
                  <td class="nowrap">${eventRange(e)}${e.confidence !== "high" ? html`<br><span class="muted small">Date ${e.confidence} confidence</span>` : ""}</td>
                  <td>${e.kind === "quiet" ? html`<span class="tag">Clear period</span> ` : ""}${e.place}${e.severity ? html` · <b>${e.severity}</b>` : ""}<br><span class="muted small">${e.summary} <a href="${e.url}" target="_blank" rel="noopener">${e.source}</a></span></td>
                  <td>${verdictPill(verdictOf(e))}<br><span class="muted small">${r?.first_warning && e.kind !== "quiet"
                    ? `Warned ${shortDate(r.first_warning.issued)} (${r.lead_days} ${r.lead_days === 1 ? "day" : "days"} before the report): ${r.first_warning.arrival_pct}% odds of arrival by ${shortDate(r.first_warning.predicted_onset ?? r.first_warning.predicted_peak)}`
                    : r?.best_arrival_pct != null ? `Highest odds in the week before: ${r.best_arrival_pct}%` : VERDICTS[verdictOf(e)].note}</span></td>
                  <td class="small">${near.length ? near.map((s) => shortDate(s.date)).join(", ") : html`<span class="muted">None within 3 days</span>`}</td>
                </tr>`;
              })}</tbody>
            </table>
          </div>` : html`<p class="muted">No dated landings found in public reports for this area.</p>`}
        </div>
      </section>`;
    })}
    <section class="container section">
      <div class="slab slab-sage slab-tight">
        <h3>How we score it</h3>
        <p>For each reported landing we rerun the drift model on the satellite data from the ${method?.lookback_days ?? 10} days before it, exactly as it would have run at the time. A landing counts as <b>forecast</b> if a forecast issued ${method ? `${method.lead_days[0]}–${method.lead_days[1]}` : "1–7"} days ahead gave at least ${method?.watch_pct ?? 30}% arrival odds and put the arrival within ${method?.date_slack_days ?? 2} days of the reported date. A reported clear period counts as a <b>false alarm</b> by the same test. Landings with no satellite pass that week are shown, but not counted either way.</p>
        <p class="small"><b>Detection source.</b> The live service detects sargassum with Sentinel-3 OLCI, but that archive only holds recent months. For this two-year look back, detections come from VIIRS on the same Copernicus product, using one index (NFAI) instead of the usual two. The drift and forecast are the same model. Winds are not included in these reruns, only ocean currents.</p>
        <p class="muted small">Report dates come from news and monitoring-network posts, so some are the day an article ran rather than the day the seaweed landed; those are marked. Sentinel-2 dates are the 10 m scenes we hold for each area, for confirming landings at higher resolution.</p>
      </div>
    </section>`));
}

// ------------------------------------------------------------------ sign in

function signIn() {
  setMeta("Sign in", "Sign in to Sargassum Outlook for your saved beaches, alerts and 21-day outlooks.");
  mount(app, page(html`
    <section class="container narrow section signin">
      <p class="eyebrow">Account</p>
      <h1>Sign in</h1>
      <p class="muted">For your saved beaches, alerts and Plus or Business outlooks.</p>
      <form class="card signin-form" id="signin-form">
        <label for="signin-email">Email</label>
        <input id="signin-email" name="email" type="email" autocomplete="email" required placeholder="you@example.com">
        <label for="signin-password">Password</label>
        <input id="signin-password" name="password" type="password" autocomplete="current-password" required>
        <button class="btn btn-dark btn-block" type="submit">Sign in</button>
      </form>
      <p class="muted small">New here? <a href="/signup" data-link>Create an account</a>.</p>
    </section>`));

  document.getElementById("signin-form").addEventListener("submit", (event) => {
    event.preventDefault();
    toast("Accounts aren't connected yet in this MVP.");
  });
}

// ------------------------------------------------------------------ sign up

const SIGNUP_PLANS = ["Free", "Plus", "Premium", "Business", "Enterprise & data"];

function signUp() {
  const params = new URLSearchParams(location.search);
  const chosen = SIGNUP_PLANS.find((p) => p.toLowerCase() === params.get("plan")) ?? "Free";
  setMeta("Sign up", "Create a Sargassum Outlook account for beach alerts and 21-day outlooks.");
  mount(app, page(html`
    <section class="container narrow section signin">
      <p class="eyebrow">Account</p>
      <h1>Sign up</h1>
      <p class="muted">Get alerts for your beaches, or a forecast for your own shoreline.</p>
      <form class="card signin-form" id="signup-form">
        <label for="signup-name">Name</label>
        <input id="signup-name" name="name" autocomplete="name" required>
        <label for="signup-email">Email</label>
        <input id="signup-email" name="email" type="email" autocomplete="email" required placeholder="you@example.com">
        <label for="signup-plan">Plan</label>
        <select id="signup-plan" name="plan">${SIGNUP_PLANS.map((p) => html`<option ${p === chosen ? html`selected` : ""}>${p}</option>`)}</select>
        <label for="signup-org">Company or property <span class="muted">(optional)</span></label>
        <input id="signup-org" name="org" autocomplete="organization">
        <p class="muted small" id="free-note" ${chosen === "Free" ? "" : html`hidden`}>The Free plan needs no card or payment details.</p>
        <button class="btn btn-dark btn-block" type="submit">Sign up</button>
      </form>
      <p class="muted small">Already have an account? <a href="/signin" data-link>Sign in</a>. Questions? <a href="mailto:${COMPANY.email}">${COMPANY.email}</a></p>
    </section>`));

  document.getElementById("signup-plan").addEventListener("change", (event) => {
    document.getElementById("free-note").hidden = event.target.value !== "Free";
  });
  // No account database yet: hand the request to Coactive by email.
  document.getElementById("signup-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.target));
    const body = `Name: ${form.name}\nEmail: ${form.email}\nPlan: ${form.plan}\nCompany or property: ${form.org || "-"}`;
    location.href = `${mailto(`Sargassum Outlook sign-up: ${form.plan}`)}&body=${encodeURIComponent(body)}`;
    toast("Thanks! Send the email that just opened and we'll set up your account.");
  });
}

// ------------------------------------------------------------------ router

function notFound() {
  setMeta("Page not found");
  mount(app, page(html`<section class="container section"><h1>Page not found</h1><p><a href="/" data-link>Back to the forecast</a></p></section>`));
}

const ROUTES = [
  [/^\/$/, home],
  [/^\/beach\/([a-z0-9-]+)\/?$/, beach],
  [/^\/destinations\/?$/, destinationsPage],
  [/^\/pricing\/?$/, pricing],
  [/^\/business\/?$/, business],
  [/^\/alerts\/?$/, alertsIndex],
  [/^\/alerts\/([a-z0-9-]+)\/?$/, alertDetail],
  [/^\/track-record\/?$/, trackRecord],
  [/^\/signin\/?$/, signIn],
  [/^\/signup\/?$/, signUp],
];

async function render() {
  const route = ROUTES.find(([pattern]) => pattern.test(location.pathname));
  if (!route) return notFound();
  const [pattern, view] = route;
  await view(...location.pathname.match(pattern).slice(1));
  if (!location.hash) window.scrollTo(0, 0);
}

function navigate(path) {
  if (path !== `${location.pathname}${location.search}${location.hash}`) history.pushState(null, "", path);
  render();
}

document.addEventListener("click", (event) => {
  const todo = event.target.closest("[data-todo]");
  if (todo) {
    event.preventDefault();
    toast(`"${todo.dataset.todo}" isn't connected yet in this MVP.`);
    return;
  }
  const link = event.target.closest("a[data-link]");
  if (link && link.origin === location.origin && !event.metaKey && !event.ctrlKey) {
    event.preventDefault();
    navigate(`${link.pathname}${link.search}${link.hash}`);
  }
});
window.addEventListener("popstate", render);
window.addEventListener("navigate", (event) => navigate(event.detail));
render();
