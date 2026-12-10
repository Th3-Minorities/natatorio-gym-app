import { useId } from 'react'
import { Button, Modal } from '../components'
import { useMessages } from '../i18n'

// "Mi cuenta" of a Staff account (Figma 4740:3951) or an Administrator (4740:1852): who is signed in, read only. It opens
// from the name in the sidebar and from "Ver" on your own row of A-15 (#208).

export function MyAccountDialog({
  account,
  onClose,
}: {
  account: { name: string; email: string; role: 'staff' | 'admin' }
  onClose: () => void
}) {
  const texts = useMessages().dashboard
  const titleId = useId()

  return (
    <Modal labelledBy={titleId} onClose={onClose}>
      <div className="modal__body">
        <h2 className="modal__title" id={titleId}>
          {texts.myAccount.title}
        </h2>
        <p className="my-account__name">{account.name}</p>
        <dl className="my-account__list">
          <dt>{texts.myAccount.email}</dt>
          <dd>{account.email}</dd>
          <dt>{texts.myAccount.role}</dt>
          <dd>{texts.roles[account.role]}</dd>
        </dl>
        <div className="modal__actions">
          <Button variant="secondary" className="my-account__close" onClick={onClose}>
            {texts.myAccount.close}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
