import assert from 'node:assert/strict';
import test from 'node:test';
import {
	hasTerminalControlCharacters,
	isTerminalClipboardRefusal,
	isTerminalPathQuoting,
	quoteTerminalPath,
	terminalPathQuotingForShell,
	terminalPathQuotingOrPosix,
} from '../dist/index.js';

test('shells are classified by executable name on any host', () => {
	assert.equal(terminalPathQuotingForShell('C:\\Windows\\System32\\CMD.EXE'), 'cmd');
	assert.equal(terminalPathQuotingForShell('cmd'), 'cmd');
	assert.equal(terminalPathQuotingForShell('pwsh'), 'powershell');
	assert.equal(
		terminalPathQuotingForShell('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'),
		'powershell',
	);
	assert.equal(terminalPathQuotingForShell('/opt/homebrew/bin/fish'), 'fish');
	assert.equal(terminalPathQuotingForShell('/bin/zsh'), 'posix');
	assert.equal(terminalPathQuotingForShell('C:\\Program Files\\Git\\bin\\bash.exe'), 'posix');
	assert.equal(terminalPathQuotingForShell('/usr/bin/nu'), 'posix');
});

test('a WSL launch is classified by the shell it runs inside', () => {
	assert.equal(terminalPathQuotingForShell('C:\\Windows\\System32\\wsl.exe', ['--distribution', 'Ubuntu']), 'posix');
	assert.equal(
		terminalPathQuotingForShell('wsl.exe', ['--distribution', 'Ubuntu', '--exec', '/usr/bin/fish']),
		'fish',
	);
	assert.equal(terminalPathQuotingForShell('wsl.exe', ['-d', 'Ubuntu', '-e', 'fish']), 'fish');
	assert.equal(terminalPathQuotingForShell('wsl.exe', ['--exec', 'wsl.exe']), 'posix');
});

test('posix quoting', () => {
	assert.equal(quoteTerminalPath("/home/sam/Bob's file.txt", 'posix'), "'/home/sam/Bob'\\''s file.txt'");
	assert.equal(quoteTerminalPath('', 'posix'), "''");
});

test('fish quoting escapes backslashes and single quotes', () => {
	assert.equal(quoteTerminalPath('/tmp/odd\\', 'fish'), "'/tmp/odd\\\\'");
	assert.equal(quoteTerminalPath("/tmp/Bob's", 'fish'), "'/tmp/Bob\\'s'");
	assert.equal(quoteTerminalPath('', 'fish'), "''");
});

test('powershell quoting doubles every single-quote character', () => {
	assert.equal(
		quoteTerminalPath("C:\\Users\\Sam O'Brien\\notes.txt", 'powershell'),
		"'C:\\Users\\Sam O''Brien\\notes.txt'",
	);
	assert.equal(
		quoteTerminalPath('a\u2018b\u2019c\u201ad\u201be', 'powershell'),
		"'a\u2018\u2018b\u2019\u2019c\u201a\u201ad\u201b\u201be'",
	);
	assert.equal(quoteTerminalPath('C:\\Users\\Sam Lee\\', 'powershell'), "'C:\\Users\\Sam Lee\\'");
	assert.equal(quoteTerminalPath('', 'powershell'), "''");
});

test('cmd quoting uses double quotes and doubles a trailing backslash run', () => {
	assert.equal(quoteTerminalPath('C:\\Users\\Sam Lee\\notes.txt', 'cmd'), '"C:\\Users\\Sam Lee\\notes.txt"');
	assert.equal(quoteTerminalPath('C:\\', 'cmd'), '"C:\\\\"');
	assert.equal(quoteTerminalPath('C:\\Users\\Sam Lee\\\\', 'cmd'), '"C:\\Users\\Sam Lee\\\\\\\\"');
	assert.equal(quoteTerminalPath('', 'cmd'), '""');
});

test('cmd quoting removes characters that could end the quoting or the line', () => {
	assert.equal(quoteTerminalPath('a\\b" & calc & "', 'cmd'), '"a\\b & calc & "');
	assert.equal(quoteTerminalPath('a\r\nb\u0007', 'cmd'), '"ab"');
});

test('an unknown or missing quoting is posix', () => {
	assert.equal(isTerminalPathQuoting('cmd'), true);
	assert.equal(isTerminalPathQuoting('nushell'), false);
	assert.equal(isTerminalPathQuoting(undefined), false);
	assert.equal(terminalPathQuotingOrPosix('nushell'), 'posix');
	assert.equal(terminalPathQuotingOrPosix(undefined), 'posix');
	assert.equal(terminalPathQuotingOrPosix('fish'), 'fish');
});

test('a C0 control character or DEL marks a path that is never inserted', () => {
	for (let code = 0; code <= 0x1f; code += 1) {
		assert.equal(hasTerminalControlCharacters(`/a${String.fromCharCode(code)}b`), true, `U+${code.toString(16)}`);
	}
	assert.equal(hasTerminalControlCharacters('/a\u007fb'), true);
	assert.equal(hasTerminalControlCharacters("/repo/caf\u00e9 it's \u0085"), false);
	assert.equal(hasTerminalControlCharacters('C:\\repo\\a b'), false);
});

test('a clipboard refusal is told apart from text and other results', () => {
	assert.equal(isTerminalClipboardRefusal({ kind: 'refused' }), true);
	assert.equal(isTerminalClipboardRefusal('refused'), false);
	assert.equal(isTerminalClipboardRefusal({ kind: 'text', text: 'x' }), false);
	assert.equal(isTerminalClipboardRefusal(null), false);
});
