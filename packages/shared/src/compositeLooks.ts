/**
 * The looks of the built-in feed widgets: the presets of their Template
 * setting (`control: 'template'`). The first look of each list is the one a
 * placed widget starts with (the backend's built-in presets place it).
 *
 * Every look of a widget declares the same CSS custom properties (`--chat-*`
 * for the chat overlays, `--w-*` for the stream widgets), so the look settings
 * keep working after a switch — `applyTemplatePreset` carries their values
 * over. Matching ignores those values, so a changed colour is still the look.
 *
 * The `\${` / `\`` escapes reproduce the literal `${` / backtick htm needs.
 */
import type { TemplatePreset } from './composites.js';

// ── Chat overlays (2D layer + 3D node share them) ───────────────────────────

/** The `.chat` root declaring the look variables (the 3D panel starts larger). */
export const chatVars = (size: string) =>
  `--chat-font: system-ui, sans-serif; --chat-size: ${size}; --chat-color: #ffffff; --chat-bubble: #0000008c;`;

const chatRoot = (size: string, rest: string) =>
  `.chat { ${chatVars(size)} ${rest} font-family:var(--chat-font); font-size:var(--chat-size); }`;

const POP = `@keyframes pop { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:none; } }`;

export const chatLooks = (size: string): TemplatePreset[] => [
  {
    id: 'bubbles',
    template: `<div className="chat">
  \${(chat || []).map((m) => html\`
    <div className="msg" key=\${m.id}>
      <span className="name" style=\${{ color: m.color || '#fff' }}>\${m.displayName}</span>: <\${Emote} html=\${m.html} />
    </div>
  \`)}
</div>`,
    css: `${chatRoot(size, 'display:flex; flex-direction:column; justify-content:flex-end; height:100%; gap:6px; padding:12px; box-sizing:border-box; overflow:hidden;')}
.msg { background:var(--chat-bubble); border-radius:8px; padding:6px 10px; color:var(--chat-color); line-height:1.35; animation:pop .25s ease-out; }
.msg .name { font-weight:700; }
.msg img { height:1.3em; vertical-align:-.25em; }
${POP}`,
  },
  {
    id: 'cards',
    template: `<div className="chat">
  \${(chat || []).map((m) => html\`
    <div className="msg" key=\${m.id} style=\${{ borderColor: m.color || '#fff' }}>
      <div className="name" style=\${{ color: m.color || '#fff' }}>\${m.displayName}</div>
      <div className="text"><\${Emote} html=\${m.html} /></div>
    </div>
  \`)}
</div>`,
    css: `${chatRoot(size, 'display:flex; flex-direction:column; justify-content:flex-end; height:100%; gap:8px; padding:12px; box-sizing:border-box; overflow:hidden;')}
.msg { background:var(--chat-bubble); border-left:4px solid; border-radius:4px 10px 10px 4px; padding:6px 12px; color:var(--chat-color); line-height:1.35; animation:slide .3s ease-out; }
.msg .name { font-size:.75em; font-weight:800; text-transform:uppercase; letter-spacing:.04em; }
.msg img { height:1.3em; vertical-align:-.25em; }
@keyframes slide { from { opacity:0; transform:translateX(-12px); } to { opacity:1; transform:none; } }`,
  },
  {
    id: 'plain',
    template: `<div className="chat">
  \${(chat || []).map((m) => html\`
    <div className="msg" key=\${m.id}>
      <span className="name" style=\${{ color: m.color || '#fff' }}>\${m.displayName}</span> <\${Emote} html=\${m.html} />
    </div>
  \`)}
</div>`,
    // No bubbles: an outline keeps the text readable on any background (the
    // bubble colour is the outline).
    css: `${chatRoot(size, 'display:flex; flex-direction:column; justify-content:flex-end; height:100%; gap:2px; padding:12px; box-sizing:border-box; overflow:hidden;')}
.msg { color:var(--chat-color); line-height:1.4; text-shadow:0 0 3px var(--chat-bubble), 0 0 3px var(--chat-bubble), 0 1px 2px var(--chat-bubble); animation:fade .3s ease-out; }
.msg .name { font-weight:800; }
.msg img { height:1.3em; vertical-align:-.25em; }
@keyframes fade { from { opacity:0; } to { opacity:1; } }`,
  },
];

