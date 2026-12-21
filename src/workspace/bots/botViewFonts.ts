import openSans400 from '@fontsource/open-sans/files/open-sans-latin-400-normal.woff2?inline';
import openSans600 from '@fontsource/open-sans/files/open-sans-latin-600-normal.woff2?inline';

/** Terminay's font for the kit, inline: a page a bot writes loads nothing. */
export const BOT_VIEW_FONTS =
	`@font-face{font-family:"Open Sans";font-weight:400;font-display:block;src:url(${openSans400}) format("woff2")}` +
	`@font-face{font-family:"Open Sans";font-weight:600;font-display:block;src:url(${openSans600}) format("woff2")}`;
