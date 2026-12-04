import path from 'node:path'

export function normalizeFileViewerPath(rawPath: string, homePath: string): string {
  const trimmedPath = rawPath.trim()

  if (trimmedPath === '~') {
    return homePath
  }

  if (trimmedPath.startsWith('~/') || trimmedPath.startsWith('~\\')) {
    return path.resolve(homePath, trimmedPath.slice(2))
  }

  return path.resolve(trimmedPath)
}

