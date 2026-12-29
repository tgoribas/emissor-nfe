import { aliquotaInterestadual, buildDifalItemXml, errosDifal, temDifal } from './difal';

const difal = { icmsBaseCalculoUfDestino: 100, icmsAliquotaInternaUfDestino: 18, icmsValorUfDestino: 6 };
const fcp = { fcpBaseCalculoUfDestino: 100, fcpPercentualUfDestino: 2, fcpValorUfDestino: 2 };
const venda = {
  tpNF: '1', finNFe: '1', idDest: '2', indFinal: '1', indIEDest: '9', ufOrigem: 'SP', ufDestino: 'MG',
};
const item = (extra = {}) => ({ cfop: '6108', icmsCst: '00', ...extra }) as any;
const erros = (extra = {}, op = {}, regime = '3') => errosDifal(item(extra), { ...venda, ...op }, regime).join(' | ');

describe('aliquotaInterestadual', () => {
  it.each([
    ['SP', 'MG', '0', 12], ['SP', 'BA', '0', 7], ['SP', 'ES', '0', 7], ['RS', 'DF', '5', 7],
    ['ES', 'BA', '0', 12], ['BA', 'SP', '0', 12], ['SP', 'BA', '1', 4], ['BA', 'SP', '8', 4],
    ['SP', 'BA', '6', 7], ['SP', 'BA', undefined, 7],
  ])('%s para %s, origem %s: %d%%', (de, para, origem, aliquota) => {
    expect(aliquotaInterestadual(de, para, origem)).toBe(aliquota);
  });
});

describe('buildDifalItemXml', () => {
  it('monta o grupo na ordem do schema, com a alíquota interestadual', () => {
    expect(buildDifalItemXml(item({ ...difal, ...fcp }), venda)).toBe(
      '<ICMSUFDest><vBCUFDest>100.00</vBCUFDest><vBCFCPUFDest>100.00</vBCFCPUFDest><pFCPUFDest>2.0000</pFCPUFDest>' +
        '<pICMSUFDest>18.0000</pICMSUFDest><pICMSInter>12.00</pICMSInter><pICMSInterPart>100.00</pICMSInterPart>' +
        '<vFCPUFDest>2.00</vFCPUFDest><vICMSUFDest>6.00</vICMSUFDest><vICMSUFRemet>0.00</vICMSUFRemet></ICMSUFDest>',
    );
  });
  it('sem FCP, omite os campos de FCP', () => {
    expect(buildDifalItemXml(item(difal), venda)).not.toContain('FCP');
  });
  it('sem DIFAL, não gera o grupo', () => {
    expect(buildDifalItemXml(item({ icmsAliquotaInternaUfDestino: 0 }), venda)).toBe('');
    expect(temDifal(item())).toBe(false);
  });
});

describe('errosDifal', () => {
  it.each([
    ['venda com DIFAL', difal, {}],
    ['venda com DIFAL e FCP', { ...difal, ...fcp }, {}],
    ['venda interna', { cfop: '5102' }, { idDest: '1' }],
    ['venda a contribuinte', { cfop: '6102' }, { indIEDest: '1' }],
    ['venda para revenda', { cfop: '6102' }, { indFinal: '0' }],
    ['item isento', { icmsCst: '40' }, {}],
    ['remessa', { cfop: '6.912' }, {}],
    ['devolução de venda', { cfop: '2202' }, { tpNF: '0', finNFe: '4' }],
    ['complementar', {}, { finNFe: '2' }],
  ])('aceita %s', (_nome, extra, op) => {
    expect(erros(extra, op)).toBe('');
  });
  it('não exige DIFAL no Simples Nacional', () => {
    expect(erros({ icmsCst: '102' }, {}, '1')).toBe('');
  });
  it.each([
    ['venda sem DIFAL', {}, {}, 'informe o DIFAL'],
    ['DIFAL em venda interna', difal, { idDest: '1' }, 'só é aceito'],
    ['DIFAL a contribuinte', difal, { indIEDest: '1' }, 'só é aceito'],
    ['DIFAL incompleto', { icmsAliquotaInternaUfDestino: 18 }, {}, 'icmsBaseCalculoUfDestino'],
    ['partilha diferente de 100', { ...difal, icmsPercentualPartilha: 80 }, {}, 'icmsPercentualPartilha'],
    ['valor para a UF de origem', { ...difal, icmsValorUfRemetente: 1 }, {}, 'icmsValorUfRemetente'],
    ['FCP incompleto', { ...difal, fcpPercentualUfDestino: 2 }, {}, 'fcpBaseCalculoUfDestino'],
    ['FCP sem percentual', { ...difal, fcpValorUfDestino: 2 }, {}, 'fcpPercentualUfDestino'],
    ['FCP calculado errado', { ...difal, ...fcp, fcpValorUfDestino: 3 }, {}, 'esperado (2.00)'],
  ])('recusa %s', (_nome, extra, op, motivo) => {
    expect(erros(extra, op)).toContain(motivo);
  });
});
