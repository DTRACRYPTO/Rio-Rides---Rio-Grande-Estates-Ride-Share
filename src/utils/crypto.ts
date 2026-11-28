/**
 * Client-side AES-256-GCM encryption for private expiring ride messages.
 * Messages are encrypted in browser memory before transmission/persistence.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveRideAesKey(rideId: string): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(`rio-rides-e2e-channel:${rideId}`),
    {name: 'PBKDF2'},
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: textEncoder.encode(`veguita-nm-${rideId}`),
      iterations: 50000,
      hash: 'SHA-256',
    },
    keyMaterial,
    {name: 'AES-GCM', length: 256},
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptRideMessage(
  rideId: string,
  plaintext: string
): Promise<{ciphertext: string; iv: string}> {
  const key = await deriveRideAesKey(rideId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    {name: 'AES-GCM', iv},
    key,
    textEncoder.encode(plaintext)
  );
  return {
    ciphertext: toBase64(new Uint8Array(encrypted)),
    iv: toBase64(iv),
  };
}

export async function decryptRideMessage(
  rideId: string,
  ciphertext: string,
  iv: string
): Promise<string> {
  try {
    const key = await deriveRideAesKey(rideId);
    const decrypted = await crypto.subtle.decrypt(
      {name: 'AES-GCM', iv: fromBase64(iv) as Uint8Array<ArrayBuffer>},
      key,
      fromBase64(ciphertext) as Uint8Array<ArrayBuffer>
    );
    return textDecoder.decode(decrypted);
  } catch {
    return '[Encrypted message unavailable]';
  }
}
