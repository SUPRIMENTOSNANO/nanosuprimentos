/**
 * NANO SUPRIMENTOS — ponte entre a planilha Google e o painel no GitHub Pages.
 *
 * COMO INSTALAR (uma vez):
 *  1. Na planilha "Relatorio Geral" (Google Sheets): Extensões → Apps Script.
 *  2. Apague o que estiver no editor, cole TODO este arquivo e troque a CHAVE_DE_ACESSO abaixo.
 *  3. Salve (ícone de disquete). Clique em Implantar → Nova implantação → engrenagem → "App da Web".
 *       Executar como: Eu (sua conta)
 *       Quem pode acessar: Qualquer pessoa
 *  4. Clique em Implantar, autorize com sua conta Google e copie o "URL do app da Web" (termina em /exec).
 *
 * SEGURANÇA: o link sozinho não entrega nada. Sem a chave de acesso correta a resposta é só um erro.
 * Use uma chave longa (ex.: 3 palavras + números) e compartilhe só com quem pode ver os custos.
 * Se mudar a chave, salve e faça Implantar → Gerenciar implantações → editar → Nova versão.
 */
const CHAVE_DE_ACESSO = 'TROQUE-ESTA-CHAVE';

const ABAS = ['BASE', 'ORCAMENTO', 'CADASTROS', 'PARAMETROS', 'PAINEL ORÇAMENTO', 'REVISÃO'];

function doGet(e) {
  if (CHAVE_DE_ACESSO === 'TROQUE-ESTA-CHAVE' || CHAVE_DE_ACESSO.length < 8) {
    return responder({ erro: 'Configure a CHAVE_DE_ACESSO no Apps Script da planilha (mínimo 8 caracteres).' });
  }
  const chave = (e && e.parameter && e.parameter.chave) || '';
  if (chave !== CHAVE_DE_ACESSO) {
    Utilities.sleep(1500); // dificulta tentativas repetidas
    return responder({ erro: 'Chave de acesso inválida.' });
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tz = ss.getSpreadsheetTimeZone();
  const todas = ss.getSheets();
  const sheets = {};
  ABAS.forEach(function (nome) {
    const aba = todas.filter(function (s) { return normalizar(s.getName()) === normalizar(nome); })[0];
    if (!aba) return;
    const valores = aba.getDataRange().getValues();
    sheets[nome] = valores.map(function (linha) {
      const out = linha.map(function (c) {
        if (c instanceof Date) return Utilities.formatDate(c, tz, 'yyyy-MM-dd');
        if (c === '' || c === null) return null;
        if (typeof c === 'string' && c.charAt(0) === '#') return null; // erros de fórmula (#REF!, #N/A...)
        return c;
      });
      while (out.length && out[out.length - 1] === null) out.pop();
      return out;
    });
  });
  if (!sheets.BASE) return responder({ erro: 'A aba BASE não foi encontrada na planilha.' });
  return responder({
    ok: true,
    arquivo: ss.getName(),
    atualizadoEm: new Date().toISOString(),
    sheetNames: todas.map(function (s) { return s.getName(); }),
    sheets: sheets,
  });
}

function normalizar(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
}

function responder(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Rode esta função no editor (botão Executar) para testar: mostra quantas linhas a BASE tem. */
function testar() {
  const r = JSON.parse(doGet({ parameter: { chave: CHAVE_DE_ACESSO } }).getContent());
  Logger.log(r.erro || ('OK — linhas na BASE: ' + (r.sheets.BASE.length - 1) + ' · abas: ' + Object.keys(r.sheets).join(', ')));
}
