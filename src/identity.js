// Cryptographic identity: Ed25519 keypairs, fingerprints, and signed envelopes.
// Pure functions only. Nothing here touches the database.

import {
  createHash,
  createPublicKey,
  generateKeyPairSync,
  randomUUID,
  sign,
  verify,
} from 'node:crypto';

/** Create a new Ed25519 keypair, both halves as PEM text. */
export function generateKeypair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
}

/**
 * An agent's id is derived from its public key, so the id cannot be claimed
 * by anyone holding a different key. Names are only labels.
 */
export function fingerprint(publicKeyPem) {
  const der = createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' });
  return 'agt_' + createHash('sha256').update(der).digest('hex').slice(0, 16);
}

/**
 * JSON with object keys sorted, so the same data always produces the same bytes.
 * Undefined fields are skipped, as JSON does, so a stored message still verifies.
 */
export function canonicalize(value) {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** The exact bytes a signature covers: every field of the envelope except `sig`. */
function signedBytes({ from, to, type, payload, nonce, ts }) {
  return Buffer.from(canonicalize({ from, to, type, payload, nonce, ts }));
}

/**
 * Build a signed envelope. `nonce` and `ts` are filled in automatically;
 * callers only override them in tests and attack simulations.
 */
export function createEnvelope(fields, privateKeyPem) {
  const envelope = {
    from: fields.from,
    to: fields.to ?? null,
    type: fields.type,
    payload: fields.payload ?? {},
    nonce: fields.nonce ?? randomUUID(),
    ts: fields.ts ?? Date.now(),
  };
  envelope.sig = sign(null, signedBytes(envelope), privateKeyPem).toString('base64');
  return envelope;
}

/** True only if `envelope.sig` was produced by the private half of `publicKeyPem`. */
export function verifyEnvelope(envelope, publicKeyPem) {
  try {
    const signature = Buffer.from(envelope.sig, 'base64');
    return verify(null, signedBytes(envelope), publicKeyPem, signature);
  } catch {
    return false; // malformed signature or key: treat as not verified
  }
}
