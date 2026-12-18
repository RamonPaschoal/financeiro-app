"use strict";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const fmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const rs = (c) => fmt.format(c / 100);
const campo = (c) => (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 });
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const nomeMes = (m) => MESES[+m.slice(5) - 1];
const mesLongo = (m) => `${nomeMes(m)} de ${m.slice(0, 4)}`;
const maiu = (s) => s[0].toUpperCase() + s.slice(1);
const dm = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;

const VAZIO = () => ({
  rev: 0, titular: "", lancamentos: [], fixas: [], pagamento: [], cartao: {}, dividas: [], pessoas: ["Eu"], primeiraFatura: null,
  categorias: {
    despesa: ["Mercado", "Alimentação", "Casa", "Saúde", "Transporte", "Compras pessoais", "Lazer", "Educação", "Outros"],
    receita: ["Salário", "Outras receitas"],
  },
});

let D = null;
// mes: o mês aberto, o mesmo em todas as abas.
// A planilha começa em dezembro de 2026, que aparece junto com as abas de 2027.
const COMECO = "2026-12";
const E = { mes: mesDe(hoje()) < COMECO ? COMECO : mesDe(hoje()), periodo: "ano", modo: "onde", quais: "meus" };

let tAviso;
function avisar(t, ms = 2600) {
  $("#aviso").textContent = t;
  $("#aviso").classList.add("on");
  clearTimeout(tAviso);
  tAviso = setTimeout(() => $("#aviso").classList.remove("on"), ms);
}

