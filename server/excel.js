/**
 * Leitura de planilhas XLSX/XLSM em modo streaming (rápido e com pouca memória).
 * Lê apenas os valores calculados (resultado das fórmulas salvo pelo Excel).
 * Macros VBA nunca são executadas.
 */
const ExcelJS = require('exceljs');
const { toISODate } = require('./dates');

const WANTED = ['BASE', 'ORCAMENTO', 'CADASTROS', 'CAD_FORNECEDORES', 'PARAMETROS', 'REVISÃO', 'PAINEL ORÇAMENTO'];

function cellValue(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return cellValue(v.result);
    if ('formula' in v || 'sharedFormula' in v) return null;
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return v.text;
    if ('error' in v) return null;
    return null;
  }
  return v;
}

/**
 * Lê as abas relevantes.
 * @returns {Promise<{sheetNames:string[], sheets:Object<string, any[][]>}>}
 *  cada aba vira uma matriz [linha][coluna] (0-based, coluna A = índice 0)
 */
async function readWorkbook(filePath, wanted = WANTED) {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(filePath, {
    sharedStrings: 'cache', worksheets: 'emit', hyperlinks: 'ignore', styles: 'ignore', entries: 'emit',
  });
  const sheets = {};
  const sheetNames = [];
  const want = new Set(wanted.map((s) => s.toUpperCase()));
  for await (const ws of reader) {
    const name = ws.name;
    sheetNames.push(name);
    if (!want.has(String(name).toUpperCase())) { for await (const _ of ws) { /* consome */ } continue; }
    const rows = [];
    for await (const row of ws) {
      const vals = row.values; // 1-based
      const arr = [];
      for (let c = 1; c < vals.length; c++) arr[c - 1] = cellValue(vals[c]);
      rows[row.number - 1] = arr;
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    sheets[String(name).toUpperCase()] = rows;
  }
  return { sheetNames, sheets };
}

module.exports = { readWorkbook, toISODate, cellValue };
