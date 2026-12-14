import { useEffect, useId, useRef, useState } from 'react'
import { ApiError, apiDownload } from '../../api/client'
import { Button, Modal } from '../../components'
import { useMessages } from '../../i18n'
import { useConnection } from '../../user/useConnection'
import { ProblemNotice } from '../ProblemNotice'
import { save } from '../saveFile'
import { sportBody, type SportFilter } from './sports'

// "Descargar roster" (Figma 4039:2032) and "Preparando archivo" (4039:2077), REQ-F-100, #21. The server builds the
// roster in the chosen format, whole or with the table's filters (#346, not drawn); this dialog asks for it once and saves it.

type Format = 'docx' | 'pdf'

/** What the table shows when the dialog opens. */
export type TableFilters = { status: 'active' | 'withdrawn'; search: string; sport: SportFilter; count: number }

type DownloadDialogProps = {
  filters: TableFilters
  onClose: () => void
  onDownloaded: () => void
  /** Passes API errors to the staff session, so an ended sign-in goes back to N-11. */
  onError: (error: unknown) => void
}

export function DownloadDialog({ filters, onClose, onDownloaded, onError }: DownloadDialogProps) {
  const texts = useMessages()
  const t = texts.roster
  const online = useConnection()
  const titleId = useId()
  const formatId = useId()
  const [format, setFormat] = useState<Format>('docx')
  const whichId = useId()
  // A search or a sport on the table is most likely what the person wants to download.
  const [whole, setWhole] = useState(filters.count === 0 || (filters.search === '' && filters.sport.kind === 'all'))
  const [preparing, setPreparing] = useState(false)
  const [problem, setProblem] = useState<ApiError | null>(null)
  // The guard against a second download while the file is prepared (4039:2077).
  const busy = useRef(false)
  // Descargar is gone once the file is prepared, so focus goes to the new title instead of the page.
  const preparingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (preparing) preparingRef.current?.focus()
  }, [preparing])

  async function download() {
    if (busy.current || !online) return
    busy.current = true
    setPreparing(true)
    setProblem(null)
    try {
      const { blob, filename } = whole
        ? await apiDownload(`/staff/roster/download?format=${format}`)
        : // A POST: the search can be a student number, which must stay out of the address.
          await apiDownload('/staff/roster/download', {
            format, status: filters.status, ...(filters.search ? { search: filters.search } : {}), ...sportBody(filters.sport),
          })
      save(blob, filename)
      onDownloaded()
    } catch (error) {
      onError(error)
      setProblem(error instanceof ApiError ? error : new ApiError('server_error', 500))
      setPreparing(false)
    } finally {
      busy.current = false
    }
  }

  function close() {
    if (!busy.current) onClose()
  }

  if (preparing) {
    return (
      <Modal labelledBy={titleId} onClose={close}>
        <div className="modal__body" role="status">
          <h2 className="modal__title" id={titleId} ref={preparingRef} tabIndex={-1}>
            {t.preparingTitle}
          </h2>
          <p className="modal__text">{t.preparingText(format === 'docx' ? t.wordName : t.pdfName, whole)}</p>
          <div className="modal__actions">
            <Button aria-disabled="true">{t.preparing}</Button>
          </div>
        </div>
      </Modal>
    )
  }

  // "Activos · Judo · “ana” · 12 atletas"
  const shown = [
    filters.status === 'active' ? t.filterActive : t.filterWithdrawn,
    filters.sport.kind === 'sport' ? filters.sport.name : filters.sport.kind === 'none' ? t.noSport : '',
    filters.search && `“${filters.search}”`,
    t.downloadCount(filters.count),
  ].filter(Boolean).join(' · ')

  return (
    <Modal labelledBy={titleId} onClose={close}>
      <div className="modal__body">
        <h2 className="modal__title" id={titleId}>
          {t.downloadTitle}
        </h2>
        <ProblemNotice problem={problem} tone="error" />
        <div role="group" aria-labelledby={formatId} className="roster-format">
          <p className="field__label" id={formatId}>
            {t.format}
          </p>
          <div className="roster-format__options">
            {(['docx', 'pdf'] as const).map((option) => (
              <Button
                key={option}
                variant={format === option ? 'primary' : 'secondary'}
                aria-pressed={format === option}
                onClick={() => setFormat(option)}
              >
                {option === 'docx' ? t.word : t.pdf}
              </Button>
            ))}
          </div>
        </div>
        <div role="group" aria-labelledby={whichId} className="roster-format">
          <p className="field__label" id={whichId}>
            {t.downloadWhich}
          </p>
          <div className="roster-format__options">
            <Button variant={whole ? 'primary' : 'secondary'} aria-pressed={whole} onClick={() => setWhole(true)}>
              {t.wholeTitle}
            </Button>
            {/* With nobody on the table there is nothing to download. */}
            <Button variant={whole ? 'secondary' : 'primary'} aria-pressed={!whole} disabled={filters.count === 0} onClick={() => setWhole(false)}>
              {t.filteredTitle}
            </Button>
          </div>
          <p className="roster-whole__text">{whole ? t.wholeText : shown}</p>
        </div>
        <div className="modal__actions">
          <Button aria-disabled={!online || undefined} onClick={() => void download()}>
            {t.downloadConfirm}
          </Button>
          <Button variant="secondary" onClick={close}>
            {t.cancel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
