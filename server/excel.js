/**
 * Leitura de planilhas XLSX/XLSM em modo streaming (rápido e com pouca memória).
 * Lê apenas os valores calculados (resultado das fórmulas salvo pelo Excel).
 * Macros VBA nunca são executadas.
 */
const ExcelJS = require('exceljs');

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

/** Converte número serial do Excel ou Date em 'YYYY-MM-DD'. */
function toISODate(v) {
  if (v === null || v === undefined || v === '') return null;
  let d;
  if (v instanceof Date) d = v;
  else if (typeof v === 'number' && Number.isFinite(v)) d = new Date(Math.round((v - 25569) * 86400000));
  else if (typeof v === 'string') {
    const s = v.trim();
    let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    return null;
  } else return null;
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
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