/* ---------- peças da planilha ---------- */
const opcoes = (its, sel) => its.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? "selected" : ""}>${esc(t)}</option>`).join("");
const COLS = `<colgroup><col style="width:34px"><col><col style="width:104px"></colgroup>`;
const fig = (n) => `<svg class="fig" aria-hidden="true"><use href="#f-${n}"/></svg>`;
const figDe = (t) => fig(/devem/.test(t) ? "nota" : /^Dia 15/.test(t) ? "moeda" : /^Dia/.test(t) ? "agenda" : /Cartão/.test(t) ? "cartao" : /Meu pag/.test(t) ? "envelope" : "porco");
const tabela = (titulo, corpo) => `<section class="folha"><table><caption><span class="tit">${figDe(titulo)}${titulo}</span></caption>${COLS}<tbody>${corpo}</tbody></table></section>`;
const grupo = (nome) => `<tr class="grupo"><td colspan="3">${esc(nome)}</td></tr>`;
// cor: "ent" (entrada, verde), "sai" (saída, vermelho) ou "" para decidir pelo sinal.
const corDe = (v, cor) => cor || (v < 0 ? "sai" : "ent");
const totalLinha = (nome, v, cor, c = "") => `<tr class="total ${c}"><td></td><td>${nome}</td><td class="num ${corDe(v, cor)}"><span>${campo(v)}</span></td></tr>`;
const celulaValor = (l) => `<input class="cel" inputmode="decimal" data-valor="${esc(l.id)}" value="${campo(l.valor)}" aria-label="Valor de ${esc(l.desc)}">`;
const marca = (itens, nome) => `<input type="checkbox" data-marca="${esc(itens.map((l) => l.id).join(","))}" ${itens.every((l) => l.pagoEm) ? "checked" : ""} aria-label="${esc(nome)}: ${ehReceita(itens[0]) ? "recebido" : itens[0].poupanca ? "guardado" : "pago"}">`;
const somar = (dados, nome) => `<tr class="mais"><td></td><td colspan="2"><button class="link peq" data-ac="novo" ${Object.entries(dados).map(([k, v]) => `data-${k}="${esc(v)}"`).join(" ")}>+ ${nome}</button></td></tr>`;

const atraso = (pago, venc) => (!pago && venc < hoje() ? ` <span class="etq atrasada">atrasada</span>` : "");
function umaLinha(l, det = "") {
  return `<tr class="${l.pagoEm ? "feito" : ""}"><td class="cx">${marca([l], l.desc)}</td>
    <td class="nome"><button ${l.pagamento ? `data-ac="ir" data-tela="pagamento"` : `data-ac="editar" data-id="${esc(l.id)}"`}>${esc(l.desc)}</button>${l.grupo ? ` <span class="suave peq">${l.n}/${l.total}</span>` : ""}${det}${ehDespesa(l) ? atraso(l.pagoEm, l.venc) : ""}</td>
    <td class="num ${ehReceita(l) ? "ent" : "sai"}">${celulaValor(l)}</td></tr>`;
}
// Saídas do cartão (adiantado ou restante): não são um lançamento, e sim partes da fatura.
function linhaCartao(parte, nome, valor, pago, venc, det = "") {
  return `<tr class="${pago ? "feito" : ""}"><td class="cx"><input type="checkbox" data-cartaopago="${parte}" ${pago ? "checked" : ""} aria-label="${nome}: pago"></td>
    <td class="nome">${nome}${det}${atraso(pago, venc)}</td><td class="num sai">${celulaCartao(parte, nome, valor)}</td></tr>`;
}
const celulaCartao = (parte, nome, valor) => `<input class="cel" inputmode="decimal" data-cartao="${parte}" value="${campo(valor)}" aria-label="Valor de ${nome}">`;

// Faixa com o nome, e embaixo os meses (ou o título, nas telas do ano todo) e o ano.
function cabMes(titulo, soAno) {
  const ano = anoVisto();
  return `<div class="capa"><p class="dona">${esc(D.titular || "Controle Financeiro")}</p></div>
    <div class="linha-mes">${soAno ? `<h1>${titulo}</h1>` : `<h1 class="so-leitor">${titulo}</h1><div class="abas ${ano === "2027" ? "treze" : ""}" role="group" aria-label="Meses">${mesesVistos().map((x) => `<button data-ac="aba" data-mes="${x}" ${x === E.mes ? 'aria-current="true"' : ""}>${maiu(nomeMes(x).slice(0, 3))}${x === COMECO ? "/26" : ""}</button>`).join("")}</div>`}
    <div class="mesnav"><button class="btn mini" data-ac="ano" data-n="-12" aria-label="Ano anterior">‹</button><strong>${ano}</strong><button class="btn mini" data-ac="ano" data-n="12" aria-label="Próximo ano">›</button></div></div>`;
}
const anoVisto = () => (E.mes === COMECO ? "2027" : E.mes.slice(0, 4));
const doAno = () => Array.from({ length: 12 }, (_, i) => `${anoVisto()}-${p2(i + 1)}`);
const mesesVistos = () => (anoVisto() === "2027" ? [COMECO, ...doAno()] : doAno());
const quadros = (its) => `<section class="cartao resumo-mes">${its.map(([t, v, cor, det]) => `<div class="quadro">${fig({ Entradas: "nota", Saídas: "sacola", "Sobra do mês": "moeda" }[t] || "porco")}<div><p>${t}</p><strong class="${corDe(v, cor)}">${rs(v)}</strong>${det ? `<p class="peq">${det}</p>` : ""}</div></div>`).join("")}</section>`;

/* ---------- telas ---------- */
function telaMeses() {
  const m = E.mes, b = folhaDo(D, m), dona = D.pessoas[0], fat = cartaoDo(D, m, b.C), temFatura = b.C.length > 0;
  const bloco = (dia) => {
    const rec = b[dia].filter(ehReceita), desp = b[dia].filter(ehDespesa), data = dataNoMes(m, +dia);
    const poup = desp.filter((l) => l.poupanca);
    const pagas = dia === "30" ? recebidasEm(D, m) : [];
    const tr = soma(rec) + soma(pagas), td = soma(desp) + (temFatura ? (dia === "15" ? fat.adiantado : fat.restante) : 0);
    const cartao = !temFatura ? "" : dia === "15"
      ? linhaCartao("adiantado", "Cartão C6, adiantado", fat.adiantado, fat.pagoAdiantado, data)
      : linhaCartao("restante", "Cartão C6, falta da minha parte", fat.restante, fat.pagoRestante, data);
    const html = tabela(`Dia ${dm(data)}`, `${grupo("Entradas")}
      ${rec.map((l) => umaLinha(l)).join("")}${pagas.length ? `<tr><td></td><td class="nome">Dívidas que me pagaram</td><td class="num ent"><span>${campo(soma(pagas))}</span></td></tr>` : ""}
      ${somar({ tipo: "receita", venc: data }, "entrada")}
      ${grupo("Saídas")}
      ${desp.filter((l) => !l.poupanca).map((l) => umaLinha(l)).join("")}
      ${cartao}${poup.map((l) => umaLinha(l)).join("")}
      ${somar({ tipo: "despesa", venc: data }, "saída")}
      ${totalLinha("Total das saídas", td, "sai")}${totalLinha("Entradas − saídas", tr - td, "", "sobra")}`);
    return { html, tr, td };
  };
  const a = bloco("15"), c = bloco("30"), fatura = somaMes(m, 1);
  const jaPaguei = (onde) => `<tr class="total"><td></td><td>Já paguei</td><td class="num ent">${celulaCartao("pago", `já paguei ${onde}`, fat.pago)}</td></tr>`;
  const pessoa = (p) => {
    const its = b.C.filter((l) => l.cartao === p), pix = b.P.filter((l) => l.cartao === p);
    if (!its.length && !pix.length) return "";
    return `${grupo(p)}${its.map((l) => `<tr class="${l.conferido ? "conferida" : ""}"><td class="cx">${l.ajuste ? "" : `<input type="checkbox" data-confere="${esc(l.id)}" ${l.conferido ? "checked" : ""} aria-label="${esc(l.desc)}, ${esc(p)}: conferido">`}</td><td class="nome"><button data-ac="editar" data-id="${esc(l.id)}">${esc(l.desc)}</button>${l.grupo ? ` <span class="suave peq">${l.n}/${l.total}</span>` : ""}</td><td class="num sai">${celulaValor(l)}</td></tr>`).join("")}
      ${totalLinha("Total", soma(its), "sai")}${p === dona ? jaPaguei("da minha parte") + totalLinha("Falta da minha parte", Math.max(0, fat.parte - fat.pago), "sai") : ""}${pix.map((l) => umaLinha(l)).join("")}`;
  };
  const compras = b.C.filter((l) => !l.ajuste), conferidas = compras.filter((l) => l.conferido);
  const guardado = soma(poupancas(D, somaMes([m, mesDe(hoje())].sort().pop(), 24)).filter((l) => l.pagoEm));
  return `${cabMes(maiu(mesLongo(m)))}
    ${quadros([["Entradas", a.tr + c.tr, "ent"], ["Saídas", a.td + c.td, "sai"], ["Sobra do mês", a.tr + c.tr - a.td - c.td, ""], ["Total na poupança", guardado, "ent"]])}
    <div class="folhas"><div class="pilha">${a.html}${quadroDividas(m)}</div>${c.html}${tabela(temFatura ? `Cartão C6, fatura de ${diaFatura(fatura)}` : "Cartão C6", `
      ${D.pessoas.map(pessoa).join("") || `<tr><td></td><td colspan="2" class="suave">Nenhuma compra lançada.</td></tr>`}
      ${D.primeiraFatura && fatura >= D.primeiraFatura ? somar({ tipo: "despesa", cartao: dona, fatura }, "compra no cartão") + `<tr class="mais"><td></td><td colspan="2"><button class="link peq" data-ac="pessoa" data-fatura="${fatura}">+ outra pessoa</button></td></tr>` : ""}
      ${temFatura ? `<tr class="total"><td></td><td>Conferidas: ${conferidas.length} de ${compras.length}</td><td class="num"><span>${campo(soma(conferidas))}</span></td></tr><tr class="total sobra"><td></td><td>Total da fatura</td><td class="num sai">${celulaCartao("total", "total da fatura", fat.total)}</td></tr>${jaPaguei("da fatura")}${totalLinha("Saldo a pagar", fat.total - fat.pago, "sai", "sobra")}` : ""}`)}</div>`;
}

// Dinheiro emprestado ou coisas vendidas que ainda vão pagar, por pessoa.
function quadroDividas(m) {
  const ds = dividasDo(D, m), abertas = ds.filter((d) => !d.recebidoMes);
  const linha = (d) => `<tr class="${d.recebidoMes ? "feito" : ""}"><td class="cx"><input type="checkbox" data-recebeu="${esc(d.id)}" ${d.recebidoMes ? "checked" : ""} aria-label="${esc(d.desc)}, ${esc(d.quem)}: recebido"></td>
    <td class="nome"><button data-ac="divida" data-id="${esc(d.id)}">${esc(d.desc)}</button>${d.desde < m ? ` <span class="suave peq">desde ${nomeMes(d.desde).slice(0, 3)}/${d.desde.slice(2, 4)}</span>` : ""}</td>
    <td class="num ent"><input class="cel" inputmode="decimal" data-divida="${esc(d.id)}" value="${campo(d.valor)}" aria-label="Valor de ${esc(d.desc)}, ${esc(d.quem)}"></td></tr>`;
  const mais = (dados, nome) => `<tr class="mais"><td></td><td colspan="2"><button class="link peq" data-ac="divida" ${dados}>+ ${nome}</button></td></tr>`;
  const quem = [...new Set(ds.map((d) => d.quem))].sort((a, b) => a.localeCompare(b));
  return tabela("Me devem, fora do cartão", `${quem.map((q) => grupo(q) + ds.filter((d) => d.quem === q).map(linha).join("") + mais(`data-quem="${esc(q)}"`, "dívida")).join("")}
    ${mais("", "outra pessoa")}
    ${ds.length ? totalLinha("Falta receber", soma(abertas), "ent", "sobra") : ""}`);
}

function telaPagamento() {
  const m = E.mes, c = contracheque(D, m);
  const item = (i) => `<tr><td></td><td class="nome">${esc(i.nome)} <span class="suave peq">${i.variavel ? "variável" : "fixo"}</span></td>
    <td class="num ${i.tipo === "ganho" ? "ent" : "sai"}"><input class="cel" inputmode="decimal" data-item="${esc(i.id)}" value="${campo(i.valor)}" aria-label="Valor de ${esc(i.nome)}"></td></tr>`;
  const b = folhaDo(D, m), cai = [...b[15], ...b[30]].filter((l) => l.pagamento);
  return `${cabMes(`Pagamento de ${mesLongo(m)}`)}
    <div class="folhas duas-folhas">${tabela("Meu pagamento", `${grupo("Ganhos")}${c.itens.filter((i) => i.tipo === "ganho").map(item).join("")}
      ${totalLinha("Total dos ganhos", c.ganhos, "ent")}
      ${grupo("Descontos")}${c.itens.filter((i) => i.tipo === "desconto").map(item).join("")}
      ${totalLinha("Total dos descontos", c.descontos, "sai")}${totalLinha("Salário líquido", c.liquido, "", "sobra")}`)}
    ${tabela("Quanto cai na conta", `${cai.map((l) => `<tr><td></td><td class="nome">Dia ${l.venc.slice(8)}, ${esc(l.desc)}${l.manual ? ` <span class="suave peq">digitado</span>` : ""}</td><td class="num ent">${celulaValor(l)}</td></tr>`).join("")}
      ${totalLinha("Total do mês", soma(cai), "", "sobra")}`)}</div>
    <p class="suave peq">O Copay vale só para o mês em que for preenchido. Os outros valores, quando mudam, passam a valer de ${mesLongo(m)} em diante. A aba Meses se atualiza sozinha. Se o valor que caiu na conta for outro, digite-o em “Quanto cai na conta”: vale só para este mês.</p>`;
}

function telaPoupanca() {
  const meses = doAno(), ult = [meses[11], somaMes(mesDe(hoje()), 24)].sort().pop(), ls = poupancas(D, ult);
  const feitas = ls.filter((l) => l.pagoEm), doAnoTodo = ls.filter((l) => meses.includes(lugar(l)[0]));
  const ano = soma(doAnoTodo.filter((l) => l.pagoEm)), plano = soma(doAnoTodo);
  const pc = plano ? Math.floor((ano / plano) * 100) : 0;
  let acum = soma(feitas.filter((l) => lugar(l)[0] < meses[0]));
  const linhas = meses.map((m) => doAnoTodo.filter((l) => lugar(l)[0] === m).map((l) => {
    if (l.pagoEm) acum += l.valor;
    return `<tr class="${l.pagoEm ? "feito guardou" : ""}"><td class="cx">${marca([l], nomeMes(m))}</td><td class="nome">${maiu(nomeMes(m))}</td>
      <td class="num ${l.pagoEm ? "ent" : ""}">${celulaValor({ ...l, desc: `poupança de ${nomeMes(m)}` })}</td><td class="num"><span>${l.pagoEm ? campo(acum) : "–"}</span></td></tr>`;
  }).join("")).join("");
  return `${cabMes("Poupança", true)}
    ${quadros([["Total guardado", soma(feitas), "ent"], [`Guardado em ${meses[0].slice(0, 4)}`, ano, "ent", plano ? `${pc}% do planejado para o ano (${rs(plano)})` : ""]])}
    <section class="folha"><table><caption><span class="tit">${fig("agenda")}Mês a mês</span></caption><colgroup><col style="width:34px"><col><col style="width:120px"><col style="width:120px"></colgroup>
      <tbody><tr class="grupo"><td></td><td>Mês</td><td class="dir">Valor</td><td class="dir">Acumulado</td></tr>
      ${linhas || `<tr><td></td><td colspan="3" class="suave">Nada planejado para este ano.</td></tr>`}</tbody></table></section>
    <p class="suave peq">Só entra no total o que estiver marcado. Se guardar menos, digite o valor do mês; os outros meses não mudam.</p>`;
}

function telaGastos() {
  const ms = doAno(), ano = ms[0].slice(0, 4);
  const [de, ate] = E.periodo === "ano" ? [ms[0], ms[11]] : [E.mes, E.mes];
  const gs = gastos(D, de, ate, E.modo, E.quais), total = soma(gs), topo = gs.slice(0, 12), resto = gs.slice(12);
  const quando = E.periodo === "ano" ? `em ${ano}` : `em ${mesLongo(E.mes)}`;
  const p = (v) => (v / total < 0.01 ? "&lt;1%" : `${Math.round((v / total) * 100)}%`);
  return `${cabMes("No que eu mais gasto", true)}
    <div class="filtros"><select data-mud="periodo" aria-label="Período">${opcoes([["ano", `Ano de ${ano}`], ...mesesVistos().map((m) => [m, maiu(mesLongo(m))])], E.periodo === "ano" ? "ano" : E.mes)}</select>
      <select data-mud="modo" aria-label="Agrupar">${opcoes([["onde", "Por loja ou item"], ["cat", "Por categoria"]], E.modo)}</select>
      <select data-mud="quais" aria-label="Incluir">${opcoes([["meus", "Todos os meus gastos"], ["compras", "Sem as contas de todo mês"], ["cartao", "Cartão C6, todas as pessoas"]], E.quais)}</select></div>
    <section class="cartao">${gs.length ? `<p class="campeao">O maior gasto ${quando} é <strong>${esc(gs[0].nome)}</strong>: ${rs(gs[0].valor)}, ${p(gs[0].valor)} do total.</p>
      <div class="cats">${topo.map((g, i) => `<div class="cat ${i ? "" : "primeiro"}"><span>${esc(g.nome)}</span><span class="trilho"><i style="width:${Math.max(0, (g.valor / gs[0].valor) * 100)}%"></i></span>
        <span class="valor">${rs(g.valor)} <span class="suave peq">${p(g.valor)}</span></span></div>`).join("")}</div>
      ${resto.length ? `<p class="suave peq" style="margin-top:12px">Outros ${resto.length}: ${rs(soma(resto))}</p>` : ""}
      <p class="total-gastos">Total: <strong class="sai">${rs(total)}</strong></p>` : `<p class="vazio">Nenhum gasto ${quando} com esse filtro.</p>`}</section>
    <p class="suave peq">Inclui as parcelas e contas que ainda vão vencer no período. A poupança não conta como gasto${E.quais === "cartao" ? "" : ", e as compras dos outros no cartão ficam de fora"}.</p>`;
}

const TELAS = { meses: ["Meses", telaMeses], pagamento: ["Pagamento", telaPagamento], poupanca: ["Poupança", telaPoupanca], gastos: ["Gastos", telaGastos] };
const rota = () => (TELAS[location.hash.slice(1)] ? location.hash.slice(1) : "meses");
function desenhar() {
  document.body.classList.remove("fora");
  const r = rota();
  $("#nav").innerHTML = Object.entries(TELAS).map(([k, [t]]) => `<a href="#${k}" ${k === r ? 'aria-current="page"' : ""}>${t}</a>`).join("");
  $("#tela").innerHTML = TELAS[r][1]();
}

/* ---------- formulários ---------- */
const dlg = $("#dlg");
// aoSalvar recebe os campos e devolve uma mensagem de erro, ou nada se deu certo.
function abrirForm(titulo, corpo, aoSalvar, { ok = "Salvar", excluir } = {}) {
  dlg.innerHTML = `<form novalidate><h2 id="dlg-titulo">${titulo}</h2>${corpo}<p class="erro" role="alert" hidden></p>
    <div class="botoes">${excluir ? `<button type="button" class="btn perigo" id="f-excluir">Excluir</button>` : ""}
    <button type="button" class="btn" id="f-cancelar">Cancelar</button><button class="btn principal">${ok}</button></div></form>`;
  const f = $("form", dlg);
  $("#f-cancelar").onclick = () => dlg.close();
  if (excluir) $("#f-excluir").onclick = excluir;
  f.onsubmit = (ev) => {
    ev.preventDefault();
    const erro = aoSalvar(Object.fromEntries(new FormData(f)));
    if (erro) { $(".erro", f).textContent = erro; $(".erro", f).hidden = false; } else dlg.close();
  };
  if (!dlg.open) dlg.showModal();
  return f;
}
const cValor = (v) => `<label><span>Valor</span><input name="valor" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${v == null ? "" : campo(v)}"></label>`;
const cData = (nome, rot, v) => `<label>${rot}<input type="date" name="${nome}" value="${v || ""}"></label>`;
const cDesc = (v = "") => `<label>Descrição<input name="desc" autocomplete="off" maxlength="80" value="${esc(v)}"></label>`;
const cLoja = (v = "") => `<label id="f-loja">Loja (opcional)<input name="loja" list="lojas" autocomplete="off" maxlength="40" placeholder="Shopee, mercado, farmácia…" value="${esc(v)}">
  <datalist id="lojas">${[...new Set([...D.lancamentos, ...D.fixas].map((l) => l.loja).filter(Boolean))].sort().map((x) => `<option value="${esc(x)}">`).join("")}</datalist></label>`;
