/**
 * Where a shell profile came from, in words a person reads, or nothing.
 *
 * The catalogue carries the server's internal source id. It is never shown as
 * is: an id these words do not cover, and a source its section already names
 * (System default, Custom profiles), give nothing.
 */
const SOURCE_WORDS: Readonly<Record<string, string>> = Object.freeze({
	account: "Your account's shell",
	environment: 'From your SHELL setting',
	'etc-shells': 'Found in /etc/shells',
	fallback: 'Found in a standard location',
	powershell: 'Found in a standard location',
	comspec: 'Found in a standard location',
	'git-bash': 'Found in a standard location',
	wsl: 'Windows Subsystem for Linux',
	migrated: 'From your earlier shell settings',
});

export function shellProfileSourceLabel(source: string): string | undefined {
	return Object.hasOwn(SOURCE_WORDS, source) ? SOURCE_WORDS[source] : undefined;
}
