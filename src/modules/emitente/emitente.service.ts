import { BadRequestException, Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EmitenteEntity } from './entity/emitente.entity';
import { CreateEmitenteDto } from './dto/create-emitente.dto';
import { cifrar, decifrar, lerChaveCifra } from '../../common/utils/cifra.util';

export interface Csc {
  id: string;
  token: string;
}

@Injectable()
export class EmitenteService {
  constructor(
    @InjectRepository(EmitenteEntity)
    private readonly emitenteRepository: Repository<EmitenteEntity>,
  ) {}

  async create(tenantId: string, dto: CreateEmitenteDto): Promise<EmitenteEntity> {
    const existing = await this.emitenteRepository.findOne({
      where: { tenantId, cnpj: dto.cnpj },
    });

    if (existing) {
      throw new ConflictException(
        'Este CNPJ já está cadastrado para este tenant',
      );
    }

    const emitente = this.emitenteRepository.create({ ...this.comCscCifrado(dto), tenantId });
    return this.salvarSemToken(emitente);
  }

  async findAllByTenant(tenantId: string): Promise<EmitenteEntity[]> {
    return this.emitenteRepository.find({
      where: { tenantId },
      relations: ['certificado', 'seriesNumeracao'],
    });
  }

  async findByIdAndTenant(id: string, tenantId: string): Promise<EmitenteEntity> {
    const emitente = await this.emitenteRepository.findOne({
      where: { id, tenantId },
      relations: ['certificado', 'seriesNumeracao'],
    });

    if (!emitente) {
      throw new NotFoundException('Emitente não encontrado para este tenant');
    }

    return emitente;
  }

  async findFirstByTenant(tenantId: string): Promise<EmitenteEntity> {
    const emitente = await this.emitenteRepository.findOne({
      where: { tenantId },
      relations: ['certificado', 'seriesNumeracao'],
    });

    if (!emitente) {
      throw new NotFoundException('Nenhum emitente cadastrado para este tenant');
    }

    return emitente;
  }

  async update(
    id: string,
    tenantId: string,
    dto: import('./dto/update-emitente.dto').UpdateEmitenteDto,
  ): Promise<EmitenteEntity> {
    const emitente = await this.findByIdAndTenant(id, tenantId);

    if (dto.cnpj && dto.cnpj !== emitente.cnpj) {
      const existing = await this.emitenteRepository.findOne({
        where: { tenantId, cnpj: dto.cnpj },
      });
      if (existing && existing.id !== id) {
        throw new ConflictException('Já existe outro emitente com este CNPJ');
      }
    }

    Object.assign(emitente, this.comCscCifrado(dto));
    return this.salvarSemToken(emitente);
  }

  /** CSC para o QR Code versão 2 da NFC-e, ou undefined se o emitente não o cadastrou. */
  async getCsc(id: string): Promise<Csc | undefined> {
    const emitente = await this.emitenteRepository
      .createQueryBuilder('emitente')
      .addSelect('emitente.cscTokenCriptografado')
      .where('emitente.id = :id', { id })
      .getOne();
    if (!emitente?.cscId || !emitente.cscTokenCriptografado) return undefined;
    return { id: emitente.cscId, token: decifrar(emitente.cscTokenCriptografado, lerChaveCifra()) };
  }

  /**
   * Troca cscToken pela coluna cifrada. Os dois campos andam juntos, e null nos dois apaga o CSC.
   * O PUT não passa pela validação do DTO, por isso o formato é conferido aqui.
   */
  private comCscCifrado<T extends { cscId?: string; cscToken?: string }>(dto: T): Partial<EmitenteEntity> {
    const { cscId, cscToken, cscTokenCriptografado: _, ...resto } = dto as any;
    if (cscId === undefined && cscToken === undefined) return resto;
    if (cscId === null && cscToken === null) return { ...resto, cscId: null, cscTokenCriptografado: null };
    if (!/^\d{1,6}$/.test(cscId ?? '') || !/^[0-9A-Za-z-]{16,36}$/.test(cscToken ?? '')) {
      throw new BadRequestException(
        'envie juntos cscId (1 a 6 dígitos) e cscToken (16 a 36 letras, números ou hífens); null nos dois apaga o CSC',
      );
    }
    return { ...resto, cscId, cscTokenCriptografado: cifrar(cscToken, lerChaveCifra()) };
  }

  private async salvarSemToken(emitente: EmitenteEntity): Promise<EmitenteEntity> {
    const salvo = await this.emitenteRepository.save(emitente);
    delete salvo.cscTokenCriptografado;
    return salvo;
  }
}
