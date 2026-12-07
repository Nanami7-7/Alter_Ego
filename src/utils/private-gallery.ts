import { readFileSync } from "node:fs";
import { createDecipheriv, pbkdf2Sync } from "node:crypto";

export function readPrivatePng(file: string, password: string): string {
  const data = readFileSync(file);
  const key = pbkdf2Sync(password, data.subarray(0, 16), 100000, 32, "sha256");
  const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(16, 28));
  decipher.setAuthTag(data.subarray(28, 44));
  const png = Buffer.concat([decipher.update(data.subarray(44)), decipher.final()]);
  return `data:image/png;base64,${png.toString("base64")}`;
}