// ── Stream widgets ──────────────────────────────────────────────────────────

/** A stream widget's root rule declaring the `--w-*` look variables. */
export const widgetCss = (root: string, size: string, rest: string) =>
  `.${root} { --w-font: system-ui, sans-serif; --w-size: ${size}; --w-color: #ffffff; --w-accent: #9146ff; --w-track: #00000099; height:100%; box-sizing:border-box; padding:8px; font-family:var(--w-font); font-size:var(--w-size); color:var(--w-color); }
${rest}`;

// ── Goal ──

const GOAL_PCT = `Math.min(100, Math.max(0, target > 0 ? ((current || 0) / target) * 100 : 0))`;

export const GOAL_LOOKS: TemplatePreset[] = [
  {
    id: 'bar',
    template: `<div className="goal">
  <div className="label">\${label}</div>
  <div className="track"><div className="bar" style=\${{ width: ${GOAL_PCT} + '%' }}></div></div>
  <div className="count">\${current || 0} / \${target || 0}</div>
</div>`,
    css: widgetCss(
      'goal',
      '22px',
      `.goal { display:flex; flex-direction:column; gap:6px; }
.goal .label { font-weight:700; }
.goal .track { flex:1; min-height:20px; background:var(--w-track); border-radius:999px; overflow:hidden; }
.goal .bar { height:100%; background:var(--w-accent); transition:width .6s ease; }
.goal .count { text-align:right; font-variant-numeric:tabular-nums; }`
    ),
  },
  {
    id: 'slim',
    template: `<div className="goal">
  <div className="head"><span className="label">\${label}</span><span className="count">\${current || 0} / \${target || 0}</span></div>
  <div className="track"><div className="bar" style=\${{ width: ${GOAL_PCT} + '%' }}></div></div>
</div>`,
    css: widgetCss(
      'goal',
      '22px',
      `.goal { display:flex; flex-direction:column; justify-content:center; gap:6px; }
.goal .head { display:flex; gap:12px; align-items:baseline; text-shadow:0 1px 3px #000c; }
.goal .label { font-weight:700; flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.goal .count { font-variant-numeric:tabular-nums; opacity:.9; }
.goal .track { height:8px; background:var(--w-track); border-radius:999px; overflow:hidden; }
.goal .bar { height:100%; background:var(--w-accent); border-radius:999px; transition:width .6s ease; }`
    ),
  },
  {
    id: 'ring',
    template: `<div className="goal">
  <div className="ring" style=\${{ '--pct': ${GOAL_PCT} + '%' }}>
    <div className="count">\${current || 0}<small>/ \${target || 0}</small></div>
  </div>
  <div className="label">\${label}</div>
</div>`,
    css: widgetCss(
      'goal',
      '22px',
      `.goal { display:flex; align-items:center; gap:14px; }
.goal .ring { height:100%; aspect-ratio:1; border-radius:50%; background:conic-gradient(var(--w-accent) var(--pct), var(--w-track) 0); display:grid; place-items:center; flex-shrink:0; }
.goal .count { width:78%; height:78%; border-radius:50%; background:#000000b3; display:flex; flex-direction:column; align-items:center; justify-content:center; font-weight:800; line-height:1.1; font-variant-numeric:tabular-nums; }
.goal .count small { font-size:.55em; font-weight:600; opacity:.8; }
.goal .label { font-weight:700; text-shadow:0 1px 3px #000c; }`
    ),
  },
];

// ── Countdown + subathon timer ──

