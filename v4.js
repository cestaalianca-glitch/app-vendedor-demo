// App do vendedor v4: as telas do protótipo ligadas ao banco de verdade. O servidor manda o ESTADO do dia (/api/v4/estado); cada coisa que o
// vendedor faz entra na fila do celular, espera 6 s (para o "Desfazer"), sobe quando tem sinal e nunca grava duas vezes (a chave é o id da fila).
// Sem sinal o app abre com a última cópia e segue lançando; as fotos e assinaturas ficam no celular até subirem.
const CHAVE = 'alianca-v4';
let HOJE = new Date(new Date().setHours(0, 0, 0, 0));
const mais = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const dd = d => String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0');
const ddaa = d => dd(d) + '/' + String(d.getFullYear()).slice(2);
const dias = d => Math.round((HOJE - d) / 864e5);
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const iso = d => d.toLocaleDateString('sv-SE'), deIso = s => new Date(s + 'T00:00:00');
const util = d => d.getDay() ? d : mais(d, 1);   // domingo vira segunda
const mesQueVem = d => { const x = new Date(d.getFullYear(), d.getMonth() + 2, 0).getDate(); return new Date(d.getFullYear(), d.getMonth() + 1, Math.min(d.getDate(), x)); };   // a 2ª parcela é no mesmo dia do mês seguinte
// ================= O que o servidor manda vira o que as telas leem =================
// O servidor conta em centavos; o app, em reais. A parcela é conta (parcelas.js, a mesma do servidor): o núcleo só guarda o saldo da venda.
const FORMAS = { dinheiro: 'Dinheiro', pix: 'Pix', cartao_credito: 'Cartão', cartao_debito: 'Cartão', vale_alimentacao: 'Vale-alimentação' };
const TIPOS = { combustivel: 'Combustível', mercadoria: 'Mercadoria', vale: 'Vale', outros: 'Outros' }, TIPO_API = { 'Combustível': 'combustivel', 'Mercadoria': 'mercadoria', 'Vale': 'vale' };
const reais = c => Math.round(c) / 100, centavos = v => Math.round(v * 100);
const refaz = k => { k.valor = reais(k.valorC); k.parc = Parcelas.parcelas({ valor: k.valorC, pago: k.pagoC, parcelas: k.parcelas, venc: k.venc, data: k.dataIso }).map(p => ({ n: p.n, venc: p.venc ? deIso(p.venc) : null, valor: reais(p.valor), pago: reais(p.pago) })); return k; };
const compra = k => refaz({ ...k, valorC: k.valor, pagoC: k.pago, dataIso: k.data, data: deIso(k.data), visita: k.visita ? deIso(k.visita) : null });
const CLIENTES = [], MOV = [], GASTOS = [], RECADOS = [], REFAZER = [];   // REFAZER: fotos que a leitura do escritório não entendeu
let CADASTROS = [];
let est = {}, PRE = null, VENDA = null, DESFAZ = null, ORIGEM = '#clientes', SCROLL = {}, ROTA = 1, VER = 'falta', ABERTO = '', ULTIMO = null, RECENTES = [];
let PROM = { livres: [], ultima: null, usadas: [], esperando: [] };   // o bloco de promissórias do vendedor: faixas livres [de, até], a última usada, as rasuradas esperando a via nova e as que este celular já mandou depois da última lista
let MUDOU = null, MINHAS = [], PRODUTOS = [], FECHADO = 0, DOC = null, REABRE = 0, VALES_MES = 0, FILA = [];
function monta(e) {
  HOJE = deIso(e.hoje); PRODUTOS = e.produtos; VALES_MES = e.valesMes; const reaberto = REABRE && e.fechado && e.fechado.doc === DOC;   // dia reaberto neste celular: o documento fechado só vale de novo quando o novo fechamento subir
  FECHADO = e.fechado && !reaberto ? 1 : 0; MUDOU = e.fechado && e.fechado.mudou ? e.fechado.mudou : null; DOC = e.fechado ? e.fechado.doc : null; REABRE = reaberto ? 1 : 0;
  CLIENTES.splice(0, CLIENTES.length, ...e.clientes.map(c => {
    return recalcula({ ...c, compras: c.compras.map(compra) });
  }));
  MINHAS = e.rotas ? e.rotas.slice() : [...new Set(CLIENTES.map(c => c.rota))].sort((a, b) => a - b);   // as rotas de HOJE (o escritório pode emprestar uma por um dia)
  if (!MINHAS.includes(ROTA) && !(ROTA === 0 && MINHAS.length > 1)) ROTA = MINHAS.length ? MINHAS[0] : 1;
  MOV.splice(0, MOV.length, ...e.mov.map(m => m.tipo === 'receber' ? { id: m.id, op: m.op, tipo: 'receber', forma: FORMAS[m.forma], valor: m.valor, sit: m.sit } : m.tipo === 'vender' ? { id: m.id, op: m.op, tipo: 'vender', q: m.q, d: m.d, valor: m.valor, sit: m.sit } : { id: m.id, tipo: 'remarcar', data: deIso(m.data) }));
  GASTOS.splice(0, GASTOS.length, ...e.gastos.map(g => ({ tipo: TIPOS[g.tipo] || g.tipo, valor: g.valor })));
  REFAZER.splice(0, REFAZER.length, ...(e.fotos || []));
  PROM = { livres: [], ultima: null, esperando: [], ...e.promissorias, usadas: [] };
  RECADOS.splice(0, RECADOS.length, ...e.recados); CADASTROS = e.cadastros; CORRECOES = (e.correcoes || []).map(x => ({ ...x, valor: x.valor / 100, visto: (() => { try { return JSON.parse(localStorage.getItem('vistos') || '[]').includes(x.id); } catch (_) { return false; } })() }));
  const CAMPO = { telefone: 'Telefone', endereco: 'Endereço', numero: 'Endereço', bairro: 'Endereço', observacao: 'Anotação' };   // a resposta do escritório aos pedidos de mudança
  for (const m of e.mudancas) { const c = cli(m.pessoa); if (c) c.pedido = (CAMPO[m.campo] || m.campo) + (m.estado === 'aceito' ? ': mudado' : m.estado === 'recusado' ? ': recusado' + (m.motivo ? ', ' + m.motivo : '') : ': pedido ao escritório'); }
}

