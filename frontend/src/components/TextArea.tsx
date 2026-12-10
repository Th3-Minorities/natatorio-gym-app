import { useId, type ComponentProps } from 'react'

// The multi-line twin of TextField, for longer texts such as a notice (#200). Same label, hint and error wiring.
type TextAreaProps = ComponentProps<'textarea'> & {
  label: string
  /** A muted line under the label, read with the field. */
  hint?: string
  /** Shown under the field and read with it by screen readers (WCAG 3.3.1). */
  error?: string
}

export function TextArea({ label, hint, error, id, className, 'aria-describedby': describedBy, ...rest }: TextAreaProps) {
  const generatedId = useId()
  const fieldId = id ?? generatedId
  const hintId = `${fieldId}-hint`
  const errorId = `${fieldId}-error`

  return (
    <div className={['field', className].filter(Boolean).join(' ')}>
      <label className="field__label" htmlFor={fieldId}>
        {label}
      </label>
      {hint && (
        <p id={hintId} className="field__hint">
          {hint}
        </p>
      )}
      <textarea
        rows={4}
        {...rest}
        id={fieldId}
        className="field__input field__input--area"
        aria-invalid={error ? true : rest['aria-invalid']}
        aria-describedby={[describedBy, hint ? hintId : undefined, error ? errorId : undefined].filter(Boolean).join(' ') || undefined}
      />
      {error && (
        <p id={errorId} className="field__error">
          {error}
        </p>
      )}
    </div>
  )
}
