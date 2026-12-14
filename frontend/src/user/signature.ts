/** A drawn PNG (data URL), or the full name typed by a person who cannot draw (E-230). */
export type Signature = { typed: boolean; png: string; name: string }
export const NO_SIGNATURE: Signature = { typed: false, png: '', name: '' }
export const signed = (signature: Signature) => signature.typed ? signature.name.trim() !== '' : signature.png !== ''
