import { CircleAlert } from 'lucide-react'
import { useContext, type ReactNode } from 'react'
import { InModal } from './inModal'

/**
 * The boxed message inside a form, like "No pudimos iniciar sesión" on N-11. Read out when it appears.
 * tone="error" is the pink banner Figma draws for errors (N-11 4039:3904, A-05 4745:2133); inside a dialog it
 * carries an alert icon.
 */
export function Notice({ title, children, tone }: { title: string; children?: ReactNode; tone?: 'error' }) {
  const icon = useContext(InModal) && tone === 'error'
  return (
    <div className={['notice', tone && `notice--${tone}`, icon && 'notice--icon'].filter(Boolean).join(' ')} role="alert">
      {icon && <CircleAlert className="notice__icon" size={20} aria-hidden="true" />}
      <p className="notice__title">{title}</p>
      {children && <p className="notice__text">{children}</p>}
    </div>
  )
}
