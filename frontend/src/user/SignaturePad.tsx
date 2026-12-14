import { useEffect, useId, useRef, type PointerEvent } from 'react'
import { Button, TextField } from '../components'
import { useMessages } from '../i18n'
import type { Signature } from './signature'

// The PNG stays far under the server's 100 KB cap: a thin line on a transparent box at most twice the CSS size.
const MAX_RATIO = 2

export function SignaturePad({ value, onChange, error }: { value: Signature; onChange: (value: Signature) => void; error?: string }) {
  const t = useMessages().registration
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const hintId = useId()
  const errorId = useId()
  const typeButtonId = useId()
  const typed = useRef<HTMLInputElement>(null)
  // Set by the two toggle buttons only, so the first render never takes the focus.
  const toggled = useRef(false)

  // shortcut: the box is sized once when it appears, so a rotation keeps the old size; size it again on resize if that bothers anyone.
  useEffect(() => {
    const box = canvas.current
    const context = box?.getContext('2d')
    if (!box || !context) return
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_RATIO)
    box.width = box.clientWidth * ratio
    box.height = box.clientHeight * ratio
    context.scale(ratio, ratio)
    context.lineWidth = 2
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.strokeStyle = getComputedStyle(box).color
    // Back from the full waiver, the kept drawing is shown again.
    if (value.png) {
      const image = new Image()
      image.onload = () => context.drawImage(image, 0, 0, box.clientWidth, box.clientHeight)
      image.src = value.png
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [value.typed])

  useEffect(() => {
    if (!toggled.current) return
    toggled.current = false
    if (value.typed) typed.current?.focus()
    else document.getElementById(typeButtonId)?.focus()
  }, [value.typed, typeButtonId])

  function toggle(typedMode: boolean) {
    toggled.current = true
    onChange({ ...value, typed: typedMode })
  }

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    return [event.clientX - box.left, event.clientY - box.top] as const
  }

  function start(event: PointerEvent<HTMLCanvasElement>) {
    const context = event.currentTarget.getContext('2d')
    if (!context) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    drawing.current = true
    const [x, y] = point(event)
    context.beginPath()
    context.moveTo(x, y)
    // A tap leaves a dot, so a short mark still counts as ink.
    context.lineTo(x + 0.1, y)
    context.stroke()
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    const context = event.currentTarget.getContext('2d')
    if (!drawing.current || !context) return
    const [x, y] = point(event)
    context.lineTo(x, y)
    context.stroke()
  }

  function end(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return
    drawing.current = false
    onChange({ ...value, png: event.currentTarget.toDataURL('image/png') })
  }

  function clear() {
    const box = canvas.current
    box?.getContext('2d')?.clearRect(0, 0, box.width, box.height)
    onChange({ ...value, png: '' })
  }

  const errorLine = error && <p id={errorId} className="registration-field-error">{error}</p>
  return <>
    <p className="registration-label">{t.signature}</p>
    {value.typed ? <>
      <TextField ref={typed} label={t.signatureName} value={value.name} maxLength={255} autoComplete="name" required
        error={error} onChange={(event) => onChange({ ...value, name: event.target.value })} />
      <Button className="user-action" variant="link" onClick={() => toggle(false)}>{t.drawSignature}</Button>
    </> : <>
      <p id={hintId} className="registration-caption">{t.signatureHint}</p>
      {/* Not in the tab order: the keyboard signs by typing the name. tabIndex -1 lets an error move the focus here. */}
      <canvas ref={canvas} className="registration-signature" role="img" aria-label={t.signatureArea} tabIndex={-1}
        data-invalid={error ? true : undefined} aria-describedby={[hintId, error ? errorId : ''].filter(Boolean).join(' ')}
        onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} data-testid="signature-pad" />
      {errorLine}
      <Button className="user-action" variant="secondary" disabled={!value.png} onClick={clear}>{t.clearSignature}</Button>
      <Button id={typeButtonId} className="user-action" variant="link" onClick={() => toggle(true)}>{t.typeSignature}</Button>
    </>}
  </>
}