const seg = (nome, its, sel) => `<div class="seg">${its.map(([v, t]) => `<label><input type="radio" name="${nome}" value="${v}" ${v === sel ? "checked" : ""}>${t}</label>`).join("")}</div>`;
const opCats = (tipo, atual) => opcoes([...new Set([...D.categorias[tipo], ...(atual ? [atual] : [])])].map((c) => [c, c]), atual);
const dataOk = (d) => /^\d{4}-\d\d-\d\d$/.test(d || "") && d >= "2000-01-01" && d < "2100";
const ERRO_VALOR = "Informe um valor maior que zero, como 1.234,56.";
const ERRO_DESC = "Escreva uma descrição.";

// Devolução no cartão é uma compra com valor negativo.
const podeNegativo = (l) => !!l && (l.ajuste || l.valor < 0 || (!!l.cartao && ehDespesa(l)));
const achar = (id) => (id.startsWith("v|") ? todos(D, id.split("|")[2]) : D.lancamentos).find((l) => l.id === id);
// Ocorrência de conta fixa passa a existir de verdade ao ser paga ou editada.
function gravado(l) {
  if (!l.virtual) return l;
  const { virtual, ...novo } = l;
  novo.id = novoId();
  D.lancamentos.push(novo);
  return novo;
}

const OUTROS = "Compras de outras pessoas";
// Fatura que vence em 01/mês: a parte da dona é adiantada no dia 15 anterior.
const vencCartao = (quem, fatura) => (quem === D.pessoas[0] ? `${somaMes(fatura, -1)}-15` : `${fatura}-01`);
const diaFatura = (fatura) => `01/${fatura.slice(5)}`;
const opFaturas = (its, sel) => opcoes([...new Set(its)].sort().map((m) => [m, `${diaFatura(m)}/${m.slice(0, 4)}`]), sel);
function faturas() {
  const m = [D.primeiraFatura, somaMes(mesDe(hoje()), 1)].sort().pop();
  return Array.from({ length: 14 }, (_, i) => somaMes(m, i));
}

