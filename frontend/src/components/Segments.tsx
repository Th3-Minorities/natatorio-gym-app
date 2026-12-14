import { Check } from 'lucide-react'
import { useId } from 'react'

type Option<T extends string> = { value: T; label: string; lang?: string; disabled?: boolean }

/**
 * A segmented control for one choice out of a few, like Word or PDF. Native radio buttons inside a radiogroup, so
 * arrow keys move the choice and screen readers say which one is chosen; the chosen segment shows a check.
 */
export function Segments<T extends string>({ labelledBy, options, value, onChange, disabled = false }: {
  labelledBy: string
  options: Option<T>[]
  value: T
  onChange: (value: T) => void
  disabled?: boolean
}) {
  const name = useId()
  return (
    <div className="segments" role="radiogroup" aria-labelledby={labelledBy}>
      {options.map((option) => (
        <label key={option.value} className="segment" lang={option.lang}>
          <input type="radio" name={name} value={option.value} checked={value === option.value} disabled={disabled || option.disabled}
            onChange={() => onChange(option.value)} />
          {value === option.value && <Check size={16} strokeWidth={2.5} aria-hidden="true" />}
          {option.label}
        </label>
      ))}
    </div>
  )
}
