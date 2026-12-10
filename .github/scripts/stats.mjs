// Builds assets/stats.svg and assets/langs.svg from the GitHub GraphQL API.
// Runs daily in .github/workflows/stats.yml; no dependencies (Node 20+).
import { writeFileSync } from 'node:fs';

const login = process.env.GH_LOGIN || 'kendalxr';
const token = process.env.GITHUB_TOKEN;
if (!token) { console.error('GITHUB_TOKEN is missing'); process.exit(1); }

const query = `query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    contributionsCollection {
      totalCommitContributions restrictedContributionsCount
      totalPullRequestContributions totalIssueContributions
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      nodes { stargazerCount languages(first: 10, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name color } } } }
    }
  }
}`;

const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-stats' },
  body: JSON.stringify({ query, variables: { login } }),
});
const json = await res.json();
if (!json.data?.user) { console.error(JSON.stringify(json.errors || json)); process.exit(1); }
const u = json.data.user;
const c = u.contributionsCollection;

// Language colors too dark to read on the black card get a lighter stand-in.
const readable = hex => {
  const h = (hex || '#33ccd7').replace('#', '');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.25 ? '#8aa6a9' : '#' + h;
};
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmt = n => n >= 10000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : n.toLocaleString('en-US');

const style = `
    .t { font-family: 'Segoe UI', 'Helvetica Neue', Arial, sans-serif; }
    .m { font-family: ui-monospace, 'SFMono-Regular', Consolas, 'Liberation Mono', monospace; }
    .in { opacity: 0; animation: in .7s ease-out forwards; }
    @keyframes in { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; opacity: 1 !important; stroke-dasharray: none !important } }`;

// ---- stats card ----
const total = c.contributionCalendar.totalContributions;
const stars = u.repositories.nodes.reduce((a, r) => a + r.stargazerCount, 0);
const items = [
  ['Commits', c.totalCommitContributions + c.restrictedContributionsCount],
  ['Pull requests', c.totalPullRequestContributions],
  ['Issues', c.totalIssueContributions],
  ['Public repos', u.repositories.totalCount],
  ['Stars', stars],
  ['Followers', u.followers.totalCount],
];
const rows = items.map(([k, v], i) => {
  const x = 190 + (i % 2) * 120, y = 62 + Math.floor(i / 2) * 50;
  return `<g class="in" style="animation-delay:${0.3 + i * 0.12}s">
      <text x="${x}" y="${y}" class="m" font-size="22" font-weight="700" fill="#ffffff">${fmt(v)}</text>
      <text x="${x}" y="${y + 17}" class="t" font-size="11" fill="#8fb9bc">${k}</text></g>`;
}).join('\n    ');

const stats = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 430 190" width="430" height="190" role="img" aria-label="GitHub stats: ${total} contributions in the last year">
  <style>${style}
    .ring { stroke-dasharray: 0 302; animation: ring 1.6s ease-out .2s forwards; }
    @keyframes ring { to { stroke-dasharray: 302 302 } }
    .spin { transform-origin: 90px 100px; animation: spin 10s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg) } }
  </style>
  <rect x=".5" y=".5" width="429" height="189" rx="16" fill="#05090b" stroke="#33ccd7" stroke-opacity=".3"/>
  <text x="24" y="30" class="m" font-size="11" fill="#33ccd7" letter-spacing="2">GITHUB · LAST 12 MONTHS</text>
  <circle cx="90" cy="100" r="48" fill="none" stroke="#ffffff" stroke-opacity=".07" stroke-width="8"/>
  <circle class="ring" cx="90" cy="100" r="48" fill="none" stroke="#33ccd7" stroke-width="8" stroke-linecap="round" transform="rotate(-90 90 100)"/>
  <g class="spin"><circle cx="90" cy="48" r="4" fill="#e6f6f7"/></g>
  <text x="90" y="104" text-anchor="middle" class="m" font-size="24" font-weight="700" fill="#ffffff">${fmt(total)}</text>
  <text x="90" y="122" text-anchor="middle" class="t" font-size="11" fill="#8fb9bc">contributions</text>
    ${rows}