function formNovo(pre = {}) {
  const comCartao = !!D.primeiraFatura, dataIni = pre.venc || (E.mes === mesDe(hoje()) ? hoje() : `${E.mes}-15`);
  const f = abrirForm("Novo lançamento", `
    ${seg("tipo", [["despesa", "Saída"], ["receita", "Entrada"]], pre.tipo || "despesa")}
    ${cDesc()}
    <div class="par">${cValor()}<label id="f-cat">Categoria<select name="cat"></select></label></div>
    ${cLoja()}
    ${comCartao ? `<label id="f-cartao">Cartão C6<select name="cartao">${opcoes([["", "Não foi no cartão"], ...D.pessoas.map((p) => [p, `Sim, compra de ${p}`])], pre.cartao || "")}</select></label>` : ""}
    <fieldset><legend>Repetição</legend>${seg("rep", [["uma", "Uma vez"], ["fixa", "Todo mês"], ["parc", "Parcelada"]], "uma")}</fieldset>
    <div class="par" id="f-parc" hidden><label>Próxima parcela nº<input name="n" type="number" min="1" value="1"></label><label>Total de parcelas<input name="total" type="number" min="2" max="420" value="2"></label></div>
    <div id="f-data">${cData("venc", "Data", dataIni)}</div>
    ${comCartao ? `<label id="f-fatura" hidden>Fatura de<select name="fatura">${opFaturas([...(pre.fatura ? [pre.fatura] : []), ...faturas()], pre.fatura || faturas()[0])}</select></label>` : ""}`,
  (v) => {
    const valor = lerValor(v.valor), desc = v.desc.trim(), quem = v.tipo === "despesa" && v.cartao;
    if (!desc) return ERRO_DESC;
    if (!valor || (valor < 0 && (!quem || v.rep !== "uma"))) return ERRO_VALOR;
    if (quem) {
      v.venc = vencCartao(quem, v.fatura);
      if (quem !== D.pessoas[0]) v.cat = OUTROS;
    }
    if (!v.cat) return "Escolha uma categoria.";
    if (!dataOk(v.venc)) return "Escolha uma data válida.";
    const base = { tipo: v.tipo, desc, cat: v.cat, valor };
    if (quem) base.cartao = quem;
    if (v.tipo === "despesa" && v.loja.trim()) base.loja = v.loja.trim();
    const mes = mesDe(v.venc), dia = +v.venc.slice(8);
    if (v.rep === "fixa") D.fixas.push({ id: novoId(), ...base, dia, inicio: mes, fim: null, pulos: [] });
    else if (v.rep === "parc") {
      const n = Number(v.n), total = Number(v.total);
      if (!Number.isInteger(n) || !Number.isInteger(total) || n < 1 || total < 2 || n > total || total > 420) return "Confira o número da parcela e o total.";
      const grupoId = novoId();
      for (let i = 0; i <= total - n; i++) D.lancamentos.push({ id: novoId(), ...base, venc: dataNoMes(somaMes(mes, i), dia), pagoEm: null, grupo: grupoId, n: n + i, total });
    } else D.lancamentos.push({ id: novoId(), ...base, venc: v.venc, pagoEm: null });
    salvar("Lançamento salvo");
  });
  const ajustar = () => {
    const v = Object.fromEntries(new FormData(f)), quem = v.tipo === "despesa" && v.cartao;
    if (comCartao) {
      $("#f-cartao").hidden = v.tipo !== "despesa";
      $("#f-fatura").hidden = !quem;
    }
    $("#f-loja").hidden = v.tipo !== "despesa";
    $("#f-data").hidden = !!quem;
    $("#f-cat").hidden = !!quem && quem !== D.pessoas[0];
    $("#f-parc").hidden = v.rep !== "parc";
    if (f.cat.dataset.t !== v.tipo) { f.cat.innerHTML = `<option value="">Escolha</option>` + opCats(v.tipo); f.cat.dataset.t = v.tipo; }
    f.valor.previousElementSibling.textContent = v.rep === "parc" ? "Valor de cada parcela" : "Valor";
  };
  f.addEventListener("change", ajustar);
  ajustar();
  f.desc.focus();
}