export const timerLooks = (cls: string): TemplatePreset[] => [
  {
    id: 'big',
    template: `<div className="${cls}">
  \${title ? html\`<div className="title">\${title}</div>\` : null}
  <\${Countdown} state=\${timer} className="clock" />
</div>`,
    css: widgetCss(
      cls,
      '48px',
      `.${cls} { display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; }
.${cls} .title { font-size:.45em; font-weight:700; opacity:.85; }
.${cls} .clock { font-weight:800; font-variant-numeric:tabular-nums; }`
    ),
  },
  {
    id: 'pill',
    template: `<div className="${cls}">
  <div className="pill">
    \${title ? html\`<span className="title">\${title}</span>\` : null}
    <\${Countdown} state=\${timer} className="clock" />
  </div>
</div>`,
    css: widgetCss(
      cls,
      '48px',
      `.${cls} { display:flex; align-items:center; justify-content:center; }
.${cls} .pill { display:flex; align-items:center; gap:.35em; padding:.1em .5em; max-width:100%; box-sizing:border-box; background:var(--w-track); border:3px solid var(--w-accent); border-radius:999px; }
.${cls} .title { font-size:.32em; font-weight:700; text-transform:uppercase; letter-spacing:.05em; white-space:nowrap; opacity:.85; }
.${cls} .clock { font-weight:800; font-variant-numeric:tabular-nums; }`
    ),
  },
  {
    id: 'box',
    template: `<div className="${cls}">
  \${title ? html\`<div className="title">\${title}</div>\` : null}
  <\${Countdown} state=\${timer} className="clock" />
</div>`,
    css: widgetCss(
      cls,
      '48px',
      `.${cls} { display:flex; flex-direction:column; align-items:stretch; justify-content:center; text-align:center; }
.${cls} .title { font-size:.32em; font-weight:800; text-transform:uppercase; letter-spacing:.08em; padding:.3em .6em; background:var(--w-accent); border-radius:8px 8px 0 0; }
.${cls} .clock { font-weight:800; font-variant-numeric:tabular-nums; padding:.05em .3em; background:var(--w-track); border-radius:0 0 8px 8px; }
.${cls} .clock:first-child { border-radius:8px; }`
    ),
  },
];

// ── Recent events + top supporters ──

/** Row look of the list widgets, as custom properties with their defaults
 *  (the recent-events look settings; `cssDefault` of their links). */
export const LIST_VARS = {
  '--w-row': '#0000008c',
  '--w-radius': '8px',
  '--w-gap': '6px',
  '--w-pad': '6px 10px',
  '--w-weight': '700',
  '--w-shadow': '#00000000',
} as const;
const listVars = (over: Partial<Record<keyof typeof LIST_VARS, string>> = {}) =>
  Object.entries({ ...LIST_VARS, ...over })
    .map(([k, v]) => `${k}: ${v};`)
    .join(' ');

const listCss = (cls: string, rest = '') =>
  widgetCss(
    cls,
    '20px',
    `.${cls} { ${listVars()} display:flex; flex-direction:column; gap:var(--w-gap); overflow:hidden; }
.${cls} .title { font-weight:800; }
.${cls} .row { background:var(--w-row); border-radius:var(--w-radius); padding:var(--w-pad); text-shadow:0 1px 3px var(--w-shadow); animation:pop .25s ease-out; }
.${cls} .name { font-weight:var(--w-weight); color:var(--w-accent); }
${rest}${POP}`
  );

const recentWhat = (e: string) =>
  `\${${e}.label}\${${e}.amount !== 1 ? ' ' + Math.round(${e}.amount * 100) / 100 : ''}`;
const RECENT_WHAT = recentWhat('e');