</svg>
`;

// ---- languages card ----
const bytes = new Map();
for (const r of u.repositories.nodes) for (const e of r.languages.edges) {
  const cur = bytes.get(e.node.name) || { size: 0, color: readable(e.node.color) };
  cur.size += e.size; bytes.set(e.node.name, cur);
}
const sum = [...bytes.values()].reduce((a, b) => a + b.size, 0) || 1;
const top = [...bytes.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 6);
let x = 24;
const barW = 382;
const segs = top.map(([name, v], i) => {
  const w = Math.max(2, (v.size / sum) * barW);
  const s = `<rect x="${x.toFixed(1)}" y="48" width="${w.toFixed(1)}" height="12" fill="${v.color}" class="in" style="animation-delay:${0.2 + i * 0.1}s"/>`;
  x += w; return s;
}).join('\n  ');
const legend = top.map(([name, v], i) => {
  const lx = 24 + (i % 2) * 200, ly = 92 + Math.floor(i / 2) * 30;
  const pct = (v.size / sum * 100).toFixed(1);
  return `<g class="in" style="animation-delay:${0.6 + i * 0.1}s">
    <circle cx="${lx + 6}" cy="${ly - 4}" r="6" fill="${v.color}"/>
    <text x="${lx + 20}" y="${ly}" class="t" font-size="13" fill="#e6f6f7">${esc(name)}</text>
    <text x="${lx + 176}" y="${ly}" text-anchor="end" class="m" font-size="12" fill="#8fb9bc">${pct}%</text></g>`;
}).join('\n  ');

const langs = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 430 190" width="430" height="190" role="img" aria-label="Top languages: ${top.map(([n]) => esc(n)).join(', ')}">
  <style>${style}</style>
  <defs><clipPath id="bar"><rect x="24" y="48" width="${barW}" height="12" rx="6"/></clipPath></defs>
  <rect x=".5" y=".5" width="429" height="189" rx="16" fill="#05090b" stroke="#33ccd7" stroke-opacity=".3"/>
  <text x="24" y="30" class="m" font-size="11" fill="#33ccd7" letter-spacing="2">TOP LANGUAGES · PUBLIC REPOS</text>
  <rect x="24" y="48" width="${barW}" height="12" rx="6" fill="#ffffff" fill-opacity=".07"/>
  <g clip-path="url(#bar)">
  ${segs}
  </g>
  ${legend}
</svg>
`;


// ---- activity card (replaces github-readme-activity-graph, down since Dec 2026) ----
const days = c.contributionCalendar.weeks.flatMap(w => w.contributionDays).slice(-31);
const maxC = Math.max(1, ...days.map(d => d.contributionCount));
const AW = 880, AH = 220, L = 48, R = 24, T = 56, B = 44;
const px = i => L + i * (AW - L - R) / (days.length - 1);
const py = v => T + (1 - v / maxC) * (AH - T - B);
const pts = days.map((d, i) => [px(i), py(d.contributionCount)]);
const line = pts.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join(' ');
const area = `${line} L${px(days.length - 1).toFixed(1)} ${AH - B} L${L} ${AH - B} Z`;
const month = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const last30 = days.slice(-30).reduce((a, d) => a + d.contributionCount, 0);
const active = days.filter(d => d.contributionCount > 0).length;
const grid = [0, 0.5, 1].map(f => {
  const y = (T + (1 - f) * (AH - T - B)).toFixed(1);
  return `<line x1="${L}" y1="${y}" x2="${AW - R}" y2="${y}" stroke="#ffffff" stroke-opacity=".06"/>
  <text x="${L - 10}" y="${(+y + 4).toFixed(1)}" text-anchor="end" class="m" font-size="10" fill="#8aa6a9">${Math.round(maxC * f)}</text>`;
}).join('\n  ');
const ticks = [0, 10, 20, 30].map(i => `<text x="${px(i).toFixed(1)}" y="${AH - B + 20}" text-anchor="middle" class="m" font-size="10" fill="#8aa6a9">${month(days[i].date)}</text>`).join('\n  ');
const dots = pts.map(([a, b], i) => days[i].contributionCount ? `<circle cx="${a.toFixed(1)}" cy="${b.toFixed(1)}" r="3" fill="#e6f6f7" class="in" style="animation-delay:${(0.8 + i * 0.03).toFixed(2)}s"/>` : '').join('');
const activity = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${AW} ${AH}" width="${AW}" height="${AH}" role="img" aria-label="Contribution activity, last 31 days: ${last30} contributions in 30 days">
  <style>${style}
    .draw { stroke-dasharray: 3000; stroke-dashoffset: 3000; animation: draw 2.2s ease-out .2s forwards; }
    @keyframes draw { to { stroke-dashoffset: 0 } }
  </style>
  <defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#33ccd7" stop-opacity=".35"/><stop offset="1" stop-color="#33ccd7" stop-opacity="0"/></linearGradient></defs>
  <rect x=".5" y=".5" width="${AW - 1}" height="${AH - 1}" rx="16" fill="#05090b" stroke="#33ccd7" stroke-opacity=".3"/>
  <text x="24" y="30" class="m" font-size="11" fill="#33ccd7" letter-spacing="2">CONTRIBUTION ACTIVITY · LAST 31 DAYS</text>
  <text x="${AW - 24}" y="30" text-anchor="end" class="m" font-size="11" fill="#8fb9bc">${last30} in 30 days · ${active} active days</text>
  ${grid}
  <path d="${area}" fill="url(#fill)" class="in" style="animation-delay:.6s"/>
  <path d="${line}" fill="none" stroke="#33ccd7" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" class="draw"/>
  ${dots}
  ${ticks}
</svg>
`;

writeFileSync('assets/stats.svg', stats);
writeFileSync('assets/activity.svg', activity);
writeFileSync('assets/langs.svg', langs);
console.log(`stats: ${total} contributions, ${u.repositories.totalCount} repos; langs: ${top.map(([n]) => n).join(', ')}`);
