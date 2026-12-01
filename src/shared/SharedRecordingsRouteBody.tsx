import { Page } from '@terminay/design-system'
import type { ReactNode } from 'react'

export interface SharedRecordingsRouteBodyProps {
  readonly library: ReactNode
  readonly children: ReactNode
}

/** Host-neutral recordings route layout. Hosts provide recording data and
 * replay commands; this component owns the reusable library/detail frame:
 * the list beside its replay, or above it where the page is narrow. */
export function SharedRecordingsRouteBody({ library, children }: SharedRecordingsRouteBodyProps) {
  return (
    <Page panes label="Recordings" className="recordings-window-page">
      <div className="recordings-window" data-shared-route-body="recordings">
        {library}
        <div className="recordings-main">{children}</div>
      </div>
    </Page>
  )
}