function pedeNota(id) { const c = cli(id), t = document.getElementById('nt').value.trim(); if (t === (c.obs || '')) { est.nota = 0; return mostrar(); } c.obs = t; poe('mudanca', { pessoa: id, campo: 'observacao', valorNovo: t || '(sem anotação)', motivo: 'Anotação do vendedor' }, `Anotação de ${c.nome}`); est.nota = 0; mostrar(); toast('Anotado'); }
let TBUSCA = 0;
function buscaFora() {   // quem não é da minha rota aparece só para consulta (nome e endereço)
  clearTimeout(TBUSCA); const q = (est.q || '').trim(); if (q.length < 3 || !online()) return;
  TBUSCA = setTimeout(async () => { try { const r = await api('/api/consulta?q=' + encodeURIComponent(q)); if ((est.q || '').trim() === q) { est.remoto = { q, itens: r.achados || r.itens || r.clientes || [] }; mostrar(1); } } catch (e) {} }, 400);
}
// ================= Servidor e fila do celular =================
const sessao = () => localStorage.getItem('sessao'), online = () => navigator.onLine !== false;
async function api(caminho, corpo) {
  const h = { 'content-type': 'application/json' }, tk = sessao(); if (tk) h['x-sessao'] = tk;
  const ct = new AbortController(), tm = setTimeout(() => ct.abort(), corpo ? 30000 : 10000);   // sinal fraco (liga e não anda) não pode deixar o app esperando para sempre
  let r; try { r = await fetch(caminho, corpo ? { method: 'POST', headers: h, body: JSON.stringify(corpo), signal: ct.signal } : { headers: h, signal: ct.signal }); } finally { clearTimeout(tm); }
  if (r.status === 401) { localStorage.removeItem('sessao'); throw Object.assign(new Error('entrar'), { entrar: true }); }
  if (!r.ok) throw new Error('rede ' + r.status);
  return r.json();
}
let CARIMBO = '';   // tudo = depois de mandar lançamento (o servidor pode ter recusado e o celular tem de voltar ao que vale) ou de entrar.    // o carimbo da última lista que o servidor mandou; se nada mudou, ele responde só "igual" e a lista não trafega de novo
async function carrega(tudo) { const e = await api('/api/v4/estado' + (!tudo && CARIMBO && CLIENTES.length ? '?v=' + CARIMBO : '')); if (e.igual) return; CARIMBO = e.v || ''; monta(e); salva(); }
const lerFila = () => { try { return JSON.parse(localStorage.getItem('fila-v4')) || []; } catch (e) { return []; } };
const guardaFila = () => { try { localStorage.setItem('fila-v4', JSON.stringify(FILA)); } catch (e) {} };
const ESPERA = 6000;   // o tempo do "Desfazer"
function poe(tipo, dados, rotulo) {
  FILA = Fila.adicionar(FILA, tipo, dados); const i = FILA[FILA.length - 1]; i.rotulo = rotulo; i.libera = Date.now() + ESPERA; guardaFila(); setTimeout(sobe, ESPERA + 100); return i.id;
}
function poeFotos(d) {   // a foto fica guardada no celular; só no envio vira texto
  for (const k of ['foto', 'assinatura', 'documento', 'comprovanteEndereco', 'comprovanteRenda']) if (d[k] && d[k].id) { if (!FOTOS[d[k].id] && k === 'foto') d.fotoPerdida = true; d[k] = FOTOS[d[k].id] ? { dataUrl: FOTOS[d[k].id] } : null; }   // foto que sumiu do celular: a venda assinada sobe assim mesmo e o escritório cobra
  for (const k of ['venda', 'receber']) if (d[k]) poeFotos(d[k]);
}
const enviarItem = i => { const d = structuredClone(i.dados); poeFotos(d); return api('/api/enviar', { id: i.id, tipo: i.tipo, dados: d }); };
let SUBINDO = false;
async function sobe() {
  if (SUBINDO || !sessao()) return; SUBINDO = true; let recusou = 0, mandou = 0;
  try {
    for (;;) {
      const k = FILA.findIndex(x => x.libera && x.libera > Date.now()), prontos = k < 0 ? FILA : FILA.slice(0, k);   // o que ainda espera o "Desfazer" fica para depois, na mesma ordem
      if (!prontos.some(x => x.situacao === 'esperando')) break;
      mandou = 1; const r = await Fila.subir(prontos, enviarItem); recusou += r.fila.filter(x => x.situacao === 'recusado').length - prontos.filter(x => x.situacao === 'recusado').length;
      for (const i of prontos) if (i.situacao === 'esperando' && !r.fila.some(x => x.id === i.id) && numeroDe(i)) { PROM.usadas.push(numeroDe(i)); if (i.tipo === 'venda') PROM.ultima = numeroDe(i); }   // subiu: o número segue ocupado até a lista nova chegar
      FILA = r.fila.concat(FILA.filter(x => !prontos.includes(x))); guardaFila(); if (r.parou) break;
    }
    if (!FILA.some(x => x.situacao === 'esperando')) { try { await carrega(mandou); } catch (e) { if (e.entrar) return telaEntrar(); } }
    if (recusou) toast('O escritório não aceitou um lançamento. Veja no Caixa');
    if (/^#(cobranca|clientes|caixa|recados|resposta\/|forma\/|ficha\/|compras\/)/.test(location.hash) && !document.querySelector('.al-folha') && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) mostrar(1);
  } finally { SUBINDO = false; }
}
// ================= O número da promissória =================
// O próximo sai do bloco do vendedor, com ou sem internet: é o seguinte ao último usado. O que está na fila deste celular já conta como usado, então
// dois lançamentos nunca pegam o mesmo; desfazer tira da fila e o número volta sozinho. Venda a prazo só conclui com número do bloco e foto. Pulou um
// número (usou a 102 e vai lançar a 104), o app pergunta na hora: "E a 103?". Rasurada volta com a via nova, no mesmo número; perdida, só o escritório libera.
const numeroDe = i => Number(i.tipo === 'venda' ? i.dados.duplicata : /^(numero_promissoria|promissoria_rasurou|promissoria_perdida)$/.test(i.tipo) ? i.dados.numero : 0) || 0;
const presas = () => new Set([...PROM.usadas, ...FILA.filter(i => i.situacao === 'esperando').map(numeroDe)]);
const livreNo = n => PROM.livres.some(([a, b]) => n >= a && n <= b) && !presas().has(n);
function proxima() {
  const p = presas(), ult = FILA.filter(i => i.situacao === 'esperando' && i.tipo === 'venda' && numeroDe(i)).map(numeroDe).pop() || PROM.ultima || 0;
  const acha = de => { for (const [a, b] of PROM.livres) for (let n = Math.max(a, de); n <= b; n++) if (!p.has(n)) return n; return null; };
  return acha(ult + 1) || acha(0);
}
const puladas = n => { const l = [], p = presas(); for (const [a, b] of PROM.livres) for (let x = a; x <= b && x < n && l.length < 3; x++) if (!p.has(x)) l.push(x); return l; };
const sobram = () => PROM.livres.reduce((s, [a, b]) => s + b - a + 1, 0) - [...presas()].filter(n => PROM.livres.some(([a, b]) => n >= a && n <= b)).length;
const restam = () => { const n = sobram(); return n > 5 ? '' : n ? `Resta${n > 1 ? 'm' : ''} ${n} promissória${n > 1 ? 's' : ''}. Peça outro bloco` : 'Acabaram as promissórias. Peça outro bloco'; };
const rasuradas = () => [...new Set([...PROM.esperando, ...FILA.filter(i => i.tipo === 'promissoria_rasurou' && i.situacao === 'esperando').map(numeroDe)])];
const faltaNumero = c => c.compras.filter(k => k.semNumero && typeof k.venda === 'number' && !FILA.some(i => i.tipo === 'numero_promissoria' && i.situacao === 'esperando' && i.dados.venda === k.venda));
let TPROM = 0;
function digitaProm(v) {   // confere na hora: pela lista do celular; com internet, o escritório diz o motivo certo
  est.pn = so(v).slice(0, 9); const n = +est.pn, e = est; clearTimeout(TPROM); mostrar(1, 'pn');
  if (n && !livreNo(n) && online()) TPROM = setTimeout(async () => { try { const r = await api('/api/v4/promissoria?numero=' + n); if (est === e && +est.pn === n) { est.pm = { n, serve: r.serve && !presas().has(n), texto: r.texto }; mostrar(1, 'pn'); } } catch (x) {} }, 400);
}
const serveProm = n => livreNo(n) || Boolean(est.pm && est.pm.n === n && est.pm.serve);
const avisoProm = n => !n || serveProm(n) ? '' : rasuradas().includes(n) ? `A ${n} está esperando a via nova` : presas().has(n) ? `A ${n} já foi usada` : est.pm && est.pm.n === n && est.pm.texto || 'Essa não está no seu bloco';
function folhaProm() {   // trocar o número (na venda) ou informar o que faltou (no Caixa e na ficha)
  if (!est.pt && !est.fn) return '';
  const atual = est.prom || proxima(), n = est.pn === undefined ? 0 : +est.pn, alvo = n || (est.fn ? 0 : atual), av = avisoProm(n), pl = puladas(atual || 0), fecha = 'est.pt=est.fn=0;est.pn=undefined;mostrar()', ra = rasuradas();
  return folha('Número da promissória', `${campo('Número no papel', `id="pn" type="text" inputmode="numeric" autocomplete="off" placeholder="${!est.fn && atual || '0000'}" oninput="digitaProm(this.value)"`, est.pn || '', 'al-campo__entrada--numero')}${av ? `<p>${sit('critico', av)}</p>` : ''}${!n && pl.length ? `<p class="rotulo">Ficou para trás</p><div class="al-filtros">${pl.map(x => `<button type="button" class="al-bolha" onclick="est.pn='${x}';mostrar()">${x}</button>`).join('')}</div>` : ''}`
    + botao(av ? 'Confira o número' : alvo ? `Usar a ${alvo}` : 'Digite o número', est.fn ? `informaProm(${est.fn},${alvo})` : `est.prom=${alvo};${fecha};setTimeout(()=>document.querySelector('.cade')?.scrollIntoView({block:'center'}),60)`, { off: !alvo || !!av })
    + (livreNo(alvo) ? `<div class="lado">${botao(`A ${alvo} rasurou`, `tiraProm(${alvo},1)`, { sec: 1 })}${botao(`Perdi a ${alvo}`, `tiraProm(${alvo})`, { sec: 1 })}</div>` : '') + (ra.length ? `<p class="apoio-m">Esperando a via nova: ${ra.slice(0, 5).join(', ')}</p>` : ''), fecha);
}
function tiraProm(n, rasurou) {   // um toque, com Desfazer: o escritório fica sabendo e o número sai da vez
  const era = est.prom, i = poe(rasurou ? 'promissoria_rasurou' : 'promissoria_perdida', { numero: n }, `Promissória ${n} ${rasurou ? 'rasurada' : 'perdida'}`); if (est.prom === n) est.prom = 0; est.pn = undefined; est.pt = 0; mostrar();
  toast(rasurou ? `O escritório reimprime a ${n}` : `A ${n} não serve mais`, () => { if (!FILA.some(x => x.id === i && x.libera > Date.now())) return toast('Já foi para o escritório'); FILA = FILA.filter(x => x.id !== i); guardaFila(); if (era === n) est.prom = n; mostrar(); });
}
function informaProm(venda, n) { const c = CLIENTES.find(x => x.compras.some(k => k.venda === venda)); poe('numero_promissoria', { venda, numero: n }, `Promissória ${n} de ${c.nome}`); const k = c.compras.find(x => x.venda === venda); k.prom = n; est = {}; mostrar(); toast('Número guardado'); }
const linhaProm = () => {
  const n = est.prom || proxima(), x = puladas(n || 0)[0], r = restam();
  return `<section class="al-cartao"><div class="produto"><div><b>${n ? 'Promissória nº ' + n : 'Sem promissória'}</b>${r ? `<span class="ruim">${r}</span>` : ''}</div>${n ? botao('Trocar', 'est.pt=1;mostrar()', { sec: 1 }) : ''}</div></section>`
    + (x ? `<section class="al-cartao cade"><b>E a ${x}?</b>${botao(`Usar a ${x}`, `est.prom=${x};mostrar()`, { sec: 1 })}<div class="lado">${botao(`A ${x} rasurou`, `tiraProm(${x},1)`, { sec: 1 })}${botao(`Perdi a ${x}`, `tiraProm(${x})`, { sec: 1 })}</div></section>` : '');
};
const amigavel = i => { const e = (i.erros || [''])[0] || '';
  if (i.tipo === 'fechar_dia' && /texto assinado|não traz/i.test(e)) return 'O valor do caixa mudou depois que você assinou, porque um lançamento não foi aceito ou foi desfeito. Feche o dia de novo.';
  if (/foto/i.test(e) && i.tipo === 'despesa') return 'Esse gasto precisa da foto da nota. Lance de novo com a foto, ou diga que não tem a nota.';
  return e; };
const repetida = i => i.tipo === 'receber_cliente' && /confirme para repetir/.test((i.erros || [''])[0] || '');   // mesmo valor, mesmo cliente, mesmo dia: pode ser engano ou pode ser outro pagamento; só o vendedor sabe
const foiOutro = id => { const i = FILA.find(x => x.id === id); if (!i) return; i.dados.confirmado = 1; i.situacao = 'esperando'; i.erros = []; i.libera = 0; guardaFila(); mostrar(); sobe(); };
const descarta = id => { FILA = FILA.filter(x => x.id !== id); guardaFila(); mostrar(); };
addEventListener('online', () => { sobe(); });
setInterval(() => { if (!document.hidden && /^#resposta\//.test(location.hash)) { if (FILA.some(x => x.situacao === 'esperando')) sobe(); else carrega().then(() => mostrar(1)).catch(() => {}); } }, 8000);   // a tela da análise confere a resposta do escritório sozinha
document.addEventListener('visibilitychange', () => { if (!document.hidden) sobe(); });
setInterval(() => { if (!document.hidden && /^#(cobranca|caixa)$/.test(location.hash)) { if (FILA.some(x => x.situacao === 'esperando')) sobe(); else carrega().then(() => !document.querySelector('.al-folha') && mostrar(1)).catch(() => {}); } }, 180000);   // olha se há novidade a cada 3 min com o app aberto (e na hora: ao abrir, ao voltar o sinal e depois de lançar)

// ================= Contas (uma regra só para todas as telas) =================
const cli = id => CLIENTES.find(c => c.id == id);
const falta = p => p.valor - p.pago;
const abertas = c => c.compras.flatMap(v => v.parc.filter(p => falta(p) > 0).map(p => ({ ...p, p, v }))).sort((a, b) => (a.venc ? +a.venc : 8.64e15) - (b.venc ? +b.venc : 8.64e15));
// A data que manda na lista é UMA: a data marcada da venda (a combinada com o cliente); sem ela, o vencimento da primeira parcela em aberto. Venda
// com as duas vazias não tem data: vai para o grupo "Sem data" no fim da lista. Cliente com várias vendas = uma linha, pela data mais antiga.
const dataDaCompra = k => k.visita || (k.parc.find(p => falta(p) > 0 && p.venc) || {}).venc || null;
// Igual ao Relatório de Cobrança ("dias em aberto: 0 a 2000", contados da compra): compra mais velha que isso não entra na lista do dia nem no valor dela. Continua
// na ficha e em Receber. Se alguém combinou uma data com o cliente, ela volta para a lista nesse dia.
const DIAS_NA_LISTA = 2000;
const antiga = k => dias(k.data) > DIAS_NA_LISTA && !(k.visita && dias(k.visita) <= 30);
const naLista = k => k.pagoC < k.valorC && !antiga(k);
const dataMarcada = c => c.compras.filter(naLista).map(dataDaCompra).filter(Boolean).sort((a, b) => a - b)[0] || null;
const recalcula = c => { c.visita = dataMarcada(c); return c; };
const semData = c => c.compras.some(naLista) && !c.visita;
const ef = a => a.venc || a.v.visita || null;                       // quando vence de verdade: o vencimento; sem ele, a data marcada
const devida = a => { const d = ef(a); return Boolean(d) && dias(d) >= 0 && !antiga(a.v); };
const ddn = d => d ? dd(d) : 'sem data';
const soma = l => l.reduce((s, a) => s + falta(a), 0);
const vencido = c => soma(abertas(c).filter(devida));   // o que há para receber até hoje, de todas as vendas do cliente
const total = c => soma(abertas(c));
const atraso = c => abertas(c).reduce((m, a) => a.venc ? Math.max(m, dias(a.venc)) : m, 0);   // dias de atraso só de vencimento de verdade, nunca da data da compra
const telOk = c => c.telOk;
const rotuloRota = r => r ? 'Rota ' + r : MINHAS.length > 1 ? 'Todas as rotas' : 'Minha rota';   // rota 0 = todas as dele
const doDia = (c, t) => MOV.filter(m => m.id === c.id && (!t || m.tipo === t));
const valorDe = l => l.reduce((s, m) => s + m.valor, 0), cestas = l => { const q = l.reduce((s, m) => s + m.q, 0); return q + (q > 1 ? ' cestas' : ' cesta'); };
const pendente = c => c.compras.some(naLista) && (!c.visita || c.visita <= HOJE);
const feito = c => doDia(c).length > 0 && !pendente(c);
const pode = c => {
  if (c.semVenda) return { ok: 0, m: 'Escritório não libera' };
  const at = atraso(c), n = 1 - doDia(c, 'vender').reduce((s, m) => s + m.q, 0);
  if (at > 30) return { ok: 0, m: `Deve há ${at} dias` };
  return n > 0 ? { ok: 1, m: n > 1 ? `até ${n} cestas` : 'até 1 cesta', n } : { ok: 0, m: 'Já levou hoje' };
};
const ORDEM = new Intl.Collator('pt', { numeric: true, sensitivity: 'base' });
const daRota = r => CLIENTES.filter(c => (r ? c.rota === r : MINHAS.includes(c.rota)) && (pendente(c) || feito(c))).sort((a, b) => ORDEM.compare(a.bairro, b.bairro) || ORDEM.compare(a.rua, b.rua));   // bairro, rua e número
// O bairro da lista: o mesmo nome escrito com ou sem acento e maiúscula é um bairro só. Quem não tem data nenhuma fica num grupo à parte, no fim.
const BAIRROS = new Map(), chaveB = b => { if (!BAIRROS.has(b)) BAIRROS.set(b, sem(b).trim().replace(/\s+/g, ' ')); return BAIRROS.get(b); };
const bairroDe = c => semData(c) && !feito(c) ? '~' : chaveB(c.bairro) || '?', nomeB = (k, c) => k === '~' ? 'Sem data' : k === '?' ? 'Sem bairro' : c.bairro.trim();
const recebidos = f => MOV.filter(m => m.tipo === 'receber' && (!f || m.forma === f));
const entregar = () => valorDe(recebidos('Dinheiro')) - valorDe(GASTOS);
const DOC_FOTO = { promissoria: 'da promissória', pix: 'do Pix', cupom: 'do papel do cartão', nota: 'da nota' };
const cliPessoa = x => x.pessoa;
const relancou = x => MOV.some(m => m.tipo === 'receber' && m.id == x.pessoa && (m.op == null || m.op > x.op));   // já lançou de novo o recebimento daquele cliente
const resolver = () => [
  ...CORRECOES.filter(x => x.estado === 'aceito' && x.diaFechado && !x.visto && !relancou(x) || x.estado === 'recusado' && !x.visto).map(x => ({ t: textoCorrecao(x), d: x.cliente, ...(x.estado === 'aceito' ? { b2: 'Já resolvi', a2: `vistoCorrecao(${x.id})` } : {}), b: x.estado === 'aceito' ? 'Receber' : 'Entendi', a: x.estado === 'aceito' ? `vistoCorrecao(${x.id});troca('#receber/${cliPessoa(x)}')` : `vistoCorrecao(${x.id})` })),
  ...FILA.filter(i => i.situacao === 'recusado').map(i => repetida(i) ? { t: `${(cli(i.dados.pessoa) || {}).nome || 'O cliente'} já pagou ${R0(i.dados.valor)} hoje`, d: 'Foi outro pagamento?', b: 'Foi outro', a: `foiOutro('${i.id}')`, b2: 'Foi o mesmo', a2: `descarta('${i.id}')` } : ({ t: 'Não foi aceito: ' + i.rotulo, d: amigavel(i), b: 'Entendi', a: `descarta('${i.id}')` })),
  ...CLIENTES.flatMap(c => faltaFoto(c).map(k => ({ t: 'Falta a foto da promissória', d: c.nome, f: 'V' + k.venda, b: 'Tirar' }))),
  ...REFAZER.map(x => ({ t: 'Tire outra foto ' + DOC_FOTO[x.doc], d: [x.cliente, x.texto].filter(Boolean).join(': '), f: 'A' + x.anexo, b: 'Tirar' })),
  ...(proxima() ? CLIENTES.flatMap(c => faltaNumero(c).map(k => ({ t: 'Falta o número da promissória', d: c.nome, b: 'Informar', a: `est.fn=${k.venda};mostrar()` }))) : []),
  ...(restam() && (PROM.ultima || PROM.livres.length) ? [{ t: restam(), d: 'O escritório já foi avisado' }] : []),
  ...MOV.filter(m => m.sit === 'nao').map(m => ({ t: `${m.forma} de ${R0(m.valor)} não caiu`, d: cli(m.id).nome, b: 'Ver', a: `vai('#ficha/${m.id}')` })),
  ...(FILA.some(i => i.situacao === 'esperando' && (!i.libera || i.libera < Date.now())) ? [{ t: 'Esperando sinal', d: FILA.filter(i => i.situacao === 'esperando').length + ' lançamento(s) ainda no celular' }] : []),
];
// ================= Peças =================
const R = v => (v < 0 ? '−' : '') + 'R$ ' + Math.abs(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const R0 = v => v % 1 ? R(v) : R(v).slice(0, -3);
const grande = v => { const [i, c] = Math.abs(v).toFixed(2).split('.'); return `<span class="al-dinheiro"><small>${v < 0 ? '− ' : ''}R$</small>${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}<small>,${c}</small></span>`; };
const so = s => String(s || '').replace(/\D/g, '');
const sem = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const num = s => parseFloat(String(s || '').replace(/[^\d,]/g, '').replace(',', '.')) || 0;
const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
// Campos que se completam sozinhos: o vendedor digita só os números
const junta = (d, cortes) => { let r = '', i = 0; for (const [n, depois] of cortes) { const p = d.slice(i, i += n); if (!p) break; r += p; if (d.length > i) r += depois; } return r; };
const milhar = s => s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const FORMATO = {
  tel: s => { let d = so(s); if (d.length > 11 && d.startsWith('55')) d = d.slice(2); return d && '(' + junta(d.slice(0, d[2] === '9' ? 11 : 10), [[2, ') '], [d[2] === '9' ? 5 : 4, '-'], [4, '']]); },
  cpf: s => junta(so(s).slice(0, 11), [[3, '.'], [3, '.'], [3, '-'], [2, '']]),
  data: s => junta(so(s).slice(0, 8), [[2, '/'], [2, '/'], [4, '']]),
  cep: s => junta(so(s).slice(0, 8), [[5, '-'], [3, '']]),
  rg: s => { const d = String(s || '').toUpperCase().replace(/[^\dX]/g, '').replace(/X(?=.)/g, '').slice(0, 10); return d.length < 5 ? d : milhar(d.slice(0, -1)) + '-' + d.slice(-1); },
};
const fTel = FORMATO.tel, fCpf = FORMATO.cpf;
function formata(el, e) {
  const tipo = el.dataset.m, cru = el.value, cur = el.selectionStart ?? cru.length, poe = (v, p) => { el.value = v; try { el.setSelectionRange(p, p); } catch (x) {} };
  if (tipo !== 'din') {
    const n = cru.slice(0, cur).replace(/[^\dXx]/g, '').length, v = FORMATO[tipo](cru); let p = 0, k = 0;
    while (p < v.length && k < n) if (/[\dX]/.test(v[p++])) k++; return poe(v, p);
  }
  // dinheiro: digitou 320, fica R$ 320,00; a vírgula leva para os centavos
  const apaga = /^delete/.test(e.inputType || ''), v1 = cru.indexOf(','), tem = v1 >= 0, vai2 = !apaga && (e.data === '.' || (e.data === ',' && cru.split(',').length > 2));
  const int = so(tem ? cru.slice(0, v1) : apaga ? cru.slice(0, cur) : cru).replace(/^0+(?=\d)/, '').slice(0, 6), cen = tem ? so(cru.slice(v1)) : '', c2 = (cen + '00').slice(0, 2);
  if (!int && !+c2 && !vai2) return poe('', 0);
  const ini = 'R$ ' + milhar(int || '0'), v = ini + ',' + c2;
  if (vai2) return poe(v, ini.length + 1);
  if (tem && cur > v1 && e.data !== ',') return poe(v, ini.length + 1 + Math.min(2, so(cru.slice(v1, cur)).length));
  if (e.data === ',') return poe(v, ini.length + 1);
  const n = tem ? so(cru.slice(0, cur)).length : int.length; let p = 3, k = 0; while (p < ini.length && k < n) if (/\d/.test(ini[p++])) k++; poe(v, p);
}
document.addEventListener('input', e => { if (e.target.dataset?.m) formata(e.target, e); }, true);
// tocar no valor marca tudo: o que ele digitar substitui; um segundo toque deixa corrigir um número só
let REFOCO = 0, MARCAR = null;
document.addEventListener('focus', e => { if (e.target.dataset?.m === 'din' && !REFOCO) { MARCAR = e.target; e.target.select(); } }, true);
document.addEventListener('click', e => { if (e.target === MARCAR) MARCAR.select(); MARCAR = null; }, true);
const primeiro = c => esc(c.nome.split(' ')[0]), dois = c => esc(c.nome.split(' ').slice(0, 2).join(' '));
const ic = (n, p) => `<svg class="ic${p ? ' ic--p' : ''}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const sit = (t, x) => `<span class="al-situacao al-situacao--${t}">${x}</span>`;
const bolhas = (chave, lista) => `<div class="al-filtros">${lista.map(x => `<button type="button" class="al-bolha" aria-pressed="${est[chave] === x}" onclick="est['${chave}']='${x}';mostrar()">${x}</button>`).join('')}</div>`;
const campo = (r, a = '', v = '', cls = '') => { const m = (a.match(/data-m="(\w+)"/) || [])[1]; if (m && FORMATO[m]) v = FORMATO[m](v); return `<label class="al-campo"><span class="rotulo">${r}</span><input class="al-campo__entrada ${cls}" ${a} value="${esc(v)}"></label>`; };
const entrada = (onde, k, galeria) => `<input type="file" accept="image/*"${galeria ? '' : ' capture="environment"'} data-foto="${k}" aria-label="Foto" onchange="tirou(this,'${onde}','${k}')">`;
const fotoDe = (onde, k, r, id, galeria) => id ? `<label class="foto foto--ok">${FOTOS[id] ? `<img src="${FOTOS[id]}" alt="">` : ic('camera')}<span>Foto boa</span><em>Trocar</em>${entrada(onde, k, galeria)}</label>`
  : galeria ? `<p class="rotulo">${r}</p><div class="foto-par"><label class="foto">${ic('camera')}<span>Tirar</span>${entrada(onde, k)}</label><label class="foto">${ic('galeria')}<span>Galeria</span>${entrada(onde, k, 1)}</label></div>`
  : `<label class="foto">${ic('camera')}<span>${r}</span>${entrada(onde, k)}</label>`;
const foto = (k, r, galeria) => fotoDe('est', k, r, est[k], galeria);
const X = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const folha = (titulo, corpo, fechar) => `<div class="al-veu" onclick="${fechar}"></div><div class="al-folha" role="dialog" aria-label="${titulo}"><div class="folha__topo"><h2 class="al-folha__titulo">${titulo}</h2><button type="button" class="fecha-x" aria-label="Fechar" onclick="${fechar}">${X}</button></div>${corpo}</div>`;
const botao = (txt, acao, o = {}) => `<button type="button"${o.id ? ` id="${o.id}"` : ''}${o.pronto ? ` data-pronto="${o.pronto}"` : ''} class="al-botao${o.sec ? '' : ' al-botao--principal'}" ${o.off ? 'disabled' : ''} onclick="${acao}">${o.ic ? ic(o.ic, 1) : ''}${txt}</button>`;
const menu = (i, t, d, a) => `<button type="button" class="menu" onclick="${a}">${ic(i)}<span><b>${t}</b>${d ? `<small>${d}</small>` : ''}</span>${ic('seta', 1)}</button>`;
function toast(t, faz) { document.querySelectorAll('.toast').forEach(x => x.remove()); const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status'); d.textContent = t; if (faz) { d.classList.add('toast--faz'); const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Desfazer'; b.onclick = () => { d.remove(); faz(); }; d.append(b); } document.body.append(d); setTimeout(() => d.remove(), faz ? ESPERA - 500 : 1800); }
const vai = h => { location.hash = h; }, troca = h => location.replace(h);
const topo = (titulo, voltar, direita) => `<header class="topo"><div class="topo__linha">${voltar ? `<button type="button" class="topo__volta" onclick="troca('${voltar}')" aria-label="Voltar">${ic('voltar')}</button>` : ''}<h1>${titulo}</h1>${direita || ''}</div></header>`;
function abas(a) {
  const x = (id, t, i, b) => `<a class="al-aba" href="#${id}"${a === id ? ' aria-current="page"' : ''}><span class="aba-ic">${ic(i)}${b ? `<b>${b}</b>` : ''}</span>${t}</a>`;
  return `<nav class="al-abas" aria-label="Partes do app">${x('cobranca', 'Cobrança', 'lista')}${x('clientes', 'Clientes', 'buscar')}${x('recados', 'Recados', 'recado', RECADOS.filter(r => !r.resposta).length)}${x('caixa', 'Caixa', 'caixa', resolver().length)}</nav>`;
}
const tela = (c, rod, aba) => `<div class="al-app">${c}<div class="al-fixo">${rod ? `<footer class="al-rodape">${rod}</footer>` : ''}${aba ? abas(aba) : ''}</div></div>`;
const aReceber = c => { const v = vencido(c), p = v ? null : abertas(c).find(a => !antiga(a.v)); return v || (p ? falta(p) : 0); };   // o valor grande da linha; o do bairro é a soma deles
function situacao(c) {   // o mesmo valor e o mesmo texto em qualquer lista
  const v = vencido(c), at = atraso(c), p = abertas(c).find(a => !antiga(a.v)), dm = c.visita;
  if (v && dm && dm > HOJE) return [R0(v), 'volta ' + dd(dm)];
  if (v) return [R0(v), c.marcou ? 'marcou hoje' : at > 0 && abertas(c).some(a => a.venc && dias(a.venc) > 0 && devida(a)) ? 'venceu ' + dd(abertas(c).find(a => a.venc && devida(a)).venc) : abertas(c).some(a => a.venc && dias(a.venc) === 0 && devida(a)) ? 'vence hoje' : 'marcado ' + (dm ? dd(dm) : 'hoje'), at > 30];
  if (!p) return abertas(c).length ? [R0(total(c)), 'dívida antiga', 1] : ['', 'não deve'];
  return [R0(falta(p)), !dm ? 'sem data' : dm <= HOJE ? 'marcado para hoje' : 'vence ' + ddn(p.venc || dm)];
}
function resumoDia(c) {
  const r = doDia(c, 'receber'), v = doDia(c, 'vender'), k = doDia(c, 'remarcar').pop();
  if (r.length) return [R0(valorDe(r)), v.length ? 'pagou e levou' : k ? 'volta ' + dd(k.data) : 'pagou'];
  return v.length ? [cestas(v), 'levou'] : k ? [dd(k.data), 'volta'] : ['', 'entregue'];
}
function linha(c, dia, rua, rota) {
  if (!MINHAS.includes(c.rota)) return `<div class="lin"><div class="lin__t"><b>${c.nome}</b><span>Cliente da rota ${c.rota}</span></div></div>`;
  const [a, b, ruim] = dia ? resumoDia(c) : situacao(c), tudo = !dia && rua ? total(c) : 0;   // na Cobrança: o vencido até hoje e, menor, a dívida inteira quando for diferente
  return `<a class="lin" href="#ficha/${c.id}"${dia && dosLanc(c).length ? ' onclick="PRE={corr:1}"' : ''}><div class="lin__t"><b>${esc(c.nome)}${doCliente(c.id).length ? ic('recado', 1) : ''}</b><span>${rota && MINHAS.length > 1 ? `Rota ${c.rota} · ` : ''}${esc(c.rua)}${rua ? '' : ' · ' + esc(c.bairro)}</span></div><div class="lin__v"><b>${a}</b><span class="${ruim ? 'ruim' : ''}">${b}</span>${tudo && R0(tudo) !== a ? `<small>total ${R0(tudo)}</small>` : ''}</div></a>`;
}
function datas(venda) {   // sempre em ordem, com o dia certo na frente
  const prox = d => { const m = n => new Date(HOJE.getFullYear(), HOJE.getMonth() + n, d); return m(0) > mais(HOJE, 6) ? m(0) : m(1); }, v = venda ? d => d : util;
  const op = [...(venda ? [['15 dias', mais(HOJE, 15)], ['30 dias', mais(HOJE, 30)]] : [['amanhã', mais(HOJE, 1)], ['1 semana', mais(HOJE, 7)], ['15 dias', mais(HOJE, 15)]]), ...(venda ? [5, 10, 20] : [5, 10]).map(d => ['', prox(d)])]
    .map(([x, d]) => [x, v(d)]).filter(([, d], i, l) => l.findIndex(([, y]) => +y === +d) === i).sort((a, b) => a[1] - b[1]);
  const s = est.data, outro = s && !op.some(([, d]) => iso(d) === s), o = outro && deIso(s);
  return `<div class="datas">${op.map(([x, d]) => `<button type="button" aria-label="${x || 'dia ' + dd(d)}" aria-pressed="${s === iso(d)}" onclick="est.data='${iso(d)}';mostrar()"><b>${dd(d)}</b><span>${x || SEM[d.getDay()]}</span></button>`).join('')}<label class="outro${outro ? ' outro--sim' : ''}"><b>${o ? dd(o) : 'Outro'}</b><span>${o ? SEM[o.getDay()] : 'dia'}</span><input type="date" aria-label="Outro dia" min="${iso(mais(HOJE, 1))}" value="${s || ''}" onclick="try{this.showPicker()}catch(e){}" onchange="if(this.value){est.data=this.value;mostrar()}"></label></div>`;
}
// O que está sendo vendido: os produtos que o escritório deixou à venda (com o preço de tabela) e a Personalizada, que tem o valor dado pelo escritório
const nomeCesta = n => { const s = String(n).replace(/^cesta\s+/i, '').toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
function carrinho(e) {
  const q = e.qs || {}, pv = num(e.pv);
  const itens = PRODUTOS.filter(p => q[p.codigo]).map(p => ({ produto: p.codigo, quantidade: q[p.codigo], valorUnitario: p.preco, nome: nomeCesta(p.nome) }));
  if (pv && PRODUTOS[0]) itens.push({ produto: PRODUTOS[0].codigo, quantidade: 1, valorUnitario: pv, nome: 'Personalizada' });
  const n = itens.reduce((s, i) => s + i.quantidade, 0), tot = itens.reduce((s, i) => s + i.quantidade * i.valorUnitario, 0);
  return { q: n, qs: q, tot, itens, d: itens.map(i => (i.quantidade > 1 ? i.quantidade + ' ' : '') + i.nome).join(' e ') };
}
const qtd = (cod, n) => { est.qs = { ...carrinho(est).qs, [cod]: Math.max(0, n) }; mostrar(); };
// Receber, Remarcar e Vender passam sempre por aqui: dia fechado e telefone primeiro, depois a ação que o vendedor pediu
function fazer(id, acao, pre) {
  if (FECHADO) { est.fechado = 1; return mostrar(); }
  PRE = pre || null; vai(telOk(cli(id)) ? `#${acao}/${id}` : `#teste/${id}/${acao}`);
}
const folhaFechado = () => est.fechado ? folha('O dia já foi fechado', `${botao('Abrir o dia de novo', 'reabre()')}${botao('Voltar', 'est.fechado=0;mostrar()', { sec: 1 })}`, 'est.fechado=0;mostrar()') : '';
function reabre() {   // fechamento que ainda não subiu: some; já subiu: o próximo fechamento corrige o documento que vale
  const i = FILA.findIndex(x => x.tipo === 'fechar_dia' && x.situacao === 'esperando');
  if (i >= 0) { FILA = FILA.filter((_, k) => k !== i); guardaFila(); REABRE = 0; } else REABRE = DOC ? 1 : 0;
  FECHADO = 0; est = {}; salva(); mostrar(); toast('Dia aberto');
}
const gps = () => new Promise(ok => {
  if (!navigator.geolocation) return ok(null); const t = setTimeout(() => ok(null), 2500);
  navigator.geolocation.getCurrentPosition(p => { clearTimeout(t); ok({ lat: p.coords.latitude, lng: p.coords.longitude, precisao: Math.round(p.coords.accuracy) }); }, () => { clearTimeout(t); ok(null); }, { enableHighAccuracy: true, timeout: 2400, maximumAge: 60000 });
});

// Abre um bairro e fecha o outro; o nome dele fica à vista, no alto, mesmo quando o de cima encolhe
function abreBairro(k) { ABERTO = ABERTO === k ? '' : k; mostrar(); noAlto(k); }
const noAlto = k => { const b = [...document.querySelectorAll('.bairro')].find(x => x.dataset.b === k); if (b) b.scrollIntoView({ block: 'start' }); };
// ================= Telas =================
const TELAS = {
  cobranca() {
    // Bairros fechados, um aberto por vez; o terminado vai para o fim com ✓. Só o bairro aberto vira linha na tela: 600 clientes não pesam no celular fraco.
    const t = daRota(ROTA), falt = t.filter(c => !feito(c)), l = VER === 'falta' ? falt : t.filter(feito), q = sem(est.qc || '').trim(), gs = new Map();
    for (const c of VER === 'falta' ? t : l) { const k = bairroDe(c), g = gs.get(k) || { k, n: nomeB(k, c), f: [], ok: [], v: 0 }; if (feito(c)) g.ok.push(c); else { g.f.push(c); g.v += aReceber(c); } gs.set(k, g); }
    const G = [...gs.values()].sort((a, b) => !a.f.length - !b.f.length || (a.k === '~') - (b.k === '~')), um = G.length === 1, velhas = CLIENTES.filter(c => ROTA ? c.rota === ROTA : MINHAS.includes(c.rota)).reduce((s, c) => s + c.compras.filter(k => k.pagoC < k.valorC && antiga(k)).length, 0);
    const lins = x => x.map(c => linha(c, feito(c), 1, !ROTA)).join(''), bairro = g => { const ab = um || ABERTO === g.k, n = VER === 'falta' ? g.f.length : g.ok.length;
      return `<button type="button" class="bairro" aria-expanded="${ab}" data-b="${esc(g.k)}" onclick="abreBairro(this.dataset.b)"><span><b>${esc(g.n)}</b><small>${n ? `${VER === 'falta' ? n > 1 ? 'faltam' : 'falta' : ''} ${n}` : `${g.ok.length} feito${g.ok.length > 1 ? 's' : ''}`}</small></span>${n ? VER === 'falta' ? `<b class="val">${R0(g.v)}</b>` : '' : ic('certo')}<svg class="seta" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 9 7 7 7-7"/></svg></button>${ab ? lins(VER === 'falta' && g.f.length ? g.f : g.ok) : ''}`; };
    const achou = q.length > 1 ? t.filter(c => sem(c.nome + ' ' + c.rua).includes(q)) : null;
    const s = (k, x) => `<button type="button" aria-pressed="${VER === k}" onclick="VER='${k}';mostrar();scrollTo(0,0)">${x}</button>`;
    return tela(`<header class="topo"><div class="topo__linha"><button type="button" class="topo__rota" onclick="est.rota=1;mostrar()">${rotuloRota(ROTA)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 9 7 7 7-7"/></svg></button><span class="topo__cod">${SEM[HOJE.getDay()]} ${dd(HOJE)}</span></div></header>
      <div class="segs">${s('falta', `Faltam ${falt.length}`)}${s('feitos', `Feitos ${t.length - falt.length}`)}</div>
      ${t.length ? `<div class="busca busca--lista">${ic('buscar')}<input id="qc" class="al-campo__entrada" type="search" autocomplete="off" aria-label="Nome ou rua" placeholder="Nome ou rua" value="${esc(est.qc)}" oninput="est.qc=this.value;mostrar(1)">${est.qc ? `<button type="button" class="fecha-x" aria-label="Limpar a busca" onclick="est.qc='';mostrar();document.getElementById('qc').focus()">${X}</button>` : ''}</div>` : ''}
      <main class="lista-cob">${achou ? lins(achou.slice(0, 40)) + (achou.length > 40 ? `<p class="porque">Mais ${achou.length - 40}. Continue digitando.</p>` : '') || '<p class="al-vazio al-forte">Não achei na lista de hoje</p>' : l.length || VER === 'falta' && G.length ? G.map(bairro).join('') + (VER === 'falta' && velhas ? `<p class="porque">${velhas > 1 ? `Mais ${velhas.toLocaleString('pt-BR')} dívidas antigas, só na ficha` : 'Mais 1 dívida antiga, só na ficha'}</p>` : '') : `<p class="al-vazio al-forte">${!MINHAS.length ? 'Sem rota hoje. Fale com o escritório.' : VER === 'falta' ? 'Ninguém para hoje' : 'Nenhum ainda'}</p>`}</main>`
      + (est.rota ? folha('Qual rota?', (MINHAS.length > 1 ? [0, ...MINHAS] : MINHAS).map(r => botao(`${rotuloRota(r)} · faltam ${daRota(r).filter(c => !feito(c)).length}`, `ROTA=${r};VER='falta';ABERTO='';est={};mostrar();scrollTo(0,0)`, { sec: r !== ROTA })).join(''), 'est.rota=0;mostrar()') : ''), '', 'cobranca');
  },

  clientes() {
    const q = (est.q || '').trim(), d = so(q), n = /^[\d\s().\-]+$/.test(q);
    const l = q.length < 2 ? [] : CLIENTES.filter(c => n ? (so(c.cpf).includes(d) || so(c.tel).includes(d)) : sem(c.nome + ' ' + c.rua + ' ' + c.bairro).includes(sem(q))).sort((a, b) => a.nome.localeCompare(b.nome));
    const lista = x => `<section class="al-cartao al-lista">${x.slice(0, 30).map(c => linha(c, 0, 0, 1)).join('')}</section>${x.length > 30 ? `<p class="porque">Mais ${x.length - 30}. Continue digitando</p>` : ''}`;
    const fora = est.remoto && est.remoto.q === q ? est.remoto.itens.filter(x => !CLIENTES.some(c => c.id === x.codigo)) : [], foraHtml = fora.length ? `<h2 class="bloco-titulo">De outra rota</h2><section class="al-cartao al-lista">${fora.slice(0, 10).map(x => `<div class="lin"><div class="lin__t"><b>${esc(x.nome)}</b><span>${esc(x.endereco)}</span></div></div>`).join('')}</section>` : '';
    return tela(topo('Clientes') + `<main class="al-corpo"><div class="busca">${ic('buscar')}<input id="q" class="al-campo__entrada" type="search" autocomplete="off" aria-label="Nome, rua, telefone ou CPF" placeholder="Nome, rua, telefone, CPF" value="${esc(est.q)}" oninput="est.q=this.value;mostrar(1);buscaFora()">${est.q ? `<button type="button" class="fecha-x" aria-label="Limpar a busca" onclick="est.q='';mostrar();document.getElementById('q').focus()">${X}</button>` : ''}</div>
      ${q.length < 2 ? '' : l.length ? lista(l) + foraHtml : fora.length ? foraHtml : `<section class="al-cartao al-vazio"><p class="al-forte">Não achei</p></section>`}</main>`,
      (NOVO.cpf || NOVO.nome ? `<section class="al-cartao"><p class="al-forte">Cadastro começado${NOVO.nome ? ': ' + esc(NOVO.nome) : ''}</p>${botao('Continuar', `vai('#novo/${NOVO.passo || 0}')`)}${botao('Apagar', `NOVO={};guardaRascunho();mostrar()`, { sec: 1 })}</section>` : '') + botao('Cliente novo', `NOVO={};vai('#novo/0')`, { ic: 'novo', sec: 1 }), 'clientes');
  },

  ficha(id) {
    const c = cli(id), v = vencido(c), t = total(c), at = abertas(c).filter(devida).reduce((m, a) => a.venc ? Math.max(m, dias(a.venc)) : m, 0), p = pode(c), velhas = abertas(c).filter(a => antiga(a.v)), novas = abertas(c).filter(a => !antiga(a.v)), prox = novas.find(a => !devida(a)), r = doDia(c, 'receber'), vd = doDia(c, 'vender');
    const aVencer = novas.filter(a => !devida(a)), mais = v ? aVencer : aVencer.slice(1), somaMais = mais.reduce((s, a) => s + falta(a), 0);
    const hoje = vd.length && `levou ${cestas(vd)}`;
    const ac = (a, i, txt, o = {}) => `<button type="button" class="acao-ficha${o.p ? ' acao-ficha--principal' : ''}" onclick="fazer(${id},'${a}')">${ic(i)}${txt}${o.s || ''}</button>`;
    return tela(topo(esc(c.nome), ORIGEM) + `<main class="al-corpo">${r.length ? `<p>${sit('bom', `Já recebeu ${R0(valorDe(r))} hoje`)}</p>` : ''}
      <section class="al-cartao deve">${t && !novas.length ? `<p>Dívida antiga, de ${velhas[0].v.data.getFullYear()}</p>${grande(soma(velhas))}` : t ? `<p>${v ? (c.visita > HOJE ? `Volta ${dd(c.visita)}` : 'Receber hoje') : c.visita && c.visita <= HOJE ? 'Marcado para hoje' : prox.venc ? `Vence ${dd(prox.venc)}` : 'Sem data'}</p>${grande(v || falta(prox))}${v && at > 0 ? `<p class="${at > 30 ? 'ruim' : ''}">${at} ${at > 1 ? 'dias' : 'dia'} de atraso</p>` : ''}${mais.length ? `<p>${mais.length > 1 ? `Mais ${R0(somaMais)} a vencer, a próxima em ${ddn(mais[0].venc)}` : `Mais ${R0(falta(mais[0]))}, ${mais[0].venc ? 'vence ' + dd(mais[0].venc) : 'sem data'}`}</p>` : ''}${velhas.length ? `<p class="ruim">Mais ${R0(soma(velhas))} de dívida antiga, de ${velhas[0].v.data.getFullYear()}</p>` : ''}`
        : sit('bom', 'Não deve nada')}${hoje ? `<p>Hoje ${hoje}</p>` : ''}</section>
      ${doCliente(id).map(r => `<section class="al-cartao recado"><div class="recado__t">${ic('recado')}<div><b>${esc(r.texto)}</b></div></div><div class="recado__b">${botao('Não deu', `est.nao=${r.id};mostrar()`, { sec: 1 })}</div></section>`).join('')}
      ${correcaoDe(id).map(x => `<section class="al-cartao"><p>${sit(x.estado === 'recusado' ? 'critico' : x.estado === 'aceito' ? 'atencao' : 'aberto', esc(textoCorrecao(x)))}</p>${x.estado === 'aceito' && !x.visto && !relancou(x) ? botao('Receber', `vistoCorrecao(${x.id});troca('#receber/${id}')`) + botao('Já resolvi', `vistoCorrecao(${x.id});mostrar()`, { sec: 1 }) : ''}</section>`).join('')}
      ${faltaFoto(c).length ? `<section class="al-cartao"><p>${sit('atencao', 'Falta a foto da promissória')}</p>${botaoFoto(faltaFoto(c)[0].venda)}</section>` : ''}
      ${faltaNumero(c).length && proxima() ? `<section class="al-cartao"><p>${sit('atencao', 'Falta o número da promissória')}</p>${botao('Informar', `est.fn=${faltaNumero(c)[0].venda};mostrar()`)}</section>` : ''}
      ${REFAZER.filter(x => x.pessoa == id).map(x => `<section class="al-cartao al-lista resolver"><div class="menu"><span><b>Tire outra foto ${DOC_FOTO[x.doc]}</b><small>${esc(x.texto)}</small></span><label class="al-botao">Tirar${entrada('A' + x.anexo, 'foto')}</label></div></section>`).join('')}
      <section class="al-cartao">
        <div class="contato"><div><b>${fTel(c.tel)}</b>${telOk(c) ? '' : `<span class="ruim">precisa testar</span>`}</div><button type="button" aria-label="Ligar" onclick="abre(${id},'tel')">${ic('ligar')}</button><button type="button" aria-label="WhatsApp" onclick="abre(${id},'zap')">${ic('recado')}</button></div>
        <div class="contato al-borda"><div><b>${esc(c.rua)}</b><span>${esc(c.bairro)}</span></div><button type="button" aria-label="Abrir no mapa" onclick="abre(${id},'mapa')">${ic('mapa')}</button></div></section>
      <section class="al-cartao al-lista">${menu('cadastro', c.obs ? esc(c.obs) : 'Anotar', '', 'est.nota=1;mostrar()')}${menu('promissoria', 'Compras', '', `vai('#compras/${id}')`)}${menu('telefone', 'Mudar cadastro', c.pedido || '', `vai('#alterar/${id}')`)}${doDia(c).length ? menu('trocar', 'Pedir correção de hoje', '', 'est.corr=1;mostrar()') : ''}</section></main>`
      + (est.nota ? folha('Anotação', `<textarea id="nt" class="al-campo__entrada area" rows="3" aria-label="Anotação">${esc(c.obs)}</textarea>${botao('Salvar', `pedeNota(${id})`)}`, 'est.nota=0;mostrar()') : '') + folhaNao() + folhaCorrecao(id) + folhaFechado() + folhaProm(),
      `<div class="acoes3">${t ? ac('receber', 'receber', 'Receber', { p: !r.length }) + ac('remarcar', 'remarcar', 'Remarcar') : ''}${ac('vender', 'vender', 'Vender', { p: !t && p.ok, s: `<small class="${p.ok ? '' : 'ruim'}">${p.ok ? p.m : 'não vender'}</small>` })}</div>`);
  },

  compras(id) {
    const c = cli(id);
    return tela(topo('Compras', `#ficha/${id}`) + `<main class="al-corpo"><p class="quem">${esc(c.nome)}</p>
      ${c.compras.map(k => `<section class="al-cartao"><div class="compra"><b>${ddaa(k.data)}</b><span>${k.d}${k.prom ? ' · nº ' + k.prom : ''}</span><b>${R0(k.valor)}</b></div><ul class="parcelas">${k.parc.map(p => { const f = falta(p), a = p.venc ? dias(p.venc) : null;
        return `<li>${sit(f ? a > 0 ? 'serio' : 'aberto' : 'bom', p.n + 'ª')}<span>${p.venc ? (f && a > 0 ? 'venceu ' : f ? 'vence ' : '') + dd(p.venc) : 'sem data'}</span><b>${f ? R0(f) : 'Paga'}</b></li>`; }).join('')}</ul></section>`).join('') || '<p class="apoio-m">Nenhuma compra</p>'}
      <section class="al-cartao"><dl class="fatos"><div><dt>Cliente desde</dt><dd>${c.desde}</dd></div><div><dt>Compras</dt><dd>${c.n}</dd></div></dl></section>
      </main>` + (est.ve ? folha('Foto', `<img class="grande" src="${FOTOS[est.ve] || ''}" alt="">${botao('Fechar', 'est.ve=0;mostrar()', { sec: 1 })}`, 'est.ve=0;mostrar()') : ''));
  },

  teste(id, acao) {
    const c = cli(id), n = fTel(c.tel), nomes = { receber: 'Receber', remarcar: 'Remarcar', vender: 'Vender' }, volta = `#ficha/${id}`;
    const segue = botao(nomes[acao] ? `Continuar: ${nomes[acao]}` : 'Continuar', `PRE=est.pre||null;troca('#${acao ? acao + '/' : 'ficha/'}${id}')`);
    const corpo = (x, b) => tela(topo('Testar telefone', volta) + `<main class="al-corpo al-corpo--passo centro"><p class="quem">${esc(c.nome)}</p><p class="numerao">${est.num || n}</p>${x}</main>`, b);
    if (est.digita) return tela(topo('Número novo', volta) + `<main class="al-corpo"><p class="quem">${esc(c.nome)}</p>${campo('WhatsApp', `id="nn" data-m="tel" type="tel" inputmode="numeric" autocomplete="off" placeholder="(43) 90000-0000"`, est.dig || '', 'al-campo__entrada--numero')}</main>`, botao('Pedir ao escritório', `pedeNumero(${id})`, { off: so(est.dig).length < 10 }));
    if (est.pede) return telOk(c) ? corpo(`<p class="al-resposta al-situacao al-situacao--bom">Liberado</p>`, segue) : corpo(`<p class="al-resposta al-resposta--m al-situacao al-situacao--aberto">Escritório avisado</p>`, botao('Voltar ao cliente', `troca('#ficha/${id}')`, { sec: 1 }));
    if (est.ok || telOk(c) && est.foi) return corpo(`<p class="al-resposta al-situacao al-situacao--bom">Chegou</p>`, segue);
    if (est.ruim) return corpo(`<p class="al-resposta al-situacao al-situacao--critico">Não chegou</p>`, botao('Outro número', 'est.digita=1;est.ruim=0;mostrar()') + botao('Não tem outro', `pedeLiberar(${id})`, { sec: 1 }));
    if (est.foi) return corpo(`<p class="al-resposta al-resposta--m al-situacao al-situacao--aberto">Esperando chegar</p>`, '');
    return corpo('', botao('Mandar o teste', `mandaTeste(${id})`, { ic: 'telefone' }) + botao('Mudou o número', 'est.digita=1;mostrar()', { sec: 1 }));
  },
  receber(id, venda) {
    const c = cli(id), av = venda && VENDA, ab = av ? [] : abertas(c); if (!av && !ab.length) { setTimeout(() => troca('#ficha/' + id)); return ''; }
    if (!est.sel) { const dv = ab.filter(devida), pr = dv.length ? dv : [ab.find(a => !antiga(a.v)) || ab[0]]; est.sel = ab.map(a => pr.includes(a)); }
    const marc = av ? VENDA.tot : ab.reduce((s, a, i) => s + (est.sel[i] ? falta(a) : 0), 0), valor = av ? VENDA.tot : est.valor ?? marc, f = est.forma, dif = valor - marc;
    const til = (o, i) => `<button type="button" class="ladrilho" aria-pressed="${f === o}" onclick="est.forma='${o}';mostrar()">${ic(i)}${o}</button>`;
    if (!est.dono) est.dono = primeiro(c);
    const extra = { Pix: () => `${foto('foto', 'Foto do comprovante (se tiver)', 1)}${est.foto ? '' : `<p class="rotulo">Quem fez o Pix?</p>${bolhas('dono', [primeiro(c), 'Outra pessoa'])}${est.dono === 'Outra pessoa' ? campo('Nome', 'oninput="est.pag=this.value"', est.pag) : ''}`}`,
      'Cartão': () => `${bolhas('tipo', ['Débito', 'Crédito 1x', 'Crédito 2x'])}${foto('foto', 'Foto do papel (se tiver)')}`, 'Vale-alimentação': () => `${campo('4 últimos números do cartão', 'id="cf" type="text" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="0000" oninput="est.cf=so(this.value).slice(0,4);mostrar(1,\'cf\')"', est.cf || '', 'al-campo__entrada--numero')}${foto('foto', 'Foto da notinha')}` }[f];
    const falt = !valor ? 'Digite o valor' : !av && valor > total(c) ? 'Passa do que deve' : !f ? 'Como pagou?' : f === 'Cartão' && !est.tipo ? 'Débito ou crédito?' : f === 'Vale-alimentação' && so(est.cf).length !== 4 ? 'Digite os 4 números do cartão' : f === 'Vale-alimentação' && !est.foto ? 'Falta a foto da notinha' : f === 'Pix' && !est.foto && est.dono === 'Outra pessoa' && String(est.pag || '').trim().length < 3 ? 'Escreva o nome de quem fez o Pix' : '';
    return tela(topo('Receber', av ? `#vender/${id}` : `#ficha/${id}`) + `<main class="al-corpo"><p class="quem">${esc(c.nome)}</p>
      ${av ? `<p class="numerao">${R0(VENDA.tot)}</p>` : `${ab.length > 1 ? `<section class="al-cartao al-lista">${ab.map((a, i) => `<button type="button" class="marcar" aria-pressed="${!!est.sel[i]}" onclick="est.sel[${i}]=!est.sel[${i}];est.valor=undefined;mostrar()"><i></i><span>${!a.venc ? 'Sem data' : (dias(a.venc) > 0 ? 'Venceu ' : 'Vence ') + (dias(a.venc) ? dd(a.venc) + (dias(a.venc) > 365 ? '/' + a.venc.getFullYear() : '') : 'hoje')}</span><b>${R0(falta(a))}</b></button>`).join('')}</section>` : ''}
      ${campo('Valor', `id="rv" data-m="din" type="text" inputmode="decimal" autocomplete="off" placeholder="R$ 0,00" oninput="est.valor=num(this.value);mostrar(1,'rv')"`, valor ? R(valor) : '', 'al-campo__entrada--numero')}${dif < 0 && valor ? `<p class="al-forte">Fica faltando ${R0(-dif)}</p>` : ''}`}
      <div class="ladrilhos">${til('Dinheiro', 'dinheiro')}${til('Pix', 'pix')}${til('Cartão', 'cartao')}${til('Vale-alimentação', 'vale')}</div>${extra ? `<div class="abre" data-k="${f}">${extra()}</div>` : ''}</main>`,
      botao(falt || `Receber ${R0(valor)}`, `receberJa(${id},${av ? 1 : 0})`, { off: !!falt }));
  },

  remarcar(id) {
    const c = cli(id), d = est.data && deIso(est.data);
    return tela(topo('Remarcar', `#ficha/${id}`) + `<main class="al-corpo"><p class="quem">${esc(c.nome)}</p>${datas()}${d && dias(d) < -15 ? `<p>${sit('atencao', 'Mais de 15 dias')}</p>` : ''}</main>`,
      botao(d ? `Remarcar: ${SEM[d.getDay()]} ${dd(d)}` : 'Escolha o dia', `remarcarJa(${id})`, { off: !d }));
  },

  vender(id) {
    const c = cli(id), p = pode(c), k = carrinho(est), vista = est.plano === 'vista';
    if (!p.ok && !est.assim) return tela(topo('Vender', `#ficha/${id}`) + `<main class="al-corpo al-corpo--passo centro"><p class="quem">${esc(c.nome)}</p><p class="al-resposta al-situacao al-situacao--critico">Não vender</p><p class="al-forte">${p.m}</p></main>`,
      (vencido(c) ? botao('Receber primeiro', `troca('#receber/${id}')`) : botao('Voltar', `troca('#ficha/${id}')`)) + botao('Vender mesmo assim', 'est.assim=1;mostrar()', { sec: 1 }));
    if (!est.data) est.data = iso(mais(HOJE, 30));
    const d = deIso(est.data);
    if (!PRODUTOS.length) return tela(topo('Vender', `#ficha/${id}`) + `<main class="al-corpo al-corpo--passo centro"><p class="quem">${esc(c.nome)}</p><p class="al-forte">Nenhum produto à venda. Fale com o escritório.</p></main>`);
    return tela(topo('Vender', `#ficha/${id}`) + `<main class="al-corpo"><p class="quem">${esc(c.nome)}</p>
      <section class="al-cartao al-lista">${PRODUTOS.map(x => { const n = nomeCesta(x.nome), q = k.qs[x.codigo] || 0; return `<div class="produto"><div><b>${esc(n)}</b><span>${R0(x.preco)}</span></div><div class="conta-qtd"><button type="button" aria-label="Menos ${esc(n)}" ${q ? '' : 'disabled'} onclick="qtd(${x.codigo},${q - 1})">−</button><b>${q}</b><button type="button" aria-label="Mais ${esc(n)}" onclick="qtd(${x.codigo},${q + 1})">+</button></div></div>`; }).join('')}
        <div class="produto"><div><b>Personalizada</b><span>valor do escritório</span></div><input id="pv" class="al-campo__entrada preco" data-m="din" type="text" inputmode="decimal" autocomplete="off" aria-label="Valor da personalizada" placeholder="R$ 0,00" value="${esc(est.pv)}" oninput="est.pv=this.value;mostrar(1)"></div></section>
      ${p.ok && k.q > p.n ? `<p>${sit('atencao', `O limite é ${p.m}`)}</p>` : ''}
      <div class="al-filtros">${[['prazo', '2 parcelas'], ['vista', 'À vista']].map(([x, y]) => `<button type="button" class="al-bolha" aria-pressed="${vista === (x === 'vista')}" onclick="est.plano='${x}';mostrar()">${y}</button>`).join('')}</div>
      ${vista ? '' : `<p class="rotulo">Quando paga a primeira?</p>${datas(1)}${k.q ? `<p class="al-forte">${dd(d)} e ${dd(mesQueVem(d))}, ${R0(k.tot / 2)} cada</p>` : ''}${linhaProm()}${foto('foto', 'Foto da promissória')}`}</main>` + folhaProm(),
      !k.q ? botao('Escolha a cesta', '', { off: 1 }) : vista ? botao(`Receber ${R0(k.tot)}`, `VENDA={id:${id},...carrinho(est),pv:est.pv};vai('#receber/${id}/venda')`) : !(est.prom || proxima()) ? botao('Sem promissória não vende a prazo', '', { off: 1 }) : est.foto ? botao(`Vender ${R0(k.tot)}`, `venderJa(${id})`) : botao('Falta a foto da promissória', '', { off: 1 }));
  },

  alterar(id, o) {
    const c = cli(id);
    if (!o) return tela(topo('Mudar cadastro', `#ficha/${id}`) + `<main class="al-corpo"><p class="quem">${esc(c.nome)}</p><section class="al-cartao al-lista">${menu('telefone', 'Telefone', fTel(c.tel), `PRE={digita:1};vai('#teste/${id}')`)}${menu('mapa', 'Endereço', esc(c.rua), `vai('#alterar/${id}/endereco')`)}${menu('cadastro', 'Nome', esc(c.nome), `vai('#alterar/${id}/nome')`)}${menu('recado', 'Outra coisa', '', `vai('#alterar/${id}/outro')`)}</section></main>`);
    const g = k => `id="m${k}" oninput="est.${k}=this.value;mostrar(1,'m${k}')"`, ok = o === 'endereco' ? est.rua && est.num && est.bai : est.txt, nome = { endereco: 'Endereço', nome: 'Nome', outro: 'Outra coisa' }[o];
    return tela(topo(nome, `#alterar/${id}`) + `<main class="al-corpo"><p class="quem">${esc(c.nome)}</p>${o === 'endereco' ? `<div class="antes">Hoje: <b>${esc(c.rua)}</b>, ${esc(c.bairro)}</div>` : ''}
      ${o === 'endereco' ? campo('Rua', g('rua'), est.rua) + `<div class="dupla">${campo('Número', g('num') + ' inputmode="numeric"', est.num)}${campo('Bairro', g('bai'), est.bai)}</div>` : campo(o === 'nome' ? 'Nome certo' : 'O que mudou?', g('txt'), est.txt)}</main>`,
      botao(ok ? 'Pedir ao escritório' : o === 'endereco' ? (!est.rua ? 'Digite a rua' : !est.num ? 'Digite o número' : 'Digite o bairro') : o === 'nome' ? 'Digite o nome' : 'Escreva o que mudou', `pedeMudanca(${id},'${nome}')`, { off: !ok }));
  },
  feito(id) {
    const c = cli(id), u = ULTIMO; if (!u || u.id != id) { setTimeout(() => troca('#ficha/' + id)); return ''; }
    const l = daRota(ROTA), k = l.indexOf(c), prox = [...l.slice(k + 1), ...l.slice(0, k + 1)].find(x => !feito(x) && x !== c), resto = u.tipo === 'receber' && pendente(c), vd = u.tipo === 'receber' && !resto && !u.venda && pode(c).ok;
    const naEspera = DESFAZ && FILA.some(x => x.id === DESFAZ.item && x.libera > Date.now());
    const sair = ORIGEM === '#cobranca' ? prox ? [`Próximo: ${dois(prox)}`, '#ficha/' + prox.id] : ['Voltar para a lista', '#cobranca'] : ORIGEM === '#clientes' ? ['Outro cliente', '#clientes'] : ['Voltar ao caixa', '#caixa'];
    return tela(`<header class="topo"><div class="topo__linha"><h1>Pronto</h1>${naEspera ? '<button type="button" class="topo__acao" onclick="desfazer()">Desfazer</button>' : '<button type="button" class="topo__acao" onclick="est.corr=1;mostrar()">Pedir correção</button>'}</div></header><main class="al-corpo al-corpo--passo feito"><p class="al-resposta al-situacao al-situacao--bom">${u.t}</p><p class="numerao">${u.v}</p>${u.d ? `<p class="al-forte">${esc(u.d)}</p>` : ''}<p class="quem">${esc(c.nome)}</p>${u.prom ? `<p class="al-forte">Promissória ${u.prom}</p>` : ''}${resto ? `<p class="al-forte">Falta ${R0(vencido(c))}</p>` : ''}</main>` + folhaCorrecao(id),
      resto ? botao('Marcar o dia do resto', `troca('#remarcar/${id}')`) : (ORIGEM === '#cobranca' && prox ? `<div class="lado">${botao('Voltar para a lista', `troca('#cobranca')`, { sec: 1 })}${botao(sair[0], `troca('${sair[1]}')`)}</div>` : botao(sair[0], `troca('${sair[1]}')`)) + (vd ? botao(`Vender para ${primeiro(c)}`, `troca('#vender/${id}')`, { sec: 1 }) : ''));
  },

  recados() {
    const cads = cadastrosVis().slice(0, 5), cadsHtml = cads.length ? `<h2 class="bloco-titulo">Cadastros mandados</h2><section class="al-cartao al-lista">${cads.map((c, i) => `<a class="lin" href="#resposta/${i}"><div class="lin__t"><b>${esc(c.nome)}</b></div><div class="lin__v"><span class="${c.estado === 'recusado' ? 'ruim' : ''}">${{ enviando: 'mandando', esperando: 'esperando', aceito: 'aceito', recusado: 'não aceito' }[c.estado]}</span></div></a>`).join('')}</section>` : '';
    const ab = RECADOS.filter(r => !r.resposta), ok = RECADOS.filter(r => r.resposta), FEZ = { cobranca: ['Receber', 'receber'], visita: ['Remarcar', 'remarcar'] };   // recado de cadastro (mudou de casa, telefone novo...) e aviso só abrem o cliente: "Ver cliente"
    const acao = r => { const c = r.pessoa && cli(r.pessoa), f = FEZ[r.tipo]; if (!c) return botao('Entendi', `respondeRecado(${r.id},'ja_fiz')`, { sec: 1 }); return botao(f ? f[0] : 'Ver cliente', f ? `ORIGEM='#recados';fazer(${c.id},'${f[1]}')` : `vai('#ficha/${c.id}')`, { sec: 1 }); };
    const grupo = (tit, x) => x.length ? `<h2 class="bloco-titulo">${tit}</h2><section class="al-cartao al-lista">${x.map(r => { const c = r.pessoa && cli(r.pessoa), miolo = c ? `<b>${esc(c.nome)}</b><small class="diz">${esc(r.texto)}</small>` : `<b>${esc(r.texto)}</b>`;
      return `<div class="menu rec">${c ? `<a href="#ficha/${c.id}">${miolo}</a>` : `<span>${miolo}</span>`}${acao(r)}</div>`; }).join('')}</section>` : '';
    const NOMES = { ja_fiz: 'feito', vou_hoje: 'vou hoje', vou_amanha: 'vou amanhã', nao_deu: 'não deu' };
    return tela(topo('Recados') + `<main class="al-corpo">${grupo('Clientes', ab.filter(r => r.pessoa))}${grupo('Escritório', ab.filter(r => !r.pessoa))}${ab.length ? '' : '<section class="al-cartao al-vazio"><p class="al-forte">Nenhum recado</p></section>'}${cadsHtml}
      ${ok.length ? `<h2 class="bloco-titulo">Respondidos</h2><div>${ok.map(r => `<p class="respondido">${ic('certo', 1)}<span>${r.cliente ? esc(r.cliente.split(' ')[0]) + ': ' : ''}${esc(r.texto)} (${NOMES[r.resposta] || r.resposta})</span></p>`).join('')}</div>` : ''}</main>` + folhaNao(), '', 'recados');
  },

  novo(p) {
    p = +p; const N = NOVO; N.ini = 1; N.passo = p; const g = (k, a = '') => `id="n${k}" oninput="NOVO.${k}=this.value;mostrar(1,'n${k}');checaCadastro();buscaCep()" ${a}`, T = 6;
    const bo = (k, l) => `<div class="al-filtros">${l.map(x => `<button type="button" class="al-bolha" aria-pressed="${N[k] === x}" onclick="NOVO.${k}='${x}';mostrar()">${x}</button>`).join('')}</div>`;
    const ft = (k, r) => fotoDe('N', k, r, N[k]) + (N[k] ? '' : `<div class="al-filtros"><button type="button" class="al-bolha" aria-pressed="${!!N['sem' + k]}" onclick="NOVO.sem${k}=${N['sem' + k] ? 0 : 1};mostrar()">Não tem agora</button></div>`);
    const ach = m => (N.achados && N.achados.q === chaveCheca() ? N.achados.lista : []).find(x => x.motivo === m);
    const a = ach('cpf'), t = ach('telefone'), e = ach('endereco'), loc = a && CLIENTES.find(c => c.nome.trim().toUpperCase() === a.nome.trim().toUpperCase());
    const ja = (x, tx) => `<section class="al-cartao achou"><p>${sit('atencao', tx)}</p><p class="al-forte">${esc(x.nome)}${x.rota ? ' · rota ' + x.rota : ''}</p></section>`;
    const [tit, corpo, falt] = [
      () => ['Já é cliente?', `${campo('CPF', g('cpf', 'data-m="cpf" type="tel" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00"'), N.cpf, 'al-campo__entrada--numero')}${a ? '' : campo('WhatsApp', g('tel', 'data-m="tel" type="tel" inputmode="numeric" autocomplete="off" placeholder="(43) 90000-0000"'), N.tel, 'al-campo__entrada--numero')}${a ? ja(a, 'Já é cliente') : t ? ja(t, 'Telefone já usado') : ''}`, so(N.cpf).length !== 11 ? 'Digite o CPF' : !cpfOk(so(N.cpf)) ? 'CPF errado: confira' : so(N.tel).length !== 11 ? 'Digite o WhatsApp' : ''],
      () => ['Documento', ft('doc', 'Foto do documento') + campo('Nome completo', g('nome'), N.nome) + campo('Nascimento', g('nasc', 'data-m="data" type="tel" inputmode="numeric" autocomplete="off" placeholder="00/00/0000"'), N.nasc), !/\S+\s+\S+/.test(N.nome || '') ? 'Falta o nome completo' : !dataOk(so(N.nasc)) ? 'Falta o nascimento' : ''],
      () => ['Casa', ft('conta', 'Foto da conta de luz ou água') + campo('CEP (se tiver)', g('cep', 'data-m="cep" type="tel" inputmode="numeric" autocomplete="off" placeholder="00000-000"'), N.cep) + campo('Rua', g('rua'), N.rua) + `<div class="dupla">${campo('Número', g('num', 'inputmode="numeric"'), N.num)}${campo('Bairro', g('bairro'), N.bairro)}</div>` + campo('Cidade', g('cidade'), N.cidade) + (e ? ja(e, 'Aqui já mora cliente') : '') + bo('casa', ['Própria', 'Alugada', 'Cedida', 'Financiada']), !N.rua || !N.num || !N.bairro ? 'Falta o endereço' : !N.casa ? 'Própria ou alugada?' : ''],
      () => ['Trabalho', campo('Trabalha onde?', g('trab'), N.trab) + `<p class="rotulo">Há quanto tempo?</p>${bo('tempo', ['Até 3 meses', 'Até 1 ano', 'Mais de 1 ano'])}` + `<div class="dupla">${campo('Recebe dia', g('dia', 'type="tel" inputmode="numeric" maxlength="2"'), N.dia)}${campo('Renda da casa', g('renda', 'data-m="din" type="text" inputmode="decimal" autocomplete="off" placeholder="R$ 0,00"'), N.renda)}</div>` + campo('Prestações por mês (se tiver)', g('prest', 'data-m="din" type="text" inputmode="decimal" autocomplete="off" placeholder="R$ 0,00"'), N.prest) + ft('hol', 'Foto do holerite'), !N.trab ? 'Trabalha onde?' : !N.tempo ? 'Há quanto tempo?' : !(+N.dia >= 1 && +N.dia <= 31) ? 'Falta o dia que recebe' : !num(N.renda) ? 'Falta a renda' : ''],
      () => ['Quem conhece', campo('Nome', g('rn'), N.rn) + campo('Telefone', g('rt', 'data-m="tel" type="tel" inputmode="numeric" autocomplete="off" placeholder="(43) 90000-0000"'), N.rt) + bo('rq', ['Parente', 'Vizinho', 'Amigo']), !N.rn ? 'Falta o nome' : so(N.rt).length < 10 ? 'Falta o telefone' : !N.rq ? 'Parente ou vizinho?' : ''],
      () => { const li = (q, t, d) => menu(['telefone', 'cadastro', 'mapa', 'dinheiro', 'recado'][q], t, d, `NOVO.conf=1;vai('#novo/${q}')`), ft3 = (k, r) => N[k] ? '' : `<p>${sit(N['sem' + k] ? 'aberto' : 'atencao', `Sem a foto ${r}`)}</p>`;
        return ['Confira', `<section class="al-cartao al-lista confere">${li(0, `CPF ${FORMATO.cpf(N.cpf)}`, FORMATO.tel(N.tel))}${li(1, esc(N.nome), 'Nasceu em ' + FORMATO.data(N.nasc))}${li(2, `${esc(N.rua)}, ${esc(N.num)}`, `${esc(N.bairro)} · casa ${(N.casa || '').toLowerCase()}`)}${li(3, esc(N.trab), `Recebe dia ${esc(N.dia)}, renda ${esc(N.renda)}`)}${li(4, esc(N.rn), `${N.rq}, ${FORMATO.tel(N.rt)}`)}</section>${ft3('doc', 'do documento')}${ft3('conta', 'da conta de luz ou água')}${ft3('hol', 'do holerite')}`, '']; },
    ][p]();
    return tela(topo(tit, N.conf && p < 5 ? '#novo/5' : p ? `#novo/${p - 1}` : '#clientes') + `<div class="passos" aria-label="Passo ${p + 1} de ${T}">${[...Array(T)].map((_, i) => `<i class="${i <= p ? 'f' : ''}"></i>`).join('')}</div><main class="al-corpo">${corpo}</main>`,
      !p && a ? (loc ? botao('Abrir a ficha', `NOVO={};troca('#ficha/${loc.id}')`) : botao('Avisar o escritório', `avisaJaCliente()`)) : botao(falt || (p === 5 ? 'Mandar para análise' : 'Continuar'), p === 5 ? 'criarNovo()' : `vai('#novo/${N.conf ? 5 : p + 1}')`, { off: !!falt }));
  },

  resposta(i) {
    const c = cadastrosVis()[+i]; if (!c) { setTimeout(() => troca('#clientes')); return ''; }
    const cl = c.pessoa && cli(c.pessoa), est_ = c.estado, cor = { enviando: 'aberto', esperando: 'aberto', aceito: 'bom', recusado: 'critico' }[est_], tx = { enviando: 'Mandando…', esperando: 'Esperando resposta', aceito: 'Pode vender', recusado: 'Não aceito' }[est_];
    return tela(topo('Análise', '#clientes') + `<main class="al-corpo al-corpo--passo centro"><p class="quem">${esc(c.nome)}</p><p class="al-resposta al-situacao al-situacao--${cor}">${tx}</p>${est_ === 'enviando' && !online() ? '<p class="al-forte">Sem sinal: sai sozinho quando voltar</p>' : ''}${c.resposta ? `<p class="al-forte">${esc(c.resposta)}</p>` : ''}${est_ === 'recusado' && c.motivo ? `<p class="al-forte">${esc(c.motivo)}</p>` : ''}</main>`,
      (est_ === 'aceito' && cl ? botao('Vender', `fazer(${cl.id},'vender')`) : '') + botao('Outro cliente', `troca('#clientes')`, { sec: 1 }));
  },

  caixa() {
    const ico = { Dinheiro: 'dinheiro', Pix: 'pix', 'Cartão': 'cartao', 'Vale-alimentação': 'vale' }, rs = resolver(), v = MOV.filter(m => m.tipo === 'vender'), vm = VALES_MES, outras = Object.keys(ico).filter(k => k !== 'Dinheiro' && recebidos(k).length), nf = daRota(0).filter(c => !feito(c)).length;
    const lin = (i, t, val, h) => `<${h ? `a href="${h}"` : 'div'} class="forma">${ic(i)}<span><b>${t}</b></span><b class="val">${val}</b></${h ? 'a' : 'div'}>`;
    return tela(topo('Caixa', '', FECHADO ? `<button type="button" class="topo__acao" onclick="reabre()">Abrir de novo</button>` : '') + `<section class="entregar"><p>${entregar() < 0 ? 'A empresa te deve' : 'Entregar em dinheiro'}</p>${grande(Math.abs(entregar()))}${FECHADO ? (MUDOU ? `<p>${sit('critico', `O caixa mudou depois que você assinou: assinou ${RT(MUDOU.assinou)}, agora é ${RT(MUDOU.agora)}. Abra de novo e assine o valor certo.`)}</p>` : `<p>${sit('bom', 'Fechado e assinado')}</p>`) : ''}</section>
      <main class="al-corpo">
      ${rs.length ? `<h2 class="bloco-titulo">Resolver</h2><section class="al-cartao al-lista resolver">${rs.map(x => `<div class="menu"><span><b>${x.t}</b><small>${esc(x.d)}</small></span>${x.f != null ? `<label class="al-botao">${x.b}${entrada(x.f, 'foto')}</label>` : botao(x.b, x.a, { sec: 1 })}${x.b2 ? botao(x.b2, x.a2, { sec: 1 }) : ''}</div>`).join('')}</section>` : ''}
      <h2 class="bloco-titulo">Dinheiro</h2><section class="al-cartao al-lista">${lin('dinheiro', 'Recebi', R0(valorDe(recebidos('Dinheiro'))), recebidos('Dinheiro').length ? '#forma/Dinheiro' : '')}${GASTOS.map(g => lin(g.tipo === 'Vale' ? 'assinar' : 'despesa', g.tipo, '− ' + R0(g.valor))).join('')}${FECHADO ? '' : `<button type="button" class="forma" onclick="est.gasto=1;mostrar()">${ic('mais')}<span><b>Gasto ou vale</b></span></button>`}</section>
      ${vm ? `<p class="apoio-m">Vales do mês: ${R0(vm)}</p>` : ''}
      ${outras.length ? `<h2 class="bloco-titulo">Pix, cartão e vale-alimentação</h2><section class="al-cartao al-lista">${outras.map(k => lin(ico[k], k, R0(valorDe(recebidos(k))), '#forma/' + k)).join('')}</section>` : ''}
      ${v.length ? `<h2 class="bloco-titulo">Vendas</h2><section class="al-cartao al-lista">${lin('vender', cestas(v), R0(valorDe(v)), '#forma/Vendas')}</section>` : ''}</main>`
      + (est.gasto ? folha('Gasto ou vale', `${bolhas('gt', ['Combustível', 'Mercadoria', 'Vale'])}${campo('Valor', `id="gv" data-m="din" type="text" inputmode="decimal" autocomplete="off" placeholder="R$ 0,00" oninput="est.gv=this.value;mostrar(1,'gv')"`, est.gv, 'al-campo__entrada--numero')}${rodapeGasto()}`, 'est={};mostrar()') : '')
      + (est.fim === 2 ? folha('Quanto você tem em dinheiro?', campo('Valor contado', `id="cv" data-m="din" type="text" inputmode="decimal" autocomplete="off" placeholder="R$ 0,00" oninput="est.cv=this.value;mostrar(1,'cv')"`, est.cv, 'al-campo__entrada--numero') + botao(so(est.cv) ? 'Continuar' : 'Digite o valor', 'est.fim=1;mostrar()', { off: !so(est.cv) }), 'est.cv=\'\';est.fim=1;mostrar()')
      : est.fim ? folha(entregar() < 0 ? `A empresa me deve ${R0(-entregar())}` : `Entrego ${R0(contei())} em dinheiro`, `${centavos(contei()) !== centavos(entregar()) ? `<p>${sit('critico', `${contei() < entregar() ? 'Faltam' : 'Sobram'} ${R0(Math.abs(contei() - entregar()))}: o escritório é avisado`)}</p>` : ''}${rs.length ? `<p>${sit('atencao', `Ficou para resolver: ${rs.length}`)}</p>` : ''}${nf ? menu('lista', `Faltou visitar: ${nf}`, '', 'verFaltam()') : ''}${assinatura()}${botao('Falta assinar', 'fecharJa()', { off: 1, id: 'assinar', pronto: 'Fechar o dia' })}${entregar() > 0 ? botao('Estou com outro valor', 'est.fim=2;mostrar()', { sec: 1 }) : ''}`, 'est={};mostrar()') : '') + folhaProm(),
      FECHADO ? '' : botao('Fechar o dia', 'abreFim()'), 'caixa');
  },

  forma(k) {
    k = decodeURIComponent(k); const l = k === 'Vendas' ? MOV.filter(m => m.tipo === 'vender') : recebidos(k), tx = { conferindo: 'conferindo', caiu: 'caiu', nao: 'não caiu', papel: 'conferido', '': '' };
    return tela(topo(k, '#caixa') + `<main class="lista-cob">${l.map(m => { const c = cli(m.id); return `<a class="lin" href="#ficha/${c.id}" onclick="PRE={corr:1,cop:${m.op || 0}}"><div class="lin__t"><b>${esc(c.nome)}</b><span class="${/nao|semfoto/.test(m.sit) ? 'ruim' : ''}">${k === 'Vendas' ? m.d : tx[m.sit] || esc(c.rua)}</span></div><div class="lin__v"><b>${R0(m.valor)}</b></div></a>`; }).join('')}</main>`);
  },

  vale(i) {
    const v = { valor: num(i.slice(1)) };
    return tela(topo('Vale', '#caixa') + `<main class="al-corpo"><p class="numerao">${R0(v.valor)}</p><p>${textoVale(v.valor)}</p>${assinatura()}</main>`,
      botao('Falta assinar', `assinaVale('${i}')`, { off: 1, id: 'assinar', pronto: 'Salvar o vale' }));
  },

};
// ================= Recados, cadastro novo, foto que faltou, pedido de correção =================
const doCliente = id => RECADOS.filter(r => r.pessoa == id && !r.resposta);
const folhaNao = () => est.nao != null ? folha('O que houve?', [['vou_hoje', 'Vou hoje'], ['vou_amanha', 'Vou amanhã'], ['nao_deu', 'Não deu']].map(([k, x]) => botao(x, `respondeRecado(${est.nao},'${k}')`, { sec: 1 })).join(''), 'est={};mostrar()') : '';
function respondeRecado(id, resp) { const r = RECADOS.find(x => x.id == id); if (!r) return; r.resposta = resp; const i = poe('recado_resposta', { recado: r.id, resposta: resp }, 'Resposta do recado'); est = {}; mostrar();
  toast(resp === 'ja_fiz' ? 'Respondido' : 'Escritório avisado', () => { if (!FILA.some(x => x.id === i && x.libera > Date.now())) return toast('Já foi para o escritório'); FILA = FILA.filter(x => x.id !== i); guardaFila(); const y = RECADOS.find(x => x.id == id); if (y) y.resposta = null; mostrar(); }); }
function fechaRecado(pessoa, tipo) { RECADOS.filter(r => r.pessoa == pessoa && r.tipo === tipo && !r.resposta).forEach(r => { r.resposta = 'ja_fiz'; poe('recado_resposta', { recado: r.id, resposta: 'ja_fiz' }, 'Resposta do recado'); }); }
const cpfOk = d => d.length === 11 && !/^(\d)\1+$/.test(d) && [9, 10].every(n => { let s = 0; for (let i = 0; i < n; i++) s += +d[i] * (n + 1 - i); return (s * 10 % 11 % 10) === +d[n]; });
const dataOk = d => { if (d.length !== 8) return false; const x = new Date(+d.slice(4), +d.slice(2, 4) - 1, +d.slice(0, 2)); return x.getDate() === +d.slice(0, 2) && x.getFullYear() >= 1900 && x < HOJE; };
let NOVO = {};
const chaveCheca = () => [so(NOVO.cpf), so(NOVO.tel), NOVO.rua, NOVO.num, so(NOVO.cep), NOVO.nome].join('|');
let TCHECA = 0;
function checaCadastro() {   // enquanto digita: já existe na empresa inteira? (CPF, telefone, endereço, nome; o servidor devolve só motivo, nome e rota)
  clearTimeout(TCHECA); const N = NOVO, q = chaveCheca(); if (!online() || !(so(N.cpf).length === 11 || so(N.tel).length >= 10 || (N.rua && N.num))) return;
  TCHECA = setTimeout(async () => {
    try { const u = new URLSearchParams({ cpf: so(N.cpf), telefone: so(N.tel), rua: N.rua || '', numero: N.num || '', cep: so(N.cep), nome: N.nome || '' }); const r = await api('/api/v4/checar-cadastro?' + u); if (N === NOVO) { N.achados = { q, lista: r.achados || [] }; if (/^#novo\//.test(location.hash)) mostrar(1); } } catch (e) {}
  }, 450);
}
let CEPOK = '';
async function buscaCep() {   // só o CEP vai para fora; sem sinal ou sem resposta, o vendedor digita e segue
  const c = so(NOVO.cep); if (c.length !== 8 || c === CEPOK || !online()) return; CEPOK = c;
  try { const ct = new AbortController(), tm = setTimeout(() => ct.abort(), 4000); const r = await fetch('https://viacep.com.br/ws/' + c + '/json/', { signal: ct.signal }).then(x => x.json()); clearTimeout(tm);
    if (r.erro || so(NOVO.cep) !== c) return; const emUso = k => document.activeElement && document.activeElement.id === 'n' + k;   // o campo em que ele está digitando agora não é mexido
    if (!NOVO.rua && !emUso('rua')) NOVO.rua = r.logradouro || ''; if (!NOVO.bairro && !emUso('bairro')) NOVO.bairro = r.bairro || ''; if (!NOVO.cidade && !emUso('cidade')) NOVO.cidade = (r.localidade || '') + (r.uf ? ' ' + r.uf : ''); if (/^#novo\//.test(location.hash)) mostrar(1); } catch (e) { CEPOK = ''; }
}
function avisaJaCliente() { NOVO = {}; troca('#clientes'); toast('Já é cliente de outra rota. O escritório sabe.'); }
function criarNovo() {
  if (EM_ENVIO) return; const N = NOVO, nasc = so(N.nasc), tm = { 'Até 3 meses': 'menos_de_3_meses', 'Até 1 ano': 'ate_1_ano', 'Mais de 1 ano': 'mais_de_1_ano' }, cs = { 'Própria': 'propria', 'Alugada': 'alugada', 'Cedida': 'cedida', 'Financiada': 'financiada' }, rq = { Parente: 'parente', Vizinho: 'vizinho', Amigo: 'amigo' };
  const pedido = { cpf: so(N.cpf), telefone: so(N.tel), nome: N.nome.trim(), nascimento: `${nasc.slice(4)}-${nasc.slice(2, 4)}-${nasc.slice(0, 2)}`, cep: so(N.cep) || undefined, endereco: N.rua.trim(), numero: N.num, bairro: N.bairro, cidade: N.cidade || undefined, casa: cs[N.casa],
    trabalho: N.trab, tempo_trabalho: tm[N.tempo], renda: num(N.renda), prestacao: num(N.prest) || undefined, dia_recebe: +N.dia, ref_nome: N.rn, ref_telefone: so(N.rt), ref_relacao: rq[N.rq] };
  Object.keys(pedido).forEach(k => pedido[k] === undefined && delete pedido[k]);
  poe('cadastro_novo', { pedido, documento: N.doc ? { id: N.doc } : null, comprovanteEndereco: N.conta ? { id: N.conta } : null, comprovanteRenda: N.hol ? { id: N.hol } : null }, `Cadastro de ${N.nome}`);
  NOVO = {}; guardaRascunho(); ORIGEM = '#clientes'; troca('#resposta/0'); sobe();
}
// o que o escritório já respondeu mais o que ainda está na fila do celular (o mais novo primeiro)
const cadastrosVis = () => [...FILA.filter(i => i.tipo === 'cadastro_novo' && i.situacao !== 'recusado').map(i => ({ nome: i.dados.pedido.nome, estado: 'enviando' })).reverse(), ...CADASTROS];
// foto da promissória que faltou: se a venda ainda está na fila, a foto entra nela; se já subiu, vai como pedido à parte
function fotoDaVenda(venda, fotoId) {
  const k = CLIENTES.flatMap(c => c.compras).find(x => String(x.venda) === String(venda)); if (!k) return;
  const it = k.fila && FILA.find(x => x.id === k.fila && x.situacao === 'esperando');
  if (it) { (it.dados.venda || it.dados).foto = { id: fotoId }; guardaFila(); }
  else if (typeof k.venda === 'number') poe('foto_venda', { venda: k.venda, foto: { id: fotoId } }, 'Foto da promissória');
  else return toast('Espere o envio terminar e tire de novo');
  k.semFoto = false; toast('Foto guardada');
}
function refazFoto(anexo, fotoId) {
  const i = REFAZER.findIndex(x => x.anexo === anexo); if (i < 0) return; const [x] = REFAZER.splice(i, 1);
  poe('refazer_foto', { anexo, foto: { id: fotoId } }, `Foto ${DOC_FOTO[x.doc]}${x.cliente ? ' de ' + x.cliente : ''}`); toast('Foto guardada');
}
const botaoFoto = (venda) => `<label class="al-botao al-botao--principal">${ic('camera', 1)}Tirar a foto${entrada('V' + venda, 'foto')}</label>`;
const faltaFoto = c => c.compras.filter(k => k.semFoto && k.meu);
// pedido de correção: o vendedor não estorna sozinho; o escritório decide
const nomeForma = f => f === 'Pix' ? f : f.toLowerCase();
const lancou = m => m.tipo === 'receber' ? `${R0(m.valor)} em ${nomeForma(m.forma)}` : `venda de ${m.d}`;
const dosLanc = c => doDia(c).filter(m => m.tipo !== 'remarcar');
const folhaCorrecao = id => {
  if (!est.corr) return ''; const c = cli(id), l = dosLanc(c), com = l.filter(m => m.op); if (com.length === 1 && !est.cop) est.cop = com[0].op;
  const quais = com.length > 1 ? `<div class="al-filtros">${com.map(m => `<button type="button" class="al-bolha" aria-pressed="${est.cop === m.op}" onclick="est.cop=${m.op};mostrar()">${lancou(m)}</button>`).join('')}</div>` : com.length ? `<p class="al-forte">${lancou(com[0])}</p>` : '';
  const sem = !com.length ? `<p class="al-forte">${l.length ? 'Esse lançamento ainda está subindo. Espere um instante.' : 'Nada lançado hoje para este cliente.'}</p>` : '';
  return folha('Pedir correção', `${sem}${quais}${bolhas('co', ['Valor', 'Forma', 'Cliente', 'Data', 'Outro'])}${campo('Explique em poucas palavras', `id="ct" oninput="est.ct=this.value"`, est.ct)}${botao(!est.cop ? 'Escolha o lançamento' : !est.co ? 'Diga o que saiu errado' : 'Pedir ao escritório', `pedeCorrecao(${id})`, { off: !est.co || !est.cop })}`, 'est.corr=0;mostrar()');
};
function pedeCorrecao(id) {
  const c = cli(id), m = dosLanc(c).find(x => x.op === est.cop); if (!m || !est.co) return;
  poe('correcao', { operacao: m.op, pessoa: id, o: est.co.toLowerCase(), texto: (est.ct || '').trim() }, `Correção de ${c.nome}: ${lancou(m)}`); est = {}; troca('#ficha/' + id); toast('Pedido enviado ao escritório');
}
// o que o escritório respondeu aos pedidos de correção (aparece na ficha e no Caixa)
let CORRECOES = [];
const correcaoDe = id => CORRECOES.filter(x => x.pessoa == id).slice(0, 2);
const textoCorrecao = x => x.estado === 'esperando' ? 'Correção pedida: esperando o escritório' : x.estado === 'aceito' ? `Desfeito: ${R0(x.valor)}. Lance de novo com o valor certo${x.diaFechado ? ` e corrija o fechamento de ${dd(new Date(x.dia + 'T12:00:00'))}` : ''}` : `Correção recusada: ${x.motivo}`;
const vistoCorrecao = id => { const x = CORRECOES.find(y => y.id === id); if (x) x.visto = 1; try { const v = JSON.parse(localStorage.getItem('vistos') || '[]'); v.push(id); localStorage.setItem('vistos', JSON.stringify(v.slice(-100))); } catch (e) {} mostrar(); };
// ================= O que cada botão faz =================
// Cada ação mexe na cópia do celular na hora (a tela responde sem esperar) e põe o pedido na fila; o servidor é quem manda no número.
const guarda = id => { DESFAZ = { c: structuredClone(cli(id)), id: +id, n: MOV.length, item: null }; };
function desfazer() {   // só desfaz o que ainda não subiu (os 6 s do "Pronto"); depois disso quem corrige é o escritório
  const d = DESFAZ; if (!d) return; const i = FILA.findIndex(x => x.id === d.item);
  if (i < 0) return toast('Já foi para o escritório. Peça para ele corrigir.');
  FILA = FILA.filter((_, k) => k !== i); guardaFila(); Object.assign(cli(d.id), d.c); MOV.length = d.n; DESFAZ = ULTIMO = null; salva(); troca('#ficha/' + d.id); toast('Desfeito');
}
function registra(id, m, t, v, o = {}) { MOV.push({ id: +id, ...m }); ULTIMO = { id, tipo: m.tipo, t, v, ...o }; troca('#feito/' + id); setTimeout(() => { if (location.hash === '#feito/' + id) mostrar(); }, ESPERA + 250); }
const sitFoto = f => f === 'Dinheiro' ? '' : 'conferindo';   // a foto do Pix e do cartão é "se tiver"
const dataBR = d => dd(d) + '/' + d.getFullYear(), RT = v => (v < 0 ? '-' : '') + R(Math.abs(v));
const textoVale = v => `Recebi ${RT(v)} de vale da Cesta Básica Aliança em ${dataBR(HOJE)}, para descontar do meu pagamento.`;
const textoFecha = v => v < 0 ? `Fechei o dia ${dataBR(HOJE)} com saldo de ${RT(v)}: a empresa me deve ${RT(-v)}. Conferi o caixa do dia.` : `Entreguei ${RT(v)} em dinheiro ao escritório em ${dataBR(HOJE)}. Conferi o caixa do dia.`;
let EM_ENVIO = 0;
function lancaLocal(c, valor, marcadas) {   // a mesma conta do servidor: as marcadas primeiro, a sobra na parcela mais antiga em aberto
  const aber = c.compras.filter(k => k.pagoC < k.valorC), r = Parcelas.dividir(aber.map(k => ({ venda: k.venda, valor: k.valorC, pago: k.pagoC, parcelas: k.parcelas, venc: k.venc, data: k.dataIso })), marcadas, centavos(valor));
  for (const p of r.partes) {   // pagou: a data marcada da venda vai para a próxima parcela em aberto (hoje, se ela já venceu)
    const k = c.compras.find(x => x.venda === p.venda); k.pagoC += p.valor; refaz(k);
    const n = k.parc.find(x => falta(x) > 0); k.visita = n ? (n.venc > HOJE ? n.venc : HOJE) : null;
  }
  recalcula(c);
}
const formaApi = f => f === 'Cartão' ? (est.tipo === 'Débito' ? 'cartao_debito' : 'cartao_credito') : { Dinheiro: 'dinheiro', Pix: 'pix', 'Vale-alimentação': 'vale_alimentacao' }[f];
const dadosVenda = (c, k, o) => ({ pessoa: { codigo: c.id }, data: iso(HOJE), cond: o.cond, forma: o.forma, itens: k.itens.map(i => ({ produto: i.produto, quantidade: i.quantidade, valorUnitario: i.valorUnitario })), juros: 0, vencimento1: o.venc1 || null, duplicata: o.prom || null, local: o.local || null, foto: o.foto || null });
async function receberJa(id, av) {
  if (EM_ENVIO) return; EM_ENVIO = 1;
  try {
    const c = cli(id), f = est.forma, s = sitFoto(f), foto = est.foto ? { id: est.foto } : null, forma = formaApi(f), ab = abertas(c);
    const extra = { forma, foto, ...(f === 'Vale-alimentação' ? { cartaoFinal: so(est.cf) } : {}), ...(f === 'Pix' && !est.foto && est.dono === 'Outra pessoa' ? { pagadorPix: String(est.pag || '').trim() } : {}) };
    guarda(id);
    if (av) {   // venda à vista: vende e recebe de uma vez (o servidor faz as duas coisas com o mesmo id)
      const { q, tot, d, itens } = VENDA, k = { itens }, local = await gps(); VENDA = null; c.n++;
      c.compras.unshift(refaz({ venda: 'novo' + Date.now(), dataIso: iso(HOJE), data: HOJE, valorC: centavos(tot), pagoC: centavos(tot), parcelas: 1, venc: [iso(HOJE)], d, meu: true, visita: iso(HOJE) }));
      MOV.push({ id: +id, tipo: 'vender', q, d, valor: tot, sit: '' });
      DESFAZ.item = poe('venda_e_receber', { venda: dadosVenda(c, k, { cond: 4, forma: 0, local }), receber: { pessoa: c.id, valor: tot, data: iso(HOJE), marcadas: [], ...extra } }, `Venda à vista para ${c.nome}`);
      return registra(id, { tipo: 'receber', forma: f, valor: tot, sit: s }, 'Vendido e pago', R0(tot), { d: 'em ' + nomeForma(f), venda: 1 });
    }
    const valor = est.valor ?? ab.reduce((t, a, i) => t + (est.sel[i] ? falta(a) : 0), 0), marcadas = [...new Set(ab.filter((_, i) => est.sel[i]).map(a => a.v.venda))];
    lancaLocal(c, valor, marcadas);
    DESFAZ.item = poe('receber_cliente', { pessoa: c.id, valor, marcadas, data: iso(HOJE), ...extra }, `Receber ${R0(valor)} de ${c.nome}`);
    fechaRecado(c.id, 'cobranca');
    registra(id, { tipo: 'receber', forma: f, valor, sit: s }, 'Recebido', R0(valor), { d: 'em ' + nomeForma(f) });
  } finally { EM_ENVIO = 0; }
}
function remarcarJa(id) {
  const d = deIso(est.data), data = est.data, c = cli(id); guarda(id);
  const abs = c.compras.filter(k => k.pagoC < k.valorC), dev = abs.filter(k => { const x = dataDaCompra(k); return !x || x <= HOJE; });   // o que já estava na vez (ou sem data); se nada estava, o cliente pediu para adiar: vai tudo
  (dev.length ? dev : abs).forEach(k => { k.visita = d; }); recalcula(c);
  DESFAZ.item = poe('remarcar_cliente', { pessoa: c.id, novaData: data }, `Remarcar ${c.nome}`);
  fechaRecado(c.id, 'visita');
  registra(id, { tipo: 'remarcar', data: d }, 'Remarcado', `${SEM[d.getDay()]} ${dd(d)}`);
}
async function venderJa(id) {
  if (EM_ENVIO) return; EM_ENVIO = 1;
  try {
    const c = cli(id), k = carrinho(est), prom = est.prom || proxima(), data = est.data, v = deIso(data), foto = { id: est.foto }, local = await gps(); guarda(id); c.n++;
    c.compras.unshift(refaz({ venda: 'novo' + Date.now(), dataIso: iso(HOJE), data: HOJE, valorC: centavos(k.tot), pagoC: 0, parcelas: 2, venc: [data, iso(mesQueVem(v))], d: k.d, meu: true, visita: v })); recalcula(c);
    DESFAZ.item = poe('venda', dadosVenda(c, k, { cond: 2, forma: 1, venc1: data, local, foto, prom }), `Vender ${k.d} para ${c.nome}`); c.compras[0].fila = DESFAZ.item; c.compras[0].prom = prom; fechaRecado(c.id, 'cadastro');
    registra(id, { tipo: 'vender', q: k.q, d: k.d, valor: k.tot, sit: '' }, 'Vendido', R0(k.tot), { d: `${k.d}: ${dd(v)} e ${dd(mesQueVem(v))}`, prom: 'nº ' + prom });
  } finally { EM_ENVIO = 0; }
}
async function mandaTeste(id) {   // o robô do WhatsApp manda a mensagem; chegou (dois tiques) = telefone testado
  const e = est; e.foi = 1; mostrar();
  try {
    const r = await api('/api/testar-telefone', { pessoa: id }); if (!r.ok) throw new Error((r.erros || [''])[0]);
    for (let k = 0; k < 120 && est === e; k++) {
      await new Promise(f => setTimeout(f, 4000)); if (est !== e) return;
      const s = await api('/api/teste-telefone?teste=' + r.teste);
      if (s.estado === 'entregue') { const c = cli(id); c.telOk = true; c.telDias = 0; e.foi = 0; e.ok = 1; salva(); return mostrar(); }
      if (s.estado === 'nao_entregue') { e.foi = 0; e.ruim = 1; return mostrar(); }
    }
  } catch (x) { if (est === e) { e.foi = 0; toast(online() ? 'Não deu. Tente de novo' : 'Sem sinal. Tente com internet'); mostrar(); } }
}
async function pedeLiberar(id) {   // não chegou e não tem outro número: o escritório decide liberar
  const e = est; e.pede = 1; e.ruim = 0; mostrar();
  try { await api('/api/enviar', { id: Fila.novoId(), tipo: 'autorizacao', dados: { pessoa: id, motivo: 'Telefone não chegou e o cliente não tem outro número: pede para liberar' } }); } catch (x) {}
  for (let k = 0; k < 90 && est === e && !telOk(cli(id)); k++) { await new Promise(f => setTimeout(f, 8000)); try { await carrega(); } catch (x) {} if (est === e) mostrar(1); }
}
function pedeNumero(id) { const c = cli(id); poe('mudanca', { pessoa: id, campo: 'telefone', valorNovo: so(est.dig), motivo: 'Cliente mudou de número' }, `Mudar o telefone de ${c.nome}`); est = { pede: 1 }; mostrar(); }
function pedeMudanca(id, nome) {
  const c = cli(id), e = est, l = nome === 'Endereço' ? [['endereco', e.rua], ['numero', e.num], ['bairro', e.bai]] : nome === 'Nome' ? [['observacao', 'Nome certo: ' + e.txt]] : [['observacao', e.txt]];
  l.forEach(([campo, valorNovo]) => poe('mudanca', { pessoa: id, campo, valorNovo, motivo: 'Pedido do vendedor' }, `Mudar ${nome.toLowerCase()} de ${c.nome}`));
  c.pedido = nome + ': pedido ao escritório'; troca('#ficha/' + id); toast('Pedido enviado');
}
function rodapeGasto() {
  const ok = est.gt && num(est.gv);
  if (est.gt === 'Vale') return botao(ok ? 'Assinar o vale' : 'Digite o valor', 'gastoJa()', { off: !ok });
  if (!est.gt) return botao('Escolha o tipo', '', { off: 1 });
  if (est.semnota) return campo('Por que não tem a nota?', 'id="gm" autocomplete="off" oninput="est.gm=this.value;mostrar(1,\'gm\')"', est.gm || '') + botao(!ok ? 'Digite o valor' : String(est.gm || '').trim().length < 5 ? 'Escreva o motivo' : 'Salvar sem a nota', 'gastoJa()', { off: !ok || String(est.gm || '').trim().length < 5 }) + botao('Voltar e tirar a foto', 'est.semnota=0;mostrar()', { sec: 1 });
  return foto('foto', 'Foto da nota') + (est.foto ? botao(ok ? 'Salvar' : 'Digite o valor', 'gastoJa()', { off: !ok }) : botao('Falta a foto da nota', '', { off: 1 }) + botao('Não tenho a nota', 'est.semnota=1;mostrar()', { sec: 1 }));
}
function gastoJa() {
  const v = num(est.gv); if (est.gt === 'Vale') return vai('#vale/n' + String(v).replace('.', ','));
  GASTOS.push({ tipo: est.gt, valor: v }); poe('despesa', { tipo: TIPO_API[est.gt], valor: v, data: iso(HOJE), foto: est.foto ? { id: est.foto } : null, ...(!est.foto && est.semnota ? { semNota: String(est.gm || '').trim() } : {}) }, `Gasto de ${R0(v)}`);
  est = {}; mostrar(); toast('Gasto salvo');
}
const assinou = () => guardaUrl(document.getElementById('ass').toDataURL('image/png'));
function assinaVale(i) {
  const v = num(i.slice(1)), a = assinou(); GASTOS.push({ tipo: 'Vale', valor: v }); VALES_MES += v;
  poe('vale', { valor: v, data: iso(HOJE), texto: textoVale(v), assinatura: { id: a } }, `Vale de ${R0(v)}`); troca('#caixa'); toast('Vale assinado');
}
async function abreFim() {   // com sinal, o que está no celular sobe ANTES de mostrar o valor a assinar; o que o escritório recusar aparece primeiro
  if (online() && FILA.some(x => x.situacao === 'esperando')) {
    toast('Conferindo o que está no celular…');
    FILA.forEach(x => { if (x.libera) x.libera = 0; }); guardaFila();   // fechar o dia vale mais que o prazo do Desfazer
    for (let k = 0; k < 50 && SUBINDO; k++) await new Promise(f => setTimeout(f, 200));
    await sobe();
  }
  if (FILA.some(x => x.situacao === 'recusado')) { toast('Tem lançamento que não foi aceito. Resolva antes de fechar'); return mostrar(); }
  est.fim = 1; mostrar();
}
const contei = () => so(est.cv) ? num(est.cv) : entregar();   // o que o vendedor contou; sem contar, o que o caixa pede
function verFaltam() { const r = MINHAS.find(x => daRota(x).some(c => !feito(c))); if (r != null) ROTA = r; VER = 'falta'; ABERTO = ''; vai('#cobranca'); }
function fecharJa() {
  const pede = reais(centavos(entregar())), v = reais(centavos(contei())), a = assinou();
  poe('fechar_dia', { data: iso(HOJE), contado: v, texto: v === pede ? textoFecha(v) : `Entreguei ${RT(v)} em dinheiro ao escritório em ${dataBR(HOJE)}. O caixa do dia pede ${RT(pede)}: ${v < pede ? 'faltam' : 'sobram'} ${RT(Math.abs(reais(centavos(v - pede))))}.`, assinatura: { id: a }, ...(REABRE ? { documento: DOC, motivo: 'Dia reaberto para lançar mais' } : {}) }, 'Fechar o dia');
  FECHADO = 1; est = {}; mostrar(); scrollTo(0, 0); toast('Dia fechado');
}
function abre(id, como) {
  const c = cli(id); if (como === 'mapa') return window.open('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${c.rua}, ${c.bairro}, ${c.cidade || 'Londrina PR'}`), '_blank');
  if (como === 'tel') location.href = 'tel:+55' + so(c.tel); else window.open('https://wa.me/55' + so(c.tel), '_blank');
}
// Fotos e assinaturas ficam no próprio celular (menores, para não pesar) até subirem
const FOTOS = {}, BD = new Promise((ok, no) => { const r = indexedDB.open('alianca-v4', 1); r.onupgradeneeded = () => r.result.createObjectStore('fotos'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const caixaFotos = async (modo, f) => { const o = (await BD).transaction('fotos', modo).objectStore('fotos'), r = f(o); return new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
const guardaUrl = url => { const id = 'f' + Date.now() + Math.random().toString(36).slice(2, 6); FOTOS[id] = url; caixaFotos('readwrite', o => o.put(url, id)).catch(() => {}); navigator.storage?.persist?.(); return id; };
async function guardaFoto(arq) {
  const b = await createImageBitmap(arq, { imageOrientation: 'from-image' }), z = Math.min(1, 1280 / Math.max(b.width, b.height)), k = document.createElement('canvas'); k.width = Math.round(b.width * z); k.height = Math.round(b.height * z); k.getContext('2d').drawImage(b, 0, 0, k.width, k.height);
  const m = document.createElement('canvas'); m.width = m.height = 16; const g = m.getContext('2d'); g.drawImage(b, 0, 0, 16, 16); const px = g.getImageData(0, 0, 16, 16).data; let luz = 0; for (let i = 0; i < px.length; i += 4) luz += (px[i] * 3 + px[i + 1] * 6 + px[i + 2]) / 10; if (luz / 256 < 35) throw new Error('escura');
  return guardaUrl(k.toDataURL('image/jpeg', .75));
}
async function tirou(inp, onde, k) {
  const arq = inp.files[0]; if (!arq) return;
  try { const id = await guardaFoto(arq); if (onde === 'N') NOVO[k] = id; else if (onde[0] === 'V') fotoDaVenda(onde.slice(1), id); else if (onde[0] === 'A') refazFoto(+onde.slice(1), id); else est[k] = id; mostrar(); }
  catch (e) { toast(e.message === 'escura' ? 'Ficou escura. Tire de novo' : 'Não deu. Tire de novo'); inp.value = ''; }
}
const assinatura = () => `<div class="assina"><canvas id="ass" aria-label="Assine com o dedo"></canvas><span>Assine com o dedo</span><button type="button" onclick="mostrar()">Limpar</button></div>`;
function ligaAssinatura() {
  const k = document.getElementById('ass'); if (!k) return;
  const r = k.getBoundingClientRect(), z = window.devicePixelRatio || 1, g = k.getContext('2d'); k.width = r.width * z; k.height = r.height * z; g.scale(z, z); g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#0d1b40';
  let on = 0, tam = 0, ult; const xy = e => { const b = k.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  k.onpointerdown = e => { on = 1; ult = xy(e); try { k.setPointerCapture(e.pointerId); } catch (x) {} g.beginPath(); g.moveTo(...xy(e)); k.parentNode.classList.add('tem'); };
  k.onpointermove = e => { if (!on) return; const p = xy(e); tam += Math.hypot(p[0] - ult[0], p[1] - ult[1]); ult = p; g.lineTo(...p); g.stroke(); const b = document.getElementById('assinar'); if (tam > 80 && b.disabled) { b.disabled = false; b.textContent = b.dataset.pronto; } };
  k.onpointerup = k.onpointercancel = () => { on = 0; };
}
function emVolta(v, n, a, na) {   // troca tudo em volta do campo em uso e deixa ele quieto
  if (v === a) return; const cv = [...v.childNodes].find(x => x.contains(a)), cn = [...n.childNodes].find(x => x.contains(na)); let antes = 1;
  [...v.childNodes].forEach(x => { if (x !== cv) x.remove(); }); [...n.childNodes].forEach(x => { if (x === cn) antes = 0; else if (antes) v.insertBefore(x, cv); else v.append(x); });
  if (cv !== a) cv.className = cn.className; emVolta(cv, cn, a, na);
}
function mostrar(foco) {
  if (!sessao()) return telaEntrar();
  const [nome, ...a] = (location.hash.slice(1) || 'cobranca').split('/'), at = document.activeElement, caixa = document.getElementById('tela');
  if (/^(ficha|compras|teste|receber|remarcar|vender|alterar|feito)$/.test(nome) && !cli(a[0])) return troca('#cobranca');
  const html = (TELAS[nome] || TELAS.cobranca)(...a), rolou = caixa.querySelector('.al-folha')?.scrollTop || 0;
  if (html) { const m = document.createElement('template'); m.innerHTML = html; const na = foco && at.id && caixa.contains(at) && /INPUT|TEXTAREA/.test(at.tagName) && m.content.getElementById(at.id); if (na) emVolta(caixa, m.content, at, na); else caixa.replaceChildren(m.content); }
  const f = caixa.querySelector('.al-folha'); if (f) f.scrollTop = rolou;
  const ab = caixa.querySelector('.abre'), k = ab ? location.hash + ab.dataset.k : ''; if (k && k !== ABRIU) ab.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); ABRIU = k;   // o que abriu aparece na tela
  ligaAssinatura(); salva(); vigiaVoltar();
}
let ABRIU = '', VOLTA = null; history.scrollRestoration = 'manual';
function vigiaVoltar() {   // com uma janela aberta, o voltar do celular fecha a janela, não a tela
  const v = document.querySelector('.al-veu'); if (!window.CloseWatcher) return;
  if (v && !VOLTA) { VOLTA = new CloseWatcher(); VOLTA.onclose = () => { VOLTA = null; document.querySelector('.al-veu')?.click(); }; } else if (!v && VOLTA) { VOLTA.onclose = null; VOLTA.destroy(); VOLTA = null; }
}
// A última cópia fica no celular: o app abre sem sinal e a fila que não subiu continua valendo
let TSALVA = 0;
function guardaRascunho() { try { localStorage.setItem('rascunho-v4', JSON.stringify({ hash: location.hash, est, NOVO })); } catch (e) {} }   // o navegador barato fecha quando a câmera abre: o que foi digitado fica no celular
function salva() { guardaRascunho(); clearTimeout(TSALVA); TSALVA = setTimeout(() => { try { localStorage.setItem(CHAVE, JSON.stringify({ HOJE, CLIENTES, MOV, GASTOS, PRODUTOS, FECHADO, DOC, REABRE, VALES_MES, ROTA, ABERTO, MINHAS, ORIGEM, RECENTES, RECADOS, CARIMBO, PROM, REFAZER })); } catch (e) {} }, 300); }
function restaura() {
  let S = null; try { S = JSON.parse(localStorage.getItem(CHAVE), (k, v) => typeof v === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) ? new Date(v) : v); } catch (e) {}
  if (!S) return; CLIENTES.splice(0, CLIENTES.length, ...S.CLIENTES); MOV.splice(0, MOV.length, ...S.MOV); GASTOS.splice(0, GASTOS.length, ...S.GASTOS);
  ({ HOJE, PRODUTOS, FECHADO, DOC, REABRE, VALES_MES, ROTA, MINHAS, ORIGEM, RECENTES } = S); ABERTO = S.ABERTO || ''; CARIMBO = S.CARIMBO || ''; PROM = S.PROM || PROM; REFAZER.splice(0, REFAZER.length, ...(S.REFAZER || [])); RECADOS.splice(0, RECADOS.length, ...(S.RECADOS || []));   // a bolinha de Recados também aparece sem sinal
}
function telaEntrar(erro) {
  document.getElementById('tela').innerHTML = tela(`<header class="topo"><div class="topo__linha"><h1>Entrar</h1></div></header><main class="al-corpo">${erro ? `<p>${sit('critico', esc(erro))}</p>` : ''}${campo('Login', 'id="lg" autocomplete="username" autocapitalize="none"')}${campo('Senha', 'id="sn" type="password" autocomplete="current-password"')}</main>`, botao('Entrar', 'entrar()', { id: 'en' }));
  document.getElementById('sn').onkeydown = e => { if (e.key === 'Enter') entrar(); };
}
async function entrar() {
  try {
    const r = await fetch('/api/entrar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: document.getElementById('lg').value, senha: document.getElementById('sn').value }) }).then(x => x.json());
    if (r.erro) return telaEntrar(r.erro);
    if (localStorage.getItem('quem') !== String(r.usuario.id)) { localStorage.removeItem(CHAVE); localStorage.removeItem('fila-v4'); CLIENTES.length = MOV.length = GASTOS.length = 0; FILA = []; }   // outra pessoa no mesmo celular não herda o dia da anterior
    localStorage.setItem('sessao', r.token); localStorage.setItem('quem', String(r.usuario.id)); FILA = lerFila();
    await carrega(1); vai('#cobranca'); mostrar(); sobe();
  } catch (e) { telaEntrar('Sem sinal. Tente de novo quando tiver.'); }
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
let ATUAL = location.hash || '#cobranca';
let LIVRE = 0;   // toque duplo: o segundo toque não pode cair no botão da tela seguinte
window.addEventListener('click', e => {
  if (!e.isTrusted || e.target.type === 'file') return; if (performance.now() < LIVRE) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  const j = !!document.querySelector('.al-veu'); setTimeout(() => { if (j !== !!document.querySelector('.al-veu')) LIVRE = performance.now() + 250; });
}, true);
window.addEventListener('hashchange', () => {
  const lista = /^#(clientes|cobranca|caixa|forma\/.*)$/, de = ATUAL, q = est.q; SCROLL[de] = window.scrollY; if (de === '#cobranca') SCROLL.b = est.qc ? null : ABERTO; ATUAL = location.hash || '#cobranca';
  est = !PRE ? {} : ATUAL.startsWith('#teste/') && !PRE.digita ? { pre: PRE } : { ...PRE }; PRE = null;
  if (VENDA && de.endsWith('/venda') && ATUAL.startsWith('#vender/')) est = { qs: VENDA.qs, pv: VENDA.pv, plano: 'vista', assim: 1 };
  if (ATUAL.startsWith('#ficha/')) { const id = +ATUAL.split('/')[1]; RECENTES = [id, ...RECENTES.filter(x => x !== id)].slice(0, 5); if (lista.test(de)) ORIGEM = de; if (ORIGEM === '#cobranca' && cli(id)) ABERTO = bairroDe(cli(id)); }   // ao voltar, o bairro desse cliente está aberto
  if (de === '#clientes') SCROLL.q = q; if (ATUAL === '#clientes' && !lista.test(de)) est.q = SCROLL.q;
  const volta = lista.test(ATUAL) && !lista.test(de);   // SCROLL.b: o bairro aberto quando ele saiu da lista
  if (volta && ATUAL === '#cobranca' && ABERTO && !daRota(ROTA).some(c => !feito(c) && bairroDe(c) === ABERTO)) ABERTO = '';   // bairro terminado volta fechado
  LIVRE = performance.now() + 350; mostrar(); window.scrollTo(0, volta ? SCROLL[ATUAL] || 0 : 0); if (volta && ATUAL === '#cobranca' && SCROLL.b !== ABERTO) ABERTO ? noAlto(ABERTO) : window.scrollTo(0, 0);
});
(async () => {
  try { const [ids, l] = [await caixaFotos('readonly', o => o.getAllKeys()), await caixaFotos('readonly', o => o.getAll())]; ids.forEach((k, i) => { FOTOS[k] = l[i]; }); } catch (e) {}
  restaura(); FILA = lerFila(); if (!sessao()) return telaEntrar();
  try { const R = JSON.parse(localStorage.getItem('rascunho-v4')); if (R) { NOVO = R.NOVO || {}; if (R.hash === location.hash && R.est) est = R.est; } } catch (e) {}
  mostrar();
  if (FILA.some(x => x.situacao === 'esperando')) sobe(); else try { await carrega(); mostrar(1); } catch (e) { if (e.entrar) telaEntrar(); }
})();