function formDivida({ id, quem: pre = "" }) {
  const d = id && D.dividas.find((x) => x.id === id), nomes = [...new Set([...D.pessoas.slice(1), ...D.dividas.map((x) => x.quem)])];
  const f = abrirForm(d ? "Editar dívida" : pre ? `Nova dívida de ${esc(pre)}` : "Outra pessoa que me deve", `<label>Quem deve<input name="quem" list="devedores" autocomplete="off" maxlength="30" value="${esc(d ? d.quem : pre)}">
    <datalist id="devedores">${nomes.map((n) => `<option value="${esc(n)}">`).join("")}</datalist></label>
    <label>O que é<input name="desc" autocomplete="off" maxlength="80" placeholder="Empréstimo, perfume…" value="${esc(d ? d.desc : "")}"></label>${cValor(d ? d.valor : null)}`, (v) => {
    const nome = v.quem.trim().replace(/\s+/g, " "), desc = v.desc.trim(), valor = lerValor(v.valor);
    if (!nome) return "Escreva quem deve.";
    if (!desc) return "Escreva o que é a dívida.";
    if (!valor || valor < 0) return ERRO_VALOR;
    const quem = nomes.find((n) => n.toLowerCase() === nome.toLowerCase()) || nome;
    if (d) Object.assign(d, { quem, desc, valor });
    else D.dividas.push({ id: novoId(), quem, desc, valor, desde: E.mes });
    salvar("Dívida salva");
  }, { excluir: d && (() => abrirForm("Excluir?", `<p>${esc(d.quem)}: ${esc(d.desc)}, ${rs(d.valor)}.</p>`, () => {
    D.dividas = D.dividas.filter((x) => x !== d);
    salvar("Excluído");
  }, { ok: "Excluir" })) });
  if (!d) (pre ? f.desc : f.quem).focus();
}

