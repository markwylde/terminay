import { MenuButton } from '@terminay/design-system'
import type { FileViewerMode } from '../../types/fileViewer'

type FileModeSwitcherProps = {
  activeMode: FileViewerMode
  /** Views drawn as tabs but not selectable, with the reason each is closed. */
  disabledReasons?: Partial<Record<FileViewerMode, string>>
  modes: FileViewerMode[]
  /** Available views kept out of the tab row until asked for. */
  moreModes?: FileViewerMode[]
  onChangeMode: (mode: FileViewerMode) => void
}

const MODE_LABELS: Record<FileViewerMode, string> = {
  diff: 'Diff',
  document: 'Document',
  hex: 'HEX',
  preview: 'Preview',
  tasks: 'Tasks',
  text: 'Text',
}

export function FileModeSwitcher({
  activeMode,
  disabledReasons,
  modes,
  moreModes = [],
  onChangeMode,
}: FileModeSwitcherProps) {
  // A view chosen from the menu is the one on screen, so it earns a tab for as
  // long as it stays selected.
  const tabs = modes.includes(activeMode) ? modes : [...modes, activeMode]
  const menuModes = moreModes.filter((mode) => !tabs.includes(mode))

  return (
    <div className="file-mode-switcher">
      <div className="file-mode-switcher__tabs" role="tablist" aria-label="File view mode">
        {tabs.map((mode) => {
          const reason = disabledReasons?.[mode]
          const isActive = activeMode === mode
          return (
            <button
              key={mode}
              type="button"
              className={`file-mode-switcher__button${isActive ? ' file-mode-switcher__button--active' : ''}`}
              onClick={() => onChangeMode(mode)}
              disabled={reason !== undefined}
              role="tab"
              aria-selected={isActive}
              title={reason}
            >
              {MODE_LABELS[mode]}
            </button>
          )
        })}
      </div>
      {menuModes.length > 0 ? (
        <MenuButton
          icon="more"
          label="More views"
          items={menuModes.map((mode) => ({
            id: mode,
            label: MODE_LABELS[mode],
            onSelect: () => onChangeMode(mode),
          }))}
        />
      ) : null}
    </div>
  )
}
