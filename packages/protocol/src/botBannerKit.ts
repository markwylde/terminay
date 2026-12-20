/**
 * The banner kit (bot-banner): Terminay's look, built into every banner page
 * ahead of the bot's own CSS, and the guide that tells the bot how to use it.
 * Every client that draws a banner loads the same kit, so a page written with
 * it looks the same, and like Terminay, wherever it is shown.
 */

/**
 * The design tokens the host sets on a banner page's root, resolved from its
 * own theme. The kit carries a default for each, used until the host answers.
 */
export const BOT_BANNER_TOKENS = Object.freeze([
	'--tds-page',
	'--tds-row',
	'--tds-line',
	'--tds-text',
	'--tds-strong',
	'--tds-second',
	'--tds-link',
	'--tds-accent',
	'--tds-primary',
	'--tds-on-primary',
	'--tds-hover',
	'--tds-selected',
	'--tds-field-line',
	'--tds-working',
	'--tds-failed',
	'--tds-done',
	'--tds-error-text',
	'--tds-font',
	'--tds-mono',
	'--tds-size-small',
	'--tds-size-body',
	'--tds-size-title',
	'--tds-size-head',
	'--tds-radius',
	'--tds-hit',
	'--tds-g',
] as const);

/** The classes the kit styles; the guide names each of them. */
export const BOT_BANNER_KIT_CLASSES = Object.freeze([
	't-head',
	't-tiles',
	't-tile',
	't-label',
	't-value',
	't-meta',
	't-actions',
	't-cols',
	't-card',
	't-list',
	't-row',
	't-end',
	't-dot',
	't-bar',
	't-primary',
	't-quiet',
] as const);

const TONES = 'good:--tds-done,warn:--tds-working,bad:--tds-failed,info:--tds-accent,muted:--tds-second'
	.split(',')
	.map((pair) => pair.split(':') as [string, string]);

/**
 * Every rule is wrapped in `:where()`, so it weighs nothing: any rule the
 * bot writes wins over it. The page is painted in the banner's card colour,
 * and its body is padded to the edge the
 * banner's strip uses, so the page lines up with the chat under it.
 *
 * The root's values are the dark set, used until the host answers. The host
 * then sets every token in `BOT_BANNER_TOKENS` to the user's appearance, and
 * the colour scheme with them, on the root's own style, and sets them again
 * whenever the appearance changes.
 */