// Novos nomes para quem usa o cartão. Só dá para tirar um nome sem lançamentos.
function formPessoa({ fatura }) {
  const usados = new Set([...D.lancamentos, ...D.fixas].map((l) => l.cartao)), livres = D.pessoas.slice(1).filter((p) => !usados.has(p));
  abrirForm("Outra pessoa no cartão", `<label>Nome<input name="nome" autocomplete="off" maxlength="30"></label>
    <p class="suave peq">Já estão na lista: ${D.pessoas.map(esc).join(", ")}.</p>
    ${livres.length ? `<p class="peq">Sem compras: ${livres.map((p) => `<button type="button" class="link peq" data-ac="tirarPessoa" data-nome="${esc(p)}">tirar ${esc(p)}</button>`).join(", ")}</p>` : ""}`, (v) => {
    const nome = v.nome.trim().replace(/\s+/g, " ");
    if (!nome) return "Escreva o nome da pessoa.";
    if (D.pessoas.some((p) => p.toLowerCase() === nome.toLowerCase())) return "Esse nome já está na lista.";
    D.pessoas.push(nome);
    salvar(`${nome} entrou na lista`);
    setTimeout(() => formNovo({ tipo: "despesa", cartao: nome, fatura }));
  }, { ok: "Adicionar" });
  $("#dlg [name=nome]").focus();
}
function tirarPessoa({ nome }) {
  D.pessoas = D.pessoas.filter((p) => p !== nome);
  dlg.close();
  salvar(`${nome} saiu da lista`);
}

// Conta de todo mês ou parcelada: pergunta se a mudança vale só para este mês.
function alcance(l) {
  if (l.fixaId && D.fixas.some((f) => f.id === l.fixaId)) return `<fieldset><legend>Vale para</legend>${seg("alcance", [["um", `Só ${nomeMes(l.mesFixa)}`], ["todos", `De ${nomeMes(l.mesFixa)} em diante`]], "um")}</fieldset>`;
  if (l.grupo && l.n < l.total) return `<fieldset><legend>Vale para</legend>${seg("alcance", [["um", "Só esta parcela"], ["todos", "Esta e as próximas"]], "um")}</fieldset>`;
  return "";
}
const seguintes = (l) => D.lancamentos.filter((x) => l.grupo && x.grupo === l.grupo && x.n > l.n && !x.pagoEm);

