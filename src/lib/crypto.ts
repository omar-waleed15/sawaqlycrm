import crypto from 'crypto';

export type SocialCredentialPlatform = 'facebook' | 'instagram' | 'tiktok';

export interface SocialPlatformCredential {
  email?: string;
  password?: string;
}

export type SocialCredentialsMap = Partial<Record<SocialCredentialPlatform, SocialPlatformCredential>>;

const SOCIAL_PLATFORMS: readonly SocialCredentialPlatform[] = ['facebook', 'instagram', 'tiktok'];
const ENCRYPTED_PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';

/**
 * Derive a 32-byte AES-256 key from CREDENTIALS_ENCRYPTION_KEY.
 */
function getEncryptionKey(): Buffer {
  const raw = process.env.CREDENTIALS_ENCRYPTION_KEY?.trim();
  if (!raw) {
    throw new Error('CREDENTIALS_ENCRYPTION_KEY is not configured on the server');
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }

  try {
    const asBase64 = Buffer.from(raw, 'base64');
    if (asBase64.length === 32 && asBase64.toString('base64').replace(/=+$/, '') === raw.replace(/=+$/, '')) {
      return asBase64;
    }
  } catch {
    // Fall through to length check / SHA-256 derivation
  }

  if (raw.length < 16) {
    throw new Error('CREDENTIALS_ENCRYPTION_KEY must be at least 16 characters (64 hex chars recommended)');
  }

  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

/**
 * Encrypt a plaintext secret with AES-256-GCM.
 */
export function encryptSecret(plaintext: string): string {
  if (!plaintext) return '';
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${ENCRYPTED_PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypt a secret encrypted with encryptSecret(). Returns legacy plaintext strings untouched.
 */
export function decryptSecret(stored: string): string {
  if (!stored) return '';
  if (!stored.startsWith(ENCRYPTED_PREFIX)) {
    return stored;
  }

  const payload = stored.slice(ENCRYPTED_PREFIX.length);
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted credential payload format');
  }

  const [ivHex, tagHex, dataHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const data = Buffer.from(dataHex, 'hex');

  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error('Invalid encrypted credential metadata');
  }

  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Normalize raw social_credentials input to allowed platform keys and clean strings.
 */
export function sanitizeSocialCredentials(input: unknown): SocialCredentialsMap {
  if (!input || typeof input !== 'object') return {};
  const source = input as Record<string, any>;
  const result: SocialCredentialsMap = {};

  for (const platform of SOCIAL_PLATFORMS) {
    const entry = source[platform];
    if (!entry || typeof entry !== 'object') continue;
    const email = typeof entry.email === 'string' ? entry.email : '';
    const password = typeof entry.password === 'string' ? entry.password : '';
    if (email || password) {
      result[platform] = { email, password };
    }
  }

  return result;
}

/**
 * Return true if at least one platform contains a non-empty email or password.
 */
export function hasAnySocialCredentials(creds: unknown): boolean {
  const sanitized = sanitizeSocialCredentials(creds);
  return SOCIAL_PLATFORMS.some((p) => {
    const item = sanitized[p];
    return Boolean(item?.email?.trim() || item?.password);
  });
}

/**
 * Encrypt passwords across facebook, instagram, and tiktok credential entries.
 */
export function encryptSocialCredentials(input: unknown): SocialCredentialsMap {
  const sanitized = sanitizeSocialCredentials(input);
  const output: SocialCredentialsMap = {};

  for (const platform of SOCIAL_PLATFORMS) {
    const entry = sanitized[platform];
    if (!entry) continue;
    const email = entry.email ?? '';
    const password = entry.password ? encryptSecret(entry.password) : '';
    if (email || password) {
      output[platform] = { email, password };
    }
  }

  return output;
}

/**
 * Decrypt passwords across facebook, instagram, and tiktok credential entries.
 */
export function decryptSocialCredentials(stored: unknown): SocialCredentialsMap {
  const sanitized = sanitizeSocialCredentials(stored);
  const output: SocialCredentialsMap = {};

  for (const platform of SOCIAL_PLATFORMS) {
    const entry = sanitized[platform];
    if (!entry) continue;
    const email = entry.email ?? '';
    const password = entry.password ? decryptSecret(entry.password) : '';
    if (email || password) {
      output[platform] = { email, password };
    }
  }

  return output;
}
