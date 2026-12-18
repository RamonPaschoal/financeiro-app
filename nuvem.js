"use strict";
/* Leitura e gravação dos dados no repositório PRIVADO do GitHub.
   Este código é público e não contém nenhum dado. A chave de acesso fica só no
   aparelho em que foi digitada. */
const K = { cfg: "financeiro-config", copia: "financeiro-copia", pendente: "financeiro-pendente", perdida: "financeiro-nao-enviada" };
const ARQUIVO = "dados.json", REPO_PADRAO = "financeiro-dados";
const guardado = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

const nuvem = {
  cfg: guardado(K.cfg) || {}, // { token, repo }
  sha: null, // versão do arquivo em que a tela está
  estado: "carregando", detalhe: "", ultimoEnvio: 0,
  get ligada() { return !!this.cfg.token; },
};

function status(estado, detalhe = "") {
  Object.assign(nuvem, { estado, detalhe });
  const el = $("#sync"), t = { ok: "Salvo", salvando: "Salvando…", carregando: "Atualizando…", offline: "Sem internet", erro: "Não salvo" }[estado];
  el.textContent = t;
  el.className = `btn mini sync s-${estado}`;
  el.title = detalhe || "Ver a conexão";
  el.hidden = !nuvem.ligada;
}

const api = (caminho, opts = {}) => fetch("https://api.github.com" + caminho, {
  ...opts, cache: "no-store",
  headers: { Authorization: "Bearer " + nuvem.cfg.token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
});
const deB64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
function paraB64(t) {
  const b = new TextEncoder().encode(t);
  let bin = "";
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(bin);
}
function erroHttp(r) {
  if (r.status === 401) return new Error("A chave de acesso é inválida ou venceu. Gere outra e conecte de novo.");
  if (r.status === 403) return new Error("A chave não tem permissão para gravar, ou o GitHub pediu para esperar um pouco.");
  if (r.status === 404) return new Error("Não encontrei o repositório dos dados, ou a chave não tem acesso a ele.");
  return new Error(`O GitHub respondeu com o erro ${r.status}. Tente de novo em instantes.`);
}
const semInternet = (e) => e instanceof TypeError;

async function baixar() {
  const r = await api(`/repos/${nuvem.cfg.repo}/contents/${ARQUIVO}`);
  if (r.status === 404) {
    const repo = await api(`/repos/${nuvem.cfg.repo}`);
    if (!repo.ok) throw erroHttp(repo);
    return { dados: {}, sha: null }; // o repositório existe, o arquivo ainda não
  }
  if (!r.ok) throw erroHttp(r);
  const j = await r.json();
  return { dados: JSON.parse(deB64(j.content)), sha: j.sha };
}

function usar({ dados, sha }) {
  D = Object.assign(VAZIO(), dados);
  nuvem.sha = sha;
  localStorage.setItem(K.copia, JSON.stringify({ dados: D, sha }));
  acertarPix(D);
  desenhar();
}

/* ---------- gravação ---------- */
// Alterações seguidas viram um envio só, sempre com a tela mais recente.
let fila = Promise.resolve(), pedido = 0, recado = "";
function salvar(msg) {
  acertarPix(D);
  desenhar();
  if (msg) recado = msg;
  localStorage.setItem(K.copia, JSON.stringify({ dados: D, sha: nuvem.sha }));
  localStorage.setItem(K.pendente, "1");
  const meu = ++pedido;
  fila = fila.then(() => (meu === pedido ? enviar() : null));
  return fila;
}
async function enviar() {
  if (!nuvem.ligada) return;
  const meu = pedido;
  status("salvando");
  try {
    D.rev = (D.rev || 0) + 1;
    const corpo = { message: "Atualiza os dados", content: paraB64(JSON.stringify(D, null, 1)) };
    if (nuvem.sha) corpo.sha = nuvem.sha;
    const r = await api(`/repos/${nuvem.cfg.repo}/contents/${ARQUIVO}`, { method: "PUT", body: JSON.stringify(corpo) });
    if (r.status === 409 || r.status === 422) return await conflito();
    if (!r.ok) throw erroHttp(r);
    nuvem.sha = (await r.json()).content.sha;
    nuvem.ultimoEnvio = Date.now();
    localStorage.setItem(K.copia, JSON.stringify({ dados: D, sha: nuvem.sha }));
    if (meu === pedido) localStorage.removeItem(K.pendente);
    status("ok");
    if (recado) avisar(recado);
    recado = "";
  } catch (e) {
    const off = semInternet(e);
    status(off ? "offline" : "erro", off ? "A alteração ficou guardada neste aparelho e sobe quando a internet voltar." : e.message);
    avisar(off ? "Sem internet. Ficou guardado aqui e sobe quando a conexão voltar." : `Não foi salvo. ${e.message}`, 9000);
  }
}
// Outro aparelho gravou antes: fica valendo o que está no GitHub, e o que não
// subiu fica guardado neste aparelho.
async function conflito() {
  localStorage.setItem(K.perdida, JSON.stringify(D));
  const novo = await baixar();
  pedido++; // descarta envios que já estavam esperando
  localStorage.removeItem(K.pendente);
  recado = "";
  if (dlg.open) dlg.close();
  usar(novo);
  status("ok");
  avisar("Alguém mexeu em outro aparelho. Atualizei a tela; refaça a última alteração.", 8000);
}

/* ---------- leitura ---------- */
async function sincronizar() {
  if (!nuvem.ligada) return;
  status("carregando");
  try {
    const novo = await baixar(), copia = guardado(K.copia);
    if (localStorage.getItem(K.pendente) && copia) {
      if (!D) usar(copia);
      if (novo.sha === nuvem.sha) return await enviar();
      return await conflito();
    }
    usar(novo);
    status("ok");
  } catch (e) {
    const copia = guardado(K.copia);
    if (!D && copia) usar(copia);
    const off = semInternet(e);
    status(off ? "offline" : "erro", off ? "Mostrando a última cópia guardada neste aparelho." : e.message);
    if (!D) telaConectar(off ? "Sem internet. Tente de novo quando a conexão voltar." : e.message);
  }
}
const naFila = (f) => (fila = fila.then(f));
// Busca o que mudou em outro aparelho, sem atrapalhar quem está digitando.
const mexendo = () => dlg.open || document.activeElement?.matches?.("#tela input, #tela select");
async function novidades() {
  if (!nuvem.ligada || document.visibilityState !== "visible" || mexendo() || Date.now() - nuvem.ultimoEnvio < 15000) return;
  if (!D || localStorage.getItem(K.pendente)) return sincronizar();
  const antes = pedido, sha = nuvem.sha;
  try {
    const novo = await baixar();
    if (antes !== pedido || sha !== nuvem.sha || mexendo()) return;
    if (novo.sha !== sha) usar(novo);
    status("ok");
  } catch (e) {
    const off = semInternet(e);
    status(off ? "offline" : "erro", off ? "Mostrando a última cópia guardada neste aparelho." : e.message);
  }
}

/* ---------- conexão ---------- */
function telaConectar(erro = "") {
  D = null;
  $("#nav").innerHTML = "";
  document.body.classList.add("fora");
  $("#tela").innerHTML = `<section class="cartao conectar"><h2>Conectar este aparelho</h2>
    <p class="suave">Os dados ficam em um repositório privado do GitHub. Cole a chave de acesso para ver e editar aqui. Ela fica guardada só neste aparelho.</p>
    <form id="f-conectar" novalidate><label>Chave de acesso<input name="token" type="password" autocomplete="off" placeholder="github_pat_…"></label>
      <details><summary class="peq">Avançado</summary><label>Repositório dos dados<input name="repo" autocomplete="off" placeholder="usuario/${REPO_PADRAO}"></label></details>
      <p class="erro" role="alert" ${erro ? "" : "hidden"}>${esc(erro)}</p><button class="btn principal">Conectar</button></form>
    <details><summary>Como gerar a chave</summary><ol>
      <li>No GitHub, abra <strong>Settings, Developer settings, Personal access tokens, Fine-grained tokens</strong> e clique em <strong>Generate new token</strong>.</li>
      <li>Em <strong>Repository access</strong>, escolha <strong>Only select repositories</strong> e marque só <strong>${REPO_PADRAO}</strong>.</li>
      <li>Em <strong>Permissions</strong>, adicione <strong>Contents</strong> com <strong>Read and write</strong>.</li>
      <li>Gere, copie e cole a chave acima.</li></ol></details></section>`;
  status(nuvem.estado, nuvem.detalhe);
  $("#f-conectar").onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target, token = f.token.value.trim(), b = $("button", f), p = $(".erro", f);
    const falhou = (t) => { p.textContent = t; p.hidden = false; b.disabled = false; b.textContent = "Conectar"; };
    if (!token) return falhou("Cole a chave de acesso.");
    b.disabled = true;
    b.textContent = "Conectando…";
    const antes = nuvem.cfg;
    try {
      nuvem.cfg = { token };
      const u = await api("/user");
      if (!u.ok) throw erroHttp(u);
      nuvem.cfg.repo = f.repo.value.trim() || `${(await u.json()).login}/${REPO_PADRAO}`;
      const novo = await baixar();
      localStorage.setItem(K.cfg, JSON.stringify(nuvem.cfg));
      localStorage.removeItem(K.pendente);
      usar(novo);
      status("ok");
    } catch (e) {
      nuvem.cfg = antes;
      falhou(semInternet(e) ? "Sem internet. Tente de novo quando a conexão voltar." : e.message);
    }
  };
}
function formConexao() {
  const pend = localStorage.getItem(K.pendente);
  abrirForm("Conexão", `<p>${esc(nuvem.detalhe || "Tudo salvo no GitHub.")}</p><p class="suave peq">Dados em ${esc(nuvem.cfg.repo)}. Para trocar a chave, desconecte e conecte de novo.</p>`,
    () => void naFila(sincronizar), { ok: "Buscar agora", excluir: () => abrirForm("Desconectar este aparelho?", `<p>${pend ? "Há uma alteração que ainda não subiu e ela será perdida. O resto" : "Tudo"} continua no GitHub. Para voltar, será preciso colar a chave de novo.</p>`, () => {
      Object.values(K).forEach((k) => localStorage.removeItem(k));
      nuvem.cfg = {};
      nuvem.sha = null;
      pedido++;
      telaConectar();
    }, { ok: "Desconectar" }) });
  $("#f-excluir").textContent = "Desconectar";
}

function iniciar() {
  $("#sync").addEventListener("click", () => D && formConexao());
  addEventListener("online", () => naFila(sincronizar));
  document.addEventListener("visibilitychange", () => novidades());
  setInterval(novidades, 60000);
  if (!nuvem.ligada) return telaConectar();
  const copia = guardado(K.copia);
  if (copia) usar(copia); // abre na hora; a versão do GitHub vem em seguida
  naFila(sincronizar);
}
