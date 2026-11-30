import { Choice, EmptyState, Field, Form, Section, SwitchRow } from '@terminay/design-system'
import type { ReactNode } from 'react'
import { MACRO_KEY_OPTIONS } from '../../macroScript'
import { renderMacroDurationMs, renderMacroTemplate } from '../../macroSettings'
import type { MacroDefinition, MacroFieldDefinition, MacroFieldValue } from '../../types/macros'
import { useFilePathDrop } from './useFilePathDrop'

/** Marks where an input with no value lands in rendered text, so its label can be shown there. */
const MISSING = '\u0001'

function optionsOf(field: MacroFieldDefinition): { label: string; value: string }[] {
  if (field.optionsText === undefined) return field.options
  return field.optionsText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [label = '', value] = line.split('|')
      return { label: label.trim(), value: (value ?? label).trim() }
    })
}

export function previewValueOf(field: MacroFieldDefinition, values: Readonly<Record<string, MacroFieldValue>>): MacroFieldValue {
  return values[field.name] ?? field.defaultValue
}

const FILE_HINT = 'Drop a file here, paste one, or type a path.'

function PreviewFileInput({
  label,
  required,
  value,
  onChange,
}: Readonly<{ label: string; required: boolean; value: string; onChange: (value: string) => void }>) {
  const drop = useFilePathDrop(onChange)
  return (
    <div className={`macro-path-field${drop.isDragOver ? ' macro-path-field--over' : ''}`} {...drop.handlers}>
      <Field
        label={label}
        value={value}
        placeholder="/path/to/file"
        spellCheck={false}
        autoComplete="off"
        onChange={(next) => {
          drop.clearNotice()
          onChange(next)
        }}
        help={
          <span role={drop.notice === null ? undefined : 'status'}>
            {drop.notice ?? (required ? `Required. ${FILE_HINT}` : FILE_HINT)}
          </span>
        }
      />
    </div>
  )
}

function PreviewControl({
  field,
  value,
  onChange,
}: Readonly<{ field: MacroFieldDefinition; value: MacroFieldValue; onChange: (value: MacroFieldValue) => void }>) {
  const label = field.label || field.name
  const help = field.required ? { help: 'Required.' } : {}
  switch (field.type) {
    case 'textarea':
      return <Field label={label} rows={2} value={String(value)} onChange={onChange} {...help} />
    case 'select': {
      const options = optionsOf(field)
      const current = String(value)
      return (
        <Choice
          label={label}
          value={current}
          placeholder="Choose…"
          options={[
            ...(options.some((option) => option.value === current) || current === '' ? [] : [{ value: current, label: current }]),
            ...options,
          ]}
          onChange={onChange}
          {...help}
        />
      )
    }
    case 'checkbox':
      return <SwitchRow label={label} checked={value === true} onChange={onChange} {...(field.required ? { detail: 'Required.' } : {})} />
    case 'number':
      return (
        <Field
          label={label}
          type="number"
          value={String(value)}
          onChange={(next) => onChange(next === '' ? '' : Number(next))}
          {...help}
        />
      )
    case 'file':
      return <PreviewFileInput label={label} required={field.required} value={String(value)} onChange={onChange} />
    default:
      return <Field label={label} value={String(value)} placeholder={field.placeholder} onChange={onChange} {...help} />
  }
}

/** Render text with the form's values; an input with no value shows as its label. */
function renderWithLabels(
  template: string,
  macro: MacroDefinition,
  values: Readonly<Record<string, MacroFieldValue>>,
): ReactNode {
  const labels: string[] = []
  const substituted: Record<string, MacroFieldValue> = {}
  for (const field of macro.fields) {
    const value = previewValueOf(field, values)
    if (value === '') {
      labels.push(field.label || field.name)
      substituted[field.name] = `${MISSING}${labels.length - 1}${MISSING}`
    } else {
      substituted[field.name] = value
    }
  }
  let rendered: string
  try {
    rendered = renderMacroTemplate(template, substituted)
  } catch {
    // The server decides what a template may contain; here the text is shown as written.
    return <span className="macro-preview-raw" title="This template could not be previewed. The server decides whether it runs.">{template}</span>
  }
  return rendered.split(new RegExp(`${MISSING}(\\d+)${MISSING}`)).map((part, index) =>
    index % 2 === 1 ? <span key={index} className="macro-preview-missing">{labels[Number(part)]}</span> : <span key={index}>{part}</span>,
  )
}

function seconds(duration: string, values: Record<string, MacroFieldValue>): string {
  try {
    return String(renderMacroDurationMs(duration, values) / 1000)
  } catch {
    return duration.trim() || '?'
  }
}

/**
 * What launching the macro asks and what it then sends, redrawn as the macro
 * and these sample values change. Rendering happens here in the client and
 * nothing is written to a terminal; the server renders for real at run time.
 */
export function MacroPreview({
  macro,
  values,
  onValueChange,
}: Readonly<{
  macro: MacroDefinition
  values: Readonly<Record<string, MacroFieldValue>>
  onValueChange: (name: string, value: MacroFieldValue) => void
}>) {
  const resolved: Record<string, MacroFieldValue> = {}
  for (const field of macro.fields) resolved[field.name] = previewValueOf(field, values)
  const cannotRun = macro.steps.some((step) => step.type === 'unsupported' || step.type === 'paste')

  return (
    <div className="macro-preview" data-testid="macro-preview">
      <Section title="You will be asked">
        <Form card label="You will be asked">
          {macro.fields.length === 0 ? (
            <EmptyState text="Nothing. It runs without asking anything." />
          ) : (
            macro.fields.map((field) => (
              <PreviewControl
                key={field.id}
                field={field}
                value={previewValueOf(field, values)}
                onChange={(value) => onValueChange(field.name, value)}
              />
            ))
          )}
        </Form>
      </Section>

      <Section title="Then Terminay types">
        <Form card label="Then Terminay types">
          <div className="tds-card-part macro-card-part macro-card-part--flush">
            <ol className="macro-preview-sequence" aria-label="What the macro sends">
              {macro.steps.length === 0 ? <li className="macro-preview-dim">Nothing yet.</li> : null}
              {macro.steps.map((step) => (
                <li key={step.id} data-step-type={step.type}>
                  {step.type === 'type' ? (
                    <span className="macro-preview-typed">{renderWithLabels(step.content, macro, values)}</span>
                  ) : (
                    <span className="macro-preview-dim">
                      {step.type === 'key' ? `presses ${MACRO_KEY_OPTIONS.find((option) => option.value === step.key)?.label ?? step.key}` : null}
                      {step.type === 'wait_time' ? `waits ${seconds(step.durationSeconds, resolved)}s` : null}
                      {step.type === 'wait_inactivity' ? `waits for ${seconds(step.durationSeconds, resolved)}s of quiet` : null}
                      {step.type === 'select_line' ? 'selects the current line' : null}
                      {step.type === 'paste' ? 'paste clipboard: cannot run' : null}
                      {step.type === 'unsupported' ? `${step.sourceType} step: cannot run` : null}
                    </span>
                  )}
                </li>
              ))}
            </ol>
            {cannotRun ? (
              <p className="tds-msg macro-card-note" role="status">
                This macro will not run until the step marked as unable to run is removed.
              </p>
            ) : null}
            <p className="tds-help macro-card-note">Preview only. Nothing is sent to a terminal from this window.</p>
          </div>
        </Form>
      </Section>
    </div>
  )
}
