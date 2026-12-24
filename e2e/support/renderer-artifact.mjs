import { validateRendererArtifact } from '../../scripts/immutable-renderer-artifact.mjs';

// Docker isolates the build from host rebuilds. Verify the actual application
// tree at both ends of the worker, including replacement by another valid build.
export async function createWorkerRendererArtifact(rootDirectory) {
  const { fingerprint } = await validateRendererArtifact(rootDirectory);
  return {
    async assertUnchanged() {
      const current = await validateRendererArtifact(rootDirectory);
      if (current.fingerprint !== fingerprint) {
        throw new Error('server UI bundle changed during the worker run');
      }
    },
  };
}
