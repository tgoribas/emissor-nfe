import * as crypto from 'crypto';
import { cifrar, decifrar, lerChaveCifra } from './cifra.util';

const chave = crypto.createHash('sha256').update('x'.repeat(32)).digest();

describe('cifra', () => {
  it('recupera o texto e não repete o resultado', () => {
    expect(decifrar(cifrar('segredo çã', chave), chave)).toBe('segredo çã');
    expect(cifrar('a', chave)).not.toBe(cifrar('a', chave));
  });
  it('lê o formato legado, com aes-256-cbc', () => {
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-cbc', chave, iv);
    const legado = `${iv.toString('hex')}:${cipher.update('senha', 'utf8', 'hex')}${cipher.final('hex')}`;
    expect(decifrar(legado, chave)).toBe('senha');
  });
  it('recusa ENCRYPTION_KEY curta', () => {
    const anterior = process.env.ENCRYPTION_KEY;
    process.env.ENCRYPTION_KEY = 'curta';
    expect(lerChaveCifra).toThrow('ENCRYPTION_KEY');
    if (anterior === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = anterior;
  });
});
