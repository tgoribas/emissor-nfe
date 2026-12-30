import { Injectable } from '@nestjs/common';
import { formatarDataFiscal } from '../../../common/utils/data-fiscal.util';
import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
import { CancelarNfseDto } from '../dto/cancelar-nfse.dto';
import { EmitirNfseDto, EnderecoNfseDto, RetencoesNfseDto } from '../dto/emitir-nfse.dto';
import { EVENTO_CANCELAMENTO, montarIdDps, montarIdPedidoCancelamento } from '../util/id-nfse.util';
import { semIncidenciaDeIss } from '../util/validar-nfse.util';
import {
  dinheiro,
  grupo,
  NAMESPACE_NFSE,
  percentual,
  tag,
  VERSAO_APLICATIVO,
  VERSAO_LEIAUTE,
} from '../util/xml-nfse.util';

type EmitenteDps = Pick<EmitenteEntity, 'cnpj' | 'codigoMunicipioIbge'>;

const SIMPLES = { NAO: '1', MEI: '2', ME_EPP: '3' };
/** O relógio do servidor pode estar adiantado, e a DPS não pode nascer no futuro (E0008). */
const FOLGA_RELOGIO_MS = 60_000;

/** Monta a DPS e o pedido de cancelamento no leiaute 1.02, na ordem exigida pelo XSD. */
@Injectable()
export class DpsXmlBuilderService {
  montarDps(dto: EmitirNfseDto, emitente: EmitenteDps, ambiente: '1' | '2', agora = new Date()) {
    const idDps = montarIdDps({
      municipioEmissor: emitente.codigoMunicipioIbge,
      cpfCnpj: emitente.cnpj,
      serie: dto.serie,
      numero: dto.numero,
    });
    const { prestador, servico, ibsCbs } = dto;

    const conteudo = [
      tag('tpAmb', ambiente),
      tag('dhEmi', this.dataEmissao(dto.dataCompetencia, agora)),
      tag('verAplic', VERSAO_APLICATIVO),
      tag('serie', dto.serie),
      tag('nDPS', dto.numero),
      tag('dCompet', dto.dataCompetencia),
      tag('tpEmit', '1'),
      tag('finNFSe', '0'),
      tag('cLocEmi', emitente.codigoMunicipioIbge),
      // Nome e endereço do prestador vêm do cadastro nacional: enviá-los gera rejeição (E0121, E0128)
      grupo(
        'prest',
        this.documento(emitente.cnpj),
        tag('IM', prestador.inscricaoMunicipal),
        tag('fone', prestador.telefone),
        tag('email', prestador.email),
        grupo(
          'regTrib',
          tag('opSimpNac', SIMPLES[prestador.optanteSimples]),
          tag('regApTribSN', prestador.regimeApuracaoSimples),
          tag('regEspTrib', prestador.regimeEspecial || '0'),
        ),
      ),
      dto.tomador
        ? grupo(
            'toma',
            this.documento(dto.tomador.cpfCnpj),
            tag('IM', dto.tomador.inscricaoMunicipal),
            tag('xNome', dto.tomador.nome),
            this.endereco(dto.tomador.endereco),
            tag('fone', dto.tomador.telefone),
            tag('email', dto.tomador.email),
          )
        : '',
      tag('indDest', ibsCbs?.destinatario ? '1' : '0'),
      ibsCbs?.destinatario
        ? grupo(
            'dest',
            this.documento(ibsCbs.destinatario.cpfCnpj),
            tag('xNome', ibsCbs.destinatario.nome),
            this.endereco(ibsCbs.destinatario.endereco),
            tag('fone', ibsCbs.destinatario.telefone),
            tag('email', ibsCbs.destinatario.email),
          )
        : '',
      grupo(
        'serv',
        grupo('locPrest', tag('cLocPrestacao', dto.municipioPrestacaoIbge)),
        grupo(
          'cServ',
          tag('cTribNac', servico.codigoTributacaoNacional),
          tag('cTribMun', servico.codigoTributacaoMunicipal),
          tag('cNBS', servico.codigoNbs),
          tag('xDescServ', servico.descricao),
        ),
        this.obra(servico.obra),
        grupo('infoCompl', tag('xInfComp', servico.informacoesComplementares)),
      ),
      this.valores(dto),
      this.ibsCbs(dto),
    ].join('');

    return {
      idDps,
      xml:
        `<?xml version="1.0" encoding="UTF-8"?>` +
        `<DPS xmlns="${NAMESPACE_NFSE}" versao="${VERSAO_LEIAUTE}"><infDPS Id="${idDps}">${conteudo}</infDPS></DPS>`,
    };
  }

  montarPedidoCancelamento(
    chaveAcesso: string,
    dto: CancelarNfseDto,
    emitente: EmitenteDps,
    ambiente: '1' | '2',
    agora = new Date(),
  ): string {
    const conteudo = [
      tag('tpAmb', ambiente),
      tag('verAplic', VERSAO_APLICATIVO),
      tag('dhEvento', formatarDataFiscal(new Date(agora.getTime() - FOLGA_RELOGIO_MS))),
      tag(emitente.cnpj.length === 11 ? 'CPFAutor' : 'CNPJAutor', emitente.cnpj),
      tag('chNFSe', chaveAcesso),
      grupo(
        `e${EVENTO_CANCELAMENTO}`,
        tag('xDesc', 'Cancelamento de NFS-e'),
        tag('cMotivo', dto.codigoMotivo),
        tag('xMotivo', dto.justificativa),
      ),
    ].join('');
    return (
      `<?xml version="1.0" encoding="UTF-8"?>` +
      `<pedRegEvento xmlns="${NAMESPACE_NFSE}" versao="${VERSAO_LEIAUTE}">` +
      `<infPedReg Id="${montarIdPedidoCancelamento(chaveAcesso)}">${conteudo}</infPedReg></pedRegEvento>`
    );
  }