function formEditar(l) {
  const noCartao = l.cartao && ehDespesa(l), fatura = noCartao && somaMes(lugar(l)[0], 1);
  const fixa = l.fixaId && D.fixas.find((f) => f.id === l.fixaId);
  let faltam = "";
  if (fixa?.fim) for (let m = l.mesFixa, n = 0; m <= fixa.fim; m = somaMes(m, 1)) faltam = ++n;
  abrirForm("Editar", `${cDesc(l.desc)}
    <div class="par">${cValor(l.valor)}<label>Categoria<select name="cat">${opCats(l.tipo, l.cat)}</select></label></div>
    ${ehDespesa(l) && !l.poupanca ? cLoja(l.loja) : ""}
    ${noCartao && !l.ajuste ? `<label>De quem é<select name="quem">${opcoes(D.pessoas.map((p) => [p, p]), l.cartao)}</select></label>` : ""}
    ${noCartao ? `<label>Fatura de<select name="fatura">${opFaturas([fatura, ...faturas()], fatura)}</select></label>` : cData("venc", "Vencimento", l.venc)}${alcance(l)}
    ${fixa && !l.poupanca ? `<label>Parcelas que faltam, contando ${nomeMes(l.mesFixa)} (opcional)<input name="faltam" type="number" min="1" max="600" placeholder="Sem data para acabar" value="${faltam}"></label>` : ""}`,
  (v) => {
    const valor = lerValor(v.valor), desc = v.desc.trim();
    if (!desc) return ERRO_DESC;
    if (valor === null || (valor < 0 && !podeNegativo(l))) return "Informe um valor como 1.234,56.";
    const dona = D.pessoas[0], quem = v.quem || l.cartao, mudou = noCartao && quem !== l.cartao;
    if (noCartao) v.venc = v.fatura === fatura && !mudou ? l.venc : vencCartao(quem, v.fatura);
    if (!dataOk(v.venc)) return "Escolha um vencimento válido.";
    const n = Number(v.faltam || 0);
    if (!Number.isInteger(n) || n < 0 || n > 600) return "Confira quantas parcelas faltam.";
    const dados = { desc, valor, cat: v.cat };
    if ("loja" in v) dados.loja = v.loja.trim() || undefined;
    if (mudou) {
      dados.cartao = quem;
      dados.cat = quem !== dona ? OUTROS : v.cat === OUTROS ? "Compras pessoais" : v.cat;
    }
    // A parte da dona é do dia 15; a dos outros, do dia 1º do mês seguinte.
    const pula = !mudou ? 0 : (quem === dona ? 0 : 1) - (l.cartao === dona ? 0 : 1);
    let alvo = fixa;
    if (v.alcance === "todos" && l.fixaId) {
      if (l.pagoEm) Object.assign(l, dados);
      alvo = mudarFixa(D, l.fixaId, l.mesFixa, { ...dados, dia: +v.venc.slice(8) });
      if (pula) Object.assign(alvo, { inicio: somaMes(alvo.inicio, pula), fim: alvo.fim && somaMes(alvo.fim, pula), pulos: (alvo.pulos || []).map((m) => somaMes(m, pula)) });
    } else {
      const g = gravado(l);
      if (g.pix && g.valor !== valor) g.manual = true;
      if (v.alcance === "todos") for (const x of seguintes(g)) Object.assign(x, dados, mudou ? { venc: vencCartao(quem, somaMes(lugar(x)[0], 1)) } : {});
      Object.assign(g, dados, { venc: v.venc });
    }
    if ("faltam" in v) {
      alvo.fim = n ? somaMes(l.mesFixa, n - 1 + (v.alcance === "todos" ? pula : 0)) : null;
      if (n) D.lancamentos = D.lancamentos.filter((x) => x.fixaId !== alvo.id || x.mesFixa <= alvo.fim || x.pagoEm);
    }
    salvar("Alteração salva");
  }, { excluir: () => confirmarExcluir(l) });
}

function confirmarExcluir(l) {
  abrirForm("Excluir?", `<p>${esc(l.desc)}, ${rs(l.valor)}, ${dm(l.venc)}.</p>${alcance(l)}`, (v) => {
    if (v.alcance === "todos" && l.fixaId) {
      mudarFixa(D, l.fixaId, l.mesFixa, null);
      D.lancamentos = D.lancamentos.filter((x) => x.id !== l.id);
    } else {
      const f = l.fixaId && D.fixas.find((x) => x.id === l.fixaId);
      if (f) (f.pulos ||= []).push(l.mesFixa);
      const fora = new Set([l.id, ...(v.alcance === "todos" ? seguintes(l).map((x) => x.id) : [])]);
      D.lancamentos = D.lancamentos.filter((x) => !fora.has(x.id));
    }
    salvar("Excluído");
  }, { ok: "Excluir" });
}

/* ---------- tema ---------- */
// Fica guardado neste navegador; sem escolha, o app abre claro.
function aplicarTema(escuro) {
  if (escuro) document.documentElement.dataset.tema = "escuro";
  else delete document.documentElement.dataset.tema;
  const rotulo = escuro ? "Modo claro" : "Modo escuro";
  $("#tema").title = rotulo;
  $("#tema").setAttribute("aria-label", rotulo);
}
aplicarTema(document.documentElement.dataset.tema === "escuro");
$("#tema").addEventListener("click", () => {
  const escuro = document.documentElement.dataset.tema !== "escuro";
  localStorage.setItem("tema", escuro ? "escuro" : "claro");
  aplicarTema(escuro);
});