export const BOT_BANNER_KIT_CSS = [
	':root{color-scheme:dark;--tds-page:#1a1c20;--tds-row:#1f2227;--tds-line:#2a2e35;--tds-text:#dce2f0;--tds-strong:#f2f5fb;--tds-second:#9aa2b0;--tds-link:#a9c8ff;--tds-accent:#78aaff;--tds-primary:#2563eb;--tds-on-primary:#fff;--tds-hover:#24282f;--tds-selected:#2b3038;--tds-field-line:#6b7482;--tds-working:#e8b931;--tds-failed:#ee6258;--tds-done:#45c874;--tds-error-text:#ff9a91;--tds-font:"Open Sans","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;--tds-mono:ui-monospace,Menlo,Consolas,monospace;--tds-size-small:.75rem;--tds-size-body:.875rem;--tds-size-title:1rem;--tds-size-head:1.25rem;--tds-radius:6px;--tds-hit:32px;--tds-g:24px}',
	// The root is painted in the banner's card colour: a frame whose page is
	// dark paints its own dark canvas otherwise, a shade off the strip's.
	':where(html){background:var(--tds-row)}',
	':where(*,*::before,*::after){box-sizing:border-box}',
	':where(body){margin:0;padding:2px var(--tds-g) 16px;font:var(--tds-size-body)/1.45 var(--tds-font);color:var(--tds-text);background:transparent;-webkit-font-smoothing:antialiased}',
	':where(h1,h2,h3,h4,p,ul,ol,figure,blockquote){margin:0}',
	':where(h1){font-size:var(--tds-size-head);font-weight:600;line-height:1.3;color:var(--tds-strong)}',
	':where(h2,h3){font-size:var(--tds-size-title);font-weight:600;line-height:1.35;color:var(--tds-strong)}',
	':where(h4,b,strong){font-weight:600;color:var(--tds-strong)}',
	':where(small){font-size:var(--tds-size-small);color:var(--tds-second)}',
	':where(a){color:var(--tds-link);text-decoration:none}',
	':where(a:hover){text-decoration:underline}',
	':where(code,kbd,pre){font-family:var(--tds-mono);font-size:var(--tds-size-small)}',
	':where(hr){margin:12px 0;border:0;border-top:1px solid var(--tds-line)}',
	':where(table){width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}',
	':where(th){padding:0 12px 4px 0;font-size:var(--tds-size-small);font-weight:400;text-align:left;color:var(--tds-second)}',
	':where(td){padding:6px 12px 6px 0;border-top:1px solid var(--tds-line);vertical-align:baseline}',
	':where(button){display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:var(--tds-hit);padding:4px 12px;border:1px solid var(--tds-field-line);border-radius:var(--tds-radius);background:transparent;color:var(--tds-text);font:inherit;font-size:var(--tds-size-body);white-space:nowrap;cursor:pointer;transition:background-color 120ms}',
	':where(button:hover){background:var(--tds-hover)}',
	':where(button:focus-visible){outline:2px solid var(--tds-accent);outline-offset:1px}',
	':where(button.t-primary){border-color:transparent;background:var(--tds-primary);color:var(--tds-on-primary);font-weight:600}',
	':where(button.t-primary:hover){background:color-mix(in srgb,var(--tds-primary) 85%,#000)}',
	':where(button.t-quiet){min-height:0;padding-inline:0;border:0;background:none;color:var(--tds-link);font-weight:600}',
	':where(button.t-quiet:hover){background:none;text-decoration:underline}',
	':where(button:disabled){opacity:.5;cursor:default}',
	':where(.t-head){display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 16px;margin-bottom:10px}',
	':where(.t-head>:first-child){flex:1 1 auto;min-width:0}',
	// Tiles share one bordered strip; each draws the line on its left and top,
	// and the strip clips the lines of the first column and row.
	':where(.t-tiles){display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));overflow:hidden;border:1px solid var(--tds-line);border-radius:var(--tds-radius)}',
	':where(.t-tile){display:flex;flex-direction:column;gap:4px;min-width:0;padding:10px 14px 12px;box-shadow:-1px -1px 0 var(--tds-line)}',
	':where(.t-label){overflow:hidden;font-size:var(--tds-size-small);color:var(--tds-second);text-overflow:ellipsis;white-space:nowrap}',
	':where(.t-value){font-size:var(--tds-size-head);font-weight:600;line-height:1.25;color:var(--tds-strong);font-variant-numeric:tabular-nums}',
	':where(.t-meta){font-size:var(--tds-size-small);color:var(--tds-second)}',
	':where(.t-actions){display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:auto;padding-top:8px}',
	':where(.t-cols){display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px 24px}',
	':where(.t-card){min-width:0;padding:10px 14px 12px;border:1px solid var(--tds-line);border-radius:var(--tds-radius)}',
	':where(.t-list){margin:0;padding:0;list-style:none}',
	':where(.t-list>li){display:flex;align-items:baseline;gap:4px 12px;min-width:0;padding:6px 0;border-top:1px solid var(--tds-line)}',
	':where(.t-list>li:first-child){padding-top:2px;border-top:0}',
	':where(.t-row){display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;min-width:0}',
	':where(.t-end){margin-left:auto;white-space:nowrap}',
	':where(.t-dot){display:inline-block;flex:none;width:8px;height:8px;border-radius:50%;background:currentColor}',
	':where(.t-bar){height:4px;margin-top:4px;overflow:hidden;border-radius:2px;background:var(--tds-line)}',
	':where(.t-bar>span){display:block;height:100%;border-radius:inherit;background:var(--tds-accent)}',
	':where(.t-bar>span[data-tone]){background:currentColor}',
	...TONES.map(([tone, token]) => `:where([data-tone="${tone}"]){color:var(${token})}`),
	':where(.t-dot:not([data-tone])){color:var(--tds-second)}',
].join('');

