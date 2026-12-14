import { useEffect, useEffectEvent, useId, useState } from 'react'
import { ApiError, apiRequest } from '../../api/client'
import { Button, EmptyState, ErrorState, LoadingState, OfflineState } from '../../components'
import { DashboardShell } from '../../dashboard/DashboardShell'
import { useDateFormat } from '../../format/dateTime'
import { useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { useDocumentTitle } from '../useDocumentTitle'
import { useStaffSession } from '../useStaffSession'
import type { ShellProps } from '../team/StaffTeam'
import { TermChip, TermStatus } from '../team/TermStatus'
import { SavedCard } from '../SavedCard'
import { releaseState, STAFF_RELEASE_PATH } from '../staffPath'
import { DeleteDialog, GrantDialog, RevokeDialog } from './AccessDialogs'
import '../team/staffTeam.css'
import '../roster/roster.css'
import './accounts.css'

// A-08 "Cuentas" (Figma 107:1560 and the states in section 170:459, #27). Only Administrators reach it; the API
// checks the role too. "Liberar número" opens A-09 (ReleaseNumber) with the row's number.

export type AccountAuthorization = {
  id: number
  term: string
  ends_on: string
  origin: 'student' | 'employee' | 'athlete' | 'manual'
  status: 'active' | 'expired' | 'revoked'
  revocable: boolean
  /** The Authorization Number of a paid row, null for manual and athlete rows. */
  number: string | null
}

export type Account = {
  id: number
  name: string | null
  email: string | null
  photo_pending: boolean
  authorizations: AccountAuthorization[]
}

/** The answer to one search; key is the search and the attempt it answers. */
type Load = { key: string } & ({ status: 'error' } | { status: 'offline' } | { status: 'ready'; accounts: Account[]; search: string })

type Dialog =
  | { kind: 'grant'; account: Account }
  | { kind: 'revoke'; account: Account; authorization: AccountAuthorization }
  | { kind: 'delete'; account: Account }

/** A claimed number can be released from its row while it gives access, as 107:1560 draws it. */
function releasable(row: AccountAuthorization): row is AccountAuthorization & { number: string } {
  return !!row.number && row.status === 'active'
}

/** Waits this long after the last key before it searches, as A-05 does. */
const SEARCH_DELAY = 300

export function UserAccounts({ shell }: { shell: ShellProps }) {
  const { notice, ...shellProps } = shell
  const texts = useMessages()
  const t = texts.userAccounts
  const session = useStaffSession()
  const dates = useDateFormat()
  useDocumentTitle(t.title)
  const online = useConnection()
  const [answer, setAnswer] = useState<Load | null>(null)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  // The account that just got manual access shows "Foto del término requerida" (107:1903) until the next search.
  const [granted, setGranted] = useState<{ id: number; key: string } | null>(null)
  const [saved, setSaved] = useState('')
  const searchId = useId()

  const report = useEffectEvent((error: unknown) => session.reportError(error))

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), SEARCH_DELAY)
    return () => window.clearTimeout(timer)
  }, [query])

  const key = `${attempt}:${search}`
  // Nothing typed shows nothing; a search with no answer yet shows "Cargando".
  const load = !search ? null : answer?.key === key ? answer : ({ status: 'loading' } as const)

  useEffect(() => {
    if (!search) return
    let current = true
    const key = `${attempt}:${search}`
    apiRequest<{ accounts: Account[] }>('/staff/users/search', { method: 'POST', body: { search } }).then(
      ({ accounts }) => {
        if (current) setAnswer({ key, status: 'ready', accounts, search })
      },
      (error: unknown) => {
        if (!current) return
        report(error)
        setAnswer({ key, status: error instanceof ApiError && error.code === 'offline' ? 'offline' : 'error' })
      },
    )
    // A late answer for an older search is dropped.
    return () => {
      current = false
    }
  }, [search, attempt])

  function reload() {
    setAttempt((n) => n + 1)
  }

  function afterGrant(account: Account) {
    changed(account)
    setGranted({ id: account.id, key })
    setSaved(t.grantedLead(account.name ?? account.email ?? ''))
  }

  function changed(account: Account) {
    setDialog(null)
    setAnswer((current) =>
      current?.status === 'ready'
        ? { ...current, accounts: current.accounts.map((shown) => (shown.id === account.id ? account : shown)) }
        : current,
    )
  }

  function deleted(account: Account) {
    setDialog(null)
    setAnswer((current) =>
      current?.status === 'ready' ? { ...current, accounts: current.accounts.filter((shown) => shown.id !== account.id) } : current,
    )
  }

  function dialogError(error: unknown) {
    session.reportError(error)
    // Someone else changed the account: show what it is now, behind the modal.
    if (error instanceof ApiError && error.status === 409) reload()
  }

  return (
    <DashboardShell {...shellProps} title={t.title}>
      {notice}
      {saved && <SavedCard text={saved} term onClose={() => setSaved('')} />}
      {dialog?.kind === 'grant' && (
        <GrantDialog account={dialog.account} onClose={() => setDialog(null)} onDone={afterGrant} onError={dialogError} />
      )}
      {dialog?.kind === 'revoke' && (
        <RevokeDialog
          account={dialog.account}
          authorization={dialog.authorization}
          onClose={() => setDialog(null)}
          onDone={changed}
          onError={dialogError}
        />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteDialog
          account={dialog.account}
          onClose={() => setDialog(null)}
          onDone={() => deleted(dialog.account)}
          onError={dialogError}
        />
      )}
      <TermStatus text={t.termText} noTermText={t.noTermText} />
      <div className="field accounts-search">
        <label className="field__label" htmlFor={searchId}>
          {t.search}
        </label>
        <input
          id={searchId}
          className="field__input"
          type="search"
          autoComplete="off"
          maxLength={255}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {content()}
    </DashboardShell>
  )

  function content() {
    if (!load) return null
    switch (load.status) {
      case 'loading':
        return <LoadingState detail={t.loadingText} />
      case 'error':
        return <ErrorState onRetry={reload} />
      case 'offline':
        return <OfflineState online={online} onRetry={reload} />
    }
    if (load.accounts.length === 0) return <EmptyState lead={t.noMatch(load.search)} detail={t.noMatchText} />
    return load.accounts.map(accountBlock)
  }

  function accountBlock(account: Account) {
    const titleId = `account-${account.id}`
    const active = account.authorizations.some((row) => row.status === 'active')
    const label = account.name ?? account.email ?? ''
    return (
      <section key={account.id} className="accounts-block" aria-labelledby={titleId}>
        <div className="accounts-card">
          <h2 className="accounts-card__name" id={titleId}>
            {label}
          </h2>
          {account.name && account.email && <p className="accounts-card__email">{account.email}</p>}
          {account.photo_pending && (
            <div className="accounts-photo">
              <span className="team-chip accounts-chip--pending">{t.photoPending}</span>
              <p className="accounts-photo__text">{t.photoPendingText}</p>
            </div>
          )}
          {/* In each account's block, not the page heading of 107:1560, so it is clear whose access it is (team, 2026-12-09). */}
          <Button
            className="accounts-grant"
            aria-label={`${t.grant}, ${label}`}
            aria-disabled={!online || undefined}
            onClick={() => online && setDialog({ kind: 'grant', account })}
          >
            {t.grant}
          </Button>
        </div>
        {granted?.id === account.id && granted.key === key && (
          // The confirmation is the toast; this card stays because the person must still upload a photo (D1).
          <section className="accounts-card accounts-granted" aria-labelledby={`${titleId}-granted`}>
            <TermChip />
            <h3 className="modal__title" id={`${titleId}-granted`}>
              {t.grantedTitle}
            </h3>
            <span className="team-chip team-chip--invited-outline">{t.photoRequired}</span>
            <p className="accounts-photo__text">{t.grantedText}</p>
          </section>
        )}
        <h3 className="accounts-subtitle" id={`${titleId}-authorizations`}>{t.authorizationsTitle}</h3>
        {account.authorizations.length > 0 && (
          // Scrolls sideways on a narrow window; tabIndex lets the keyboard scroll it too (WCAG 2.1.1).
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          <div className="team-table" role="region" aria-label={`${t.authorizationsTitle}, ${label}`} tabIndex={0}>
            <table className="accounts-table" aria-labelledby={`${titleId}-authorizations`}>
              <thead>
                <tr>
                  <th scope="col">{t.columns.term}</th>
                  <th scope="col">{t.columns.origin}</th>
                  <th scope="col">{t.columns.status}</th>
                  <th scope="col">{t.columns.validUntil}</th>
                  <th scope="col">{t.columns.action}</th>
                </tr>
              </thead>
              <tbody>
                {account.authorizations.map((row) => (
                  <tr key={row.id}>
                    <td>{row.term}</td>
                    <td>{t.origin[row.origin]}</td>
                    <td>
                      <span className={`team-chip accounts-chip--${row.status}`}>{t.status[row.status]}</span>
                    </td>
                    {/* Noon in Puerto Rico, so the date never moves a day. */}
                    <td>{dates.date(`${row.ends_on}T12:00:00-04:00`)}</td>
                    <td>
                      {row.revocable || releasable(row) ? (
                        <div className="accounts-actions">
                          {row.revocable && (
                            <Button
                              variant="secondary"
                              className="accounts-revoke"
                              aria-label={`${t.revoke}, ${row.term}`}
                              aria-disabled={!online || undefined}
                              onClick={() => online && setDialog({ kind: 'revoke', account, authorization: row })}
                            >
                              {t.revoke}
                            </Button>
                          )}
                          {releasable(row) && (
                            <a
                              className="button button--link"
                              href={STAFF_RELEASE_PATH}
                              aria-label={`${t.release}, ${row.term}`}
                              onClick={(event) => {
                                if (!shell.navigation) return
                                event.preventDefault()
                                shell.navigation.onNavigate(STAFF_RELEASE_PATH, { state: releaseState(row.number) })
                              }}
                            >
                              {t.release}
                            </a>
                          )}
                        </div>
                      ) : (
                        t.noActions
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="accounts-delete">
          <Button
            variant="secondary"
            aria-label={`${t.deleteAccount}, ${label}`}
            aria-disabled={active || !online || undefined}
            aria-describedby={active ? `${titleId}-blocked` : undefined}
            onClick={() => !active && online && setDialog({ kind: 'delete', account })}
          >
            {t.deleteAccount}
          </Button>
          {active && (
            <p className="accounts-delete__text" id={`${titleId}-blocked`}>
              {t.deleteBlockedText}
            </p>
          )}
        </div>
      </section>
    )
  }
}
