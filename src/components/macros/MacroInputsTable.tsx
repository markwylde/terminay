import { Button, Choice, EmptyState, Field, Form, Row, Section, SwitchRow } from '@terminay/design-system'
import type { MacroFieldDefinition, MacroFieldType, MacroFieldValue } from '../../types/macros'

const FIELD_TYPES: { value: MacroFieldType; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'textarea', label: 'Long text' },
  { value: 'select', label: 'Choice' },
  { value: 'number', label: 'Number' },
  { value: 'checkbox', label: 'Checkbox' },
  { value: 'emoji', label: 'Emoji' },
  { value: 'file', label: 'File' },
]

const CHECKBOX_DEFAULTS = [
  { value: 'false', label: 'Unchecked' },
  { value: 'true', label: 'Checked' },
]

export function serializeMacroFieldOptions(field: MacroFieldDefinition): string {
  return field.options.map((option) => (option.label === option.value ? option.label : `${option.label}|${option.value}`)).join('\n')
}

function coerceDefault(type: MacroFieldType, value: string): MacroFieldValue {
  switch (type) {
    case 'number':
      return value.trim().length > 0 && Number.isFinite(Number(value)) ? Number(value) : 0
    case 'checkbox':
      return value === 'true'
    default:
      return value
  }
}

/** Switching type keeps a default that still makes sense and resets one that does not. */
function defaultForType(field: MacroFieldDefinition, type: MacroFieldType): MacroFieldValue {
  if (type === 'checkbox') return field.defaultValue === true
  if (type === 'number') return typeof field.defaultValue === 'number' ? field.defaultValue : 0
  return typeof field.defaultValue === 'string' ? field.defaultValue : ''
}

/**
 * The inputs a macro asks for when it runs. Rows appear as the script mentions
 * a name; an input nothing mentions any more stays, marked, until removed.
 */
export function MacroInputsTable({
  fields,
  unusedNames,
  onUpdate,
  onRemove,
}: Readonly<{
  fields: readonly MacroFieldDefinition[]
  unusedNames: ReadonlySet<string>
  onUpdate: (fieldId: string, update: (field: MacroFieldDefinition) => MacroFieldDefinition) => void
  onRemove: (fieldId: string) => void
}>) {
  if (fields.length === 0) {
    return (
      <Section title="Inputs">
        <Form card label="Inputs">
          <EmptyState text="No inputs, so this macro runs straight away. Type {{name}} in the text to ask for a value." />
        </Form>
      </Section>
    )
  }

  return (
    <>
      {fields.map((field) => {
        const isUnused = unusedNames.has(field.name)
        const title = `Input {{${field.name}}}`
        return (
          <div key={field.id} className="macro-inputs-entry" data-input-name={field.name}>
            <Section title={title}>
              <Form card label={title}>
                {isUnused ? (
                  <Row
                    title="Not used in the text any more"
                    detail="It is kept until you remove it."
                    wrap
                    action={
                      <Button aria-label={`Remove input ${field.name}`} onClick={() => onRemove(field.id)}>
                        Remove
                      </Button>
                    }
                  />
                ) : null}
                <Field
                  label="Label when run"
                  aria-label={`Label for ${field.name}`}
                  value={field.label}
                  onChange={(label) => onUpdate(field.id, (current) => ({ ...current, label }))}
                />
                <Choice
                  label="Type"
                  value={field.type}
                  options={FIELD_TYPES}
                  onChange={(value) => {
                    const type = value as MacroFieldType
                    onUpdate(field.id, (current) => ({ ...current, type, defaultValue: defaultForType(current, type) }))
                  }}
                />
                {field.type === 'select' ? (
                  <Field
                    label="Choices"
                    aria-label={`Choices for ${field.name}`}
                    rows={2}
                    mono
                    placeholder={'Staging|staging\nProduction|prod'}
                    value={field.optionsText ?? serializeMacroFieldOptions(field)}
                    onChange={(optionsText) => onUpdate(field.id, (current) => ({ ...current, optionsText }))}
                    help="One per line. Write Label|value to send a different value."
                  />
                ) : null}
                {field.type === 'checkbox' ? (
                  <Choice
                    label="Default"
                    value={String(field.defaultValue === true)}
                    options={CHECKBOX_DEFAULTS}
                    onChange={(value) => onUpdate(field.id, (current) => ({ ...current, defaultValue: value === 'true' }))}
                  />
                ) : (
                  <Field
                    label="Default"
                    aria-label={`Default for ${field.name}`}
                    type={field.type === 'number' ? 'number' : 'text'}
                    placeholder="None"
                    value={String(field.defaultValue ?? '')}
                    onChange={(value) => onUpdate(field.id, (current) => ({ ...current, defaultValue: coerceDefault(current.type, value) }))}
                  />
                )}
                <SwitchRow
                  label="Required"
                  checked={field.required}
                  onChange={(required) => onUpdate(field.id, (current) => ({ ...current, required }))}
                />
              </Form>
            </Section>
          </div>
        )
      })}
    </>
  )
}
