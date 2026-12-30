import { inflateSync } from 'zlib';
import { IbsCbsService } from '../../tributacao/ibs-cbs.service';
import { SefazXmlBuilderService } from '../../sefaz/service/sefaz-xml-builder.service';
import { gerarCupomNfce } from './cupom-nfce';

const chave = '35261211222333000181650010000000011123456788';
const item = {
  codigo: 'P1', descricao: 'Café', ncm: '09012100', cfop: '5102', unidadeComercial: 'UN',
  quantidadeComercial: 2, valorUnitario: 10, icmsCst: '102', pisCst: '99', cofinsCst: '99',
};
const xml = (extra = {}, quantidade = 1) =>
  new SefazXmlBuilderService(new IbsCbsService()).buildNfeXml(
    chave, 1, 1,
    {
      codigoMunicipioIbge: '3550308', cnpj: '11222333000181', razaoSocial: 'TESTE & CIA', uf: 'SP', municipio: 'São Paulo',
      logradouro: 'Rua Um', numero: '10', bairro: 'Centro', cep: '01001000', inscricaoEstadual: '111111111111',
      regimeTributario: '1', ambienteSefaz: '2',
    } as any,
    { modelo: '65', naturezaOperacao: 'VENDA', itens: Array(quantidade).fill(item), ...extra } as any,
  );
const altura = (pdf: Buffer) => Number(pdf.toString('latin1').match(/MediaBox \[0 0 226\.\d+ ([\d.]+)\]/)[1]);
const paginas = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g).length;

/** Texto do PDF: o pdfkit escreve cada trecho em hexadecimal dentro de blocos comprimidos. */
function lerTexto(pdf: Buffer): string {
  const blocos = pdf.toString('latin1').matchAll(/FlateDecode\n>>\nstream\n([\s\S]*?)\nendstream/g);
  return [...blocos]
    .map(([, bloco]) => {
      const conteudo = inflateSync(Buffer.from(bloco, 'latin1')).toString('latin1');
      return [...conteudo.matchAll(/\[(.*)\] TJ/g)]
        .map(([, partes]) => [...partes.matchAll(/<([0-9a-f]+)>/g)].map(([, h]) => Buffer.from(h, 'hex').toString('latin1')).join(''))
        .join('\n');
    })
    .join('\n');
}

describe('Cupom da NFC-e', () => {
  it('imprime emitente, itens, pagamento, troco, chave e consumidor em uma página', async () => {
    const pdf = await gerarCupomNfce(xml({ pagamentos: [{ formaPagamento: '01', valorPagamento: 50 }], valorTroco: 30 }));
    const texto = lerTexto(pdf);
    expect(paginas(pdf)).toBe(1);
    for (const trecho of [
      'TESTE & CIA', '11.222.333/0001-81', 'Dinheiro', '50,00', '30,00', '3526 1211 2223', 'CONSUMIDOR NÃO IDENTIFICADO',
    ]) expect(texto).toContain(trecho);
  });
  it('avisa quando a nota não foi autorizada ou foi cancelada', async () => {
    expect(lerTexto(await gerarCupomNfce(xml()))).toContain('NÃO AUTORIZADA PELA SEFAZ');
    expect(lerTexto(await gerarCupomNfce(xml(), true))).toContain('NFC-e CANCELADA');
  });
  it('mostra o CPF do consumidor', async () => {
    expect(lerTexto(await gerarCupomNfce(xml({ destinatario: { cpfCnpj: '12345678909' } })))).toContain('123.456.789-09');
  });
  it('a página cresce com os itens, e passa a várias quando não cabe em uma', async () => {
    const curto = await gerarCupomNfce(xml());
    const longo = await gerarCupomNfce(xml({}, 100));
    expect(altura(longo)).toBeGreaterThan(altura(curto) + 1000);
    expect(paginas(longo)).toBe(1);
    expect(paginas(await gerarCupomNfce(xml({ itens: Array(990).fill({ ...item, valorUnitario: 1 }) })))).toBeLessThanOrEqual(3);
  });
});
