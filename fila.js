// O que faz: fila de lançamentos feitos sem sinal. O celular guarda cada lançamento com um número único (id) e sobe em ordem quando
//   o sinal volta. Se a internet cai no meio, para e tenta depois; se o escritório recusa por regra, o item fica marcado "recusado"
//   (nunca some). Repetir o envio não duplica: o servidor ignora id já recebido.
// Funciona igual no celular (window.Fila) e na prova (require). Não mexe em armazenamento: recebe e devolve a lista.
(function (raiz) {
  const novoId = (agora = Date.now(), sorteio = Math.random) => agora.toString(36) + '-' + Math.floor(sorteio() * 1e9).toString(36);
  function adicionar(fila, tipo, dados, agora = Date.now(), sorteio = Math.random) {
    return fila.concat([{ id: novoId(agora, sorteio), tipo, dados, criadoEm: agora, tentativas: 0, situacao: 'esperando' }]);
  }
  // enviar(item) -> Promise<{ok, erros?}>; lança erro (rejeita) quando não há rede. Devolve { fila, enviados, parou }.
  async function subir(fila, enviar) {
    const nova = [], estado = { enviados: 0, parou: false };
    for (const item of fila) {
      if (estado.parou || item.situacao === 'recusado') { nova.push(item); continue; }
      let r;
      try { r = await enviar(item); } catch (e) { estado.parou = true; nova.push({ ...item, tentativas: item.tentativas + 1 }); continue; }
      if (r && r.ok) { estado.enviados++; continue; }                       // chegou: sai da fila
      nova.push({ ...item, tentativas: item.tentativas + 1, situacao: 'recusado', erros: (r && r.erros) || ['Não aceito.'] });
    }
    return { fila: nova, enviados: estado.enviados, parou: estado.parou };
  }
  const resumo = (fila) => ({ esperando: fila.filter((i) => i.situacao === 'esperando').length, recusados: fila.filter((i) => i.situacao === 'recusado').length });
  const api = { novoId, adicionar, subir, resumo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.Fila = api;
})(typeof window !== 'undefined' ? window : globalThis);