/**
 * How to make a banner look like part of Terminay. A bot reads it with
 * `banner_get` and `part: "guide"`; it fits one tool response.
 */
export const BOT_BANNER_GUIDE = `Banner style guide

Your page is a band across the top of your chat, on Terminay's card colour, under a strip that says when it was updated and lets the user collapse it. Make it look like part of Terminay, not a web page: the kit below is already loaded, ahead of your own CSS.

TOKENS (CSS variables set to the user's theme)
--tds-text body text; --tds-strong headings and values; --tds-second labels and detail; --tds-line borders; --tds-row the band; --tds-hover; --tds-accent; --tds-link; --tds-primary and --tds-on-primary (the filled button); --tds-done good, --tds-working warn, --tds-failed bad; --tds-font, --tds-mono; --tds-size-small 12px, --tds-size-body 14px, --tds-size-title 16px, --tds-size-head 20px; --tds-radius; --tds-hit (button height); --tds-g (the left and right edge).

ELEMENTS ALREADY STYLED
body (on the band's colour, padded to the edge the chat uses, Terminay's font), h1 to h4, p, small, a, code, hr, table, and button (an outlined Terminay button).

CLASSES
.t-head: a title row. Its first child grows; the rest end on the right (a time, a count, a button).
.t-tiles > .t-tile: tiles in one bordered strip, divided by lines; they reflow on a narrow page. In a tile:
  .t-label small secondary text; .t-value a big number or short word; .t-meta small detail;
  .t-actions buttons, kept at the tile's foot.
.t-cols: columns with no borders. .t-card: one bordered box.
.t-list > li: rows divided by lines; put .t-end on what ends the row (a time, a price).
.t-row: things in a line. .t-dot: a status dot. .t-bar > span style="width:40%": a progress bar.
data-tone="good|warn|bad|info|muted" colours any element, a .t-dot and a .t-bar's span.
button.t-primary: the filled button, for the one main action. button.t-quiet: a button that reads as a link.

RULES
- Use the tokens and the kit. No colours, fonts or sizes of your own, except in a chart. No gradients, shadows, emoji or pictures standing in for words.
- Never set the body's background, margin or padding: the page's edge lines up with the chat's.
- Lead with what changes: the next thing, a count, a status. Short labels in sentence case. No greeting, and no heading that repeats your name.
- Aim for 120 to 220 px. The banner grows to fit, up to 400 px (300 px under 600 px wide), and anything taller is cut off. Never size the page to the frame (100vh, height:100%) or stretch tiles to fill it.
- At most one button.t-primary. A button names its verb and its object ("Solve #879") and calls terminay.act.
- Times and numbers stay short: "07:42", "in 12 min", "4 days", "£38.40".
- Under 600 px the page is a phone's: the tiles fall into one column, so show fewer of them.

EXAMPLE
<div class="t-head"><h2>Issues in flight</h2><span class="t-meta">Next check 07:42</span></div>
<div class="t-tiles">
  <div class="t-tile">
    <span class="t-label">#879 · Settings row clipping</span>
    <span class="t-row"><i class="t-dot" data-tone="info"></i>Ready to solve</span>
    <div class="t-actions"><button class="t-primary" onclick="terminay.act('solve',{issue:'879'})">Solve #879</button></div>
  </div>
  <div class="t-tile">
    <span class="t-label">#885 · Card corners</span>
    <span class="t-row"><i class="t-dot" data-tone="warn"></i>CI running</span>
    <div class="t-bar"><span data-tone="warn" style="width:60%"></span></div>
  </div>
</div>`;
