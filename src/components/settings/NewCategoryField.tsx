import { Field } from '@terminay/design-system'
import { useState } from 'react'

/** Names a new category in place of the choice. Enter or leaving the field keeps the name; Escape gives it up. */
export function NewCategoryField({ onCommit, onCancel }: Readonly<{ onCommit: (name: string) => void; onCancel: () => void }>) {
  const [name, setName] = useState('')
  return (
    <Field
      label="Category"
      aria-label="Category name"
      autoFocus
      value={name}
      placeholder="Category name"
      maxLength={64}
      onChange={setName}
      onBlur={(event) => onCommit(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          onCommit(event.currentTarget.value)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onCancel()
        }
      }}
    />
  )
}
