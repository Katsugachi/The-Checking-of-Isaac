/**
 * The Binding of Isaac canonical run-seed codec. This validates seed text and
 * extracts its numeric value, not a claim of generation parity.
 * References: Isaac Lua Seeds.Seed2String/String2Seed; Rebirth seed format
 * documented in the Eden Generation technical notes.
 */
export const SEED_ALPHABET = "ABCDEFGHJKLMNPQRSTWXYZ01234V6789";
const SEED_MASK = 0x0fef7ffd;
const MAX_UINT32 = 0xffffffff;

function checksum(value) {
  let sum = 0;
  for (let n = value; n !== 0; n >>>= 5) {
    sum = (sum + (n & 0xff)) & 0xff;
    sum = ((sum << 1) | (sum >>> 7)) & 0xff;
  }
  return sum;
}

function format(compact) {
  return `${compact.slice(0, 4)} ${compact.slice(4)}`;
}

export function encodeSeed(value) {
  if (!Number.isInteger(value) || value < 1 || value > MAX_UINT32) {
    throw new RangeError("An Isaac run seed must be a nonzero unsigned 32-bit integer.");
  }
  // JavaScript Numbers are exact up to 2^53−1; this packed value has 40 bits.
  let packed = ((value ^ SEED_MASK) >>> 0) * 256 + checksum(value);
  let compact = "";
  for (let i = 0; i < 8; i++) {
    compact = SEED_ALPHABET[packed % 32] + compact;
    packed = Math.floor(packed / 32);
  }
  return format(compact);
}

export function parseSeed(input) {
  const failure = (code, message) => ({ ok: false, code, message });
  if (typeof input !== "string") return failure("type", "Enter an eight-character Isaac run seed.");
  const stripped = input.replace(/\s/g, "");
  if (stripped.length !== 8) return failure("length", "Enter all eight seed characters.");
  if (!/^[0-9A-Za-z]{8}$/.test(stripped)) {
    return failure("alphabet", "Use only the canonical letters and digits shown in the game.");
  }
  const compact = stripped.toUpperCase();
  let packed = 0;
  for (const symbol of compact) {
    const digit = SEED_ALPHABET.indexOf(symbol);
    if (digit < 0) {
      return failure("alphabet", `“${symbol}” is not used in canonical Isaac run seeds.`);
    }
    packed = packed * 32 + digit;
  }
  const value = (Math.floor(packed / 256) ^ SEED_MASK) >>> 0;
  if (checksum(value) !== packed % 256) {
    return failure("checksum", "The seed checksum does not match. Check the code on the game’s pause screen.");
  }
  if (value === 0) return failure("zero", "This code represents a reserved seed, not a normal run.");
  return { ok: true, seed: format(compact), compact, value };
}
