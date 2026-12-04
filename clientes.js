
let clientesClient = null;
let clientesLista = [];
let clienteAbertoId = "";
let clientesProdutosAviso = [];
let clientesProdutosAvisoPromessa = null;

function obterNomeUtilizadorCliente(cliente = {}) {
    return String(cliente.nome_utilizador || cliente.nome || "").trim();
}

function obterNomePessoaCliente(cliente = {}) {
    return String(cliente.nome || "").trim();
}

function normalizarEstadoResumoCliente(valor) {
    return String(valor || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
}

function criarElementoCliente(tag, classe, texto) {
    const elemento = document.createElement(tag);
    if (classe) elemento.className = classe;
    if (texto !== undefined) elemento.textContent = texto;
    return elemento;
}

function obterUrlExternoSeguroCliente(valor) {
    const texto = String(valor || "").trim();
    if (!texto) return "";
    try {
        const url = new URL(texto);
        return ["http:", "https:"].includes(url.protocol) ? url.href : "";
    } catch (_) {
        return "";
    }
}

function definirStatusClientes(texto, erro = false) {
    const status = document.getElementById("clientes-status");
    status.textContent = texto || "";
    status.classList.toggle("msg-erro", erro);
    status.classList.toggle("msg-sucesso", Boolean(texto) && !erro);
}

async function chamarRpcClienteComFallback(nomeFuncao, parametros) {
    const resposta = await clientesClient.rpc(nomeFuncao, parametros);
    const erro = resposta.error;
    const mensagem = String(erro?.message || erro?.details || "");
    if (!erro || !("p_nome_utilizador" in parametros) || !/p_nome_utilizador|function|schema cache/i.test(mensagem)) {
        return resposta;
    }
    const antigos = { ...parametros, p_nome: parametros.p_nome_utilizador || parametros.p_nome };
    delete antigos.p_nome_utilizador;
    return clientesClient.rpc(nomeFuncao, antigos);
}

function formatarEuroCliente(valor) {
    return Number(valor || 0).toFixed(2).replace(".", ",") + " €";
}

function formatarDataCliente(valor) {
    if (!valor) return "-";
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return String(valor);
    return new Intl.DateTimeFormat("pt-PT", {
        day: "2-digit", month: "2-digit", year: "numeric",
        hour: "2-digit", minute: "2-digit"
    }).format(data);
}

function formatarDataClienteSemHora(valor) {
    if (!valor) return "-";
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return String(valor);
    return new Intl.DateTimeFormat("pt-PT", {
        day: "2-digit", month: "2-digit", year: "numeric"
    }).format(data);
}

function estadoMostraHoraUltimaCompraCliente(estado) {
    return ["pago", "em preparacao", "enviado", "concluido", "devolvido"]
        .includes(normalizarEstadoResumoCliente(estado));
}

function obterUltimaEncomendaHistoricoCliente(historico = []) {
    return [...historico]
        .filter(item => item?.data)
        .sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime())[0] || null;
}

function formatarUltimaCompraCliente(resumo = {}, historico = []) {
    if (!resumo.ultima_compra) return "-";
    const ultima = obterUltimaEncomendaHistoricoCliente(historico);
    return estadoMostraHoraUltimaCompraCliente(ultima?.estado)
        ? formatarDataCliente(resumo.ultima_compra)
        : formatarDataClienteSemHora(resumo.ultima_compra);
}

function formatarDataAvisoStockCliente(valor) {
    if (!valor) return "";
    return formatarDataCliente(valor).replace(",", "");
}

