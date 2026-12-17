import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import { Button, CardPart, Choice, Dark, DialogActions, Field, Form, Page, Section, SwitchRow } from '@terminay/design-system'
import type { EditWindowState, ProjectEditWindowResult, TerminalEditWindowResult } from '../types/terminay'
import '../components/editTabWindow.css'

export type SharedEditTabResult = ProjectEditWindowResult | TerminalEditWindowResult

export interface SharedEditTabRouteBodyProps {
  readonly state: EditWindowState
  readonly onCancel: () => void
  readonly onSubmit: (result: SharedEditTabResult) => Promise<void>
}

function hexToHue(hex: string): number {
  const normalized = hex.replace(/^#/, '')
  const [r, g, b] = [0, 2, 4].map((offset) => Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max === min) return 0
  const delta = max - min
  const hue = max === r ? (g - b) / delta + (g < b ? 6 : 0) : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  return Math.round((hue / 6) * 360)
}

function hueToHex(hue: number): string {
  const normalized = hue / 360
  const saturation = 0.65
  const lightness = 0.6
  const hue2rgb = (p: number, q: number, t: number) => {
    const value = t < 0 ? t + 1 : t > 1 ? t - 1 : t
    if (value < 1 / 6) return p + (q - p) * 6 * value
    if (value < 1 / 2) return q
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6
    return p
  }
  const q = lightness + saturation - lightness * saturation
  const p = 2 * lightness - q
  const hex = (value: number) => Math.round(value * 255).toString(16).padStart(2, '0')
  return `#${hex(hue2rgb(p, q, normalized + 1 / 3))}${hex(hue2rgb(p, q, normalized))}${hex(hue2rgb(p, q, normalized - 1 / 3))}`
}

export function takeSingleEditTabCharacter(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const SegmenterCtor = (Intl as typeof Intl & { Segmenter?: new (locales?: Intl.LocalesArgument, options?: { granularity?: 'grapheme' }) => { segment: (input: string) => Iterable<{ segment: string }> } }).Segmenter
  if (SegmenterCtor) return new SegmenterCtor(undefined, { granularity: 'grapheme' }).segment(trimmed)[Symbol.iterator]().next().value?.segment ?? ''
  return Array.from(trimmed)[0] ?? ''
}

/**
 * Host-neutral Edit Tab route body. Hosts load and persist the draft, while
 * this component owns the form, validation, preview, keyboard behaviour, and
 * cancel/submit semantics for both project and terminal tabs.
 */
export function SharedEditTabRouteBody({ state, onCancel, onSubmit }: SharedEditTabRouteBodyProps) {
  const [title, setTitle] = useState(state.draft.title)
  const [emoji, setEmoji] = useState(state.draft.emoji)
  const [color, setColor] = useState(state.draft.color)
  const [rootFolder, setRootFolder] = useState(state.kind === 'project' ? state.draft.rootFolder : '')
	const [defaultShellProfileId, setDefaultShellProfileId] = useState(state.kind === 'project' ? state.draft.defaultShellProfileId : null)
  const [inheritsProjectColor, setInheritsProjectColor] = useState(state.kind === 'terminal' ? state.draft.inheritsProjectColor : false)
  const [projectColor] = useState(state.kind === 'terminal' ? state.draft.projectColor : '#717b85')
  const [activityIndicatorsEnabled, setActivityIndicatorsEnabled] = useState(state.kind === 'terminal' ? state.draft.activityIndicatorsEnabled : true)
  const [movesToCreatedWorktree, setMovesToCreatedWorktree] = useState(state.kind === 'terminal' ? state.draft.movesToCreatedWorktree : undefined)
  const [isSaving, setIsSaving] = useState(false)
  const titleInputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null)

  useEffect(() => {
    const timer = setTimeout(() => { titleInputRef.current?.focus(); titleInputRef.current?.select() }, 0)
    return () => clearTimeout(timer)
  }, [])

  const previewColor = state.kind === 'terminal' && inheritsProjectColor ? projectColor : color
  const hueValue = useMemo(() => hexToHue(previewColor), [previewColor])
  const automaticTitle = state.kind === 'terminal' ? state.draft.automaticTitle : undefined
  const previewTitle = title.trim() || (state.kind === 'project' ? 'Untitled Project' : automaticTitle ?? 'Untitled Tab')
  const previewEmoji = emoji.trim()
  const heading = state.kind === 'project' ? 'Edit project tab' : 'Edit terminal tab'

  const save = async () => {
    if (isSaving) return undefined
    setIsSaving(true)
    try {
      await onSubmit(state.kind === 'project'
        ? { color, defaultShellProfileId, emoji: takeSingleEditTabCharacter(emoji), rootFolder, title }
        : { activityIndicatorsEnabled, color, emoji: takeSingleEditTabCharacter(emoji), inheritsProjectColor, ...(movesToCreatedWorktree === undefined ? {} : { movesToCreatedWorktree }), projectColor, title })
    } finally { setIsSaving(false) }
    return undefined
  }
  const saveOnEnter = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target
    // A choice's search box is drawn elsewhere and keeps its own Enter.
    if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || !(target instanceof HTMLInputElement) || !event.currentTarget.contains(target) || !['email', 'password', 'search', 'tel', 'text', 'url'].includes(target.type)) return
    event.preventDefault()
    void save()
  }
  const hueLabel = state.kind === 'project' ? 'Project theme hue' : 'Tab theme hue'

  return <Dark><div className="edit-window-shell tds-alone" data-shared-route-body="edit-tab" onKeyDown={saveOnEnter}>
    <Page label={heading}>
      <header className="edit-window-header"><h1>{heading}</h1></header>
      <Section title={state.kind === 'project' ? 'Project' : 'Terminal'}>
        <Form card label={heading} onSubmit={save}>
          <Field label="Name" inputRef={titleInputRef} value={title} onChange={setTitle} placeholder={state.kind === 'project' ? 'Project name' : automaticTitle ?? 'Terminal name'} />
          <Field label="Icon" aria-label="Tab icon" inputMode="text" value={emoji} onChange={(value) => setEmoji(takeSingleEditTabCharacter(value))} />
          <CardPart label={hueLabel} className="edit-window-hue" help={state.kind === 'terminal' ? (inheritsProjectColor ? 'Following the project colour until you move the hue slider.' : 'Moving the hue slider sets a manual override for this tab.') : undefined}>
            <div className="hue-slider-container"><input type="range" min="0" max="360" className="hue-slider" aria-label={state.kind === 'project' ? 'Project theme hue' : 'Tab theme hue'} aria-valuetext={`${hueValue} degrees`} value={hueValue} onChange={(event) => { setColor(hueToHex(Number(event.target.value))); if (state.kind === 'terminal') setInheritsProjectColor(false) }} /><span className="hue-slider-value">{hueValue}°</span></div>
            {state.kind === 'terminal' ? <Button off={inheritsProjectColor} onClick={() => { setInheritsProjectColor(true); setColor(projectColor) }}>Inherit project colour</Button> : null}
          </CardPart>
          {state.kind === 'project' ? <Field label="Root folder" mono value={rootFolder} onChange={setRootFolder} placeholder="Enter folder path" /> : null}
          {state.kind === 'project' ? <Choice label="Default shell profile" value={defaultShellProfileId ?? ''} onChange={(value) => setDefaultShellProfileId(value || null)} options={[{ value: '', label: 'Use server default' }, ...state.draft.shellProfileOptions.map((profile) => ({ value: profile.id, label: profile.name, ...(profile.available ? {} : { off: 'Unavailable' }) }))]} help="Applies to new terminals in this project. Existing terminals do not change." /> : null}
          {state.kind === 'terminal' ? <SwitchRow label="Track activity" detail="Show this tab's activity on its tab, its project, the sidebar, Home, notifications, and your phone. Turn off for long-running commands you don't need to watch." checked={activityIndicatorsEnabled} onChange={setActivityIndicatorsEnabled} /> : null}
          {movesToCreatedWorktree !== undefined ? <SwitchRow label="Move tab to worktree it creates" detail="When something in this tab creates a Git worktree, move the tab into that worktree's folder. Turn off to keep the tab where it is." checked={movesToCreatedWorktree} onChange={setMovesToCreatedWorktree} /> : null}
        </Form>
      </Section>
      <Section title="Preview">
        <Form card label="Preview">
          <CardPart><div className={`edit-window-preview-container edit-window-preview-container--${state.kind}`} style={{ '--project-color': previewColor } as CSSProperties}>
            {state.kind === 'project' ? <div className="tab-preview-project"><span className="tab-preview-project-main">{previewEmoji ? <span className="tab-preview-project-emoji" aria-hidden="true">{previewEmoji}</span> : null}<span className="tab-preview-project-title">{previewTitle}</span></span><PreviewClose className="tab-preview-project-close" /></div>
              : <div className="tab-preview-terminal">{previewEmoji ? <span className="tab-preview-terminal-emoji" aria-hidden="true">{previewEmoji}</span> : null}<span className="tab-preview-terminal-title">{previewTitle}</span><PreviewClose className="tab-preview-terminal-close" /></div>}
          </div></CardPart>
        </Form>
      </Section>
      <DialogActions inset><Button off={isSaving} onClick={onCancel}>Cancel</Button><Button kind="primary" busy={isSaving} onClick={() => void save()}>Save</Button></DialogActions>
    </Page>
  </div></Dark>
}

function PreviewClose({ className }: Readonly<{ className: string }>) {
  return <div className={className}><svg aria-hidden="true" width="10" height="10" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M9 3L3 9M3 3L9 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></div>
}
