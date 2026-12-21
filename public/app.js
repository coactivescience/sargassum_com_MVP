import { html, mount } from "./html.js";
import { findDestination, loadDestinations, loadOutlook } from "./data.js";
import { drawBeachMap, drawOverviewMap } from "./map.js";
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
          <a href="/business" data-link>For business</a>
          <a href="/pricing" data-link>Pricing</a>
        </nav>
        <div class="header-actions">
          <a class="btn btn-ghost btn-sm" href="/signup" data-link>Sign up</a>
          <a class="btn btn-dark btn-sm" href="/#alerts" data-link>Get free alerts</a>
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
          <div><h4>Product</h4><a href="/#map" data-link>Live map</a><a href="/destinations" data-link>Destinations</a><a href="/pricing" data-link>Pricing</a></div>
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
  const { outlook, release, sample } = await loadOutlook(destination);
  if (!outlook) {
    mount(app, page(html`<section class="container narrow section"><h1>${destination.name}</h1><p class="muted">The outlook for this beach is unavailable right now.</p></section>`));
    return;
  }
  setMeta(`${destination.name} sargassum forecast`, `Today ${outlook.today.status.label.toLowerCase()} at ${destination.name}, ${destination.region}. Sargassum outlook for the next 3 days free, 21 days with Plus.`);
  const others = await withOutlooks((await loadDestinations()).filter((d) => d.slug !== slug));
  const clearNearby = others.filter((entry) => entry.outlook?.today.status.key === "clear" && distanceKm(destination, entry.destination) < 400).length;
  const maxOdds = Math.max(1, ...outlook.days.map((d) => d.odds));

  mount(app, page(html`
    <section class="container narrow beach-page">
      <a class="back" href="/" data-link>← All beaches</a>
      <div class="beach-title">
        <p class="eyebrow">${destination.region}</p>
        ${sampleBadge(sample)}
      </div>
      <h1>${destination.name}</h1>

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
            ${outlook.days.map((d) => html`<span style="height:${Math.round((d.odds / maxOdds) * 100)}%"></span>`)}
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

      ${destination.aoi_id ? html`
      <div class="card coverage">
        <div class="row-between"><h3>Satellite-monitored area</h3><span class="tag tag-mint">${destination.aoi_id}</span></div>
        <p class="muted small">We track every patch inside the shaded area daily and follow what's drifting toward it.</p>
        <div class="beach-map" id="beach-map"></div>
      </div>` : ""}

      <p class="fine muted">Free shows today and the next 3 days for the whole zone. Forecasts are probabilities.${sample ? " Sample data for the concept." : ""}</p>
    </section>`));

  if (destination.aoi_id) drawBeachMap(document.getElementById("beach-map"), { destination, outlook, release });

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
      <div class="grid grid-4">${entries.map(beachCard)}</div>
    </section>`));
}

// ------------------------------------------------------------------ pricing

const PLANS = [
  { audience: "Travelers", name: "Free", price: "$0", unit: "with ads", cta: "Get free alerts", ctaClass: "btn-ghost", href: "/#alerts",
    features: ["Today's status at every covered destination", "3-day outlook, zone level", "Email alert for 1 destination", "Ad-supported"] },
  { audience: "Travelers", name: "Plus", price: "$5", unit: "/ month or $39 / year", featured: true, cta: "Try Plus free for 7 days", ctaClass: "btn-accent",
    features: ["21-day outlook, beach by beach", "Arrival odds by day", "Unlimited alerts: email, SMS, WhatsApp", "Clear beaches nearby finder", "No ads"] },
  { audience: "Hotels, beach clubs, tour operators", name: "Business", price: "$349", unit: "/ month per property", cta: "See the resort view", ctaClass: "btn-dark", href: "/business",
    features: ["Forecast for your own shoreline", "Crew and barrier planning view", "Staff alerts to WhatsApp or Slack", "Guest-facing \"beach today\" widget", "Two seasons of history for your site"] },
  { audience: "Cruise lines, utilities, insurers, governments", name: "Enterprise & data", price: "Custom", unit: "annual license", cta: "Talk to us", ctaClass: "btn-ghost", href: mailto("Sargassum Outlook Enterprise & data"),
    features: ["Any number of areas: ports, intakes, portfolios", "API, webhooks and bulk downloads", "Historical archive and volume estimates", "Trigger feeds for parametric cover", "Sensor placement planning"] },
];

const FEATURES = [
  ["Today's status, every destination", "Yes", "Yes", "Yes", "Yes"],
  ["Outlook horizon", "3 days, zone", "21 days, beach", "21 days, your site", "21 days, any area"],
  ["Arrival odds by day", "—", "Yes", "Yes", "Yes"],
  ["Alerts", "1 destination, email", "Unlimited", "Staff channels", "Webhooks"],
  ["Custom alert rules (e.g. over 70% within 7 days)", "—", "—", "Yes", "Yes"],
  ["Volume estimates (km², tonnes)", "—", "—", "Your site", "Yes"],
  ["History", "—", "—", "2 seasons, your site", "Full archive"],
  ["Downloads (CSV, GeoJSON)", "—", "—", "—", "Yes"],
  ["API access", "—", "—", "—", "Yes"],
  ["Custom areas (intakes, ports, portfolios)", "—", "—", "1 shoreline", "Unlimited"],
  ["Guest widget for your website", "—", "—", "Yes", "Yes"],
  ["Ads", "Ad-supported", "No ads", "No ads", "No ads"],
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
      <p class="lead narrow-text">The free tier answers one question for travelers. Anything you need to do a job, like an archive, downloads, an API, volume estimates or your own areas, is licensed.</p>
    </section>
    <section class="container">
      <div class="grid grid-4 plans">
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
          <thead><tr><th>Feature</th><th>Free</th><th>Plus</th><th>Business</th><th>Enterprise &amp; data</th></tr></thead>
          <tbody>${FEATURES.map(([feature, ...cells]) => html`<tr><td>${feature}</td>${cells.map((cell) => html`<td>${featureCell(cell)}</td>`)}</tr>`)}</tbody>
        </table>
      </div>
    </section>
    <section class="container">
      <div class="grid grid-2">
        <div class="slab slab-forest slab-tight">
          <p class="eyebrow eyebrow-light">The line we hold</p>
          <h3>Free is for deciding where to swim, not for running a program.</h3>
          <p>Free shows a zone-level status and three days ahead, on screen only. No history, no downloads, no volumes, no custom areas, no API. A coastal manager, researcher or NGO cannot run monitoring or write a report from it, so their work starts on a license.</p>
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

const SIGNUP_PLANS = ["Free", "Plus", "Business", "Enterprise & data"];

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
        <button class="btn btn-dark btn-block" type="submit">Sign up</button>
      </form>
      <p class="muted small">Already have an account? <a href="/signin" data-link>Sign in</a>. Questions? <a href="mailto:${COMPANY.email}">${COMPANY.email}</a></p>
    </section>`));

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
