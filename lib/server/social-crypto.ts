/**
 * AES-256-GCM encryption for social provider tokens at rest.
 *
 * Tokens are stored in Firestore `social_accounts` (server-only collection,
 * denied to every client in firestore.rules) but NEVER in plaintext: each
 * token is encrypted with SOCIAL_TOKEN_ENCRYPTION_KEY (base64-encoded
 * 32-byte key, server env only). The platform id is bound as GCM additional
 * authenticated data, so a ciphertext copied to another platform's document
 * will not decrypt.
 *
 * Fail closed: without a valid key, encryption and decryption throw. There
 * is no plaintext fallback.
 *
 * Format: v1.<iv base64url>.<authTag base64url>.<ciphertext base64url>
 */
import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

export class SocialCryptoError extends Error {}

const FORMAT_VERSION = "v1";
const IV_BYTES = 12; // GCM standard nonce size

function loadKey(): Buffer {
  const raw = process.env.SOCIAL_TOKEN_ENCRYPTION_KEY?.trim();
  if (!raw) {
    throw new SocialCryptoError(
      "SOCIAL_TOKEN_ENCRYPTION_KEY is not set; refusing to store or read provider tokens."
    );
  }
  let key: Buffer;
  try {
    key = Buffer.from(raw, "base64");
  } catch {
    throw new SocialCryptoError("SOCIAL_TOKEN_ENCRYPTION_KEY is not valid base64.");
  }
  if (key.length !== 32) {
    throw new SocialCryptoError(
      "SOCIAL_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes (AES-256). Generate one with: openssl rand -base64 32"
    );
  }
  return key;
}

export function isEncryptionConfigured(): boolean {
  try {
    loadKey();
    return true;
  } catch {
    return false;
  }
}

/** Encrypt a token. `context` (platform id) is authenticated, not stored. */
export function encryptToken(plaintext: string, context: string): string {
  if (!plaintext) throw new SocialCryptoError("Refusing to encrypt an empty token.");
  const key = loadKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    FORMAT_VERSION,
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

/** Decrypt a token produced by encryptToken with the same context. */
export function decryptToken(stored: string, context: string): string {
  const key = loadKey();
  const parts = typeof stored === "string" ? stored.split(".") : [];
  if (parts.length !== 4 || parts[0] !== FORMAT_VERSION) {
    throw new SocialCryptoError("Stored token has an unrecognised format.");
  }
  try {
    const iv = Buffer.from(parts[1], "base64url");
    const tag = Buffer.from(parts[2], "base64url");
    const ciphertext = Buffer.from(parts[3], "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    // Wrong key, wrong platform context, or tampered ciphertext. Never
    // include token material in the error.
    throw new SocialCryptoError(
      "Stored token could not be decrypted (wrong SOCIAL_TOKEN_ENCRYPTION_KEY or corrupted data). Reconnect the account."
    );
  }
}
