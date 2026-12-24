import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkerRendererArtifact } from '../e2e/support/renderer-artifact.mjs';
import { buildUiBundleManifest } from './build-ui-bundle-manifest.mjs';

async function source(root, version) {
  await mkdir(join(root, 'assets'), { recursive: true });
  await writeFile(join(root, 'index.html'), '<script type="module" src="/assets/app.js"></script>');
  await writeFile(join(root, 'assets', 'app.js'), `export const version = ${version};`);
  await buildUiBundleManifest({ rootDirectory: root, serverVersion: '1.0.0' });
}

test('a worker detects replacement of its server UI by another valid bundle', async () => {
  const root = await mkdtemp(join(tmpdir(), 'terminay-worker-renderer-test-'));
  try {
    await source(root, 1);
    const worker = await createWorkerRendererArtifact(root);
    await worker.assertUnchanged();
    await source(root, 2);
    await assert.rejects(worker.assertUnchanged(), /server UI bundle changed/u);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a worker rejects corrupt server UI bytes at startup and shutdown', async () => {
  const root = await mkdtemp(join(tmpdir(), 'terminay-worker-renderer-corruption-'));
  try {
    await source(root, 1);
    const worker = await createWorkerRendererArtifact(root);
    await writeFile(join(root, 'assets', 'app.js'), 'corrupt');
    await assert.rejects(worker.assertUnchanged(), /size mismatch|hash mismatch/u);
    await assert.rejects(createWorkerRendererArtifact(root), /size mismatch|hash mismatch/u);
  } finally { await rm(root, { recursive: true, force: true }); }
});
