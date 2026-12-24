// Inside expect.poll, retry a pending filesystem operation only while its path is missing.
export async function ignoreMissing<T>(operation: () => Promise<T>): Promise<T | undefined> {
  try {
    return await operation()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}
