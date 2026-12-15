// O que faz: as parcelas de uma compra, em centavos. O núcleo guarda só o saldo da venda; a parcela é conta: divide o valor igual, a
//   sobra de centavo fica na 1ª, o pagamento quita da mais antiga para a mais nova, e a 2ª vence no mesmo dia do mês seguinte.
// Funciona igual no servidor (require) e no celular (window.Parcelas): o app e o banco chegam sempre ao mesmo número.
//   Parcelas.parcelas({ valor, pago, parcelas, venc: ['2026-12-20', ...] })  ->  [{ n, venc, valor, pago }]
//   Parcelas.dividir(compras, marcadas, valor)  ->  [{ venda, valor }]  quanto vai para cada venda (marcadas primeiro, depois a mais antiga)
(function (raiz) {
  // mesmo dia do mês seguinte; mês curto cai no último dia ("2026-01-31" -> "2026-02-28")
  function mesQueVem(iso) {
    const [a, m, d] = iso.split('-').map(Number), ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate(), x = new Date(Date.UTC(a, m, Math.min(d, ultimo)));
    return x.toISOString().slice(0, 10);
  }
  function parcelas(c) {
    const n = Math.max(1, c.parcelas || 1), base = Math.floor(c.valor / n), sobra = c.valor - base * n, venc = [];
    for (let i = 0; i < n; i++) venc.push((c.venc || [])[i] || (i && venc[i - 1] ? mesQueVem(venc[i - 1]) : null));   // vencimento vazio fica vazio: nunca se põe a data da compra no lugar
    let pago = Math.max(0, c.pago || 0);
    return venc.map((v, i) => { const valor = base + (i === 0 ? sobra : 0), p = Math.min(pago, valor); pago -= p; return { n: i + 1, venc: v, valor, pago: p }; });
  }
  // compras: [{ venda, valor, pago, parcelas, venc }]; marcadas: números de venda que o vendedor marcou. A sobra vai para a parcela
  // mais antiga ainda aberta, primeiro na mesma venda e depois em outra (regra de 12/12).
  function dividir(compras, marcadas, valor) {
    const abertas = [];
    for (const c of compras) for (const p of parcelas(c)) if (p.valor - p.pago > 0) abertas.push({ venda: c.venda, venc: p.venc || '9999-12-31', falta: p.valor - p.pago, marcada: marcadas.includes(c.venda) });
    abertas.sort((a, b) => (b.marcada - a.marcada) || (a.venc < b.venc ? -1 : a.venc > b.venc ? 1 : a.venda - b.venda));
    const por = new Map(); let resta = valor;
    // 1ª passada: as vendas marcadas (a mais antiga delas primeiro); 2ª: o que sobrou, na parcela mais antiga em aberto
    const ordem = [...abertas.filter((a) => a.marcada), ...abertas.filter((a) => !a.marcada).sort((a, b) => (a.venc < b.venc ? -1 : a.venc > b.venc ? 1 : a.venda - b.venda))];
    for (const a of ordem) { if (resta <= 0) break; const x = Math.min(resta, a.falta); por.set(a.venda, (por.get(a.venda) || 0) + x); resta -= x; }
    return { partes: [...por].map(([venda, v]) => ({ venda, valor: v })), sobra: resta };
  }
  const api = { parcelas, dividir, mesQueVem };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.Parcelas = api;
})(typeof window !== 'undefined' ? window : globalThis);
