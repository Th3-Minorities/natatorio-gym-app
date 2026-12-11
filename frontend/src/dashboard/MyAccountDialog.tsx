import { ChevronRight, KeyRound } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { ApiError, apiRequest } from '../api/client'
import { Button, Modal } from '../components'
import { useMessages } from '../i18n'
import { ProblemNotice } from '../staff/ProblemNotice'
import { initials } from '../staff/people/personText'

// "Mi cuenta" of a Staff account (Figma 4828:21773) or an Administrator (4822:2522): who is signed in, and a row that
// emails them a link to change the password, then "Revisa tu correo" (4828:21796). It opens from the name in the
// sidebar and from "Ver" on your own row of A-15 (#208).

export function MyAccountDialog({
  account,
  onClose,
}: {
  account: { name: string; email: string; role: 'staff' | 'admin' }
  onClose: () => void
}) {
  const texts = useMessages()
  const t = texts.dashboard.myAccount
  const titleId = useId()
  const rowLabelId = useId()
  const rowHintId = useId()
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<ApiError | null>(null)
  // The guard against a second send; the row is aria-disabled, so it keeps keyboard focus.
  const busy = useRef(false)
  const actions = useRef<HTMLDivElement>(null)
  const sentTitle = useRef<HTMLHeadingElement>(null)

  // Cerrar first, so Enter on opening never sends an email. After the modal opens, so it wins over the browser's pick.
  useEffect(() => actions.current?.querySelector<HTMLElement>('button')?.focus(), [])
  // The row that had focus is gone: the new title takes it, so a screen reader reads the confirmation.
  useEffect(() => {
    if (sent) sentTitle.current?.focus()
  }, [sent])

  async function sendLink() {
    if (busy.current) return
    busy.current = true
    setSending(true)
    setProblem(null)
    try {
      // The forgotten-password request of N-11, always for the signed-in account's own email.
      await apiRequest('/staff/password/email', { method: 'POST', body: { email: account.email } })
      setSent(true)
    } catch (error) {
      setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  function close() {
    if (!busy.current) onClose()
  }

  const closeButton = (
    <div className="modal__actions" ref={actions}>
      <Button variant="secondary" className="my-account__close" onClick={close}>
        {t.close}
      </Button>
    </div>
  )

  if (sent) {
    return (
      <Modal labelledBy={titleId} onClose={close}>
        <div className="modal__body my-account">
          <div className="my-account__sent">
            <h2 className="modal__title" id={titleId} ref={sentTitle} tabIndex={-1}>
              {texts.staffAccess.checkEmailTitle}
            </h2>
            <p className="modal__text">{t.sentText(account.email)}</p>
            <p className="modal__text">{texts.staffAccess.checkSpam}</p>
          </div>
          {closeButton}
        </div>
      </Modal>
    )
  }

  return (
    <Modal labelledBy={titleId} onClose={close}>
      <div className="modal__body my-account">
        <h2 className="modal__title" id={titleId}>
          {t.title}
        </h2>
        <div className="my-account__identity">
          <span className="my-account__initials" aria-hidden="true">
            {initials(account.name)}
          </span>
          <div className="my-account__who">
            <p className="my-account__name">{account.name}</p>
            <span className={`my-account__role my-account__role--${account.role}`}>{texts.dashboard.roles[account.role]}</span>
          </div>
        </div>
        <dl className="my-account__email">
          <dt>{t.email}</dt>
          <dd>{account.email}</dd>
        </dl>
        <ProblemNotice problem={problem} tone="error" />
        <button
          type="button"
          className="my-account__password"
          aria-labelledby={rowLabelId}
          aria-describedby={rowHintId}
          aria-disabled={sending || undefined}
          onClick={() => void sendLink()}
        >
          <KeyRound size={20} className="my-account__key" aria-hidden="true" />
          <span className="my-account__password-text">
            <span id={rowLabelId}>{t.changePassword}</span>
            <span className="my-account__hint" id={rowHintId}>
              {t.changePasswordHint}
            </span>
          </span>
          <ChevronRight size={20} className="my-account__chevron" aria-hidden="true" />
        </button>
        {closeButton}
      </div>
    </Modal>
  )
}
