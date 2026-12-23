import { readFile, statfs } from 'node:fs/promises';
import os from 'node:os';
import type { ServerSummary, ServerSummaryUse } from '@terminay/protocol';
import {
	type CpuTimes,
	type MemoryReading,
	parseDarwinSysctlMemory,
	parseLinuxMeminfo,
	sumCpuTimes,
} from '../hostStats/parsers.js';
import { runHostQuery } from '../processObservation/hostQuery.js';

/** The host figures of a summary. */
export type HostUse = Pick<ServerSummary, 'cpu' | 'memory' | 'disk'>;

/** Where the figures come from. Each may fail or hang by itself. */
export interface HostUseSources {
	readonly cpu: () => CpuTimes | null;
	readonly memory: () => Promise<MemoryReading | null>;
	readonly disk: () => Promise<MemoryReading | null>;
}

export interface HostUseReaderOptions {
	readonly sources: HostUseSources;
	readonly now?: () => number;
	readonly wait?: (milliseconds: number) => Promise<void>;
}

/** Everyone who asks within this shares one reading. */
export const HOST_USE_SHARED_MS = 5_000;
/** A source that has not answered by then reads as unavailable. */
export const HOST_USE_TIMEOUT_MS = 2_000;
/** An older CPU reading would average over time nobody asked about. */
export const HOST_USE_CPU_BASELINE_MS = 60_000;
export const HOST_USE_CPU_SAMPLE_MS = 250;

/**
 * Reads the host only while someone asks, and holds no timer in between
 * (ADR-0028). A source that hangs is not asked again until it settles.
 */
export class HostUseReader {
	private readonly sources: HostUseSources;
	private readonly now: () => number;
	private readonly wait: (milliseconds: number) => Promise<void>;
	private readonly pending = new Set<'memory' | 'disk'>();
	private shared: { readonly at: number; readonly use: Promise<HostUse> } | undefined;
	private baseline: { readonly at: number; readonly times: CpuTimes } | undefined;

	constructor(options: HostUseReaderOptions) {
		this.sources = options.sources;
		this.now = options.now ?? (() => performance.now());
		this.wait = options.wait ?? oneShot;
	}

	read(): Promise<HostUse> {
		const at = this.now();
		if (this.shared === undefined || at - this.shared.at >= HOST_USE_SHARED_MS)
			this.shared = { at, use: this.measure() };
		return this.shared.use;
	}

	private async measure(): Promise<HostUse> {
		const [cpu, memory, disk] = await Promise.all([
			this.cpu(),
			this.bounded('memory'),
			this.bounded('disk'),
		]);
		return { cpu, memory, disk };
	}

	private async cpu(): Promise<number | null> {
		let before = this.baseline;
		if (
			before === undefined ||
			this.now() - before.at > HOST_USE_CPU_BASELINE_MS
		) {
			before = this.sampleCpu();
			if (before === undefined) return null;
			await this.wait(HOST_USE_CPU_SAMPLE_MS);
		}
		const after = this.sampleCpu();
		this.baseline = after;
		if (after === undefined) return null;
		const elapsed = after.times.total - before.times.total;
		// A core that came or went, or a clock that did not move, says nothing.
		if (elapsed <= 0 || after.times.cores !== before.times.cores) return null;
		const percent = Math.round(
			((after.times.busy - before.times.busy) / elapsed) * 100,
		);
		return Math.min(100, Math.max(0, percent));
	}

	private sampleCpu(): { at: number; times: CpuTimes } | undefined {
		try {
			const times = this.sources.cpu();
			return times === null ? undefined : { at: this.now(), times };
		} catch {
			return undefined;
		}
	}

	private async bounded(
		source: 'memory' | 'disk',
	): Promise<ServerSummaryUse | null> {
		if (this.pending.has(source)) return null;
		this.pending.add(source);
		const reading = Promise.resolve()
			.then(() => this.sources[source]())
			.then(wholeUse, () => null)
			.finally(() => this.pending.delete(source));
		return Promise.race([
			reading,
			this.wait(HOST_USE_TIMEOUT_MS).then(() => null),
		]);
	}
}

function wholeUse(reading: MemoryReading | null): ServerSummaryUse | null {
	if (reading === null) return null;
	const total = Math.round(reading.totalBytes);
	if (!Number.isSafeInteger(total) || total <= 0) return null;
	const used = Math.round(reading.usedBytes);
	if (!Number.isFinite(used)) return null;
	return { used: Math.min(total, Math.max(0, used)), total };
}

function oneShot(milliseconds: number): Promise<void> {
	return new Promise((resolve) => {
		// A one-shot deadline inside one answer, not a poll (ADR-0028).
		const timer = setTimeout(resolve, milliseconds);
		timer.unref?.();
	});
}

/** This host's own sources. `dataRoot` picks the volume; without one there is
 * no disk figure. */
export function createHostUseSources(
	dataRoot: string | undefined,
	platform: NodeJS.Platform = process.platform,
): HostUseSources {
	return {
		cpu: () => sumCpuTimes(os.cpus()),
		memory: () => readMemory(platform),
		disk: async () => {
			if (dataRoot === undefined) return null;
			const { bsize, blocks, bfree, bavail } = await statfs(dataRoot);
			// As `df` counts it: space only root may fill is neither used nor free.
			const usedBytes = Math.max(0, blocks - bfree) * bsize;
			return { usedBytes, totalBytes: usedBytes + bavail * bsize };
		},
	};
}

/** One file or one short tool. The live host stats reader also lists network
 * and disk counters, which on macOS starts `netstat` and `ioreg`. */
async function readMemory(
	platform: NodeJS.Platform,
): Promise<MemoryReading | null> {
	if (platform === 'linux')
		return parseLinuxMeminfo(await readFile('/proc/meminfo', 'utf8'));
	const totalBytes = os.totalmem();
	if (platform === 'darwin') {
		const { stdout } = await runHostQuery(
			'/usr/sbin/sysctl',
			[
				'-n',
				'hw.pagesize',
				'vm.page_free_count',
				'vm.page_speculative_count',
				'vm.page_purgeable_count',
				'vm.page_pageable_external_count',
			],
			{ timeout: HOST_USE_TIMEOUT_MS, maxBuffer: 64 * 1024 },
		);
		return parseDarwinSysctlMemory(stdout, totalBytes);
	}
	return { totalBytes, usedBytes: totalBytes - os.freemem() };
}
