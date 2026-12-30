import { inflateSync } from 'zlib';
import { DanfseService } from './danfse.service';

const CHAVE = '35503082211222333000181000000000000126120000000010';
const longo = (tamanho: number) => 'palavra '.repeat(tamanho).slice(0, tamanho).trim();
const endereco = `<end><endNac><cMun>3304557</cMun><CEP>20040002</CEP></endNac><xLgr>${longo(255)}</xLgr><nro>1</nro><xBairro>Centro</xBairro></end>`;

function nfse(descricao: string, complementares: string): string {
  return `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"><infNFSe Id="NFS${CHAVE}"><xLocEmi>São Paulo</xLocEmi>
<xLocPrestacao>São Paulo</xLocPrestacao><nNFSe>1</nNFSe><cLocIncid>3550308</cLocIncid><xLocIncid>São Paulo</xLocIncid>
<xTribNac>${longo(600)}</xTribNac><ambGer>2</ambGer><cStat>100</cStat><dhProc>2026-12-29T10:00:00-03:00</dhProc>
<emit><CNPJ>11222333000181</CNPJ><xNome>${longo(300)}</xNome><enderNac><xLgr>Rua</xLgr><nro>1</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><UF>SP</UF><CEP>01001000</CEP></enderNac></emit>
<valores><vBC>10.00</vBC><pAliqAplic>5.00</pAliqAplic><vISSQN>0.50</vISSQN><vLiq>10.00</vLiq></valores>
<DPS versao="1.02"><infDPS Id="DPS1"><tpAmb>1</tpAmb><dhEmi>2026-12-29T10:00:00-03:00</dhEmi><serie>1</serie><nDPS>1</nDPS><dCompet>2026-12-29</dCompet><tpEmit>1</tpEmit><finNFSe>0</finNFSe><cLocEmi>3550308</cLocEmi>
<prest><CNPJ>11222333000181</CNPJ><regTrib><opSimpNac>1</opSimpNac><regEspTrib>0</regEspTrib></regTrib></prest>
<toma><CPF>12345678909</CPF><xNome>${longo(300)}</xNome>${endereco}</toma><dest><CPF>12345678909</CPF><xNome>${longo(150)}</xNome>${endereco}</dest>
<serv><locPrest><cLocPrestacao>3550308</cLocPrestacao></locPrest><cServ><cTribNac>010701</cTribNac><xDescServ>${descricao}</xDescServ></cServ><infoCompl><xInfComp>${complementares}</xInfComp></infoCompl></serv>
<valores><vServPrest><vServ>10.00</vServ></vServPrest><trib><tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun><totTrib><pTotTrib><pTotTribFed>1.00</pTotTribFed><pTotTribEst>0.00</pTotTribEst><pTotTribMun>5.00</pTotTribMun></pTotTrib></totTrib></trib></valores>
<IBSCBS><valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib></trib></valores></IBSCBS></infDPS></DPS></infNFSe></NFSe>`;
}

/** Junta os textos do PDF, sem espaços: o pdfkit os grava em hexadecimal e divide as palavras no kerning. */
function textos(pdf: Buffer): string {
  const bruto = pdf.toString('latin1');
  return [...bruto.matchAll(/stream\n([\s\S]*?)\nendstream/g)]
    .map(([, conteudo]) => {
      try {
        return inflateSync(Buffer.from(conteudo, 'latin1')).toString('latin1');
      } catch {
        return '';
      }
    })
    .join('')
    .replace(/<([0-9a-f]+)>(?: -?[\d.]+)?/g, (_t, hex) => Buffer.from(hex, 'hex').toString('latin1'))
    .replace(/\s/g, '');
}

describe('DanfseService', () => {
  const service = new DanfseService();
  const paginas = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type \/Page\b/g).length;

  it('cabe em uma página mesmo com todos os textos no tamanho máximo', async () => {
    expect(paginas(await service.gerar(nfse(longo(2000), longo(2000)), true))).toBe(1);
  });

  it('traz chave e marca CANCELADA só quando cancelada', async () => {
    const xml = nfse('Serviço', 'Nota');
    const valida = textos(await service.gerar(xml, false));
    expect(valida.includes(CHAVE)).toBe(true);
    expect(valida.includes('CANCELADA')).toBe(false);
    expect(valida.includes('SEMVALIDADE')).toBe(false);
    expect(textos(await service.gerar(xml, true)).includes('CANCELADA')).toBe(true);
  });
});
