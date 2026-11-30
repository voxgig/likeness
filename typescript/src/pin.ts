
import { createHash, type X509Certificate } from 'node:crypto'
import { isIP } from 'node:net'
import tls from 'node:tls'

const PIN = /^sha256:(?:[0-9a-fA-F]{64}|[0-9a-fA-F]{2}(?::[0-9a-fA-F]{2}){31})$/

export class PinError extends Error {}

// `sha256:` and the hex digest, bare or as colon-joined pairs, either case.
export function parsePin (text: unknown): string {
  if ('string' !== typeof text || !PIN.test(text)) throw new PinError('not a sha256 certificate fingerprint')
  return 'sha256:' + text.slice('sha256:'.length).replace(/:/g, '').toLowerCase()
}

export function fingerprintOf (der: Uint8Array): string {
  return 'sha256:' + createHash('sha256').update(der).digest('hex')
}

export type Refusal = 'changed' | 'expired' | 'not-yet-valid' | 'wrong-host' | 'invalid'

export class CertificateError extends Error {
  refusal: Refusal
  constructor (refusal: Refusal) {
    super('the certificate was refused: ' + refusal)
    this.name = 'CertificateError'
    this.refusal = refusal
  }
}

type Endpoint = { host: string, port: number, servername?: string }

function endpointOf (url: URL): Endpoint {
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1')
  return { host, port: '' === url.port ? 443 : Number(url.port), servername: 0 === isIP(host) ? host : undefined }
}

/* The certificate a server presents, from a handshake that Node's own
 * verification then ends, so nothing is written on it. Node raises its
 * internal `secure` event before that verification, and it is the one moment
 * the certificate of a refused handshake can still be read. */
function presented (at: Endpoint): Promise<X509Certificate> {
  return new Promise((resolve, reject) => {
    let cert: X509Certificate | undefined
    const socket = tls.connect({ host: at.host, port: at.port, servername: at.servername })
    socket.prependListener('secure', () => { cert = socket.getPeerX509Certificate() })
    const done = (err?: Error): void => {
      socket.destroy()
      if (undefined !== cert) resolve(cert)
      else reject(err ?? new CertificateError('invalid'))
    }
    socket.once('secureConnect', () => done())
    socket.on('error', done)
  })
}

export async function presentedCertificate (base: string): Promise<X509Certificate> {
  const url = new URL(base)
  if ('https:' !== url.protocol) throw new CertificateError('invalid')
  return presented(endpointOf(url))
}

// The fingerprint of the certificate an https base presents, by the same
// probe, so pinning it writes nothing to the server either.
export async function presentedFingerprint (base: string): Promise<string> {
  return fingerprintOf((await presentedCertificate(base)).raw)
}
