import { gcm } from '@noble/ciphers/aes';
import { pbkdf2Async } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';

self.onmessage = async ({ data }) => {
  try {
    const key = await pbkdf2Async(sha256, data.pwd, data.salt, { c: 100000, dkLen: 32 });
    const bytes = gcm(key, data.iv).decrypt(data.combined);
    self.postMessage({ ok: true, bytes });
  } catch {
    self.postMessage({ ok: false });
  }
};
