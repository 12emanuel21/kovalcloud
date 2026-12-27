// Sin caracteres ambiguos (0/O, 1/l/I)
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

export const isValidPassword = (value: string) => value.length >= PASSWORD_MIN && value.length <= PASSWORD_MAX;

/** Clave aleatoria segura (crypto.getRandomValues con rechazo para evitar sesgo) */
export function generatePassword(length = 14): string {
  const limit = 256 - (256 % ALPHABET.length);
  let out = '';
  while (out.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (byte < limit && out.length < length) out += ALPHABET[byte % ALPHABET.length];
    }
  }
  return out;
}
