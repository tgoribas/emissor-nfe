import * as crypto from 'crypto';

/** Chave derivada de ENCRYPTION_KEY. Cifra o certificado A1, a senha dele e o CSC da NFC-e. */
export function lerChaveCifra(): Buffer {
  const encryptionKey = process.env.ENCRYPTION_KEY;
  if (!encryptionKey || encryptionKey.length < 32) {
    throw new Error(
      'ENCRYPTION_KEY ausente ou com menos de 32 caracteres. ' +
        'Defina uma chave forte no ambiente — a aplicação não sobe sem ela.',
    );
  }
  return crypto.createHash('sha256').update(encryptionKey).digest();
}

/** Formato: iv:authTag:ciphertext (hex) */
export function cifrar(texto: string, chave: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', chave, iv);
  let cifrado = cipher.update(texto, 'utf8', 'hex');
  cifrado += cipher.final('hex');
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${cifrado}`;
}

export function decifrar(cifrado: string, chave: Buffer): string {
  const partes = cifrado.split(':');

  // Formato legado (aes-256-cbc, sem autenticação): iv:ciphertext
  if (partes.length === 2) {
    const [iv, conteudo] = partes;
    const decipher = crypto.createDecipheriv('aes-256-cbc', chave, Buffer.from(iv, 'hex'));
    return decipher.update(conteudo, 'hex', 'utf8') + decipher.final('utf8');
  }

  const [iv, authTag, conteudo] = partes;
  const decipher = crypto.createDecipheriv('aes-256-gcm', chave, Buffer.from(iv, 'hex'));
  decipher.setAuthTag(Buffer.from(authTag, 'hex'));
  return decipher.update(conteudo, 'hex', 'utf8') + decipher.final('utf8');
}
