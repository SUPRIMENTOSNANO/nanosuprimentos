/** Parâmetros padrão (compartilhado entre servidor e navegador). */
const DEFAULT_SETTINGS = {
  tolerancia_orcamento: '0.05',     // PARAMETROS / PAINEL ORÇAMENTO G5
  proximidade_orcamento: '0.95',    // % consumido a partir do qual fica amarelo mesmo abaixo do orçado
  alerta_aumento_preco: '0.15',     // aumento de preço unitário relevante
  alerta_diferenca_hoteis: '0.20',  // diferença de preço entre hotéis
  alerta_variacao_fornecedores: '0.25',
  alerta_crescimento_grupo: '0.30',
  alerta_crescimento_subgrupo: '0.50',
  alerta_concentracao_fornecedor: '0.60',
  prioridade_alta_valor: '5000',
  prioridade_media_valor: '1000',
  abc_limite_a: '0.80',             // metodologia da planilha (CAD_FORNECEDORES)
  abc_limite_b: '0.95',
};

module.exports = { DEFAULT_SETTINGS };