export const RECENT_LOOKS: TemplatePreset[] = [
  {
    id: 'list',
    template: `<div className="events">
  \${(recent || []).map((e) => html\`<div className="row" key=\${e.at + ':' + e.name}><span className="name">\${e.name}</span> <span className="what">${RECENT_WHAT}</span></div>\`)}
</div>`,
    css: listCss('events'),
  },
  {
    id: 'ticker',
    template: `<div className="events">
  \${(recent || []).map((e) => html\`<span className="item" key=\${e.at + ':' + e.name}><span className="name">\${e.name}</span> <span className="what">${RECENT_WHAT}</span></span>\`)}
</div>`,
    css: widgetCss(
      'events',
      '20px',
      `.events { ${listVars({ '--w-radius': '999px', '--w-pad': '4px 16px' })} display:flex; align-items:center; height:auto; max-height:100%; overflow:hidden; white-space:nowrap; background:var(--w-track); border-radius:var(--w-radius); padding:var(--w-pad); text-shadow:0 1px 3px var(--w-shadow); }
.events .item { white-space:pre; animation:pop .25s ease-out; }
.events .item + .item::before { content:'  •  '; opacity:.5; }
.events .name { font-weight:var(--w-weight); color:var(--w-accent); }
${POP}`
    ),
  },
  {
    id: 'latest',
    template: `<div className="events">
  \${recent && recent[0] ? html\`<div className="latest" key=\${recent[0].at + ':' + recent[0].name}>
    <div className="name">\${recent[0].name}</div>
    <div className="what">${recentWhat('recent[0]')}</div>
  </div>\` : null}
</div>`,
    css: widgetCss(
      'events',
      '20px',
      `.events { ${listVars({ '--w-row': '#00000000', '--w-weight': '800', '--w-shadow': '#000000cc', '--w-pad': '0px' })} display:flex; align-items:center; justify-content:center; text-align:center; overflow:hidden; }
.events .latest { background:var(--w-row); border-radius:var(--w-radius); padding:var(--w-pad); animation:pop .3s ease-out; }
.events .name { font-size:1.6em; font-weight:var(--w-weight); color:var(--w-accent); text-shadow:0 2px 4px var(--w-shadow); }
.events .what { opacity:.9; text-shadow:0 1px 3px var(--w-shadow); }
${POP}`
    ),
  },
  {
    // The newest entry on one line: "Name followed".
    id: 'latestLine',
    template: `<div className="events">
  \${recent && recent[0] ? html\`<div className="row" key=\${recent[0].at + ':' + recent[0].name}><span className="name">\${recent[0].name}</span> <span className="what">${recentWhat('recent[0]')}</span></div>\` : null}
</div>`,
    css: listCss(
      'events',
      `.events { justify-content:center; }
.events .row { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
`
    ),
  },
  {
    // The newest entry of each kind shown (latest follower, latest sub, …),
    // one row each — the entries carry their kind's text as the label.
    id: 'latestEach',
    template: `<div className="events">
  \${(recent || []).filter((e, i, all) => all.findIndex((o) => o.label === e.label) === i).map((e) => html\`<div className="row" key=\${e.label}><span className="name">\${e.name}</span> <span className="what">${RECENT_WHAT}</span></div>\`)}
</div>`,
    css: listCss('events'),
  },
];

const TOP_AMOUNT = `Math.round(e.total * 100) / 100`;

