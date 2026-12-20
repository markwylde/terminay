/**
 * Native chrome follows the device's appearance (ADR-0226). Electron's
 * `nativeTheme.themeSource` takes the setting itself, so native frames and
 * every document's `prefers-color-scheme` agree with what renderers show; the
 * colours Electron needs as values are chosen here.
 */
import type { AppearanceSetting } from '../src/types/settings';

export type NativeThemeLike = {
	themeSource: 'system' | 'light' | 'dark';
	readonly shouldUseDarkColors: boolean;
};

/** The Windows title-bar overlay, matched to the tab bar it sits over. */
export function titleBarOverlayColors(dark: boolean): {
	color: string;
	symbolColor: string;
} {
	return dark
		? { color: '#0f1823', symbolColor: '#9bb0c8' }
		: { color: '#e4e7ec', symbolColor: '#3d4552' };
}

/** The About window's ground before its document paints. */
export function aboutWindowBackground(dark: boolean): string {
	return dark ? '#0d1117' : '#f5f6f8';
}

/** A window's ground behind its page: the design system's app ground. */
export function windowBackground(dark: boolean): string {
	return dark ? '#0d1014' : '#eceef2';
}

/** Point native chrome at the appearance. Returns whether it changed. */
export function applyNativeAppearance(
	theme: NativeThemeLike,
	appearance: AppearanceSetting,
): boolean {
	if (theme.themeSource === appearance) return false;
	theme.themeSource = appearance;
	return true;
}
