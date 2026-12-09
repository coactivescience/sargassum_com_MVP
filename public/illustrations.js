// Inline SVG illustrations in the site palette. They stand in for photography
// until we have licensed beach and satellite imagery.
import { html } from "./html.js";

const FOREST = "#062502";
const MINT = "#cce8ba";
const AQUA = "#cbe7e6";
const SAND = "#f1e4b8";
const WEED = "#c98a1a";

/** Mats on the sand and in the shallows, by status. Positions are fixed so the scene is stable. */
const CLUMPS = {
  clear: [],
  patchy: [[70, 152, 1], [178, 160, 0.8], [300, 150, 1.1], [420, 158, 0.9], [215, 118, 0.7]],
  heavy: [[40, 150, 1.3], [95, 160, 1], [150, 148, 1.4], [210, 158, 1.1], [265, 150, 1.5], [330, 160, 1.2], [385, 149, 1.3], [440, 157, 1.1], [120, 116, 0.9], [250, 112, 1], [360, 118, 0.9], [300, 96, 0.7]],
};

export function seascape(statusKey) {
  const clumps = CLUMPS[statusKey] ?? [];
  return html`
    <svg class="seascape" viewBox="0 0 480 190" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Illustration of the beach today: ${statusKey}">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="${AQUA}"/></linearGradient>
        <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fcfca"/><stop offset="1" stop-color="#5fb5b0"/></linearGradient>
      </defs>
      <rect width="480" height="190" fill="url(#sky)"/>
      <circle cx="390" cy="44" r="20" fill="${MINT}" stroke="${FOREST}" stroke-width="1.5"/>
      <path d="M0 80 Q120 70 240 80 T480 78 V190 H0Z" fill="url(#sea)"/>
      <path d="M0 96 q20 -6 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0" fill="none" stroke="#ffffff" stroke-width="1.5" opacity=".6"/>
      <path d="M0 128 Q80 118 160 128 T320 126 T480 128 V190 H0Z" fill="${SAND}"/>
      <path d="M0 128 Q80 118 160 128 T320 126 T480 128" fill="none" stroke="#ffffff" stroke-width="3" opacity=".8"/>
      ${clumps.map(([x, y, s]) => html`<g transform="translate(${x} ${y}) scale(${s})"><ellipse rx="16" ry="5" fill="${WEED}"/><ellipse cx="-6" cy="-2" rx="7" ry="3" fill="#a86f10"/><ellipse cx="7" cy="1" rx="6" ry="2.5" fill="#e0a83a"/></g>`)}
      <g transform="translate(70 120)" stroke="${FOREST}" stroke-width="1.5" fill="none">
        <path d="M0 0 C 4 -30 14 -46 28 -52"/>
        <path d="M28 -52 c -14 -2 -26 4 -32 12 M28 -52 c -6 -10 -18 -14 -30 -10 M28 -52 c 10 -6 22 -4 30 4 M28 -52 c 12 2 20 10 22 20"/>
      </g>
    </svg>`;
}

export const STEP_ART = [
  // 01 Detect: a satellite over a patch
  html`<svg class="step-art" viewBox="0 0 120 80" aria-hidden="true">
    <rect x="0" y="52" width="120" height="28" rx="6" fill="${AQUA}"/>
    <ellipse cx="62" cy="64" rx="18" ry="5" fill="${WEED}"/><ellipse cx="84" cy="68" rx="8" ry="3" fill="${WEED}"/>
    <path d="M40 30 L60 62 L82 30" fill="${MINT}" opacity=".7"/>
    <g stroke="${FOREST}" stroke-width="1.5" fill="#fff"><rect x="52" y="14" width="18" height="14" rx="3"/><rect x="26" y="17" width="22" height="8" rx="2"/><rect x="74" y="17" width="22" height="8" rx="2"/></g>
  </svg>`,
  // 02 Drift: dashed track carrying a patch toward the coast
  html`<svg class="step-art" viewBox="0 0 120 80" aria-hidden="true">
    <rect x="0" y="0" width="120" height="80" rx="8" fill="${AQUA}"/>
    <path d="M0 60 C 20 54 30 70 50 64" fill="none" stroke="#ffffff" stroke-width="2"/>
    <path d="M104 18 C 80 22 76 44 52 46 S 22 58 14 66" fill="none" stroke="${FOREST}" stroke-width="1.5" stroke-dasharray="4 4"/>
    <ellipse cx="104" cy="18" rx="9" ry="3.5" fill="${WEED}"/><circle cx="52" cy="46" r="3" fill="${FOREST}"/><circle cx="14" cy="66" r="5" fill="${MINT}" stroke="${FOREST}" stroke-width="1.5"/>
  </svg>`,
  // 03 Arrive: odds bars over a beach
  html`<svg class="step-art" viewBox="0 0 120 80" aria-hidden="true">
    <rect x="0" y="58" width="120" height="22" rx="6" fill="${SAND}"/>
    <g>${[[12, 18], [28, 30], [44, 44], [60, 38], [76, 22], [92, 12]].map(([x, h]) => html`<rect x="${x}" y="${52 - h}" width="12" height="${h}" rx="3" fill="${h > 35 ? "#b4471f" : h > 20 ? "#d9a93a" : "#9fd0cd"}"/>`)}</g>
    <line x1="6" y1="20" x2="114" y2="20" stroke="${FOREST}" stroke-width="1.5" stroke-dasharray="4 3"/>
  </svg>`,
];
