// System-generated site passwords only (Decision D-03): 10 characters from a 31-character alphabet
// without look-alikes (no I, L, O, 0, 1), about 49 bits, shown once in groups like ABCD-EFGH-JK.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // 23 letters + 8 digits = 31

export function generatePassword(length = 10): string {
  const limit = 256 - (256 % ALPHABET.length); // 248, so there is no modulo bias
  let out = "";
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < limit && out.length < length) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

export const groupPassword = (p: string): string => p.replace(/(.{4})(?=.)/g, "$1-");

/** Staff may type the group dashes or lower case when comparing; the stored value is always plain upper case. */
export const normalizePassword = (p: string): string => p.replace(/[\s-]/g, "").toUpperCase();