export const TOP_LOOKS: TemplatePreset[] = [
  {
    id: 'list',
    template: `<div className="top">
  \${title ? html\`<div className="title">\${title}</div>\` : null}
  \${(top || []).map((e, i) => html\`<div className="row" key=\${e.name}><span className="rank">\${i + 1}.</span> <span className="name">\${e.name}</span> <span className="amount">\${${TOP_AMOUNT}}</span></div>\`)}
</div>`,
    css: listCss(
      'top',
      `.top .row { display:flex; gap:8px; }
.top .amount { margin-left:auto; font-variant-numeric:tabular-nums; }
`
    ),
  },
  {
    id: 'podium',
    template: `<div className="top">
  \${title ? html\`<div className="title">\${title}</div>\` : null}
  <div className="podium">
    \${(top || []).slice(0, 3).map((e, i) => html\`<div className=\${'place p' + (i + 1)} key=\${e.name}>
      <div className="name">\${e.name}</div>
      <div className="amount">\${${TOP_AMOUNT}}</div>
      <div className="step">\${i + 1}</div>
    </div>\`)}
  </div>
</div>`,
    css: widgetCss(
      'top',
      '20px',
      `.top { ${listVars()} display:flex; flex-direction:column; gap:6px; overflow:hidden; }
.top .title { font-weight:800; text-align:center; text-shadow:0 1px 3px #000c; }
.top .podium { flex:1; display:flex; align-items:flex-end; justify-content:center; gap:6px; min-height:0; }
.top .place { flex:1; min-width:0; display:flex; flex-direction:column; align-items:center; text-align:center; text-shadow:0 1px 3px #000c; }
.top .p1 { order:2; } .top .p2 { order:1; } .top .p3 { order:3; }
.top .name { font-weight:700; color:var(--w-accent); max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.top .amount { font-size:.8em; font-variant-numeric:tabular-nums; opacity:.9; }
.top .step { align-self:stretch; margin-top:4px; display:flex; justify-content:center; padding-top:4px; font-weight:800; background:var(--w-track); border-top:3px solid var(--w-accent); border-radius:6px 6px 0 0; }
.top .p1 .step { height:4em; } .top .p2 .step { height:2.8em; } .top .p3 .step { height:2em; }`
    ),
  },
  {
    id: 'ticker',
    template: `<div className="top">
  \${title ? html\`<span className="title">\${title}</span>\` : null}
  \${(top || []).map((e, i) => html\`<span className="item" key=\${e.name}><span className="rank">\${i + 1}.</span> <span className="name">\${e.name}</span> <span className="amount">\${${TOP_AMOUNT}}</span></span>\`)}
</div>`,
    css: widgetCss(
      'top',
      '20px',
      `.top { ${listVars()} display:flex; align-items:center; gap:18px; height:auto; max-height:100%; overflow:hidden; white-space:nowrap; background:var(--w-track); border-radius:999px; padding:4px 16px; }
.top .title { font-weight:800; text-transform:uppercase; letter-spacing:.05em; font-size:.8em; }
.top .item { white-space:pre; }
.top .rank { opacity:.7; }
.top .name { font-weight:700; color:var(--w-accent); }
.top .amount { font-variant-numeric:tabular-nums; }`
    ),
  },
];

// ── Latest event + top supporter (one entry each) ──

/** Looks of a widget that shows one viewer: `e` is the template expression of
 *  the entry (or empty), `amount` the text shown after the name ('' for
 *  none). Before the first entry the name shows a dash, so the widget is
 *  never empty. */
const singleLooks = (
  cls: string,
  e: string,
  amount: string
): TemplatePreset[] => {
  const key = `\${${e} ? ${e}.name : ''}`;
  const name = `\${${e} ? ${e}.name : '—'}`;
  const amt = (tag: string) =>
    `\${${amount} !== '' ? html\`<${tag} className="amount">\${${amount}}</${tag}>\` : null}`;
  const title = (tag: string) =>
    `\${title ? html\`<${tag} className="title">\${title}</${tag}>\` : null}`;
  return [
    {
      id: 'card',
      template: `<div className="${cls}">
  <div className="card" key=${key}>
    ${title('div')}
    <div className="name">${name}</div>
    ${amt('div')}
  </div>
</div>`,
      css: widgetCss(
        cls,
        '22px',
        `.${cls} { ${listVars({ '--w-pad': '8px 14px' })} display:flex; align-items:center; justify-content:center; text-align:center; overflow:hidden; }
.${cls} .card { min-width:0; max-width:100%; background:var(--w-row); border-radius:var(--w-radius); padding:var(--w-pad); text-shadow:0 1px 3px var(--w-shadow); animation:pop .3s ease-out; }
.${cls} .title { font-size:.6em; font-weight:800; text-transform:uppercase; letter-spacing:.06em; opacity:.85; }
.${cls} .name { font-weight:var(--w-weight); color:var(--w-accent); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.${cls} .amount { font-size:.8em; font-variant-numeric:tabular-nums; }
${POP}`
      ),
    },
    {
      // "Title  Name  500" on one line.
      id: 'line',
      template: `<div className="${cls}">
  <div className="row" key=${key}>${title('span')} <span className="name">${name}</span> ${amt('span')}</div>
</div>`,
      css: widgetCss(
        cls,
        '20px',
        `.${cls} { ${listVars({ '--w-radius': '999px', '--w-pad': '4px 16px' })} display:flex; align-items:center; justify-content:center; overflow:hidden; }
.${cls} .row { max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:pre; background:var(--w-row); border-radius:var(--w-radius); padding:var(--w-pad); text-shadow:0 1px 3px var(--w-shadow); animation:pop .25s ease-out; }
.${cls} .title { font-weight:800; opacity:.8; }
.${cls} .title::after { content:':'; }
.${cls} .name { font-weight:var(--w-weight); color:var(--w-accent); }
.${cls} .amount { font-variant-numeric:tabular-nums; }
${POP}`
      ),
    },
    {
      // No background: the name large, the title small above it.
      id: 'bigName',
      template: `<div className="${cls}">
  <div className="big" key=${key}>
    ${title('div')}
    <div className="name">${name}</div>
    ${amt('div')}
  </div>
</div>`,
      css: widgetCss(
        cls,
        '20px',
        `.${cls} { ${listVars({ '--w-row': '#00000000', '--w-weight': '800', '--w-shadow': '#000000cc', '--w-pad': '0px' })} display:flex; align-items:center; justify-content:center; text-align:center; overflow:hidden; }
.${cls} .big { max-width:100%; background:var(--w-row); border-radius:var(--w-radius); padding:var(--w-pad); text-shadow:0 1px 3px var(--w-shadow); animation:pop .3s ease-out; }
.${cls} .title { font-size:.7em; font-weight:700; text-transform:uppercase; letter-spacing:.08em; opacity:.9; }
.${cls} .name { font-size:1.6em; font-weight:var(--w-weight); color:var(--w-accent); text-shadow:0 2px 4px var(--w-shadow); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.${cls} .amount { font-variant-numeric:tabular-nums; }
${POP}`
      ),
    },
  ];
};

