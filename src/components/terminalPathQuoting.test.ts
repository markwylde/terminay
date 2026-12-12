import assert from 'node:assert/strict'
import test from 'node:test'
import { escapeTerminalPathForShell, getTerminalDropText, uploadTerminalDropFiles } from './terminalDropInteraction.ts'

/**
 * How cmd.exe hands a typed line to a program (MSVC `argv` rules): whitespace
 * outside double quotes separates arguments and a double quote toggles
 * quoting. 2n backslashes before a quote are n backslashes and the quote
 * toggles; 2n+1 are n backslashes and a literal quote; backslashes before
 * anything else are literal. A single quote is an ordinary character.
 */
function cmdArguments(line: string): string[] {
	const args: string[] = []
	const characters = Array.from(line)
	let current = ''
	let quoted = false
	let started = false
	for (let index = 0; index < characters.length; index += 1) {
		const character = characters[index] as string
		if (character === '\\') {
			let count = 0
			while (characters[index] === '\\') {
				count += 1
				index += 1
			}
			started = true
			if (characters[index] === '"') {
				current += '\\'.repeat(Math.floor(count / 2))
				if (count % 2 === 1) current += '"'
				else quoted = !quoted
			} else {
				current += '\\'.repeat(count)
				index -= 1
			}
		} else if (character === '"') {
			quoted = !quoted
			started = true
		} else if (!quoted && /\s/u.test(character)) {
			if (started) args.push(current)
			current = ''
			started = false
		} else {
			current += character
			started = true
		}
	}
	assert.equal(quoted, false, `unterminated double quote in ${line}`)
	if (started) args.push(current)
	return args
}

const POWERSHELL_SINGLE_QUOTES = new Set(["'", '\u2018', '\u2019', '\u201a', '\u201b'])

/**
 * How PowerShell reads verbatim arguments: a single-quoted string is literal,
 * a doubled single quote inside it is one quote (any of PowerShell's single
 * quote characters counts), and whitespace outside quotes separates arguments.
 */
function powershellArguments(line: string): string[] {
	const args: string[] = []
	const characters = Array.from(line)
	let current = ''
	let started = false
	for (let index = 0; index < characters.length; index += 1) {
		const character = characters[index] as string
		if (POWERSHELL_SINGLE_QUOTES.has(character)) {
			started = true
			index += 1
			for (;;) {
				assert.ok(index < characters.length, `unterminated single quote in ${line}`)
				const inner = characters[index] as string
				if (POWERSHELL_SINGLE_QUOTES.has(inner)) {
					const next = characters[index + 1]
					if (next !== undefined && POWERSHELL_SINGLE_QUOTES.has(next)) {
						current += inner
						index += 2
						continue
					}
					break
				}
				current += inner
				index += 1
			}
		} else if (/\s/u.test(character)) {
			if (started) args.push(current)
			current = ''
			started = false
		} else {
			current += character
			started = true
		}
	}
	if (started) args.push(current)
	return args
}

// @covers terminal-workspace: Inserted paths are quoted for the terminal's shell
test('a pasted Windows path with spaces stays one cmd.exe argument', () => {
	const path = 'C:\\Users\\Sam Lee\\My Documents\\notes.txt'
	assert.deepEqual(cmdArguments(escapeTerminalPathForShell(path, 'cmd')), [path])
})

test('a pasted Windows path with an apostrophe stays one PowerShell argument', () => {
	const path = "C:\\Users\\Sam O'Brien\\notes.txt"
	assert.deepEqual(powershellArguments(escapeTerminalPathForShell(path, 'powershell')), [path])
})

test('a pasted Windows folder path ending in a backslash stays one cmd.exe argument', () => {
	for (const path of ['C:\\', 'C:\\Users\\Sam Lee\\']) {
		assert.deepEqual(cmdArguments(escapeTerminalPathForShell(path, 'cmd')), [path])
	}
})

test('dropped text cannot close cmd.exe quoting', () => {
	assert.deepEqual(cmdArguments(escapeTerminalPathForShell('a\\b" & calc & "', 'cmd')), ['a\\b & calc & '])
})

test('a curly apostrophe stays inside one PowerShell argument', () => {
	const path = 'C:\\Users\\Sam O\u2019Brien\\notes.txt'
	assert.deepEqual(powershellArguments(escapeTerminalPathForShell(path, 'powershell')), [path])
})

// @covers terminal-workspace: Inserted paths are quoted for the terminal's shell
test('several dropped paths are each quoted for the terminal and separated by one space', () => {
	const paths = ['C:\\a b\\one.txt', 'C:\\c d\\two.txt']
	const text = getTerminalDropText(
		{ types: ['Files'], files: paths, getData: () => '' },
		(file) => file as string,
		'cmd',
	)
	assert.equal(text, '"C:\\a b\\one.txt" "C:\\c d\\two.txt"')
	assert.deepEqual(cmdArguments(text ?? ''), paths)
})

test('POSIX quoting is the default', () => {
	assert.equal(escapeTerminalPathForShell("/home/sam/Bob's file.txt"), "'/home/sam/Bob'\\''s file.txt'")
})

test('a file-tree drag and a dropped path as text are quoted for the terminal', () => {
	const drop = (type: string, value: string) => ({
		types: [type],
		files: [],
		getData: (format: string) => (format === type ? value : ''),
	})
	assert.equal(
		getTerminalDropText(drop('terminay/path', "C:\\Sam O'Brien\\a.txt"), undefined, 'powershell'),
		"'C:\\Sam O''Brien\\a.txt'",
	)
	assert.equal(
		getTerminalDropText(drop('text/plain', 'C:\\Sam Lee\\a.txt'), undefined, 'cmd'),
		'"C:\\Sam Lee\\a.txt"',
	)
})

test('uploaded server paths are quoted for the terminal', async () => {
	const file = { name: 'a b.txt', size: 1, slice: () => ({ arrayBuffer: async () => new ArrayBuffer(1) }) }
	const text = await uploadTerminalDropFiles([file], async () => ['C:\\Temp\\terminay-drops\\x\\a b.txt'], 'cmd')
	assert.equal(text, '"C:\\Temp\\terminay-drops\\x\\a b.txt"')
})
