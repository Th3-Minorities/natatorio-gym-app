import { useContext } from 'react'
import { Notice } from '../components'
import { InModal } from '../components/inModal'
import type { ApiError } from '../api/client'
import { errorText, useMessages } from '../i18n'

/**
 * An API refusal as a Notice. No connection says so, instead of the general "no se pudo procesar".
 * `offline` is the connection dropping while a dialog is open: it says so before anything was sent.
 */
export function ProblemNotice({ problem, tone, offline }: { problem: ApiError | null; tone?: 'error'; offline?: boolean }) {
  const texts = useMessages()
  // Inside a dialog every error is the pink notice, no connection included (D3).
  const inModal = useContext(InModal)
  if (offline || problem?.code === 'offline') {
    return <Notice tone={inModal ? tone : undefined} title={texts.signIn.offlineTitle}>{texts.states.offlineRetryText}</Notice>
  }
  if (!problem) return null
  return <Notice tone={tone} title={errorText(texts, problem.code, problem.status)} />
}