/** The newest entry of one kind; its amount only when it isn't 1 (a follow
 *  or a sub has none). */
export const LATEST_LOOKS: TemplatePreset[] = singleLooks(
  'latest',
  'last',
  `(last && last.amount !== 1 ? Math.round(last.amount * 100) / 100 : '')`
);

/** The #1 of a ranking with their total. */
export const TOP_ONE_LOOKS: TemplatePreset[] = singleLooks(
  'topone',
  '(top || [])[0]',
  `((top || [])[0] ? Math.round(top[0].total * 100) / 100 : '')`
);

// ── Ad break ──

export const AD_LOOKS: TemplatePreset[] = [
  {
    id: 'banner',
    template: `\${timer && timer.running ? html\`<div className="ad">
  <div className="message">\${message}</div>
  <\${Countdown} state=\${timer} className="clock" />
</div>\` : null}`,
    css: widgetCss(
      'ad',
      '32px',
      `.ad { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px; background:#000000b3; border-radius:12px; border:2px solid var(--w-accent); }
.ad .clock { font-weight:800; font-variant-numeric:tabular-nums; }`
    ),
  },
  {
    id: 'pill',
    template: `\${timer && timer.running ? html\`<div className="ad">
  <div className="pill">
    <span className="message">\${message}</span>
    <\${Countdown} state=\${timer} className="clock" />
  </div>
</div>\` : null}`,
    css: widgetCss(
      'ad',
      '32px',
      `.ad { display:flex; align-items:center; justify-content:center; }
.ad .pill { display:flex; align-items:center; gap:.5em; padding:.2em .3em .2em .8em; background:#000000b3; border-radius:999px; animation:pop .3s ease-out; }
.ad .message { font-size:.7em; font-weight:600; }
.ad .clock { font-weight:800; font-variant-numeric:tabular-nums; padding:0 .4em; background:var(--w-accent); border-radius:999px; }
${POP}`
    ),
  },
  {
    id: 'minimal',
    template: `\${timer && timer.running ? html\`<div className="ad">
  <span className="message">\${message}</span>
  <\${Countdown} state=\${timer} className="clock" />
</div>\` : null}`,
    css: widgetCss(
      'ad',
      '32px',
      `.ad { display:flex; align-items:center; justify-content:center; gap:.3em; text-shadow:0 0 4px #000, 0 2px 4px #000c; }
.ad .clock { font-weight:800; font-variant-numeric:tabular-nums; color:var(--w-accent); }`
    ),
  },
];
