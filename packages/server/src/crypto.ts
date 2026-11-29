import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"

export interface EncryptedBlob {
  ciphertext: string
  iv: string
  tag: string
}

export function encryptValues(values: Record<string, string>, key: Buffer): EncryptedBlob {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  const payload = Buffer.concat([cipher.update(JSON.stringify(values), "utf8"), cipher.final()])
  return {
    ciphertext: payload.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64")
  }
}

export function decryptValues(blob: EncryptedBlob, key: Buffer): Record<string, string> {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(blob.iv, "base64"))
  decipher.setAuthTag(Buffer.from(blob.tag, "base64"))
  const payload = Buffer.concat([
    decipher.update(Buffer.from(blob.ciphertext, "base64")),
    decipher.final()
  ])
  return JSON.parse(payload.toString("utf8")) as Record<string, string>
}