/* ---------- eventos ---------- */
const ACOES = {
  novo: formNovo, pessoa: formPessoa, divida: formDivida, tirarPessoa, editar: (d) => formEditar(achar(d.id)), ir: (d) => { location.hash = d.tela; },
  aba: (d) => { E.mes = d.mes; desenhar(); }, ano: (d) => { E.mes = somaMes(E.mes, +d.n); desenhar(); },
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-ac]");
  if (b && D) ACOES[b.dataset.ac](b.dataset);
});

// Marcar e digitar direto na planilha, como no Excel.
function marcar(ids, pago) {
  for (const id of ids) {
    const l = achar(id);
    if (l && !!l.pagoEm !== pago) gravado(l).pagoEm = pago ? hoje() : null;
  }
  salvar();
}
// Mudar o adiantado muda o restante. Mudar o restante ou o total corrige o valor
// da fatura, e o adiantado fica como estava.
function digitarCartao(parte, valor, fat) {
  const c = (D.cartao[E.mes] ||= {});
  if (parte === "adiantado") { c.adiantado = valor; return; }
  if (parte === "pago") {
    if (valor) Object.assign(c, { adiantado: valor, pagoAdiantado: c.pagoAdiantado || hoje() });
    else { delete c.adiantado; delete c.pagoAdiantado; }
    return;
  }
  const total = parte === "total" ? valor : fat.total - fat.parte + fat.adiantado + valor;
  c.adiantado = Math.min(fat.adiantado, total);
  ajustarFatura(D, E.mes, total);
}
function digitar(cel) {
  const { valor: id, item, cartao, divida } = cel.dataset, valor = lerValor(cel.value);
  const it = item && D.pagamento.find((x) => x.id === item), l = id && achar(id), div = divida && D.dividas.find((x) => x.id === divida), fat = cartao && cartaoDo(D, E.mes);
  const antes = it ? valorItem(it, E.mes) : div ? div.valor : fat ? fat[cartao] : l.valor;
  const recusar = (t) => { cel.value = campo(antes); avisar(t, 5000); };
  if (valor === null || (valor < 0 && !podeNegativo(l))) return recusar("Informe um valor como 1.234,56.");
  if ((cartao === "adiantado" || cartao === "pago") && valor > fat.total) return recusar(`A fatura inteira é ${rs(fat.total)}. Para aumentar, mude o total da fatura.`);
  if (valor !== antes) {
    if (it) {
      mudarItem(it, E.mes, valor);
      for (const x of D.lancamentos) if (x.pagamento && x.mesFixa === E.mes) x.manual = false;
    } else if (div) div.valor = valor;
    else if (fat) digitarCartao(cartao, valor, fat);
    else {
      const g = gravado(l);
      g.valor = valor;
      if (g.pix || g.pagamento) g.manual = true;
    }
  }
  // Espera o foco passar para a próxima célula antes de redesenhar.
  setTimeout(() => {
    const chave = (c) => c?.dataset && (c.dataset.valor || c.dataset.item || c.dataset.cartao || c.dataset.divida), foco = chave(document.activeElement);
    salvar(l?.fixaId && valor !== antes ? `Mudou só ${nomeMes(l.mesFixa)}. Para mudar os próximos meses, clique no nome.` : "");
    if (foco) [...document.querySelectorAll(".cel")].find((c) => chave(c) === foco)?.focus();
  });
}
$("#tela").addEventListener("focusin", (e) => { if (e.target.matches(".cel")) e.target.select(); });
$("#tela").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !e.target.matches(".cel")) return;
  const cs = [...document.querySelectorAll(".cel")], prox = cs[cs.indexOf(e.target) + 1];
  if (prox) prox.focus(); else e.target.blur();
});
$("#tela").addEventListener("change", (e) => {
  const d = e.target.dataset;
  if (d.marca) return marcar(d.marca.split(","), e.target.checked);
  if (d.valor || d.item || d.cartao || d.divida) return digitar(e.target);
  if (d.recebeu) {
    const x = D.dividas.find((y) => y.id === d.recebeu);
    if (e.target.checked) Object.assign(x, { recebidoMes: E.mes, pagoEm: hoje() });
    else { delete x.recebidoMes; delete x.pagoEm; }
    return void salvar();
  }
  // Conferir uma compra é só um lembrete: não muda nenhum total.
  if (d.confere) {
    const l = gravado(achar(d.confere));
    if (e.target.checked) l.conferido = true; else delete l.conferido;
    return void salvar();
  }
  if (d.cartaopago) {
    const c = (D.cartao[E.mes] ||= {}), k = d.cartaopago === "adiantado" ? "pagoAdiantado" : "pagoRestante";
    if (e.target.checked) { c.adiantado = cartaoDo(D, E.mes).adiantado; c[k] = hoje(); } else delete c[k];
    return void salvar();
  }
  if (d.mud === "periodo") {
    E.periodo = e.target.value === "ano" ? "ano" : "mes";
    if (E.periodo === "mes") E.mes = e.target.value;
  } else if (d.mud) E[d.mud] = e.target.value;
  desenhar();
});
addEventListener("hashchange", () => { if (D) { desenhar(); scrollTo(0, 0); } });

iniciar();
