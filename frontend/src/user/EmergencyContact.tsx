import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../api/client'
import { Button, TextField } from '../components'
import { useMessages } from '../i18n'
import { AccountHeading, UserPage } from './ui'
import { useConnection } from './useConnection'

type Contact = { emergency_contact_name: string; emergency_contact_phone: string }

/**
 * U-04 from My account: view and edit (Figma 4099:937), loading (4099:993), invalid fields (4099:1028) and
 * offline (4099:1092). The contact is not kept on the device; what the User typed stays while the screen is open.
 */
export function EmergencyContact({ ended }: { ended: (error: unknown) => boolean }) {
  const { user: t, registration: r, errors } = useMessages()
  const online = useConnection()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [settled, setSettled] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [networkFailed, setNetworkFailed] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [invalid, setInvalid] = useState({ name: false, phone: false })
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const edited = useRef(false)
  const nameField = useRef<HTMLInputElement>(null)
  const phoneField = useRef<HTMLInputElement>(null)
  const offline = !online || networkFailed

  function show(contact: Contact) {
    setName(contact.emergency_contact_name)
    setPhone(contact.emergency_contact_phone)
  }

  useEffect(() => {
    if (loaded || !online) return
    let current = true
    apiRequest<Contact>('/user/emergency-contact').then((contact) => {
      if (!current) return
      if (!edited.current) show(contact)
      setLoaded(true)
      setNetworkFailed(false)
      setLoadFailed(false)
    }).catch((error: unknown) => {
      if (!current || ended(error)) return
      if (error instanceof ApiError && error.code === 'offline') setNetworkFailed(true)
      else setLoadFailed(true)
    }).finally(() => { if (current) setSettled(true) })
    return () => { current = false }
  }, [loaded, online, ended, attempt])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || !online) return
    setBusy(true)
    setSaveFailed(false)
    try {
      show(await apiRequest<Contact>('/user/emergency-contact', {
        method: 'PUT', body: { emergency_contact_name: name, emergency_contact_phone: phone },
      }))
      setInvalid({ name: false, phone: false })
      setNetworkFailed(false)
    } catch (error) {
      if (ended(error)) return
      const fields = error instanceof ApiError ? error.details ?? {} : {}
      if (error instanceof ApiError && error.code === 'offline') setNetworkFailed(true)
      else if (fields.emergency_contact_name || fields.emergency_contact_phone) {
        setInvalid({ name: !!fields.emergency_contact_name, phone: !!fields.emergency_contact_phone })
        ;(fields.emergency_contact_name ? nameField : phoneField).current?.focus()
      } else setSaveFailed(true)
    } finally { setBusy(false) }
  }

  const heading = <AccountHeading title={t.emergency} back="/account" backLabel={t.returnToAccount} />
  if (!settled && online) return <UserPage header={false}>
    {heading}
    <p role="status">{t.loadingContact}</p>
    <div className="user-skeleton" aria-hidden="true"><span /><span /><span /></div>
  </UserPage>
  if (loadFailed && !loaded) return <UserPage header={false}>
    {heading}
    <p className="user-caption" role="alert">{errors.server_error}</p>
    <Button className="user-action" onClick={() => { setLoadFailed(false); setSettled(false); setAttempt(attempt + 1) }}>{t.retry}</Button>
  </UserPage>
  return <UserPage header={false} offline={offline}>
    {heading}
    <p>{t.contactIntro}</p>
    <form onSubmit={save} noValidate>
      <TextField ref={nameField} label={r.contactName} value={name} maxLength={255} autoComplete="off" required
        error={invalid.name ? t.contactNameInvalid : undefined}
        onChange={(event) => { edited.current = true; setName(event.target.value); setInvalid({ ...invalid, name: false }) }} />
      <TextField ref={phoneField} label={r.phone} value={phone} maxLength={30} type="tel" autoComplete="off" required
        error={invalid.phone ? t.contactPhoneInvalid : undefined}
        onChange={(event) => { edited.current = true; setPhone(event.target.value); setInvalid({ ...invalid, phone: false }) }} />
      <p className="user-caption">{t.contactStaff}</p>
      <Button type="submit" className="user-action" disabled={busy || !online}>{t.saveChanges}</Button>
      {offline && <p className="user-caption">{t.offlineContact}</p>}
      {saveFailed && <p className="user-caption" role="alert">{errors.server_error}</p>}
    </form>
  </UserPage>
}
