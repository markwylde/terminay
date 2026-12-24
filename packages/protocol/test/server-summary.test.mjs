import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
	parseServerSummary,
	SERVER_SUMMARY_NAME_MAX,
	serverSummaryName,
} from '../dist/index.js';

// terminay.com keeps an identical copy and runs its own checker over it.
const vectors = JSON.parse(
	await readFile(
		new URL('./fixtures/server-summary-vectors.json', import.meta.url),
		'utf8',
	),
);

// @covers server-summaries: A client checks a summary before using it
test('accepted summaries read as expected', () => {
	for (const { name, summary, parsed } of vectors.accepted)
		assert.deepEqual(parseServerSummary(summary), parsed, name);
});

// @covers server-summaries: A client checks a summary before using it
test('one wrong part refuses the whole summary', () => {
	for (const { name, summary } of vectors.refused)
		assert.throws(() => parseServerSummary(summary), TypeError, name);
});

test('a negative zero reads as zero', () => {
	const [{ summary }] = vectors.accepted;
	const parsed = parseServerSummary({ ...summary, cpu: JSON.parse('-0') });
	assert.equal(Object.is(parsed.cpu, 0), true);
});

test('a name is cut by character and never empty', () => {
	assert.equal([...serverSummaryName('é'.repeat(90))].length, SERVER_SUMMARY_NAME_MAX);
	assert.equal(serverSummaryName('\u0007'), 'Bot');
});
