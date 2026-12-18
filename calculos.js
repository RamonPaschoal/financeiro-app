// Regras de cálculo, sem nada de tela. Valores sempre em centavos (inteiros),
// datas como "AAAA-MM-DD" e meses como "AAAA-MM".
"use strict";

const p2 = (n) => String(n).padStart(2, "0");
const isoData = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const hoje = () => isoData(new Date());
const mesDe = (data) => data.slice(0, 7);
function somaMes(mes, n) {
  const [a, m] = mes.split("-").map(Number);
  const t = a * 12 + m - 1 + n;
  return `${Math.floor(t / 12)}-${p2((t % 12) + 1)}`;
}
const ultimoDia = (mes) => {
  const [a, m] = mes.split("-").map(Number);
  return new Date(a, m, 0).getDate();
};
// Dia 31 em mês curto vira o último dia do mês.
const dataNoMes = (mes, dia) => `${mes}-${p2(Math.min(dia, ultimoDia(mes)))}`;

// "1.234,56", "1234,56", "1234.56" e "1.234" => centavos; inválido => null
function lerValor(txt) {
  let s = String(txt).replace(/[R$\s]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  return /^-?\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : null;
}

const soma = (lista, f = (l) => l.valor) => lista.reduce((t, l) => t + f(l), 0);
const ehDespesa = (l) => l.tipo === "despesa";
const ehReceita = (l) => l.tipo === "receita";

/* ---------- pagamento (contracheque) ---------- */
// Item fixo guarda uma lista de { desde, valor }: cada valor vale até a próxima
// mudança. Item variável (Copay) guarda um valor por mês; sem valor, é zero.
function valorItem(it, mes) {
  if (it.variavel) return it.meses[mes] || 0;
  const v = it.valores.filter((x) => x.desde <= mes).sort((a, b) => a.desde.localeCompare(b.desde)).pop();
  return v ? v.valor : 0;
}
function mudarItem(it, mes, valor) {
  if (it.variavel) it.meses[mes] = valor;
  else it.valores = [...it.valores.filter((x) => x.desde !== mes), { desde: mes, valor }];
}
function contracheque(D, mes) {
  const itens = D.pagamento.map((it) => ({ ...it, valor: valorItem(it, mes) }));
  const ganhos = soma(itens.filter((i) => i.tipo === "ganho")), descontos = soma(itens.filter((i) => i.tipo === "desconto"));
  const adiantamento = soma(itens.filter((i) => i.id === "adiantamento"));
  return { itens, ganhos, descontos, adiantamento, liquido: ganhos - descontos };
}

/* ---------- lançamentos ---------- */
// Lançamentos gravados + ocorrências das contas fixas até o mês pedido.
// Uma ocorrência só é gravada quando é paga ou editada; até lá é "virtual".
// Salário e adiantamento vêm do contracheque do mês, a não ser que alguém
// tenha digitado outro valor na planilha (manual).
function todos(D, ateMes) {
  const gravadas = new Set(D.lancamentos.filter((l) => l.fixaId).map((l) => l.fixaId + "|" + l.mesFixa));
  const saida = [...D.lancamentos];
  for (const f of D.fixas) {
    const fim = f.fim && f.fim < ateMes ? f.fim : ateMes;
    for (let m = f.inicio; m <= fim; m = somaMes(m, 1)) {
      if (gravadas.has(f.id + "|" + m) || (f.pulos || []).includes(m)) continue;
      const { id, dia, inicio, fim: _, pulos, ...dados } = f;
      saida.push({ ...dados, id: `v|${f.id}|${m}`, virtual: true, venc: dataNoMes(m, f.dia), pagoEm: null, fixaId: f.id, mesFixa: m });
    }
  }
  for (const l of saida) if (l.pagamento && !l.manual) l.valor = contracheque(D, l.mesFixa)[l.pagamento];
  return saida.sort((a, b) => a.venc.localeCompare(b.venc) || a.desc.localeCompare(b.desc));
}

// Muda uma conta fixa de um mês em diante, sem mexer nos meses anteriores.
// Com dados = null, a conta termina no mês anterior.
function mudarFixa(D, fixaId, mes, dados) {
  const f = D.fixas.find((x) => x.id === fixaId);
  if (!f) return;
  let nova = null;
  if (mes <= f.inicio) {
    if (dados) nova = Object.assign(f, dados);
    else D.fixas = D.fixas.filter((x) => x !== f);
  } else {
    if (dados) {
      nova = { ...f, ...dados, id: novoId(), inicio: mes, pulos: (f.pulos || []).filter((m) => m >= mes) };
      D.fixas.push(nova);
    }
    f.fim = somaMes(mes, -1);
  }
  // Daqui em diante, o que já foi pago fica; o que estava em aberto é refeito.
  D.lancamentos = D.lancamentos.filter((l) => l.fixaId !== fixaId || l.mesFixa < mes || l.pagoEm);
  if (nova) for (const l of D.lancamentos) if (l.fixaId === fixaId && l.mesFixa >= mes) l.fixaId = nova.id;
  return nova;
}

/* ---------- planilha do mês ---------- */
// Cada lançamento cai em um mês e um bloco: "15" e "30" são os dois salários,
// "C" são as compras do cartão e "P" os Pix de quem usou o cartão.
// A fatura vence no dia 1º, mas é paga com o dinheiro do mês anterior.
function lugar(l) {
  if (l.folha) return l.folha.split("|");
  const mes = mesDe(l.venc), dia = +l.venc.slice(8);
  if (l.cartao) return ehReceita(l) ? [mes, "P"] : [dia < 15 ? somaMes(mes, -1) : mes, "C"];
  return [mes, dia >= 28 ? "30" : "15"];
}
function folhaDo(D, mes) {
  const b = { 15: [], 30: [], C: [], P: [] };
  for (const l of todos(D, somaMes(mes, 1))) {
    const [m, bloco] = lugar(l);
    if (m === mes) b[bloco].push(l);
  }
  return b;
}
// O Pix de cada pessoa é sempre a soma das compras dela na fatura. Os já
// recebidos e os corrigidos à mão ficam como estão.
function acertarPix(D) {
  if (!D.primeiraFatura) return;
  const dona = D.pessoas[0], ultimo = [D.primeiraFatura.slice(0, 4) + "-12", somaMes(mesDe(hoje()), 12)].sort().pop();
  const compras = {};
  for (const l of todos(D, somaMes(ultimo, 1))) {
    if (!l.cartao || l.cartao === dona || !ehDespesa(l)) continue;
    const id = `pix-${l.cartao}-${lugar(l)[0]}`;
    compras[id] = (compras[id] || 0) + l.valor;
  }
  D.lancamentos = D.lancamentos.filter((l) => !l.pix || l.pagoEm || l.manual || compras[l.id]);
  for (let m = somaMes(D.primeiraFatura, -1); m <= ultimo; m = somaMes(m, 1)) {
    for (const p of D.pessoas.slice(1)) {
      const id = `pix-${p}-${m}`, valor = compras[id];
      if (!valor) continue;
      const l = D.lancamentos.find((x) => x.id === id);
      if (!l) D.lancamentos.push({ id, pix: true, tipo: "receita", desc: `Pix ${p}`, cat: "Reembolsos", cartao: p, valor, venc: dataNoMes(m, 30), pagoEm: null });
      else if (!l.pagoEm && !l.manual) l.valor = valor;
    }
  }
}

// Só a parte dela no cartão sai do bolso: o que adianta no dia 15 e o que faltar no
// dia 30. A parte dos outros é paga com o Pix deles e não entra nas contas do mês.
// Sem valor digitado, adianta a parte inteira.
function cartaoDo(D, mes, compras = folhaDo(D, mes).C) {
  const c = D.cartao[mes] || {}, total = soma(compras);
  const parte = soma(compras.filter((l) => l.cartao === D.pessoas[0])), adiantado = c.adiantado ?? parte;
  // pago: o que ela já adiantou de verdade (digitado em "Já paguei" ou marcado no dia 15).
  return { total, adiantado, pago: c.pagoAdiantado ? adiantado : 0, parte, restante: Math.max(0, parte - adiantado), pagoAdiantado: c.pagoAdiantado, pagoRestante: c.pagoRestante };
}
// Quando o banco mostra um total diferente da soma das compras, a diferença vira
// uma linha "Outras compras da fatura" (ou "Ajuste da fatura", se for menor).
function ajustarFatura(D, mes, total) {
  const id = `ajuste-${mes}`, compras = folhaDo(D, mes).C;
  const falta = total - soma(compras.filter((l) => l.id !== id));
  D.lancamentos = D.lancamentos.filter((l) => l.id !== id);
  if (falta) D.lancamentos.push({ id, ajuste: true, tipo: "despesa", desc: falta > 0 ? "Outras compras da fatura" : "Ajuste da fatura", cat: "Fatura do cartão", cartao: D.pessoas[0], valor: falta, venc: `${mes}-15`, pagoEm: null });
}

/* ---------- dívidas fora do cartão ---------- */
// Uma dívida aparece do mês em que foi feita até ser paga, sem passar do mês de
// hoje. Só entra nas contas no mês em que o dinheiro é recebido.
function dividasDo(D, mes) {
  const atual = mesDe(hoje());
  return D.dividas.filter((d) => d.desde <= mes && mes <= (d.recebidoMes || (d.desde > atual ? d.desde : atual)));
}
const recebidasEm = (D, mes) => D.dividas.filter((d) => d.recebidoMes === mes);

/* ---------- poupança e gastos ---------- */
// Só conta como guardado o que foi marcado na planilha.
const poupancas = (D, ateMes) => todos(D, ateMes).filter((l) => l.poupanca);

// modo: "onde" junta pela loja (ou pelo nome, se não houver loja); "cat", pela categoria.
// quais: "meus" (tudo que é dela), "compras" (sem contas de todo mês) ou "cartao" (todos no C6).
function gastos(D, de, ate, modo, quais) {
  const dona = D.pessoas[0], grupos = {};
  for (const l of todos(D, somaMes(ate, 1))) {
    const [m] = lugar(l);
    if (m < de || m > ate || !ehDespesa(l) || l.poupanca || !l.valor) continue;
    if (quais === "cartao" ? !l.cartao : l.cartao && l.cartao !== dona) continue;
    if (quais === "compras" && l.fixaId) continue;
    const nome = (modo === "cat" ? l.cat : l.loja || l.desc).trim(), chave = nome.toLowerCase();
    grupos[chave] ||= { nome, valor: 0, vezes: 0 };
    grupos[chave].valor += l.valor;
    grupos[chave].vezes++;
  }
  return Object.values(grupos).sort((a, b) => b.valor - a.valor);
}
