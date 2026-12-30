import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CertificadoEntity } from './entity/certificado.entity';
import { UploadCertificadoDto } from './dto/upload-certificado.dto';
import * as crypto from 'crypto';

@Injectable()
export class CertificadoService {
  private readonly secretKey: Buffer;

  constructor(
    @InjectRepository(CertificadoEntity)
    private readonly certificadoRepository: Repository<CertificadoEntity>,
  ) {
    const encryptionKey = process.env.ENCRYPTION_KEY;
    if (!encryptionKey || encryptionKey.length < 32) {
      throw new Error(
        'ENCRYPTION_KEY ausente ou com menos de 32 caracteres. ' +
          'Defina uma chave forte no ambiente — a aplicação não sobe sem ela.',
      );
    }
    this.secretKey = crypto.createHash('sha256').update(encryptionKey).digest();
  }

  // Formato: iv:authTag:ciphertext (hex)
  private encrypt(text: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.secretKey, iv);
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
  }

  private decrypt(hash: string): string {
    const parts = hash.split(':');

    // Formato legado (aes-256-cbc, sem autenticação): iv:ciphertext
    if (parts.length === 2) {
      const [ivHex, encryptedText] = parts;
      const decipher = crypto.createDecipheriv(
        'aes-256-cbc',
        this.secretKey,
        Buffer.from(ivHex, 'hex'),
      );
      let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      return decrypted;
    }

    const [ivHex, authTagHex, encryptedText] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      this.secretKey,
      Buffer.from(ivHex, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
    let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  }

  // Registros anteriores à criptografia do PFX guardam o base64 puro,
  // que nunca contém ':' — a presença do separador identifica o formato cifrado.
  private decryptPfx(stored: string): Buffer {
    const base64 = stored.includes(':') ? this.decrypt(stored) : stored;
    return Buffer.from(base64, 'base64');
  }

  async upload(dto: UploadCertificadoDto): Promise<Omit<CertificadoEntity, 'senhaCriptografada' | 'arquivoPfxBase64'>> {
    let pfxBuffer: Buffer;
    try {
      pfxBuffer = Buffer.from(dto.arquivoPfxBase64, 'base64');
    } catch {
      throw new BadRequestException('Arquivo PFX em formato Base64 inválido');
    }

    // 1. Validação Imediata da Senha e Conteúdo do Certificado com node-forge
    const forge = require('node-forge');
    let validadeInicio: Date | null = null;
    let validadeFim: Date | null = null;
    let serialNumber: string | null = null;

    try {
      const pfxAsn1 = forge.asn1.fromDer(pfxBuffer.toString('binary'));
      const pfx = forge.pkcs12.pkcs12FromAsn1(pfxAsn1, dto.senha);

      for (const safeContent of pfx.safeContents) {
        for (const safeBag of safeContent.safeBags) {
          if (safeBag.cert) {
            validadeInicio = new Date(safeBag.cert.validity.notBefore);
            validadeFim = new Date(safeBag.cert.validity.notAfter);
            serialNumber = safeBag.cert.serialNumber;
            break;
          }
        }
      }
    } catch (err) {
      throw new BadRequestException(
        'Senha do certificado digital A1 incorreta ou arquivo PFX inválido. Verifique a senha e tente novamente.',
      );
    }

    let certificado = await this.certificadoRepository.findOne({
      where: { emitenteId: dto.emitenteId },
    });

    const senhaCriptografada = this.encrypt(dto.senha);
    const arquivoPfxCriptografado = this.encrypt(dto.arquivoPfxBase64);

    if (certificado) {
      certificado.arquivoPfxBase64 = arquivoPfxCriptografado;
      certificado.senhaCriptografada = senhaCriptografada;
      certificado.validadeInicio = validadeInicio;
      certificado.validadeFim = validadeFim;
      certificado.serialNumber = serialNumber;
      certificado.ativo = true;
    } else {
      certificado = this.certificadoRepository.create({
        emitenteId: dto.emitenteId,
        arquivoPfxBase64: arquivoPfxCriptografado,
        senhaCriptografada,
        validadeInicio,
        validadeFim,
        serialNumber,
        ativo: true,
      });
    }

    const saved = await this.certificadoRepository.save(certificado);
    const { senhaCriptografada: _, arquivoPfxBase64: __, ...safeResult } = saved;
    return safeResult as any;
  }

  /** Única leitura que traz o PFX e a senha: as colunas ficam fora das consultas comuns (select: false). */
  private async buscarAtivoComSegredos(emitenteId: string): Promise<CertificadoEntity> {
    const cert = await this.certificadoRepository
      .createQueryBuilder('cert')
      .addSelect(['cert.arquivoPfxBase64', 'cert.senhaCriptografada'])
      .where('cert.emitenteId = :emitenteId AND cert.ativo = true', { emitenteId })
      .getOne();

    if (!cert) {
      throw new NotFoundException('Certificado digital ativo não encontrado para este emitente');
    }
    return cert;
  }

  async getCertificadoDecrypted(emitenteId: string) {
    const cert = await this.buscarAtivoComSegredos(emitenteId);

    return {
      pfxBuffer: this.decryptPfx(cert.arquivoPfxBase64),
      senha: this.decrypt(cert.senhaCriptografada),
    };
  }

  async getCertificadoPem(emitenteId: string) {
    const cert = await this.buscarAtivoComSegredos(emitenteId);

    const senha = this.decrypt(cert.senhaCriptografada);
    const pfxBuffer = this.decryptPfx(cert.arquivoPfxBase64);
    const forge = require('node-forge');

    let pfx: any;
    try {
      const pfxAsn1 = forge.asn1.fromDer(pfxBuffer.toString('binary'));
      pfx = forge.pkcs12.pkcs12FromAsn1(pfxAsn1, senha);
    } catch (err) {
      throw new BadRequestException(
        'Falha ao decodificar certificado A1: Senha inválida ou arquivo corrompido.',
      );
    }

    let privateKey: any = null;
    const certificados: any[] = [];

    for (const safeContent of pfx.safeContents) {
      for (const safeBag of safeContent.safeBags) {
        if (safeBag.key && !privateKey) {
          privateKey = safeBag.key;
        }
        if (safeBag.cert) {
          certificados.push(safeBag.cert);
        }
      }
    }

    if (!privateKey || certificados.length === 0) {
      throw new BadRequestException(
        'Certificado A1 inválido: o arquivo PFX não contém chave privada e certificado.',
      );
    }

    // O PFX traz o certificado do emitente junto com os intermediários da ICP-Brasil,
    // em ordem não garantida: o folha é o que corresponde à chave privada.
    const folha =
      certificados.find(
        (c) => c.publicKey?.n && privateKey.n && c.publicKey.n.compareTo(privateKey.n) === 0,
      ) || certificados[0];

    if (folha.validity?.notAfter && folha.validity.notAfter < new Date()) {
      const vencimento = new Date(folha.validity.notAfter).toLocaleDateString('pt-BR');
      throw new BadRequestException(
        `Certificado A1 vencido em ${vencimento}. Envie um novo certificado para continuar emitindo.`,
      );
    }

    const keyPem = forge.pki.privateKeyToPem(privateKey);
    // Folha primeiro e intermediários em seguida: a SEFAZ exige a cadeia completa no mTLS
    const certPem = [folha, ...certificados.filter((c) => c !== folha)]
      .map((c) => forge.pki.certificateToPem(c))
      .join('');

    return {
      certPem,
      keyPem,
      pfxBuffer,
      senha,
    };
  }

  async findByEmitente(emitenteId: string) {
    const cert = await this.certificadoRepository.findOne({
      where: { emitenteId },
    });

    if (!cert) {
      throw new NotFoundException('Certificado não encontrado');
    }

    const { senhaCriptografada: _, arquivoPfxBase64: __, ...safeResult } = cert;
    return safeResult;
  }
}
