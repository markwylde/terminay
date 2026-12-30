import assert from 'node:assert/strict';
import test from 'node:test';
import {
	MESSAGE_WORKFLOW_LIMIT,
	messageParts,
	messageWords,
} from '../dist/index.js';

const shape = (text) =>
	messageParts(text).map((part) =>
		part.kind === 'text' ? part.text.trim() : `[${part.id}]`,
	);

// @covers bot-workflows: A message shows a workflow
test('a tag becomes a workflow wherever it is, in every form', () => {
	assert.deepEqual(
		shape('Issue 1:\n<workflow id="wf-1">\nIssue 2:\n<workflow id="wf-2"/>\nDone.'),
		['Issue 1:', '[wf-1]', 'Issue 2:', '[wf-2]', 'Done.'],
	);
	assert.deepEqual(shape("<workflow id='wf-1'></workflow>"), ['[wf-1]']);
	assert.deepEqual(shape('in <WORKFLOW ID="wf-1" /> line'), ['in', '[wf-1]', 'line']);
	// An id no workflow has is still drawn, as one that is not available.
	assert.deepEqual(shape('<workflow id="../x y">'), ['[]']);
	assert.deepEqual(shape('plain <b>text</b>'), ['plain <b>text</b>']);
	assert.deepEqual(shape('<workflow title="x">'), ['<workflow title="x">']);
});

// @covers bot-workflows: A message shows a workflow
test('a tag in code stays as written, and only so many are drawn', () => {
	const tag = '<workflow id="wf-1">';
	for (const text of [
		`Use \`${tag}\` here`,
		`\`\`\`html\n${tag}\n\`\`\``,
		`~~~\n${tag}`,
	])
		assert.deepEqual(messageParts(text), [{ kind: 'text', text }]);
	// An unpaired backtick, or one closed only after a blank line, is no code.
	assert.deepEqual(shape(`a \` b ${tag}`), ['a ` b', '[wf-1]']);
	assert.deepEqual(shape(`a \` b\n\n${tag} \``).includes('[wf-1]'), true);
	const many = messageParts(`${tag}\n`.repeat(MESSAGE_WORKFLOW_LIMIT + 5));
	assert.equal(many.length, MESSAGE_WORKFLOW_LIMIT);
});

// @covers bot-workflows: The tag is never read out as text
test('a message in words has no tag', () => {
	assert.equal(messageWords('Working on it\n<workflow id="wf-1">'), 'Working on it');
	assert.equal(messageWords('<workflow id="wf-1">'), 'Workflow progress');
	assert.equal(messageWords('No tag'), 'No tag');
	assert.equal(messageWords('  \n'), '  \n');
});

test('terminal references keep their place beside workflows and ignore code and malformed ids', () => {
	const tag = '<terminal id="server-a:session:7@12345"/>';
	const workflow = '<workflow id="wf-1">';
	const parts = messageParts(`Before ${tag} between ${workflow} after`);
	assert.deepEqual(parts.map((part) => part.kind), ['text', 'terminal', 'text', 'workflow', 'text']);
	assert.deepEqual(parts[1].reference, { sessionId: 'server-a:session:7', createdAt: 12345 });
	assert.deepEqual(shape('Before <terminal id="invalid@9007199254740992"/> after'), [
		'Before <terminal id="invalid@9007199254740992"/> after',
	]);
	for (const text of [`\`${tag}\``, `\`\`\`html\n${tag}\n\`\`\``, `~~~\n${tag}`])
		assert.deepEqual(messageParts(text), [{ kind: 'text', text }]);
	const mixed = messageParts(`${tag}${workflow}`.repeat(25) + 'After');
	assert.equal(mixed.filter((part) => part.kind === 'terminal').length, 20);
	assert.equal(mixed.filter((part) => part.kind === 'workflow').length, 20);
	assert.deepEqual(mixed.at(-1), { kind: 'text', text: 'After' });
	assert.equal(messageWords(tag), 'Terminal link');
	assert.equal(messageWords(`Working on it ${tag}`), 'Working on it');
});
