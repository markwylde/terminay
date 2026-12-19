import { Banner } from '@terminay/design-system'

/** Why a library did not load, or what in it is not saved and why. */
export function LibraryErrors({
  noun,
  loadError,
  problems,
  refusal,
  onRetry,
}: Readonly<{
  noun: 'Macros' | 'Workflows'
  loadError: Error | null
  problems: readonly string[]
  refusal: string | undefined
  onRetry: (() => void) | undefined
}>) {
  return (
    <>
      {loadError ? <Banner role="alert" title={`${noun} could not be loaded`} detail={loadError.message} /> : null}
      {problems.length > 0 ? (
        <Banner role="alert" title="Not saved" detail={problems.join(' ')} data={{ 'data-macro-save-error': '' }} />
      ) : null}
      {refusal !== undefined ? (
        <Banner
          role="alert"
          title="Not saved"
          detail={refusal}
          {...(onRetry === undefined ? {} : { action: { label: 'Try again', onPress: onRetry } })}
          data={{ 'data-macro-save-error': '' }}
        />
      ) : null}
    </>
  )
}