  /** Aplica a folga do relógio, sem voltar para um dia anterior ao da competência (E0015). */
  private dataEmissao(competencia: string, agora: Date): string {
    const comFolga = formatarDataFiscal(new Date(agora.getTime() - FOLGA_RELOGIO_MS));
    return comFolga.slice(0, 10) >= competencia ? comFolga : formatarDataFiscal(agora);
  }

  private documento(cpfCnpj: string): string {
    return tag(cpfCnpj.length === 11 ? 'CPF' : 'CNPJ', cpfCnpj);
  }

  private endereco(endereco?: EnderecoNfseDto): string {
    if (!endereco) return '';
    return grupo(
      'end',
      grupo('endNac', tag('cMun', endereco.codigoMunicipioIbge), tag('CEP', endereco.cep)),
      tag('xLgr', endereco.logradouro),
      tag('nro', endereco.numero),
      tag('xCpl', endereco.complemento),
      tag('xBairro', endereco.bairro),
    );
  }

  private obra(obra: EmitirNfseDto['servico']['obra']): string {
    if (!obra) return '';
    const { endereco } = obra;
    return grupo(
      'obra',
      tag('inscImobFisc', obra.inscricaoImobiliaria),
      tag('cObra', obra.codigo),
      tag('cCIB', obra.cib),
      endereco
        ? grupo(
            'end',
            tag('CEP', endereco.cep),
            tag('xLgr', endereco.logradouro),
            tag('nro', endereco.numero),
            tag('xCpl', endereco.complemento),
            tag('xBairro', endereco.bairro),
          )
        : '',
    );
  }

  private valores(dto: EmitirNfseDto): string {
    const { valores } = dto;
    return grupo(
      'valores',
      grupo('vServPrest', dinheiro('vServ', valores.servico)),
      grupo(
        'vDescCondIncond',
        dinheiro('vDescIncond', valores.descontoIncondicionado),
        dinheiro('vDescCond', valores.descontoCondicionado),
      ),
      grupo('vAjusteBC', dinheiro('vAjusteBCISSQN', valores.deducoes)),
      grupo(
        'trib',
        grupo(
          'tribMun',
          tag('tribISSQN', semIncidenciaDeIss(dto) ? '4' : '1'),
          tag('tpRetISSQN', valores.issRetido ? '2' : '1'),
          percentual('pAliq', valores.aliquotaIss),
        ),
        this.retencoesFederais(valores.retencoes),
        grupo('totTrib', this.totalTributos(dto)),
      ),
    );
  }

  /** No leiaute, vRetCSLL leva a soma de PIS, COFINS e CSLL retidos, e tpRetPisCofins diz quais são (NT 007). */
  private retencoesFederais(retencoes: RetencoesNfseDto = {}): string {
    const { pis = 0, cofins = 0, csll = 0, inss, irrf } = retencoes || {};
    const soma = Math.round(((pis || 0) + (cofins || 0) + (csll || 0)) * 100) / 100;
    const combinacao = `${pis ? 'P' : ''}${cofins ? 'C' : ''}${csll ? 'L' : ''}`;
    const tipos = { PCL: '3', PC: '4', P: '5', C: '6', CL: '7', L: '8', PL: '9' };
    return grupo(
      'tribFed',
      combinacao ? grupo('piscofins', tag('CST', '00'), tag('tpRetPisCofins', tipos[combinacao])) : '',
      dinheiro('vRetCP', inss),
      dinheiro('vRetIRRF', irrf),
      dinheiro('vRetCSLL', soma),
    );
  }

  private totalTributos({ prestador, valores }: EmitirNfseDto): string {
    if (prestador.optanteSimples === 'MEI') return tag('indTotTrib', '0');
    if (prestador.optanteSimples === 'ME_EPP') return percentual('pTotTribSN', valores.totalTributosPercentual);
    const { federal, estadual, municipal } = valores.tributosPorEsfera;
    return grupo(
      'pTotTrib',
      percentual('pTotTribFed', federal),
      percentual('pTotTribEst', estadual),
      percentual('pTotTribMun', municipal),
    );
  }

  private ibsCbs({ ibsCbs }: EmitirNfseDto): string {
    if (!ibsCbs) return '';
    const { consumidorFinal, tributacaoRegular, diferimento } = ibsCbs;
    return grupo(
      'IBSCBS',
      typeof consumidorFinal === 'boolean' ? tag('indFinal', consumidorFinal ? '1' : '0') : '',
      tag('cIndOp', ibsCbs.indicadorOperacao),
      tag('tpOper', ibsCbs.tipoOperacao),
      grupo('gRefNFSe', ...(ibsCbs.notasReferenciadas || []).map((chave) => tag('refNFSe', chave))),
      tag('tpEnteGov', ibsCbs.tipoEnteGovernamental),
      grupo(
        'valores',
        grupo(
          'trib',
          tag('CST', ibsCbs.cst),
          tag('cClassTrib', ibsCbs.classificacaoTributaria),
          grupo(
            'gIBSCBS',
            tag('cCredPres', ibsCbs.creditoPresumido),
            tributacaoRegular
              ? grupo(
                  'gTribRegular',
                  tag('CSTReg', tributacaoRegular.cst),
                  tag('cClassTribReg', tributacaoRegular.classificacaoTributaria),
                )
              : '',
            diferimento
              ? grupo(
                  'gDif',
                  percentual('pDifUF', diferimento.ibsUf),
                  percentual('pDifMun', diferimento.ibsMunicipio),
                  percentual('pDifCBS', diferimento.cbs),
                )
              : '',
          ),
        ),
      ),
    );
  }
}
