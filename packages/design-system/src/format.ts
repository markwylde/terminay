/** Sizes and times, written one way (rule 45). */

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type TimeOptions = {
	/** Milliseconds since the epoch to count from. Defaults to now. */
	now?: number;
	/** IANA zone. Defaults to the device's. */
	timeZone?: string;
};

/** 512 B, 1.4 KB, 38 MB. One decimal below ten, none above. */
export function formatSize(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes < 0) return '';
	let value = bytes;
	let unit = 0;
	while (unit < UNITS.length - 1 && Math.round(value) >= 1024) {
		value /= 1024;
		unit += 1;
	}
	// 9.96 would round up to "10.0", so it is written without its decimal.
	const text =
		unit === 0 || value >= 9.95
			? String(Math.round(value))
			: String(Math.round(value * 10) / 10);
	return `${text} ${UNITS[unit]}`;
}

/** 42s, 4m 12s, 1h 20m, 2d 3h: at most two units. */
export function formatDuration(milliseconds: number): string {
	if (!Number.isFinite(milliseconds) || milliseconds < 0) return '';
	const seconds = Math.round(milliseconds / 1000);
	const parts: [number, string][] = [
		[Math.floor(seconds / 86_400), 'd'],
		[Math.floor(seconds / 3600) % 24, 'h'],
		[Math.floor(seconds / 60) % 60, 'm'],
		[seconds % 60, 's'],
	];
	const first = parts.findIndex(([value]) => value > 0);
	if (first === -1) return '0s';
	return parts
		.slice(first, first + 2)
		.filter(([value]) => value > 0)
		.map(([value, unit]) => `${value}${unit}`)
		.join(' ');
}

function year(time: number, timeZone?: string): string {
	return new Intl.DateTimeFormat('en-GB', { year: 'numeric', timeZone }).format(time);
}

function clock(time: number, timeZone?: string): string {
	return new Intl.DateTimeFormat('en-GB', {
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		timeZone,
	}).format(time);
}

/** 12:04, on the 24-hour clock: when something began today, such as an outage. */
export function formatClock(time: number, options: Pick<TimeOptions, 'timeZone'> = {}): string {
	if (!Number.isFinite(time)) return '';
	return clock(time, options.timeZone);
}

/** 12 Oct, or 12 Oct 2025 outside this year. */
export function formatDate(time: number, options: TimeOptions = {}): string {
	const { now = Date.now(), timeZone } = options;
	return new Intl.DateTimeFormat('en-GB', {
		day: 'numeric',
		month: 'short',
		...(year(time, timeZone) === year(now, timeZone) ? {} : { year: 'numeric' as const }),
		timeZone,
	})
		.format(time)
		.replace('Sept', 'Sep');
}

/** now, 4m, 13h, 6d ago, then 12 Oct. A time a little ahead is "now". */
export function formatAgo(time: number, options: TimeOptions = {}): string {
	if (!Number.isFinite(time)) return '';
	const { now = Date.now() } = options;
	const age = now - time;
	if (age < MINUTE) return age > -MINUTE ? 'now' : formatWhen(time, options);
	if (age < HOUR) return `${Math.floor(age / MINUTE)}m`;
	if (age < DAY) return `${Math.floor(age / HOUR)}h`;
	if (age < 7 * DAY) return `${Math.floor(age / DAY)}d ago`;
	return formatDate(time, options);
}

/** Days between two times as the reader's calendar counts them. */
function calendarDays(from: number, to: number, timeZone?: string): number {
	const day = (time: number) => {
		const parts = new Intl.DateTimeFormat('en-GB', {
			year: 'numeric',
			month: 'numeric',
			day: 'numeric',
			timeZone,
		}).formatToParts(time);
		const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
		return Date.UTC(read('year'), read('month') - 1, read('day'));
	};
	return Math.round((day(to) - day(from)) / DAY);
}

/** Today 06:00, Mon 09:00, then 1 Dec 08:00. */
export function formatWhen(time: number, options: TimeOptions = {}): string {
	if (!Number.isFinite(time)) return '';
	const { now = Date.now(), timeZone } = options;
	const days = calendarDays(now, time, timeZone);
	const day =
		days === 0
			? 'Today'
			: days > 0 && days < 7
				? new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone }).format(time)
				: formatDate(time, options);
	return `${day} ${clock(time, timeZone)}`;
}

/** The full date and time, for a detail. Names its zone when it is not the device's. */
export function formatFull(time: number, options: TimeOptions = {}): string {
	if (!Number.isFinite(time)) return '';
	const { timeZone } = options;
	const device = new Intl.DateTimeFormat().resolvedOptions().timeZone;
	return new Intl.DateTimeFormat('en-GB', {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23',
		timeZone,
		...(timeZone && timeZone !== device ? { timeZoneName: 'short' as const } : {}),
	}).format(time);
}

/** Cuts a path at its start so the file name stays (rule 47). */
export function cutPath(path: string, length: number): string {
	if (path.length <= length) return path;
	const parts = path.split('/');
	let kept = parts.pop() ?? '';
	while (parts.length > 0) {
		const next = `${parts.at(-1)}/${kept}`;
		if (next.length + 2 > length) break;
		kept = next;
		parts.pop();
	}
	return `…/${kept}`;
}
