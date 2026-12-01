import { Banner } from '@terminay/design-system'

type FileConflictBannerProps = {
  onKeepLocal: () => void
  onReload: () => void
}

export function FileConflictBanner({ onKeepLocal, onReload }: FileConflictBannerProps) {
  return (
    <Banner
      role="alert"
      title="This file changed on disk while you had unsaved edits."
      action={{ label: 'Reload from disk', onPress: onReload }}
      second={{ label: 'Keep local edits', onPress: onKeepLocal }}
      data={{ 'data-file-conflict': 'true' }}
    />
  )
}