function normalizarPesquisaAvisoCliente(valor) {
    return String(valor || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
}

function normalizarProdutoAvisoCliente(produto = {}) {
    const normalizado = {
        id: String(produto.id || produto.produto_id || "").trim(),
        nome: String(produto.nome || produto.produto_nome || "").trim(),
        sku: String(produto.sku || produto.produto_sku || "").trim(),
        referencia: String(produto.referencia || produto.produto_referencia || "").trim(),
        tema: String(produto.tema || "").trim(),
        subtema: String(produto.subtema || "").trim(),
        stock: produto.stock
    };
    normalizado.pesquisa = normalizarPesquisaAvisoCliente([
        normalizado.nome,
        normalizado.sku,
        normalizado.referencia,
        normalizado.tema,
        normalizado.subtema
    ].filter(Boolean).join(" "));
    return normalizado;
}

async function carregarProdutosAvisoCliente() {
    if (clientesProdutosAviso.length) return clientesProdutosAviso;
    if (!clientesProdutosAvisoPromessa) {
        clientesProdutosAvisoPromessa = clientesClient
            .rpc("listar_produtos_plataforma_admin")
            .then(({ data, error }) => {
                if (error) throw error;
                clientesProdutosAviso = (Array.isArray(data) ? data : [])
                    .map(normalizarProdutoAvisoCliente)
                    .filter(produto => produto.id || produto.sku || produto.referencia);
                return clientesProdutosAviso;
            })
            .catch(error => {
                clientesProdutosAvisoPromessa = null;
                throw error;
            });
    }
    return clientesProdutosAvisoPromessa;
}

function obterPlataformaAvisoCliente(perfis = []) {
    const lista = Array.isArray(perfis) ? perfis : [];
    const perfil = lista.find(item => String(item?.plataforma || item?.url || "").trim());
    if (perfil?.plataforma) return String(perfil.plataforma).trim();
    const url = String(perfil?.url || "").toLowerCase();
    if (url.includes("wallapop.")) return "Wallapop";
    if (url.includes("vinted.")) return "Vinted";
    if (url.includes("olx.")) return "OLX";
    if (url.includes("todocoleccion.")) return "Todocoleccion";
    return "Ficha cliente";
}

function pesquisarProdutosAvisoCliente(produtos, termo) {
    const pesquisa = normalizarPesquisaAvisoCliente(termo);
    if (pesquisa.length < 2) return [];
    return produtos
        .map(produto => {
            const sku = normalizarPesquisaAvisoCliente(produto.sku);
            const referencia = normalizarPesquisaAvisoCliente(produto.referencia);
            const nome = normalizarPesquisaAvisoCliente(produto.nome);
            let prioridade = 9;
            if (sku === pesquisa || referencia === pesquisa) prioridade = 0;
            else if (sku.startsWith(pesquisa) || referencia.startsWith(pesquisa)) prioridade = 1;
            else if (nome.startsWith(pesquisa)) prioridade = 2;
            else if (produto.pesquisa.includes(pesquisa)) prioridade = 3;
            return { produto, prioridade };
        })
        .filter(item => item.prioridade < 9)
        .sort((a, b) => a.prioridade - b.prioridade || a.produto.nome.localeCompare(b.produto.nome, "pt"))
        .slice(0, 8)
        .map(item => item.produto);
}

function obterTextoMetaProdutoAvisoCliente(produto) {
    const partes = [
        produto.referencia ? `Ref. ${produto.referencia}` : "",
        produto.sku ? `SKU ${produto.sku}` : "",
        Number.isFinite(Number(produto.stock)) ? `Stock ${Number(produto.stock)}` : ""
    ].filter(Boolean);
    return partes.join(" · ");
}

function criarCampoCliente(rotulo, valor, classeExtra = "") {
    const campo = criarElementoCliente("div", `admin-cliente-campo${classeExtra ? ` ${classeExtra}` : ""}`);
    campo.append(
        criarElementoCliente("strong", "", rotulo),
        criarElementoCliente("span", "", valor || "-")
    );
    return campo;
}

function criarCampoFichaMoradaCliente(cliente) {
    const campo = criarElementoCliente("div", "admin-cliente-campo admin-cliente-campo-morada-bloco");
    campo.appendChild(criarElementoCliente("strong", "", "Morada"));
    const formatar = window.MoradaFormato;
    if (formatar?.criarBlocoMorada) {
        campo.appendChild(formatar.criarBlocoMorada(formatar.formatarLinhasMorada(cliente), criarElementoCliente));
    } else {
        campo.appendChild(criarElementoCliente(
            "span",
            "",
            [cliente.morada, cliente.cp, cliente.cidade, cliente.pais].filter(Boolean).join(", ") || "-"
        ));
    }
    return campo;
}

function obterRotuloPerfilCliente(perfil, indice) {
    if (perfil?.plataforma && perfil?.utilizador) {
        return `${perfil.plataforma}: ${perfil.utilizador}`;
    }
    const url = String(perfil?.url || "").trim();
    if (!url) return "";
    if (url.includes("wallapop.com")) {
        const match = url.match(/\/user\/([^/?#]+)/i);
        if (match) return `Wallapop: ${match[1]}`;
    }
    if (/vinted\./i.test(url)) {
        const match = url.match(/\/member\/([^/?#]+)/i);
        if (match) return `Vinted: ${match[1]}`;
    }
    try {
        return new URL(url).hostname.replace(/^www\./, "");
    } catch (_) {
        return `Link externo ${indice + 1}`;
    }
}

function montarVistaConsultaCliente(dados, resumo = {}) {
    const cliente = dados.cliente || {};
    const perfis = Array.isArray(dados.perfis) ? dados.perfis : [];
    const historico = Array.isArray(dados.historico) ? dados.historico : [];
    const contentor = criarElementoCliente("div", "clientes-ficha-consulta");

    const restricoes = criarSecaoRestricoesCliente(cliente);
    if (restricoes) contentor.appendChild(restricoes);

    const linhaPrincipal = criarElementoCliente("div", "clientes-ficha-consulta-principal");

    const colunaEsquerda = criarElementoCliente("div", "clientes-ficha-consulta-esquerda");
    colunaEsquerda.appendChild(criarSecaoResumoCliente(resumo, historico));

    const dadosSecao = criarElementoCliente("section", "admin-cliente-secao clientes-ficha-consulta-dados");
    const grelha = criarElementoCliente("div", "admin-cliente-grelha");
    grelha.append(
        criarCampoCliente("Nome", obterNomePessoaCliente(cliente), "admin-cliente-campo-nome-pessoa"),
        criarCampoFichaMoradaCliente(cliente),
        criarCampoCliente("Telem\u00f3vel", cliente.telefone, "admin-cliente-campo-telefone"),
        criarCampoCliente("E-mail", cliente.email, "admin-cliente-campo-email")
    );
    dadosSecao.appendChild(grelha);
    colunaEsquerda.appendChild(dadosSecao);
    linhaPrincipal.appendChild(colunaEsquerda);

    const notasSecao = criarElementoCliente("section", "admin-cliente-secao clientes-ficha-consulta-notas");
    const notas = criarElementoCliente("div", "admin-cliente-notas admin-cliente-notas-consulta");
    notas.textContent = String(cliente.notas || "").trim() || "Sem notas internas.";
    notasSecao.appendChild(notas);
    linhaPrincipal.appendChild(notasSecao);

    contentor.appendChild(linhaPrincipal);

    const linksSecao = criarElementoCliente("section", "admin-cliente-secao");
    const listaLinks = criarElementoCliente("div", "admin-cliente-perfis");
    const linksValidos = perfis
        .map((perfil, indice) => ({ perfil, indice, url: obterUrlExternoSeguroCliente(perfil?.url) }))
        .filter(item => item.url);
    if (!linksValidos.length) {
        listaLinks.appendChild(criarElementoCliente("p", "admin-cliente-vazio", "Nenhum link externo associado."));
    } else {
        linksValidos.forEach(({ perfil, indice, url }) => {
            const link = document.createElement("a");
            link.className = "admin-cliente-perfil";
            link.href = url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = obterRotuloPerfilCliente(perfil, indice);
            listaLinks.appendChild(link);
        });
    }
    linksSecao.appendChild(listaLinks);
    contentor.appendChild(linksSecao);

    return contentor;
}

function clienteRegistadoNoSite(cliente) {
    return Boolean(cliente?.auth_user_id);
}

function aplicarCamposClienteRegistadoSite(formulario, cliente) {
    if (!clienteRegistadoNoSite(cliente)) return;
    const aviso = criarElementoCliente(
        "p",
        "admin-cliente-aviso-conta clientes-aviso-edicao-site",
        "Este cliente tem conta no site. As alteracoes feitas aqui atualizam a ficha administrativa e o perfil da conta."
    );
    formulario.insertBefore(aviso, formulario.firstChild);
}

function criarInputCliente(rotulo, nome, valor, tipo = "text", obrigatorio = false) {
    const campo = document.createElement("label");
    campo.className = "admin-cliente-formulario-campo";
    campo.classList.add(`admin-cliente-campo-${nome}`);
    campo.appendChild(criarElementoCliente("span", "", rotulo));
    const input = document.createElement("input");
    input.type = tipo;
    input.name = nome;
    input.value = valor || "";
    input.required = obrigatorio;
    input.autocomplete = "off";
    campo.appendChild(input);
    return campo;
}

function criarCheckboxCliente(rotulo, nome, marcado = false) {
    const campo = document.createElement("label");
    campo.className = "admin-cliente-formulario-campo admin-cliente-formulario-checkbox";
    campo.classList.add(`admin-cliente-campo-${nome}`);
    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = nome;
    input.checked = Boolean(marcado);
    campo.append(input, criarElementoCliente("span", "", rotulo));
    return campo;
}

function criarIconeFichaCliente() {
    const aviso = document.createElement("span");
    aviso.className = "clientes-ficha-alerta";
    aviso.title = "Ler ficha do cliente antes de preparar a proxima encomenda";
    aviso.setAttribute("aria-label", "Ler ficha do cliente antes de preparar a proxima encomenda");

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.classList.add("clientes-ficha-icone");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");

    [
        "M9 3h6a2 2 0 0 1 2 2h1a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h1a2 2 0 0 1 2-2Z",
        "M9 5h6v2H9V5Z",
        "M8 11h8",
        "M8 15h8"
    ].forEach(d => {
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", d);
        svg.appendChild(path);
    });

    aviso.appendChild(svg);
    return aviso;
}

function criarTextareaCliente(rotulo, nome, valor, linhas = 6) {
    const campo = document.createElement("label");
    campo.className = "admin-cliente-formulario-campo admin-cliente-formulario-notas";
    campo.classList.add(`admin-cliente-campo-${nome}`);
    campo.appendChild(criarElementoCliente("span", "", rotulo));
    const textarea = document.createElement("textarea");
    textarea.className = "admin-cliente-notas";
    textarea.name = nome;
    textarea.rows = linhas;
    textarea.value = valor || "";
    textarea.placeholder = "Notas internas visiveis apenas ao administrador.";
    campo.appendChild(textarea);
    return campo;
}

function obterPerfisFormularioCliente(formulario) {
    return Array.from(formulario.querySelectorAll('[name^="perfil_url_"]'))
        .map(input => ({ url: obterUrlExternoSeguroCliente(input.value) }))
        .filter(perfil => perfil.url);
}

async function guardarAvisoClienteAdmin(clienteId, temAviso) {
    if (!clienteId) return { data: null, error: null };
    return clientesClient.rpc("guardar_aviso_cliente_admin", {
        p_cliente_id: clienteId,
        p_tem_aviso: Boolean(temAviso)
    });
}

async function guardarRestricoesClienteAdmin(clienteId, bloquearCompras, bloquearConta) {
    if (!clienteId) return { data: null, error: null };
    return clientesClient.rpc("guardar_restricoes_cliente_admin", {
        p_cliente_id: clienteId,
        p_bloquear_compras: Boolean(bloquearCompras),
        p_bloquear_conta: Boolean(bloquearConta)
    });
}

function criarBadgesRestricoesCliente(cliente, classeContentor = "clientes-restricoes-lista") {
    const lista = criarElementoCliente("div", classeContentor);
    if (cliente?.bloquear_conta) {
        lista.appendChild(criarElementoCliente("span", "clientes-restricao-badge clientes-restricao-conta", "Login bloqueado"));
    }
    if (cliente?.bloquear_compras) {
        lista.appendChild(criarElementoCliente("span", "clientes-restricao-badge clientes-restricao-compras", "Compras bloqueadas"));
    }
    return lista.childElementCount ? lista : null;
}

function criarSecaoRestricoesCliente(cliente) {
    const badges = criarBadgesRestricoesCliente(cliente);
    if (!badges) return null;
    const secao = criarElementoCliente("section", "admin-cliente-secao clientes-restricoes-secao");
    secao.appendChild(criarElementoCliente("h3", "", "Restricoes no site"));
    secao.appendChild(badges);
    return secao;
}

function renderizarClientesLista() {
    const caixa = document.getElementById("clientes-lista");
    caixa.replaceChildren();
    if (!clientesLista.length) {
        caixa.appendChild(criarElementoCliente("p", "admin-cliente-vazio", "Nenhum cliente encontrado."));
        return;
    }

    clientesLista.forEach(item => {
        const cliente = item.cliente || {};
        const botao = criarElementoCliente("button", "clientes-lista-item", "");
        botao.type = "button";
        botao.title = "Abrir ficha do cliente";
        botao.classList.toggle("ativo", String(cliente.id) === String(clienteAbertoId));
        botao.addEventListener("click", () => abrirCliente(cliente.id));

        botao.appendChild(criarElementoCliente("span", "clientes-lista-nome", obterNomeUtilizadorCliente(cliente) || "Cliente sem nome"));
        if (cliente.tem_aviso) {
            botao.appendChild(criarIconeFichaCliente());
        }
        if (cliente.bloquear_conta) {
            botao.appendChild(criarElementoCliente("span", "clientes-lista-restricao", "Login"));
        } else if (cliente.bloquear_compras) {
            botao.appendChild(criarElementoCliente("span", "clientes-lista-restricao", "Compras"));
        }
        caixa.appendChild(botao);
    });
}

async function pesquisarClientes() {
    const termo = document.getElementById("clientes-pesquisa").value.trim();
    definirStatusClientes("A pesquisar clientes...");
    const { data, error } = await clientesClient.rpc("listar_clientes_admin", {
        p_pesquisa: termo
    });
    if (error) {
        definirStatusClientes("Erro ao pesquisar clientes: " + (error.message || "sem detalhe"), true);
        return;
    }
    clientesLista = Array.isArray(data) ? data : [];
    try {
        renderizarClientesLista();
    } catch (error) {
        console.error(error);
        definirStatusClientes("Erro ao mostrar clientes: " + (error.message || "sem detalhe"), true);
        return;
    }
    definirStatusClientes(`${clientesLista.length} cliente(s) encontrado(s).`);
}

async function abrirCliente(clienteId) {
    clienteAbertoId = String(clienteId || "");
    renderizarClientesLista();
    const ficha = document.getElementById("clientes-ficha");
    ficha.replaceChildren(criarElementoCliente("p", "admin-cliente-carregar", "A carregar ficha do cliente..."));
    const { data, error } = await clientesClient.rpc("obter_ficha_cliente_por_id_admin", {
        p_cliente_id: clienteId
    });
    if (error || data?.sucesso === false) {
        ficha.replaceChildren(criarElementoCliente("p", "admin-cliente-vazio", "Erro ao carregar ficha."));
        definirStatusClientes("Erro ao carregar ficha: " + (error?.message || data?.erro || "sem detalhe"), true);
        return;
    }
    renderizarFichaCliente(data);
    mostrarFichaNoTelemovel();
}

// No telemóvel a ficha fica por baixo da lista: leva o ecrã até ela para se ver que abriu.
function mostrarFichaNoTelemovel() {
    if (!window.matchMedia || !window.matchMedia("(max-width: 760px)").matches) return;
    const ficha = document.getElementById("clientes-ficha");
    if (!ficha) return;
    requestAnimationFrame(() => ficha.scrollIntoView({ behavior: "smooth", block: "start" }));
}

function criarSecaoResumoCliente(resumo = {}, historico = []) {
    const secao = criarElementoCliente("section", "admin-cliente-secao clientes-resumo-secao");
    const grelha = criarElementoCliente("div", "clientes-resumo-grelha");
    const encomendas = criarCampoCliente("Encomendas", String(resumo.encomendas || 0));
    encomendas.classList.add("clientes-resumo-encomendas");
    const total = criarCampoCliente("Total comprado", formatarEuroCliente(resumo.total));
    total.classList.add("clientes-resumo-total");
    const ultima = criarCampoCliente("\u00daltima compra", formatarUltimaCompraCliente(resumo, historico));
    ultima.classList.add("clientes-resumo-ultima");
    grelha.append(encomendas, total, ultima);
    secao.appendChild(grelha);
    return secao;
}

function criarSecaoHistoricoCliente(historico = []) {
    const historicoSecao = criarElementoCliente("section", "admin-cliente-secao clientes-ficha-historico");
    historicoSecao.appendChild(criarElementoCliente("h3", "", "Hist\u00f3rico de encomendas"));
    const listaHistorico = criarElementoCliente("div", "admin-cliente-historico");
    historico.forEach((item, indice) => {
        const cancelada = String(item.estado || "").trim().toLowerCase() === "cancelado";
        const linha = criarElementoCliente("div", "admin-cliente-historico-linha");
        if (cancelada) linha.classList.add("clientes-historico-cancelada");
        const estado = criarElementoCliente("span", cancelada ? "clientes-historico-estado-cancelada" : "", item.estado || "");
        linha.append(
            criarCodigoHistoricoCliente(item, indice, historico),
            criarElementoCliente("span", "clientes-historico-origem", item.origem || "Site"),
            estado,
            criarElementoCliente("span", "clientes-historico-data", formatarDataCliente(item.data)),
            criarElementoCliente("strong", "clientes-historico-total", formatarEuroCliente(item.total))
        );
        listaHistorico.appendChild(linha);
    });
    if (!historico.length) {
        listaHistorico.appendChild(criarElementoCliente("p", "admin-cliente-vazio", "Sem encomendas associadas."));
    }
    historicoSecao.appendChild(listaHistorico);
    return historicoSecao;
}

function criarLinhaAvisoStockCliente(aviso) {
    const linha = criarElementoCliente("div", "clientes-aviso-stock-linha");
    const principal = criarElementoCliente("div", "clientes-aviso-stock-principal");
    principal.append(
        criarElementoCliente("strong", "", aviso.produto_nome || "Figura"),
        criarElementoCliente("span", "", [
            aviso.produto_referencia ? `Ref. ${aviso.produto_referencia}` : "",
            aviso.produto_sku ? `SKU ${aviso.produto_sku}` : "",
            aviso.plataforma || "",
            formatarDataAvisoStockCliente(aviso.created_at)
        ].filter(Boolean).join(" · "))
    );
    const meta = criarElementoCliente("div", "clientes-aviso-stock-meta");
    meta.append(
        criarElementoCliente("span", `clientes-aviso-stock-estado estado-${String(aviso.estado || "").toLowerCase().replace(/\s+/g, "-")}`, aviso.estado || "Por avisar")
    );
    linha.append(principal, meta);
    if (String(aviso.estado || "").toLowerCase() === "por avisar") {
        const avisado = criarElementoCliente("button", "wallapop-botao clientes-aviso-stock-acao", "Avisado");
        avisado.type = "button";
        avisado.addEventListener("click", async () => {
            avisado.disabled = true;
            await window.AvisosStockAdmin?.apagarAviso(aviso.id);
            if (clienteAbertoId) abrirCliente(clienteAbertoId);
        });
        meta.appendChild(avisado);
    }
    return linha;
}

async function carregarSecaoAvisosStockCliente(clienteId, secao) {
    const lista = secao.querySelector(".clientes-aviso-stock-lista");
    if (!lista || !window.AvisosStockAdmin) return;
    try {
        const avisos = await window.AvisosStockAdmin.listarPorCliente(clienteId);
        lista.replaceChildren();
        const pendentes = avisos.filter(aviso => String(aviso.estado || "").toLowerCase() === "por avisar");
        if (!pendentes.length) {
            lista.appendChild(criarElementoCliente("p", "admin-cliente-vazio", "Sem avisos de stock."));
            return;
        }
        pendentes.forEach(aviso => lista.appendChild(criarLinhaAvisoStockCliente(aviso)));
    } catch (error) {
        console.error(error);
        lista.replaceChildren(criarElementoCliente("p", "admin-cliente-vazio", "Erro ao carregar avisos de stock."));
    }
}

async function gravarAvisoStockFichaCliente(cliente, perfis, produto, botao, secao) {
    if (!window.AvisosStockAdmin) {
        definirStatusClientes("Avisos de stock indisponíveis.", true);
        return;
    }
    const textoAnterior = botao?.textContent || "";
    try {
        if (botao) {
            botao.disabled = true;
            botao.textContent = "A gravar";
        }
        await window.AvisosStockAdmin.criarAviso({
            cliente_id: cliente.id,
            cliente_nome: obterNomeUtilizadorCliente(cliente) || obterNomePessoaCliente(cliente),
            produto_id: produto.id,
            produto_nome: produto.nome,
            produto_sku: produto.sku,
            produto_referencia: produto.referencia,
            plataforma: obterPlataformaAvisoCliente(perfis),
            nota: "Pedido criado a partir da ficha do cliente.",
            origem: "clientes"
        });
        definirStatusClientes("Aviso de stock adicionado.");
        const input = secao.querySelector(".clientes-aviso-stock-pesquisa");
        const resultados = secao.querySelector(".clientes-aviso-stock-resultados");
        if (input) input.value = "";
        resultados?.replaceChildren();
        await carregarSecaoAvisosStockCliente(cliente.id, secao);
    } catch (error) {
        console.error(error);
        definirStatusClientes("Erro ao adicionar aviso de stock: " + (error.message || "sem detalhe"), true);
        if (botao) {
            botao.disabled = false;
            botao.textContent = textoAnterior || "Adicionar";
        }
    }
}

function criarResultadoProdutoAvisoCliente(cliente, perfis, produto, secao) {
    const linha = criarElementoCliente("div", "clientes-aviso-stock-resultado");
    const info = criarElementoCliente("div", "clientes-aviso-stock-resultado-info");
    info.append(
        criarElementoCliente("strong", "", produto.nome || "Figura"),
        criarElementoCliente("span", "", obterTextoMetaProdutoAvisoCliente(produto))
    );
    const adicionar = criarElementoCliente("button", "wallapop-botao wallapop-botao-destaque clientes-aviso-stock-adicionar-botao", "Adicionar");
    adicionar.type = "button";
    adicionar.addEventListener("click", () => gravarAvisoStockFichaCliente(cliente, perfis, produto, adicionar, secao));
    linha.append(info, adicionar);
    return linha;
}

async function renderizarPesquisaAvisoStockCliente(cliente, perfis, secao) {
    const input = secao.querySelector(".clientes-aviso-stock-pesquisa");
    const resultados = secao.querySelector(".clientes-aviso-stock-resultados");
    if (!input || !resultados) return;
    const termo = input.value.trim();
    resultados.replaceChildren();
    if (termo.length < 2) return;
    resultados.appendChild(criarElementoCliente("p", "admin-cliente-vazio", "A procurar figuras..."));
    try {
        const produtos = await carregarProdutosAvisoCliente();
        if (String(input.value || "").trim() !== termo) return;
        const encontrados = pesquisarProdutosAvisoCliente(produtos, termo);
        resultados.replaceChildren();
        if (!encontrados.length) {
            resultados.appendChild(criarElementoCliente("p", "admin-cliente-vazio", "Nenhuma figura encontrada."));
            return;
        }
        encontrados.forEach(produto => resultados.appendChild(criarResultadoProdutoAvisoCliente(cliente, perfis, produto, secao)));
    } catch (error) {
        console.error(error);
        resultados.replaceChildren(criarElementoCliente("p", "admin-cliente-vazio", "Erro ao pesquisar figuras."));
    }
}

function criarFormularioAvisoStockCliente(cliente, perfis, secao) {
    const formulario = criarElementoCliente("div", "clientes-aviso-stock-adicionar");
    const cabecalho = criarElementoCliente("div", "clientes-aviso-stock-adicionar-topo");
    cabecalho.appendChild(criarElementoCliente("strong", "", "Adicionar figura"));
    const pesquisa = document.createElement("input");
    pesquisa.type = "search";
    pesquisa.className = "clientes-aviso-stock-pesquisa";
    pesquisa.placeholder = "Nome, ref. ou SKU";
    pesquisa.autocomplete = "off";
    const resultados = criarElementoCliente("div", "clientes-aviso-stock-resultados");
    let temporizador = null;
    pesquisa.addEventListener("input", () => {
        clearTimeout(temporizador);
        temporizador = setTimeout(() => renderizarPesquisaAvisoStockCliente(cliente, perfis, secao), 180);
    });
    pesquisa.addEventListener("focus", () => {
        if (pesquisa.value.trim().length >= 2) renderizarPesquisaAvisoStockCliente(cliente, perfis, secao);
    });
    formulario.append(cabecalho, pesquisa, resultados);
    return formulario;
}

function criarSecaoAvisosStockCliente(cliente, perfis = []) {
    const secao = criarElementoCliente("section", "admin-cliente-secao clientes-aviso-stock-secao");
    secao.appendChild(criarElementoCliente("h3", "", "Avisos de stock"));
    secao.appendChild(criarFormularioAvisoStockCliente(cliente, perfis, secao));
    const lista = criarElementoCliente("div", "clientes-aviso-stock-lista");
    lista.appendChild(criarElementoCliente("p", "admin-cliente-vazio", "A carregar avisos de stock..."));
    secao.appendChild(lista);
    setTimeout(() => carregarSecaoAvisosStockCliente(cliente.id, secao), 0);
    return secao;
}

function criarCodigoHistoricoCliente(item, indice, historico) {
    const codigo = item.codigo || item.codigo_encomenda || `#${item.id}`;
    if (!item.id) return criarElementoCliente("strong", "", codigo);
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "clientes-historico-codigo";
    botao.textContent = codigo;
    botao.title = "Consultar encomenda (janela rápida)";
    botao.addEventListener("click", () => {
        const abrir = typeof abrirModalEncomendaClienteLazy === "function"
            ? abrirModalEncomendaClienteLazy
            : abrirModalEncomendaCliente;
        abrir(historico, indice)?.catch?.(console.error);
    });
    return botao;
}

function criarSecaoRestricoesFormularioCliente(checkboxBloquearCompras, checkboxBloquearConta) {
    if (!checkboxBloquearCompras && !checkboxBloquearConta) return null;
    const secao = criarElementoCliente("div", "clientes-restricoes-formulario");
    secao.appendChild(criarElementoCliente("h3", "admin-cliente-formulario-subtitulo", "Restricoes do site"));
    secao.appendChild(criarElementoCliente(
        "p",
        "clientes-restricoes-ajuda",
        "Bloquear compras: o cliente mantem login, mas nao finaliza encomendas. Bloquear login: a conta deixa de entrar no site."
    ));
    if (checkboxBloquearCompras) {
        secao.appendChild(checkboxBloquearCompras);
    }
    if (checkboxBloquearConta) {
        secao.appendChild(checkboxBloquearConta);
    }
    return secao;
}

function montarFormularioCliente(dados, opcoes = {}) {
    const { novoCliente = false, mostrarCancelar = false, acoesNoTopo = false, acoesAntesCampos = false } = opcoes;
    const cliente = dados.cliente || {};
    const perfis = Array.isArray(dados.perfis) ? dados.perfis : [];
    const formulario = document.createElement("form");
    ligarLimpezaEspacosFormularioCliente(formulario);
    // Escrever nas notas marca logo "Cliente com aviso a ler".
    formulario.addEventListener("input", (evento) => {
        const alvo = evento.target;
        if (alvo?.name !== "notas" || !String(alvo.value || "").trim()) return;
        const aviso = formulario.elements.namedItem("tem_aviso");
        if (aviso && !aviso.checked) aviso.checked = true;
    });
    formulario.className = "admin-cliente-formulario clientes-formulario";
    formulario.id = `clientes-formulario-${cliente.id || "novo"}`;

    let cancelar = null;
    if (mostrarCancelar) {
        cancelar = criarElementoCliente("button", "wallapop-botao", "Fechar");
        cancelar.type = "button";
    }

    const guardar = criarElementoCliente("button", "wallapop-botao wallapop-botao-destaque wallapop-botao-guardar", "Gravar");
    guardar.type = "submit";

    if (acoesAntesCampos) {
        const acoesTopo = criarElementoCliente("div", "clientes-formulario-acoes-topo admin-cliente-formulario-acoes");
        acoesTopo.appendChild(guardar);
        if (cancelar) {
            acoesTopo.appendChild(cancelar);
        }
        formulario.appendChild(acoesTopo);
    }

    let checkboxAviso = null;
    let checkboxBloquearCompras = null;
    let checkboxBloquearConta = null;
    if (!novoCliente) {
        checkboxAviso = criarCheckboxCliente("Cliente com aviso a ler", "tem_aviso", cliente.tem_aviso);
        checkboxBloquearCompras = criarCheckboxCliente("Bloquear compras no site", "bloquear_compras", cliente.bloquear_compras);
        checkboxBloquearConta = criarCheckboxCliente("Bloquear login no site", "bloquear_conta", cliente.bloquear_conta);
    }
    const secaoRestricoes = criarSecaoRestricoesFormularioCliente(checkboxBloquearCompras, checkboxBloquearConta);

    const dadosCliente = criarElementoCliente("div", "clientes-formulario-dados");
    dadosCliente.append(
        criarInputCliente("Nome de utilizador", "nome_utilizador", obterNomeUtilizadorCliente(cliente), "text", true),
        criarInputCliente("Nome", "nome", obterNomePessoaCliente(cliente), "text"),
        window.MoradaFormato?.criarCampoMoradaEdicao(
            criarElementoCliente,
            window.MoradaFormato.obterMoradaEdicao(cliente.morada)
        ) || criarInputCliente("Morada", "morada", cliente.morada),
        criarInputCliente("C\u00f3digo postal", "cp", cliente.cp),
        criarInputCliente("Cidade", "cidade", cliente.cidade),
        window.PaisesCliente?.criarSelectPaisCliente(
            criarElementoCliente,
            cliente.pais || ""
        ) || criarInputCliente("Pa\u00eds", "pais", cliente.pais),
        criarInputCliente("Telem\u00f3vel", "telefone", cliente.telefone),
        criarInputCliente("E-mail", "email", cliente.email, "email")
    );
    if (secaoRestricoes) {
        dadosCliente.appendChild(secaoRestricoes);
    }
    formulario.appendChild(dadosCliente);

    const linksExternos = criarElementoCliente("div", "clientes-formulario-links");
    linksExternos.appendChild(criarInputCliente(
        "Link principal",
        "perfil_url_1",
        perfis[0]?.url || "",
        "url"
    ));
    linksExternos.appendChild(criarTextareaCliente("Notas internas", "notas", cliente.notas, 8));
    for (let indice = 1; indice < 5; indice += 1) {
        linksExternos.appendChild(criarInputCliente(
            `Link externo ${indice + 1}`,
            `perfil_url_${indice + 1}`,
            perfis[indice]?.url || "",
            "url"
        ));
    }
    formulario.appendChild(linksExternos);
    window.PaisesCliente?.ligarPerfisAoPaisCliente(formulario);

    aplicarCamposClienteRegistadoSite(formulario, cliente);

    if (acoesNoTopo) {
        if (checkboxAviso) {
            checkboxAviso.querySelector("input")?.setAttribute("form", formulario.id);
        }
        guardar.setAttribute("form", formulario.id);
    }

    if (!acoesNoTopo && !acoesAntesCampos) {
        const rodapeFormulario = criarElementoCliente("div", "clientes-formulario-rodape");
        if (checkboxAviso) {
            rodapeFormulario.appendChild(checkboxAviso);
        }
        const acoes = criarElementoCliente("div", "admin-cliente-formulario-acoes");
        if (cancelar) {
            acoes.appendChild(cancelar);
        }
        acoes.appendChild(guardar);
        rodapeFormulario.appendChild(acoes);
        formulario.appendChild(rodapeFormulario);
    }

    if (cancelar) {
        cancelar.addEventListener("click", () => {
            const ficha = document.getElementById("clientes-ficha");
            if (novoCliente) {
                ficha.replaceChildren(criarElementoCliente("p", "admin-cliente-vazio", "Escolha um cliente para abrir a ficha."));
                definirStatusClientes("");
                return;
            }
            renderizarFichaCliente(dados);
        });
    }

    formulario.addEventListener("submit", async evento => {
        evento.preventDefault();
        guardar.disabled = true;
        if (cancelar) cancelar.disabled = true;
        definirStatusClientes(novoCliente ? "A criar cliente..." : "A gravar ficha...");
        const campos = new FormData(formulario);
        const parametrosCliente = {
            p_nome: String(campos.get("nome") || ""),
            p_nome_utilizador: String(campos.get("nome_utilizador") || ""),
            p_email: String(campos.get("email") || ""),
            p_telefone: String(campos.get("telefone") || ""),
            p_morada: window.MoradaFormato?.obterMoradaFormulario(formulario) || String(campos.get("morada") || ""),
            p_cp: String(campos.get("cp") || ""),
            p_cidade: String(campos.get("cidade") || ""),
            p_pais: String(campos.get("pais") || "")
        };
        let clienteId = cliente.id;
        const { data, error } = novoCliente
            ? await chamarRpcClienteComFallback("criar_cliente_externo_admin", parametrosCliente)
            : await chamarRpcClienteComFallback("atualizar_cliente_externo_admin", {
                p_cliente_id: cliente.id,
                ...parametrosCliente
            });
        if (error || data?.sucesso === false) {
            guardar.disabled = false;
            if (cancelar) cancelar.disabled = false;
            definirStatusClientes("Erro ao gravar dados: " + (error?.message || data?.erro || "sem detalhe"), true);
            return;
        }
        clienteId = data?.cliente?.id || cliente.id;
        const aviso = novoCliente
            ? { data: null, error: null }
            : await guardarAvisoClienteAdmin(clienteId, campos.get("tem_aviso") === "on");
        const avisoErro = aviso.error || aviso.data?.sucesso === false
            ? (aviso.error?.message || aviso.data?.erro || "sem detalhe")
            : "";
        const restricoes = novoCliente
            ? { data: null, error: null }
            : await guardarRestricoesClienteAdmin(
                clienteId,
                campos.get("bloquear_compras") === "on",
                campos.get("bloquear_conta") === "on"
            );
        const restricoesErro = restricoes.error || restricoes.data?.sucesso === false
            ? (restricoes.error?.message || restricoes.data?.erro || "sem detalhe")
            : "";
        const perfisResposta = await clientesClient.rpc("guardar_perfis_cliente_admin", {
            p_cliente_id: clienteId,
            p_perfis: obterPerfisFormularioCliente(formulario)
        });
        const notas = await clientesClient.rpc("guardar_notas_cliente_admin", {
            p_cliente_id: clienteId,
            p_notas: String(campos.get("notas") || "")
        });
        guardar.disabled = false;
        if (cancelar) cancelar.disabled = false;
        if (perfisResposta.error || perfisResposta.data?.sucesso === false) {
            definirStatusClientes("Dados gravados, mas erro nos links: " + (perfisResposta.error?.message || perfisResposta.data?.erro || "sem detalhe"), true);
            return;
        }
        const notasErro = notas.error || notas.data?.sucesso === false
            ? (notas.error?.message || notas.data?.erro || "sem detalhe")
            : "";
        if (notasErro) {
            definirStatusClientes("Ficha gravada, mas as notas nao foram atualizadas: " + notasErro, true);
            await pesquisarClientes();
            await abrirCliente(clienteId);
            return;
        }
        definirStatusClientes(avisoErro
            ? "Ficha gravada, mas o aviso nao foi atualizado: " + avisoErro
            : restricoesErro
                ? "Ficha gravada, mas as restricoes nao foram atualizadas: " + restricoesErro
                : (novoCliente ? "Cliente criado." : "Ficha gravada."),
            Boolean(avisoErro || restricoesErro)
        );
        await pesquisarClientes();
        await abrirCliente(clienteId);
    });

    return { formulario, checkboxAviso, cancelar, guardar };
}

function renderizarFormularioCliente(dados, modo = "novo") {
    if (modo !== "novo") {
        renderizarEdicaoCliente(dados);
        return;
    }

    const ficha = document.getElementById("clientes-ficha");
    clienteAbertoId = "";
    renderizarClientesLista();
    ficha.replaceChildren(montarFormularioCliente(dados, {
        novoCliente: true,
        mostrarCancelar: true,
        acoesAntesCampos: true
    }).formulario);
}

function renderizarEdicaoCliente(dados) {
    const ficha = document.getElementById("clientes-ficha");
    const cliente = dados.cliente || {};
    clienteAbertoId = String(cliente.id || "");
    renderizarClientesLista();
    ficha.replaceChildren();

    const topo = criarElementoCliente("div", "clientes-ficha-topo");
    topo.appendChild(criarElementoCliente("h2", "", obterNomeUtilizadorCliente(cliente) || "Cliente sem nome"));
    const acoesTopo = criarElementoCliente("div", "clientes-ficha-acoes");
    const cancelar = criarElementoCliente("button", "wallapop-botao", "Fechar");
    cancelar.type = "button";
    cancelar.addEventListener("click", () => renderizarFichaCliente(dados));
    const { formulario, checkboxAviso, guardar } = montarFormularioCliente(dados, { acoesNoTopo: true });
    if (checkboxAviso) {
        acoesTopo.appendChild(checkboxAviso);
    }
    const apagar = criarElementoCliente("button", "wallapop-botao clientes-botao-apagar", "Apagar");
    apagar.type = "button";
    apagar.addEventListener("click", () => apagarFichaCliente(dados, apagar));
    acoesTopo.append(apagar, guardar, cancelar);
    topo.appendChild(acoesTopo);

    ficha.append(topo, formulario);
}

function criarClienteNovo() {
    renderizarFormularioCliente({
        cliente: { nome: "", nome_utilizador: "", email: "", telefone: "", morada: "", cp: "", cidade: "", pais: "", tem_aviso: false },
        perfis: [],
        historico: [],
        resumo: {}
    }, "novo");
}

async function apagarFichaCliente(dados, botao) {
    const cliente = dados.cliente || {};
    if (!cliente.id) return;
    const nome = obterNomeUtilizadorCliente(cliente) || "Cliente sem nome";
    const encomendas = Number(dados.resumo?.encomendas || 0);
    const avisoHistorico = encomendas > 0
        ? `\n\nEste cliente tem ${encomendas} encomenda(s). As encomendas ficam gravadas, mas deixam de estar ligadas a esta ficha.`
        : "";
    if (!(await mostrarConfirmacaoSite(`Apagar definitivamente a ficha de ${nome}?${avisoHistorico}`, {
        titulo: "Apagar cliente",
        textoConfirmar: "Continuar",
        textoCancelar: "Fechar"
    }))) return;
    if (!(await mostrarConfirmacaoSite(`Última confirmação: apagar definitivamente a ficha de ${nome}?\n\nEsta ação não pode ser anulada.`, {
        titulo: "Confirmação final",
        textoConfirmar: "Apagar",
        textoCancelar: "Fechar"
    }))) return;

    botao.disabled = true;
    definirStatusClientes("A apagar ficha do cliente...");
    const { data, error } = await clientesClient.rpc("apagar_cliente_admin", {
        p_cliente_id: cliente.id
    });
    if (error || data?.sucesso === false) {
        botao.disabled = false;
        definirStatusClientes("Erro ao apagar ficha: " + (error?.message || data?.erro || "sem detalhe"), true);
        return;
    }

    clienteAbertoId = "";
    document.getElementById("clientes-ficha").replaceChildren(
        criarElementoCliente("p", "admin-cliente-vazio", "Escolha um cliente para abrir a ficha.")
    );
    await pesquisarClientes();
    definirStatusClientes(`Ficha de ${nome} apagada.`);
}

function renderizarFichaCliente(dados) {
    const ficha = document.getElementById("clientes-ficha");
    const cliente = dados.cliente || {};
    const historico = Array.isArray(dados.historico) ? dados.historico : [];
    const perfis = Array.isArray(dados.perfis) ? dados.perfis : [];
    const resumo = dados.resumo || {};
    clienteAbertoId = String(cliente.id || "");
    renderizarClientesLista();
    ficha.replaceChildren();

    const topo = criarElementoCliente("div", "clientes-ficha-topo");
    const titulo = criarElementoCliente("h2", "", obterNomeUtilizadorCliente(cliente) || "Cliente sem nome");
    if (cliente.tem_aviso) {
        const aviso = criarElementoCliente("span", "clientes-ficha-aviso-topo");
        aviso.append(
            criarIconeFichaCliente(),
            criarElementoCliente("span", "clientes-ficha-aviso-texto", "Aviso a ler")
        );
        titulo.appendChild(aviso);
    }
    const restricoesTopo = criarBadgesRestricoesCliente(cliente, "clientes-ficha-restricoes-topo");
    topo.append(titulo);
    if (restricoesTopo) topo.appendChild(restricoesTopo);
    const editar = criarElementoCliente("button", "wallapop-botao wallapop-botao-destaque", "Editar");
    editar.type = "button";
    editar.addEventListener("click", () => renderizarEdicaoCliente(dados));
    const acoesTopo = criarElementoCliente("div", "clientes-ficha-acoes");
    acoesTopo.appendChild(editar);
    topo.appendChild(acoesTopo);

    ficha.append(
        topo,
        montarVistaConsultaCliente(dados, resumo),
        criarSecaoAvisosStockCliente(cliente, perfis),
        criarSecaoHistoricoCliente(historico)
    );
}

async function iniciarClientesAdmin() {
    const bloqueio = document.getElementById("clientes-bloqueio");
    try {
        await window.carregarScriptSupabase();
        if (typeof supabase === "undefined") throw new Error("A biblioteca Supabase nao carregou.");
        clientesClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
        window.AvisosStockAdmin?.configurar({ client: clientesClient, status: definirStatusClientes });
        const user = await validarAdminRapido(clientesClient, bloqueio);
        if (!user) return;
        if (typeof window.mostrarNavegacaoAdminValidada === 'function') window.mostrarNavegacaoAdminValidada(); else document.addEventListener('DOMContentLoaded', () => window.mostrarNavegacaoAdminValidada?.(), { once: true });
        bloqueio.hidden = true;
        document.getElementById("clientes-aplicacao").hidden = false;
        await pesquisarClientes();
    } catch (error) {
        console.error(error);
        bloqueio.textContent = "Erro ao abrir clientes: " + (error.message || "sem detalhe");
    }
}

document.getElementById("btn-criar-cliente").addEventListener("click", criarClienteNovo);
document.getElementById("clientes-pesquisa").addEventListener("input", () => {
    clearTimeout(window.__clientesPesquisaTimer);
    window.__clientesPesquisaTimer = setTimeout(pesquisarClientes, 250);
});
document.getElementById("clientes-ficha")?.addEventListener("mouseenter", () => {
    if (typeof window.garantirModalEncomendaCliente === "function") {
        window.garantirModalEncomendaCliente().catch(() => {});
    }
}, { once: true });
window.addEventListener("load", iniciarClientesAdmin);

// Campos de texto da ficha: ao colar ou sair do campo, tira espaços no início/fim e junta espaços duplos.
function ligarLimpezaEspacosFormularioCliente(formulario) {
    const limpar = (alvo) => {
        if (!(alvo instanceof HTMLInputElement)) return;
        if (!["text", "email", "tel", "url", "search", ""].includes(alvo.type)) return;
        const limpo = alvo.value.replace(/\s+/g, " ").trim();
        if (limpo !== alvo.value) alvo.value = limpo;
    };
    formulario.addEventListener("change", (evento) => limpar(evento.target));
    formulario.addEventListener("paste", (evento) => setTimeout(() => limpar(evento.target), 0));
    formulario.addEventListener("submit", () => formulario.querySelectorAll("input").forEach(limpar), true);
}
