// Draws the proposed notification row from the real tokens and Lucide icons.
// node openspec/changes/archive/2026-12-19-notification-categories/mockup/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as L from 'lucide-react';
const here = new URL('./', import.meta.url);
const tokens = readFileSync(new URL('../../../../packages/design-system/src/styles.css', here), 'utf8');
const icon = (of, size = 18) => renderToStaticMarkup(h(of, { size, 'aria-hidden': true }));
const CATS = {
	agent: [L.Bot, 'Agent', 'An agent finished, is waiting or is blocked'],
	bot: [L.MessageSquare, 'Bot', 'A Terminay bot posted'],
	terminal: [L.SquareTerminal, 'Terminal', 'A command finished, or a bell rang'],
	run: [L.Workflow, 'Run', 'CI, a build or an automation'],
	update: [L.CircleArrowUp, 'Update', 'A server upgrade ended'],
	file: [L.FileDown, 'File', 'A file was saved'],
	info: [L.Info, 'Info', 'Anything sent without a category'],
	success: [L.CircleCheck, 'Success', 'Sent as a success'],
	warning: [L.TriangleAlert, 'Warning', 'Sent as a warning'],
	error: [L.CircleX, 'Error', 'Sent as an error'],
};
const ROWS = [
	['bot', 'accent', 'New message', '<i class="av">T</i>Terminay', '#1332: PR #1373 merged (6f64e06f); merged comment posted. The coding terminal was told to archive the change.', '7m', 1],
	['agent', 'bad', 'Agent is waiting for you', 'Fix login · terminay', '', '8m'],
	['agent', 'bad', 'Agent is blocked', 'Upgrade deps · terminay', '', '8m'],
	['run', 'good', 'CI passed', 'deploy', 'PR #1373: 23 checks passed', '9m'],
	['warning', 'warn', 'Disk almost full', 'deploy', '4 GB left on /var/lib', '10m'],
	['error', 'bad', 'Deploy failed', 'deploy', 'The smoke tests could not reach api.internal after four attempts, so it was rolled back.', '10m', 1],
	['terminal', 'bad', 'Terminal needs attention', 'ssh prod · terminay', '', '11m'],
	['agent', 'good', 'Agent finished', 'Terminay bot progress widget · terminay', '', '12m'],
	['terminal', 'good', 'Command finished', 'npm test · terminay', '', '14m'],
	['update', 'bad', 'Server upgrade failed', 'Studio', 'Still on 2.14.0. The download did not match its checksum.', '20m', 1],
	['update', 'good', 'Server upgraded', 'Studio', 'Now on 2.15.0', '30m'],
	['file', 'calm', 'File saved', 'xclio-rack-3d.html', '', '40m', 1],
];
const row = ([cat, tone, title, source, body, age, more], layout) => {
	const detail = layout === 'b'
		? `<div class="d">${body || source.split(' · ')[0]}</div><div class="d q">${body ? source : source.split(' · ')[1] ?? '&nbsp;'}</div>`
		: `<div class="d">${source}${body ? ` · ${body}` : ''}</div>`;
	return `<div class="n ${layout}"><span class="m ${tone}" title="${CATS[cat][1]}">${icon(CATS[cat][0])}</span><div class="t"><div class="h"><b>${title}</b><span class="q">${age}</span></div>${detail}</div><span class="x">${more ? icon(L.Ellipsis, 16) : ''}</span><span class="x">${icon(L.X, 16)}</span></div>`;
};
const list = (layout, rows) => `<div class="pop"><div class="hd"><b>Notifications</b><span>Clear all</span></div>${rows.map((r) => row(r, layout)).join('')}</div>`;
const legend = `<div class="pop lg">${Object.entries(CATS).map(([key, [of, name, when]]) => `<div class="n a"><span class="m ${{ success: 'good', warning: 'warn', error: 'bad', bot: 'accent', info: 'accent' }[key] ?? 'calm'}">${icon(of)}</span><div class="t"><div class="h"><b>${name}</b></div><div class="d">${when}</div></div></div>`).join('')}</div>`;
const tones = '<p class="tones"><span class="good">● finished well</span><span class="bad">● needs you, or failed</span><span class="warn">● warning</span><span class="accent">● news to read</span><span class="calm">● for the record</span></p>';
const css = `body{margin:0;background:var(--tds-page);color:var(--tds-text);font:14px/1.35 var(--tds-font)}
.sheet{display:flex;gap:32px;padding:24px;align-items:flex-start}.col{width:376px;flex:none}h2{font-size:15px;margin:0 0 4px;color:var(--tds-strong)}p{margin:0 0 12px;font-size:12px;color:var(--tds-second);min-height:32px}
.pop{background:var(--tds-overlay);border:1px solid var(--tds-overlay-edge);border-radius:10px;overflow:hidden;padding-bottom:4px}
.hd{display:flex;justify-content:space-between;padding:12px 16px 8px;color:var(--tds-strong)}.hd span{font-size:12px;color:var(--tds-second)}
.n{box-sizing:border-box;display:flex;align-items:center;gap:8px;padding:0 8px 0 16px;height:52px;border-top:1px solid var(--tds-overlay-line)}.n.b{height:72px}
.m{flex:none;width:20px;display:flex;align-self:flex-start;margin-top:9px}.t{flex:1;min-width:0}.h{display:flex;gap:8px;align-items:baseline}.h b{flex:1;min-width:0;color:var(--tds-strong);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.d{font-size:12px;color:var(--tds-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.q{font-size:12px;color:var(--tds-second)}.x{flex:none;width:24px;display:flex;justify-content:center;color:var(--tds-second)}
.av{display:inline-flex;width:14px;height:14px;border-radius:50%;background:#e8923a;color:#1a1c20;font:700 9px/14px var(--tds-font);justify-content:center;margin-right:4px}
.good{color:var(--tds-done)}.bad{color:var(--tds-failed)}.warn{color:var(--tds-working)}.accent{color:var(--tds-accent)}.calm{color:var(--tds-second)}.tones{display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:12px}
body.phone .n.a{height:60px}body.phone .x{width:44px}body.phone .n{padding-right:0}body.phone .x:empty{display:none}body.phone .pop{border-radius:10px 10px 0 0;border-inline:0}`;
const page = (cls, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Proposed notifications</title><style>${tokens}\n${css}</style><body class="${cls}">${body}</body></html>`;
writeFileSync(new URL('proposed.html', here), page('', `<div class="sheet"><div class="col"><h2>A. Two lines, 52px (recommended)</h2><p>What happened and when, then who and what. Long text is cut; More opens it.</p>${list('a', ROWS)}</div><div class="col"><h2>B. Three lines, 72px</h2><p>The message gets its own line. Rows with little to say keep the same height.</p>${list('b', ROWS.slice(0, 9))}</div><div class="col"><h2>Categories</h2><p>The icon says what it is about. Its colour says how it went.</p>${legend}${tones}</div></div>`));
writeFileSync(new URL('proposed-phone.html', here), page('phone', list('a', ROWS)));
