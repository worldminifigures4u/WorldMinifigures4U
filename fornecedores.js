
const FORNECEDORES_STORAGE_KEY = "figures-planet-fornecedores-pedidos";
const FORNECEDORES_SELECAO_KEY = "figures-planet-fornecedores-selecao";
const FORNECEDORES_FICHAS_KEY = "figures-planet-fornecedores-fichas";
const FORNECEDORES_SEM_IMAGEM = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><rect width="160" height="160" rx="8" fill="#eeeeee"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="Arial" font-size="13" fill="#777">Sem foto</text></svg>');

const FORNECEDORES_FICHAS_PADRAO = [
    { nome: "Lote 50", contacto: "", notas: "", ativo: true },
    { nome: "Ruishengtu", contacto: "", notas: "", ativo: true },
    { nome: "Leguoguo", contacto: "", notas: "", ativo: true },
    { nome: "Chuangyaoke", contacto: "", notas: "", ativo: true },
    { nome: "Kopf", contacto: "", notas: "", ativo: true },
    { nome: "Brixtoy", contacto: "", notas: "", ativo: true },
];

var fornecedoresClient = null;
var fornecedorProdutos = [];
var fornecedorSelecao = carregarSelecaoFornecedor();
var fornecedorPedidos = carregarPedidosFornecedores();
var fornecedorFichas = carregarFichasFornecedores();
var fornecedorMapaOrdenacao = { coluna: "previsto", direcao: "asc" };
var fornecedorPedidoItensOrdenacao = { coluna: "nome", direcao: "asc" };
var fornecedorResumoEncomenda = { totalFiltrados: 0, apresentados: 0, limite: 250 };
var FORNECEDOR_RESULTADOS_INCREMENTO = 250;
var FORNECEDOR_RESULTADOS_LIMIAR_SCROLL = 900;
var fornecedorRenderizacaoPendente = null;
var fornecedorCarregamentoScrollPendente = false;
var FORNECEDOR_LISTA_MAX_CARACTERES = 30000;
var FORNECEDOR_LISTA_MAX_LINHAS = 500;
var fornecedorPedidosAbertos = new Set();
// Quantidades "a receber" que o utilizador já mexeu (Limpar / ✓ / escrever), por encomenda e linha.
// Mantêm-se ao ordenar e ao fechar/abrir a encomenda; apagam-se depois de Receber.
var fornecedorReceberRascunho = new Map();
var fornecedorPedidoAlvoJuntar = null;
var mapasClient = null;
var mapasProdutos = [];
var mapasEncomendasFornecedorCache = null;
var mapasEncomendasFornecedorPromessa = null;
var mapasVendasClienteCache = null;
var mapasVendasClientePromessa = null;
var fornecedorVendasRecentesCache = null;
var fornecedorVendasRecentesPromessa = null;
var fornecedorStatusTemporizador = null;
var FORNECEDOR_STATUS_TEMPO_MS = 4500;


function carregarScriptAdmin(src) {
    return new Promise(function (resolve, reject) {
        const existente = document.querySelector('script[data-admin-chunk="' + src + '"]');
        if (existente) {
            if (existente.dataset.loaded === "1") return resolve();
            existente.addEventListener("load", function () { resolve(); });
            existente.addEventListener("error", function () { reject(new Error("Falha ao carregar " + src)); });
            return;
        }
        const script = document.createElement("script");
        script.src = src;
        script.dataset.adminChunk = src;
        script.onload = function () {
            script.dataset.loaded = "1";
            resolve();
        };
        script.onerror = function () { reject(new Error("Falha ao carregar " + src)); };
        document.body.appendChild(script);
    });
}

var __fornecedoresProdutoPromessa = null;
var __fornecedoresEdicaoPromessa = null;
var __fornecedoresPrintPromessa = null;
var __fornecedoresAvisosStockPromessa = null;

function configurarAvisosStockFornecedor() {
    if (window.AvisosStockAdmin && fornecedoresClient) {
        window.AvisosStockAdmin.configurar({ client: fornecedoresClient, status: definirStatusFornecedor });
    }
}

function garantirAvisosStockAdminFornecedor() {
    if (window.AvisosStockAdmin) {
        configurarAvisosStockFornecedor();
        return Promise.resolve();
    }
    if (!__fornecedoresAvisosStockPromessa) {
        __fornecedoresAvisosStockPromessa = carregarScriptAdmin("avisos-stock-admin.js?v=20260920-gravar-texto")
            .then(function () {
                configurarAvisosStockFornecedor();
            });
    }
    return __fornecedoresAvisosStockPromessa;
}

function garantirFornecedoresProdutoModal() {
    if (window.FornecedoresProdutoModal) return Promise.resolve();
    if (!__fornecedoresProdutoPromessa) {
        prepararContextoProdutoFornecedor();
        __fornecedoresProdutoPromessa = carregarScriptAdmin("mapas-produto-modal.js?v=20261202-os-barra-ex")
            .then(function () {
                window.FornecedoresProdutoModal = {
                    abrir: function () {
                        prepararContextoProdutoFornecedor();
                        return window.MapasProdutoModal.abrirFicha.apply(null, arguments);
                    },
                    fechar: function () {
                        return window.MapasProdutoModal.fechar.apply(null, arguments);
                    }
                };
            });
    }
    return __fornecedoresProdutoPromessa;
}

function garantirFornecedoresEdicaoPedido() {
    if (window.FornecedoresEdicaoPedido) return Promise.resolve();
    if (!__fornecedoresEdicaoPromessa) {
        __fornecedoresEdicaoPromessa = carregarScriptAdmin("fornecedores-edicao-pedido.js?v=20261201-ex-base");
    }
    return __fornecedoresEdicaoPromessa;
}

function garantirFornecedoresPrintReceive() {
    if (window.FornecedoresPrintReceive) return Promise.resolve();
    if (!__fornecedoresPrintPromessa) {
        __fornecedoresPrintPromessa = carregarScriptAdmin("fornecedores-print-receive.js?v=20261206-receber-rascunho");
    }
    return __fornecedoresPrintPromessa;
}

async function abrirEdicaoProdutoMapa() {
    await garantirFornecedoresProdutoModal();
    return window.FornecedoresProdutoModal.abrir.apply(null, arguments);
}

function fecharEdicaoProdutoMapa() {
    if (window.FornecedoresProdutoModal?.fechar) {
        return window.FornecedoresProdutoModal.fechar.apply(null, arguments);
    }
}

async function abrirEdicaoPedidoFornecedor() {
    await garantirFornecedoresEdicaoPedido();
    return window.FornecedoresEdicaoPedido.abrir.apply(null, arguments);
}

async function imprimirPedidoFornecedor() {
    await garantirFornecedoresPrintReceive();
    return window.FornecedoresPrintReceive.imprimir.apply(null, arguments);
}

async function receberPedidoFornecedor() {
    await garantirAvisosStockAdminFornecedor();
    await garantirFornecedoresPrintReceive();
    return window.FornecedoresPrintReceive.receber.apply(null, arguments);
}

async function exportarTxtPedidoFornecedor() {
    await garantirFornecedoresPrintReceive();
    return window.FornecedoresPrintReceive.exportarTxt.apply(null, arguments);
}

async function exportarTxtItensFornecedor() {
    await garantirFornecedoresPrintReceive();
    return window.FornecedoresPrintReceive.exportarTxtItens.apply(null, arguments);
}

async function exportarTxtTextoFornecedor() {
    await garantirFornecedoresPrintReceive();
    return window.FornecedoresPrintReceive.exportarTxtTexto.apply(null, arguments);
}

function normalizarFornecedor(texto) {
    // Ignora caracteres invisíveis (vêm às vezes ao copiar nomes de outros sites) e espaços especiais,
    // para "natal" encontrar "Pai Nata\u00ADl" (igual à pesquisa dos Mapas).
    return String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[\u00AD\u200B-\u200F\u2060\uFEFF]/g, '')
        .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function formatarEuroFornecedor(valor) {
    return Number(valor || 0).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' \u20ac';
}

function formatarDolarFornecedor(valor) {
    return '$' + Number(valor || 0).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function obterMoedaPrecoCustoItemFornecedor(item) {
    return String(item?.preco_custo_moeda || "").trim().toUpperCase() === "USD" || item?.preco_custo_provisorio
        ? "USD"
        : "EUR";
}

function formatarPrecoCustoItemFornecedor(item) {
    const preco = Math.max(0, Number(item?.preco_custo ?? item?.preco ?? item?.custo ?? 0) || 0);
    if (preco <= 0) return "-";
    return obterMoedaPrecoCustoItemFornecedor(item) === "USD"
        ? formatarDolarFornecedor(preco)
        : formatarEuroFornecedor(preco);
}

function normalizarSkuFornecedor(valor) {
    return String(valor || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
}

function obterBooleanoProdutoFornecedor(valor) {
    if (valor === true) return true;
    if (valor === false || valor === null || valor === undefined) return false;
    const texto = normalizarFornecedor(valor);
    return ['1', 'sim', 's', 'x', 'yes', 'y', 'true', 'verdadeiro'].includes(texto);
}

function itemPedidoEhNovaNotaFornecedor(item) {
    // Só a flag novidade gravada na encomenda (snapshot); não usa stock.
    return obterBooleanoProdutoFornecedor(item?.novidade);
}

function obterNovidadeParaItemPedidoFornecedor(produtoOuItem) {
    return obterBooleanoProdutoFornecedor(produtoOuItem?.novidade);
}

function limparTemporizadorStatusFornecedor() {
    if (!fornecedorStatusTemporizador) return;
    clearTimeout(fornecedorStatusTemporizador);
    fornecedorStatusTemporizador = null;
}

function limparStatusFornecedorSeAtual(texto) {
    const el = document.getElementById('fornecedores-status');
    if (!el || el.textContent !== texto) return;
    el.textContent = '';
    el.classList.remove('status-erro', 'status-sucesso', 'status-aviso', 'status-neutro', 'status-discreto');
}

function definirStatusFornecedor(texto, erro = false, opcoes = {}) {
    const el = document.getElementById('fornecedores-status');
    if (!el) return;
    limparTemporizadorStatusFornecedor();
    el.textContent = texto || '';
    el.classList.remove('status-erro', 'status-sucesso', 'status-aviso', 'status-neutro', 'status-discreto');
    if (!texto) return;
    el.classList.add(erro ? 'status-erro' : 'status-sucesso');

    const temporario = opcoes.temporario !== false;
    if (!erro && temporario) {
        const textoAtual = String(texto || '');
        fornecedorStatusTemporizador = window.setTimeout(function () {
            fornecedorStatusTemporizador = null;
            limparStatusFornecedorSeAtual(textoAtual);
        }, FORNECEDOR_STATUS_TEMPO_MS);
    }
}

function prepararContextoProdutoFornecedor() {
    mapasClient = fornecedoresClient;
    mapasProdutos = fornecedorProdutos;
}

function normalizarMapa(texto) {
    return String(texto || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
}

function valorBooleanoMapa(valor) {
    return obterBooleanoProdutoFornecedor(valor);
}

function normalizarImagensMapa(imagens) {
    if (!imagens) return [];
    let lista = imagens;
    if (typeof imagens === "string") {
        try {
            lista = JSON.parse(imagens);
        } catch (_) {
            lista = imagens.split(/[\n,;]+/);
        }
    }
    if (!Array.isArray(lista)) return [];
    return lista
        .map((item) => {
            if (typeof item === "string") return item.trim();
            if (item && typeof item === "object") return String(item.url || item.secure_url || item.src || "").trim();
            return String(item || "").trim();
        })
        .filter(Boolean);
}

function normalizarProdutoMapa(produto) {
    const normalizado = {
        id: produto.id,
        referencia: produto.referencia || "",
        lego: produto.lego || "",
        sku: produto.sku || "",
        nome: produto.nome || "",
        preco: Number(produto.preco || 0),
        preco_compra: Number(produto.preco_compra || 0),
        top: produto.top || "",
        arquivado: valorBooleanoMapa(produto.arquivado),
        descontinuado: valorBooleanoMapa(produto.descontinuado),
        novidade: valorBooleanoMapa(produto.novidade),
        personalizada: valorBooleanoMapa(produto.personalizada),
        peso: Number(produto.peso || 10),
        tema: produto.tema || "",
        subtema: produto.subtema || "",
        stock: Number.isFinite(Number(produto.stock)) ? Math.floor(Number(produto.stock)) : 0,
        unidades_por_embalagem: Math.max(1, Number.isFinite(Number(produto.unidades_por_embalagem)) ? Math.floor(Number(produto.unidades_por_embalagem)) : 1),
        ativo: produto.ativo !== false,
        imagens: normalizarImagensMapa(produto.imagens),
        observacoes: produto.observacoes || "",
        notas_gestao: produto.notas_gestao || "",
        // Preço manual do Todocoleccion (null = usar a regra), quando a lista o traz. Sem isto a ficha mostrava a regra e a edição abria vazia,
        // e gravar de novo apagava o preço.
        ...(produto.preco_todocoleccion !== undefined ? { preco_todocoleccion: produto.preco_todocoleccion } : {}),
        fornecedores: produto.fornecedores || {}
    };
    normalizado.pesquisa = normalizarMapa([
        normalizado.nome,
        normalizado.referencia,
        normalizado.sku,
        normalizado.tema,
        normalizado.subtema
    ].join(" "));
    return normalizado;
}

function gerarSkuProduto(nomeProduto, produtosExistentes = []) {
    const base = String(nomeProduto || "PROD")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "")
        .slice(0, 6) || "PROD";
    const usados = new Set((produtosExistentes || []).map((produto) => String(produto?.sku || "").toUpperCase()));
    let indice = 1;
    let sku = base;
    while (usados.has(sku)) {
        indice += 1;
        sku = `${base}${indice}`;
    }
    return sku;
}

function definirStatusMapa(texto, erro = false) {
    definirStatusFornecedor(texto, erro);
}

function sincronizarEstadoImportacaoMapa() {
    fornecedorProdutos = mapasProdutos;
}

function atualizarResultadosMapa() {
    sincronizarEstadoImportacaoMapa();
    renderizarResultadosFornecedor();
    renderizarSelecionadosFornecedor();
    renderizarPedidosFornecedores();
}

function carregarSelecaoFornecedor() {
    try {
        const dados = JSON.parse(localStorage.getItem(FORNECEDORES_SELECAO_KEY) || '[]');
        return Array.isArray(dados) ? dados : [];
    } catch (_) {
        return [];
    }
}

function guardarSelecaoFornecedor() {
    localStorage.setItem(FORNECEDORES_SELECAO_KEY, JSON.stringify(fornecedorSelecao));
}

function capturarScrollFornecedor() {
    const alvos = [
        document.scrollingElement || document.documentElement,
        document.getElementById("fornecedor-resultados"),
        document.getElementById("fornecedor-selecionados"),
    ].filter(Boolean);

    return alvos.map((elemento) => ({
        elemento,
        top: elemento.scrollTop,
        left: elemento.scrollLeft,
    }));
}

function restaurarScrollFornecedor(posicoes) {
    if (!Array.isArray(posicoes) || !posicoes.length) return;
    const restaurar = () => {
        posicoes.forEach(({ elemento, top, left }) => {
            if (!elemento) return;
            elemento.scrollTop = top;
            elemento.scrollLeft = left;
        });
    };
    restaurar();
    requestAnimationFrame(restaurar);
}

function executarPreservandoScrollFornecedor(callback) {
    const posicoes = capturarScrollFornecedor();
    callback();
    restaurarScrollFornecedor(posicoes);
}

function carregarPedidosFornecedores() {
    try {
        const dados = JSON.parse(localStorage.getItem(FORNECEDORES_STORAGE_KEY) || '[]');
        return Array.isArray(dados) ? dados : [];
    } catch (_) {
        return [];
    }
}

function guardarPedidosFornecedores() {
    localStorage.setItem(FORNECEDORES_STORAGE_KEY, JSON.stringify(fornecedorPedidos));
}

function normalizarFichaFornecedor(ficha, indice = 0) {
    const nome = String(ficha?.nome || ficha?.fornecedor || "").trim();
    if (!nome) return null;
    return {
        id: String(ficha?.id || normalizarChaveFornecedor(nome) || `fornecedor-${indice}`),
        nome,
        contacto: String(ficha?.contacto || ficha?.link || ""),
        notas: String(ficha?.notas || ""),
        ativo: ficha?.ativo !== false
    };
}

function obterChaveCanonicaFichaFornecedor(nome) {
    return normalizarChaveFornecedor(nome);
}

function obterCamposProdutoFornecedor() {
    return fornecedorFichas
        .filter(ficha => ficha.ativo !== false)
        .map(ficha => ({
            chave: normalizarChaveFornecedor(ficha.nome),
            rotulo: ficha.nome
        }))
        .filter(campo => campo.chave && campo.rotulo);
}

function combinarFichasFornecedoresComPadrao(fichas = []) {
    const mapa = new Map();

    FORNECEDORES_FICHAS_PADRAO
        .map(normalizarFichaFornecedor)
        .filter(Boolean)
        .forEach(ficha => mapa.set(obterChaveCanonicaFichaFornecedor(ficha.nome), ficha));

    fichas
        .map(normalizarFichaFornecedor)
        .filter(Boolean)
        .forEach(ficha => {
            const chave = obterChaveCanonicaFichaFornecedor(ficha.nome);
            const padrao = mapa.get(chave);
            mapa.set(chave, {
                ...(padrao || {}),
                ...ficha,
                id: ficha.id || padrao?.id
            });
        });

    return [...mapa.values()];
}

function carregarFichasFornecedores() {
    try {
        const dados = JSON.parse(localStorage.getItem(FORNECEDORES_FICHAS_KEY) || "[]");
        const fichas = Array.isArray(dados)
            ? dados.map(normalizarFichaFornecedor).filter(Boolean)
            : [];
        return combinarFichasFornecedoresComPadrao(fichas);
    } catch (_) {
        return combinarFichasFornecedoresComPadrao([]);
    }
}

function guardarFichasFornecedoresLocal() {
    localStorage.setItem(FORNECEDORES_FICHAS_KEY, JSON.stringify(fornecedorFichas));
}

async function carregarFichasFornecedoresRemotas() {
    if (!fornecedoresClient) return;
    try {
        const { data, error } = await fornecedoresClient
            .from("fornecedores_admin")
            .select("id,nome,contacto,notas,ativo")
            .order("nome", { ascending: true });
        if (error) throw error;
        const fichas = (data || []).map(normalizarFichaFornecedor).filter(Boolean);
        if (fichas.length) {
            fornecedorFichas = combinarFichasFornecedoresComPadrao(fichas);
            guardarFichasFornecedoresLocal();
        }
    } catch (error) {
        console.warn("Fichas de fornecedores indisponiveis no Supabase; a usar copia local.", error);
    }
}

function obterFichaFornecedorPorId(id) {
    return fornecedorFichas.find(ficha => String(ficha.id) === String(id));
}

function obterFichaFornecedorPorNome(nome) {
    const alvo = normalizarChaveFornecedor(nome);
    return fornecedorFichas.find(ficha => normalizarChaveFornecedor(ficha.nome) === alvo);
}

// Preparar encomenda: o fornecedor escolhido em "Encomendar a" e as linhas de filtro de marcação
// (fornecedor + marcação) ficam guardados, para não se perderem ao sair e voltar à página (tal como as quantidades).
const CHAVE_FILTROS_PREPARAR_FORNECEDOR = "fp-fornecedor-preparar-filtros";
let filtrosPrepararFornecedorRestaurados = false;

function lerFiltrosPrepararFornecedorGuardados() {
    try {
        const dados = JSON.parse(localStorage.getItem(CHAVE_FILTROS_PREPARAR_FORNECEDOR) || "null");
        if (!dados || typeof dados !== "object") return null;
        const filtros = Array.isArray(dados.filtros)
            ? dados.filtros
                .filter(filtro => filtro && typeof filtro === "object")
                .map(filtro => ({ fornecedor: String(filtro.fornecedor || "mesmo"), marcacao: String(filtro.marcacao || "todos") }))
            : [];
        return { fornecedor: String(dados.fornecedor || ""), filtros };
    } catch (erro) {
        return null;
    }
}

function guardarFiltrosPrepararFornecedor() {
    // Antes de repor o que estava guardado não se grava nada (senão os valores por defeito apagavam o guardado).
    if (!filtrosPrepararFornecedorRestaurados) return;
    try {
        localStorage.setItem(CHAVE_FILTROS_PREPARAR_FORNECEDOR, JSON.stringify({
            fornecedor: document.getElementById("fornecedor-nome")?.value || "",
            filtros: obterFiltrosMarcacaoFornecedor(true)
        }));
    } catch (erro) { /* sem armazenamento */ }
}

function obterOpcoesMarcacaoFornecedor() {
    return [
        { valor: "todos", texto: "Todos" },
        { valor: "os", texto: "OS" },
        { valor: "ex", texto: "EX" },
        { valor: "os-ou-ex", texto: "OS ou EX" },
        { valor: "disponivel", texto: "Sem OS nem EX" },
        { valor: "sem-os", texto: "Todas menos OS" },
    ];
}

function obterFiltrosMarcacaoFornecedor(incluirNeutros = true) {
    const linhas = Array.from(document.querySelectorAll(
        "#fornecedor-filtros-marcacao .fornecedor-filtro-marcacao-linha, #fornecedor-filtros-marcacao-extra .fornecedor-filtro-marcacao-linha"
    ));
    const filtros = linhas.map(linha => ({
        fornecedor: linha.querySelector(".fornecedor-filtro-marcacao-fornecedor-linha")?.value || "mesmo",
        marcacao: linha.querySelector(".fornecedor-filtro-marcacao-estado-linha")?.value || "todos"
    }));

    if (!filtros.length) {
        const fornecedor = document.getElementById("fornecedor-filtro-marcacao-fornecedor")?.value || "mesmo";
        const marcacao = document.getElementById("fornecedor-filtro-marcacao")?.value || "disponivel";
        filtros.push({ fornecedor, marcacao });
    }

    const normalizados = filtros.map(filtro => ({
        fornecedor: filtro.fornecedor || "mesmo",
        marcacao: filtro.marcacao || "todos"
    }));
    return incluirNeutros ? normalizados : normalizados.filter(filtro => filtro.marcacao !== "todos");
}

function criarSelectFiltroMarcacaoFornecedor(valorAtual) {
    const select = document.createElement("select");
    select.className = "fornecedor-filtro-marcacao-fornecedor-linha";
    fornecedorFichas
        .filter(ficha => ficha.ativo)
        .forEach(ficha => {
            const option = document.createElement("option");
            option.value = ficha.nome;
            option.textContent = ficha.nome;
            select.appendChild(option);
        });
    const valorPadrao = select.options[0]?.value || "";
    select.value = Array.from(select.options).some(option => option.value === valorAtual) ? valorAtual : valorPadrao;
    return select;
}

function criarSelectEstadoMarcacaoFornecedor(valorAtual) {
    const select = document.createElement("select");
    select.className = "fornecedor-filtro-marcacao-estado-linha";
    obterOpcoesMarcacaoFornecedor().forEach(opcao => {
        const option = document.createElement("option");
        option.value = opcao.valor;
        option.textContent = opcao.texto;
        select.appendChild(option);
    });
    select.value = Array.from(select.options).some(option => option.value === valorAtual) ? valorAtual : "todos";
    return select;
}

const TOTAL_FORNECEDORES_EXTRA_MARCACAO = 2;

function escolherFornecedorExtraMarcacao(preferido, jaUsados = []) {
    const atual = document.getElementById("fornecedor-nome")?.value || "";
    const ativos = fornecedorFichas.filter(ficha => ficha.ativo).map(ficha => ficha.nome);
    if (preferido && preferido !== "mesmo" && ativos.includes(preferido) && !jaUsados.includes(preferido)) return preferido;
    return ativos.find(nome => nome !== atual && !jaUsados.includes(nome)) || ativos.find(nome => nome !== atual) || ativos[0] || "";
}

// Barra de cima, uma caixa por fornecedor: 1.ª = Encomendar a + Ficha + Marcação; 2.ª e 3.ª = fornecedor + marcação.
function renderizarLinhasFiltroMarcacaoFornecedor(filtros = null) {
    const caixaPrincipal = document.getElementById("fornecedor-filtros-marcacao");
    const caixaExtra = document.getElementById("fornecedor-filtros-marcacao-extra");
    if (!caixaPrincipal) return;
    const atuais = filtros || obterFiltrosMarcacaoFornecedor(true);
    const primeiro = atuais[0] || { fornecedor: "mesmo", marcacao: "disponivel" };
    const extras = atuais.slice(1).filter(filtro => filtro.fornecedor !== "mesmo");
    caixaPrincipal.replaceChildren();
    caixaExtra?.replaceChildren();

    const linha1 = document.createElement("div");
    linha1.className = "fornecedor-filtro-marcacao-linha fornecedor-filtro-marcacao-linha-simples";
    const escondido = document.createElement("input");
    escondido.type = "hidden";
    escondido.className = "fornecedor-filtro-marcacao-fornecedor-linha";
    escondido.value = "mesmo";
    const grupo1 = document.createElement("label");
    grupo1.className = "fornecedor-controle-filtro-compacto";
    grupo1.textContent = "Marcação";
    grupo1.appendChild(criarSelectEstadoMarcacaoFornecedor(primeiro.marcacao));
    linha1.append(escondido, grupo1);
    caixaPrincipal.appendChild(linha1);

    const usados = [];
    for (let indice = 0; indice < TOTAL_FORNECEDORES_EXTRA_MARCACAO; indice += 1) {
        const filtro = extras[indice] || { fornecedor: "", marcacao: "todos" };
        const nomeFornecedor = escolherFornecedorExtraMarcacao(filtro.fornecedor, usados);
        usados.push(nomeFornecedor);
        const ordem = `${indice + 2}.º fornecedor`;
        const linha = document.createElement("div");
        linha.className = "fornecedor-filtro-marcacao-linha fornecedor-filtro-marcacao-segundo";
        const grupo = document.createElement("label");
        grupo.className = "fornecedor-controle-filtro-compacto";
        grupo.textContent = ordem;
        const par = document.createElement("span");
        par.className = "fornecedor-segundo-par";
        const selFornecedor = criarSelectFiltroMarcacaoFornecedor(nomeFornecedor);
        selFornecedor.title = ordem;
        const selEstado = criarSelectEstadoMarcacaoFornecedor(filtro.marcacao);
        selEstado.title = `Marcação no ${ordem}`;
        par.append(selFornecedor, selEstado);
        grupo.appendChild(par);
        linha.appendChild(grupo);
        linha.classList.add("fornecedor-caixa-fornecedor");
        (caixaExtra || caixaPrincipal).appendChild(linha);
    }
    guardarFiltrosPrepararFornecedor();
}

function adicionarLinhaFiltroMarcacaoFornecedor() {
    renderizarLinhasFiltroMarcacaoFornecedor();
}

function ligarFiltrosMarcacaoFornecedor() {
    const ligarCaixa = caixa => {
        if (!caixa) return;
        caixa.addEventListener("change", () => {
            filtrosPrepararFornecedorRestaurados = true;
            guardarFiltrosPrepararFornecedor();
            agendarRenderizacaoResultadosFornecedor();
        });
        caixa.addEventListener("click", evento => {
            const botao = evento.target.closest(".fornecedor-btn-remover-filtro-marcacao");
            if (!botao) return;
            const linha = botao.closest(".fornecedor-filtro-marcacao-linha");
            const totalLinhas = document.querySelectorAll(
                "#fornecedor-filtros-marcacao .fornecedor-filtro-marcacao-linha, #fornecedor-filtros-marcacao-extra .fornecedor-filtro-marcacao-linha"
            ).length;
            if (!linha || totalLinhas <= 1) return;
            linha.remove();
            filtrosPrepararFornecedorRestaurados = true;
            renderizarLinhasFiltroMarcacaoFornecedor(obterFiltrosMarcacaoFornecedor(true));
            agendarRenderizacaoResultadosFornecedor();
        });
    };
    ligarCaixa(document.getElementById("fornecedor-filtros-marcacao"));
    ligarCaixa(document.getElementById("fornecedor-filtros-marcacao-extra"));
    document.getElementById("fornecedor-nome")?.addEventListener("change", () => {
        filtrosPrepararFornecedorRestaurados = true;
        const atual = document.getElementById("fornecedor-nome")?.value || "";
        const filtros = obterFiltrosMarcacaoFornecedor(true);
        filtros.slice(1).forEach(filtro => { if (filtro.fornecedor === atual) filtro.fornecedor = ""; });
        renderizarLinhasFiltroMarcacaoFornecedor(filtros);
    });
    document.querySelector('label[for="fornecedor-filtro-marcacao-fornecedor"]')?.setAttribute("hidden", "");
    document.querySelector('label[for="fornecedor-filtro-marcacao"]')?.setAttribute("hidden", "");
}

function renderizarFornecedoresGuardados() {
    const selectPedido = document.getElementById("fornecedor-nome");
    const selectMarcacao = document.getElementById("fornecedor-filtro-marcacao-fornecedor");
    const selectFicha = document.getElementById("fornecedor-ficha-lista");
    let valorAtual = selectPedido?.value || "";
    const valorMarcacaoAtual = selectMarcacao?.value || "mesmo";
    let filtrosMarcacaoAtuais = obterFiltrosMarcacaoFornecedor(true);

    // Repor o que estava escolhido da última vez. Só se dá por reposto quando os fornecedores guardados já
    // existem na lista (as fichas podem chegar primeiro da cópia local e só depois do Supabase).
    if (!filtrosPrepararFornecedorRestaurados) {
        const guardado = lerFiltrosPrepararFornecedorGuardados();
        if (!guardado) {
            filtrosPrepararFornecedorRestaurados = true;
        } else {
            const ativos = new Set(fornecedorFichas.filter(ficha => ficha.ativo).map(ficha => ficha.nome));
            if (guardado.fornecedor) valorAtual = guardado.fornecedor;
            if (guardado.filtros.length) filtrosMarcacaoAtuais = guardado.filtros;
            const todosExistem = (!guardado.fornecedor || ativos.has(guardado.fornecedor))
                && guardado.filtros.every(filtro => filtro.fornecedor === "mesmo" || ativos.has(filtro.fornecedor));
            if (todosExistem) filtrosPrepararFornecedorRestaurados = true;
        }
    }

    if (selectPedido) {
        selectPedido.replaceChildren();
        fornecedorFichas
            .filter(ficha => ficha.ativo)
            .forEach(ficha => {
                const option = document.createElement("option");
                option.value = ficha.nome;
                option.textContent = ficha.nome;
                selectPedido.appendChild(option);
            });
        if (valorAtual && Array.from(selectPedido.options).some(option => option.value === valorAtual)) {
            selectPedido.value = valorAtual;
        }
    }

    if (selectMarcacao) {
        selectMarcacao.replaceChildren();
        const opcaoMesma = document.createElement("option");
        opcaoMesma.value = "mesmo";
        opcaoMesma.textContent = "Fornecedor selecionado";
        selectMarcacao.appendChild(opcaoMesma);
        fornecedorFichas
            .filter(ficha => ficha.ativo)
            .forEach(ficha => {
                const option = document.createElement("option");
                option.value = ficha.nome;
                option.textContent = ficha.nome;
                selectMarcacao.appendChild(option);
            });
        if (valorMarcacaoAtual && Array.from(selectMarcacao.options).some(option => option.value === valorMarcacaoAtual)) {
            selectMarcacao.value = valorMarcacaoAtual;
        } else {
            selectMarcacao.value = "mesmo";
        }
    }

    if (selectFicha) {
        selectFicha.replaceChildren();
        fornecedorFichas.forEach(ficha => {
            const option = document.createElement("option");
            option.value = ficha.id;
            option.textContent = ficha.ativo ? ficha.nome : `${ficha.nome} (inativo)`;
            selectFicha.appendChild(option);
        });
        if (fornecedorFichas.length && !selectFicha.value) {
            selectFicha.value = fornecedorFichas[0].id;
        }
    }

    renderizarLinhasFiltroMarcacaoFornecedor(filtrosMarcacaoAtuais);
}

function preencherFormularioFichaFornecedor(ficha = null) {
    const atual = ficha || fornecedorFichas[0] || { id: "", nome: "", contacto: "", notas: "", ativo: true };
    const id = document.getElementById("fornecedor-ficha-id");
    const nome = document.getElementById("fornecedor-ficha-nome");
    const contacto = document.getElementById("fornecedor-ficha-contacto");
    const notas = document.getElementById("fornecedor-ficha-notas");
    const ativo = document.getElementById("fornecedor-ficha-ativo");
    if (id) id.value = atual.id || "";
    if (nome) nome.value = atual.nome || "";
    if (contacto) contacto.value = atual.contacto || "";
    if (notas) notas.value = atual.notas || "";
    if (ativo) ativo.checked = atual.ativo !== false;
    const apagar = document.getElementById("fornecedor-ficha-apagar");
    if (apagar) apagar.hidden = !atual.id;
}

function novaFichaFornecedor() {
    preencherFormularioFichaFornecedor({ id: "", nome: "", contacto: "", notas: "", ativo: true });
    document.getElementById("fornecedor-ficha-lista").value = "";
    document.getElementById("fornecedor-ficha-nome")?.focus();
}

function abrirModalFichaFornecedor() {
    const modal = document.getElementById("fornecedor-ficha-modal");
    if (!modal) return;
    modal.hidden = false;
    document.body.classList.add("fornecedor-ficha-modal-aberto");
    document.getElementById("fornecedor-ficha-nome")?.focus();
}

function fecharModalFichaFornecedor() {
    const modal = document.getElementById("fornecedor-ficha-modal");
    if (!modal) return;
    modal.hidden = true;
    document.body.classList.remove("fornecedor-ficha-modal-aberto");
}

function editarFornecedorSelecionado() {
    const nome = document.getElementById("fornecedor-nome")?.value || "";
    const ficha = obterFichaFornecedorPorNome(nome);
    if (ficha) {
        preencherFormularioFichaFornecedor(ficha);
        const selectFicha = document.getElementById("fornecedor-ficha-lista");
        if (selectFicha) selectFicha.value = ficha.id;
    } else {
        preencherFormularioFichaFornecedor({ id: "", nome, contacto: "", notas: "", ativo: true });
        document.getElementById("fornecedor-ficha-lista").value = "";
    }
    abrirModalFichaFornecedor();
}

async function apagarFichaFornecedor() {
    const idAtual = document.getElementById("fornecedor-ficha-id")?.value || "";
    const ficha = obterFichaFornecedorPorId(idAtual);
    if (!ficha) {
        definirStatusFornecedor("Escolha um fornecedor gravado para apagar.", true);
        return;
    }

    const confirmou = await mostrarConfirmacaoSite(
        `Apagar o fornecedor "${ficha.nome}"?\n\nIsto remove a ficha do fornecedor, mas nao apaga produtos nem encomendas ja criadas.`,
        { titulo: "Apagar fornecedor", textoConfirmar: "Apagar", textoCancelar: "Fechar" }
    );
    if (!confirmou) return;

    try {
        if (!fornecedoresClient) throw new Error("Supabase indisponivel.");
        const { error } = await fornecedoresClient
            .from("fornecedores_admin")
            .delete()
            .eq("id", ficha.id);
        if (error) throw error;
        definirStatusFornecedor("Fornecedor apagado.");
    } catch (error) {
        console.warn("Nao foi possivel apagar ficha no Supabase; removida localmente.", error);
        definirStatusFornecedor("Fornecedor removido apenas neste navegador. Verifique o Supabase se ele voltar a aparecer.", true);
    }

    fornecedorFichas = combinarFichasFornecedoresComPadrao(
        fornecedorFichas.filter(item => String(item.id) !== String(ficha.id))
    );
    guardarFichasFornecedoresLocal();
    renderizarFornecedoresGuardados();
    preencherFormularioFichaFornecedor();
    fecharModalFichaFornecedor();
    renderizarResultadosFornecedor();
}

async function guardarFichaFornecedor(evento) {
    evento.preventDefault();
    const idAtual = document.getElementById("fornecedor-ficha-id")?.value || "";
    const nome = document.getElementById("fornecedor-ficha-nome")?.value.trim() || "";
    const contacto = document.getElementById("fornecedor-ficha-contacto")?.value.trim() || "";
    const notas = document.getElementById("fornecedor-ficha-notas")?.value.trim() || "";
    const ativo = document.getElementById("fornecedor-ficha-ativo")?.checked !== false;
    if (!nome) {
        definirStatusFornecedor("Indique o nome do fornecedor.", true);
        return;
    }

    const duplicado = fornecedorFichas.some(ficha =>
        String(ficha.id) !== String(idAtual)
        && obterChaveCanonicaFichaFornecedor(ficha.nome) === obterChaveCanonicaFichaFornecedor(nome)
    );
    if (duplicado) {
        definirStatusFornecedor("Ja existe uma ficha com esse fornecedor.", true);
        return;
    }

    const ficha = normalizarFichaFornecedor({ id: idAtual || normalizarChaveFornecedor(nome), nome, contacto, notas, ativo });
    try {
        const { data, error } = await fornecedoresClient
            .from("fornecedores_admin")
            .upsert(ficha, { onConflict: "id" })
            .select("id,nome,contacto,notas,ativo")
            .single();
        if (!error && data) {
            const guardada = normalizarFichaFornecedor(data);
            fornecedorFichas = fornecedorFichas.filter(item => item.id !== guardada.id);
            fornecedorFichas.push(guardada);
        } else {
            throw error;
        }
    } catch (error) {
        console.warn("Nao foi possivel gravar ficha no Supabase; gravada localmente.", error);
        fornecedorFichas = fornecedorFichas.filter(item => item.id !== ficha.id);
        fornecedorFichas.push(ficha);
        definirStatusFornecedor("Fornecedor gravado apenas neste navegador. Execute o SQL de fornecedores para gravar no Supabase.", true);
    }

    fornecedorFichas = combinarFichasFornecedoresComPadrao(fornecedorFichas);
    guardarFichasFornecedoresLocal();
    renderizarFornecedoresGuardados();
    preencherFormularioFichaFornecedor(obterFichaFornecedorPorId(ficha.id) || ficha);
    if (document.getElementById("fornecedor-nome")) {
        document.getElementById("fornecedor-nome").value = nome;
        renderizarResultadosFornecedor();
    }
    if (!document.getElementById("fornecedores-status")?.textContent) {
        definirStatusFornecedor("Fornecedor gravado.");
    }
    fecharModalFichaFornecedor();
}

function obterTextoCodigoPedidoFornecedor(pedido) {
    const codigo = String(pedido?.codigo || "").trim();
    return codigo || "Sem código";
}

function normalizarPedidoFornecedor(pedido) {
    if (!pedido) return null;
    return {
        id: String(pedido.id || pedido.codigo || Date.now()),
        codigo: String(pedido.codigo || '').trim(),
        fornecedor: pedido.fornecedor || '',
        referencia: pedido.referencia || '',
        estado: pedido.estado || 'A preparar',
        criado_em: pedido.criado_em || new Date().toISOString(),
        atualizado_em: pedido.atualizado_em || pedido.criado_em || new Date().toISOString(),
        data_encomendada: pedido.data_encomendada || null,
        data_caixote_recebido: pedido.data_caixote_recebido || null,
        custos: pedido.custos && typeof pedido.custos === 'object' ? pedido.custos : null,
        historico: pedido.historico === true,
        itens: consolidarItensPedidoFornecedor(
            Array.isArray(pedido.itens) ? pedido.itens.map(normalizarItemPedidoFornecedor).filter(Boolean) : []
        )
    };
}

/** Data a mostrar na lista: momento «Encomendada», senão criação. Nunca atualizado_em. */
function obterDataExibicaoPedidoFornecedor(pedido) {
    if (pedido?.data_encomendada) return pedido.data_encomendada;
    if (estadoPedidoFornecedorEhEncomendada(pedido?.estado) || estadoPedidoFornecedorEhRecebida(pedido?.estado)) {
        return pedido?.data_encomendada || pedido?.criado_em || "";
    }
    return pedido?.criado_em || "";
}

function normalizarItemPedidoFornecedor(item) {
    if (!item) return null;
    const quantidade = Math.max(0, Math.floor(Number(item.quantidade || 0)));
    const quantidadeOriginal = Math.max(
        quantidade,
        Math.floor(Number(item.quantidade_original ?? item.quantidade_inicial ?? quantidade) || quantidade)
    );
    const estadoFornecedor = String(item.estado_fornecedor || "").trim();
    const ignoradoLista = itemPedidoIgnoradoListaFornecedor(item);
    const marcadoEx = Boolean(item.marcado_ex) || estadoFornecedor.toUpperCase() === "EX";
    // "Não comprar" tem 0 a receber por escolha, não por falta: nunca conta como OS.
    const naoComprar = itemPedidoNaoComprarFornecedor(item);
    const faltaOs = marcadoEx || ignoradoLista || naoComprar
        ? 0
        : Math.max(0, Math.floor(Number(item.falta_os || Math.max(0, quantidadeOriginal - quantidade)) || 0));
    const precoCusto = Number(item.preco_custo ?? item.custo ?? item.preco_compra ?? item.preco_fornecedor ?? item.preco ?? 0);
    const moedaPrecoCusto = String(item.preco_custo_moeda || "").trim().toUpperCase() === "USD" || item.preco_custo_provisorio
        ? "USD"
        : "EUR";
    return {
        ...item,
        quantidade,
        quantidade_original: quantidadeOriginal,
        falta_os: faltaOs,
        data_os: item.data_os || null,
        data_recebida: item.data_recebida || item.recebido_em || null,
        preco_custo: Number.isFinite(precoCusto) ? Math.max(0, precoCusto) : 0,
        estado_fornecedor: ignoradoLista ? 'IGNORADO_LISTA' : (estadoFornecedor || (faltaOs > 0 ? 'OS' : '')),
        marcado_ex: marcadoEx,
        origem_ajuste: ignoradoLista ? 'ignorado-lista' : (item.origem_ajuste || ''),
        data_origem_ajuste: item.data_origem_ajuste || null,
        preco_custo_moeda: moedaPrecoCusto,
        preco_custo_provisorio: moedaPrecoCusto === "USD"
    };
}

function obterChaveItemPedidoFornecedor(item) {
    const id = String(item?.id || '').trim();
    if (id) return `id:${id}`;
    const sku = String(item?.sku || '').trim().toLowerCase();
    if (sku) return `sku:${sku}`;
    const referencia = String(item?.referencia || '').trim().toLowerCase();
    if (referencia) return `ref:${referencia}`;
    const nome = normalizarFornecedor(item?.nome);
    if (nome) return `nome:${nome}`;
    return '';
}

function itensPedidoFornecedorCorrespondem(itemA, itemB) {
    if (!itemA || !itemB) return false;
    const idA = String(itemA.id || "").trim();
    const idB = String(itemB.id || "").trim();
    if (idA && idB) return idA === idB;

    const skuA = normalizarSkuFornecedor(itemA.sku);
    const skuB = normalizarSkuFornecedor(itemB.sku);
    if (skuA && skuB) return skuA === skuB;

    const produtosReferencia = obterProdutosPorReferenciaFornecedor(itemA.referencia);
    if (produtosReferencia.length > 1) return false;

    return correspondeReferenciaListaFornecedor(itemA.referencia, itemB.referencia);
}

function obterProdutosPorReferenciaFornecedor(referencia, listaProdutos = fornecedorProdutos) {
    const referenciaNormalizada = normalizarReferenciaListaFornecedor(referencia);
    if (!referenciaNormalizada) return [];
    return (listaProdutos || []).filter(produto =>
        correspondeReferenciaListaFornecedor(produto?.referencia, referencia)
    );
}

function validarReferenciasItensFornecedor(itens, opcoes = {}) {
    const avisos = [];
    const verificarCatalogo = opcoes.catalogo !== false;
    const refsNaLista = new Map();

    (itens || []).forEach(item => {
        const nome = String(item?.nome || "Produto sem nome").trim();
        const referencia = String(item?.referencia || "").trim();
        const chave = normalizarReferenciaListaFornecedor(referencia);
        if (!chave) {
            avisos.push(`${nome}: sem Ref.`);
            return;
        }
        if (!refsNaLista.has(chave)) {
            refsNaLista.set(chave, { referencia, itens: [] });
        }
        refsNaLista.get(chave).itens.push(item);
    });

    refsNaLista.forEach(({ referencia, itens }) => {
        const nomes = itens.map(item => String(item?.nome || "Produto sem nome").trim());
        const unicos = [...new Set(nomes)];
        const todosComId = itens.every(item => Boolean(obterIdProdutoItemFornecedor(item)));
        if (verificarCatalogo) {
            const produtos = obterProdutosPorReferenciaFornecedor(referencia);
            if (!produtos.length && !todosComId) {
                avisos.push(`${referencia}: nao existe no catalogo`);
                return;
            }
            if (produtos.length > 1 && !todosComId) {
                avisos.push(`${referencia}: Ref. partilhada por ${produtos.length} fichas (${unicos.slice(0, 4).join(", ")})`);
                return;
            }
        }
        if (unicos.length > 1 && !todosComId) {
            avisos.push(`${referencia}: repetida na selecao (${unicos.slice(0, 4).join(", ")})`);
        }
    });

    return avisos;
}

function confirmarFornecedorNoSite(opcoes = {}) {
    return new Promise(resolve => {
        document.getElementById("fornecedor-confirmacao-modal")?.remove();

        const modal = document.createElement("div");
        modal.id = "fornecedor-confirmacao-modal";
        modal.className = "fornecedor-confirmacao-modal";
        modal.setAttribute("role", "dialog");
        modal.setAttribute("aria-modal", "true");
        modal.setAttribute("aria-labelledby", "fornecedor-confirmacao-titulo");

        const dialog = criarElementoPedidoFornecedor("div", "fornecedor-confirmacao-dialog");
        const titulo = criarElementoPedidoFornecedor("h3", "", opcoes.titulo || "Confirmar");
        titulo.id = "fornecedor-confirmacao-titulo";
        const texto = criarElementoPedidoFornecedor("p", "", opcoes.texto || "");
        const lista = criarElementoPedidoFornecedor("ul", "fornecedor-confirmacao-lista");
        (opcoes.itens || []).slice(0, 8).forEach(item => {
            lista.appendChild(criarElementoPedidoFornecedor("li", "", item));
        });
        if ((opcoes.itens || []).length > 8) {
            lista.appendChild(criarElementoPedidoFornecedor("li", "", `... e mais ${opcoes.itens.length - 8}`));
        }

        const acoes = criarElementoPedidoFornecedor("div", "fornecedor-confirmacao-acoes");
        const cancelar = criarElementoPedidoFornecedor("button", "wallapop-botao", opcoes.textoCancelar || "Fechar");
        cancelar.type = "button";
        const confirmar = criarElementoPedidoFornecedor("button", "wallapop-botao wallapop-botao-destaque", opcoes.textoConfirmar || "Continuar");
        confirmar.type = "button";

        const fechar = valor => {
            modal.remove();
            document.body.classList.remove("fornecedor-confirmacao-modal-aberto");
            resolve(valor);
        };

        cancelar.addEventListener("click", () => fechar(false));
        confirmar.addEventListener("click", () => fechar(true));
        modal.addEventListener("click", evento => {
            if (evento.target === modal) fechar(opcoes.apenasConfirmar ? true : false);
        });
        modal.addEventListener("keydown", evento => {
            if (evento.key === "Escape") fechar(opcoes.apenasConfirmar ? true : false);
        });

        if (!opcoes.apenasConfirmar) acoes.appendChild(cancelar);
        acoes.appendChild(confirmar);
        dialog.append(titulo, texto);
        if ((opcoes.itens || []).length) dialog.appendChild(lista);
        dialog.appendChild(acoes);
        modal.appendChild(dialog);
        document.body.appendChild(modal);
        document.body.classList.add("fornecedor-confirmacao-modal-aberto");
        confirmar.focus();
    });
}

async function confirmarReferenciasItensFornecedor(itens, contexto = "continuar") {
    const avisos = validarReferenciasItensFornecedor(itens);
    if (!avisos.length) return true;
    return confirmarFornecedorNoSite({
        titulo: "Referencias partilhadas",
        texto: `Antes de ${contexto}, confirma se estas referencias vêm mesmo com várias figuras diferentes.`,
        itens: avisos,
        textoCancelar: "Rever",
        textoConfirmar: "Continuar"
    });
}

function itemPedidoCorrespondeProdutoFornecedor(item, produto) {
    return produtoCorrespondeItemPedidoFornecedor(produto, item);
}

function obterIdProdutoItemFornecedor(item) {
    return String(item?.id_produto || item?.produto_id || item?.id || "").trim();
}

function produtoCorrespondeItemPedidoFornecedor(produto, item) {
    if (!produto || !item) return false;

    const produtoId = String(produto.id || "").trim();
    const itemId = obterIdProdutoItemFornecedor(item);
    if (produtoId && itemId && produtoId === itemId) return true;

    const produtoSku = normalizarSkuFornecedor(produto.sku);
    const itemSku = normalizarSkuFornecedor(item.sku);
    if (produtoSku && itemSku && produtoSku === itemSku) return true;

    const produtoRef = normalizarReferenciaListaFornecedor(produto.referencia);
    if (["PERSONALIZADO", "PERSONALIZADA", "CUSTOM"].includes(produtoRef)) return false;
    return correspondeReferenciaListaFornecedor(item.referencia, produto.referencia);
}

function corrigirItemPedidoComCatalogoFornecedor(item) {
    if (!item) return item;
    const produtos = obterProdutosPorReferenciaFornecedor(item.referencia);
    if (produtos.length !== 1) return item;
    const produto = produtos[0];
    return {
        ...item,
        id: String(produto.id || item.id || ""),
        nome: String(produto.nome || item.nome || ""),
        sku: String(produto.sku || item.sku || ""),
        referencia: String(produto.referencia || item.referencia || ""),
        tema: String(produto.tema || item.tema || ""),
        subtema: String(produto.subtema || item.subtema || ""),
        imagens: Array.isArray(produto.imagens) && produto.imagens.length ? produto.imagens : item.imagens
    };
}

function encontrarItemPedidoFornecedor(itens, selecionado) {
    if (!selecionado) return null;
    return (itens || []).find(item => itensPedidoFornecedorCorrespondem(item, selecionado)) || null;
}

function fundirItemPedidoFornecedor(destino, origem) {
    if (!destino || !origem) return destino;
    const quantidadeOrigem = Math.max(0, Math.floor(Number(origem.quantidade || 0)));
    const quantidadeOriginalOrigem = Math.max(
        quantidadeOrigem,
        Math.floor(Number(origem.quantidade_original || origem.quantidade || 0))
    );
    destino.quantidade = Math.max(0, Math.floor(Number(destino.quantidade || 0))) + quantidadeOrigem;
    destino.quantidade_original = Math.max(0, Math.floor(Number(destino.quantidade_original || destino.quantidade || 0))) + quantidadeOriginalOrigem;
    destino.recebido = Math.max(0, Math.floor(Number(destino.recebido || 0))) + Math.max(0, Math.floor(Number(origem.recebido || 0)));
    destino.falta_os = Math.max(0, Math.floor(Number(destino.falta_os || 0))) + Math.max(0, Math.floor(Number(origem.falta_os || 0)));
    if (!destino.id && origem.id) destino.id = String(origem.id);
    if (!destino.sku && origem.sku) destino.sku = String(origem.sku);
    if (!destino.referencia && origem.referencia) destino.referencia = String(origem.referencia);
    if (!destino.nome && origem.nome) destino.nome = String(origem.nome);
    const precoCusto = Math.max(0, Number(origem.preco_custo ?? origem.preco ?? 0) || 0);
    if (precoCusto > 0) {
        destino.preco_custo = precoCusto;
        destino.preco = precoCusto;
        destino.preco_custo_moeda = obterMoedaPrecoCustoItemFornecedor(origem);
        destino.preco_custo_provisorio = destino.preco_custo_moeda === "USD";
    }
    if (!destino.origem_ajuste && origem.origem_ajuste) {
        destino.origem_ajuste = origem.origem_ajuste;
    }
    if (!destino.data_origem_ajuste && origem.data_origem_ajuste) {
        destino.data_origem_ajuste = origem.data_origem_ajuste;
    }
    return destino;
}

function consolidarItensPedidoFornecedor(itens) {
    const consolidados = [];
    (itens || []).forEach(item => {
        const serializado = corrigirItemPedidoComCatalogoFornecedor(serializarItemPedidoFornecedor(item));
        if (!serializado) return;
        const existente = consolidados.find(atual => itensPedidoFornecedorCorrespondem(atual, serializado));
        if (!existente) {
            consolidados.push({ ...serializado });
            return;
        }
        fundirItemPedidoFornecedor(existente, serializado);
        Object.assign(existente, corrigirItemPedidoComCatalogoFornecedor(existente));
    });
    return consolidados;
}

function serializarItemPedidoFornecedor(item) {
    const normalizado = normalizarItemPedidoFornecedor(item);
    if (!normalizado) return null;
    const precoCusto = Math.max(0, Number(normalizado.preco_custo || 0) || 0);
    const imagens = Array.isArray(normalizado.imagens)
        ? normalizado.imagens.map(valor => String(valor || '').trim()).filter(Boolean).slice(0, 5)
        : [];
    return {
        id: String(normalizado.id || ''),
        nome: String(normalizado.nome || ''),
        sku: String(normalizado.sku || ''),
        referencia: String(normalizado.referencia || ''),
        tema: String(normalizado.tema || ''),
        subtema: String(normalizado.subtema || ''),
        quantidade: Math.max(0, Math.floor(Number(normalizado.quantidade || 0))),
        quantidade_original: Math.max(0, Math.floor(Number(normalizado.quantidade_original || normalizado.quantidade || 0))),
        falta_os: Math.max(0, Math.floor(Number(normalizado.falta_os || 0))),
        data_os: normalizado.data_os || null,
        data_recebida: normalizado.data_recebida || null,
        estado_fornecedor: String(normalizado.estado_fornecedor || ''),
        origem_ajuste: String(normalizado.origem_ajuste || ''),
        data_origem_ajuste: normalizado.data_origem_ajuste || null,
        recebido: Math.max(0, Math.floor(Number(normalizado.recebido || 0))),
        novidade: obterBooleanoProdutoFornecedor(normalizado.novidade),
        stock_no_momento: (() => {
            if (Object.prototype.hasOwnProperty.call(normalizado, "stock_no_momento")
                && normalizado.stock_no_momento !== null
                && normalizado.stock_no_momento !== undefined) {
                const valor = Number(normalizado.stock_no_momento);
                return Number.isFinite(valor) ? Math.floor(valor) : 0;
            }
            return 0;
        })(),
        preco_custo: precoCusto,
        preco: precoCusto,
        preco_custo_moeda: normalizado.preco_custo_provisorio ? "USD" : "EUR",
        preco_custo_provisorio: Boolean(normalizado.preco_custo_provisorio),
        // Preço original da lista do fornecedor (USD): permite recalcular o custo ao voltar a gravar.
        ...(Number(normalizado.preco_lista_usd) > 0 ? { preco_lista_usd: Number(normalizado.preco_lista_usd) } : {}),
        ...(Number(normalizado.preco_estimado_eur) > 0 ? { preco_estimado_eur: Number(normalizado.preco_estimado_eur) } : {}),
        ...(normalizado.custo_eur_confirmado === true ? { custo_eur_confirmado: true } : {}),
        ...(normalizado.conjunto_extra === true ? { conjunto_extra: true } : {}),
        // EX: marca e preço do fornecedor (base sem o extra + extra por unidade em USD), para colar
        // a lista EX outra vez não somar o extra duas vezes.
        ...(normalizado.marcado_ex === true ? { marcado_ex: true } : {}),
        ...(normalizado.preco_base_ex !== undefined && normalizado.preco_base_ex !== null && normalizado.preco_base_ex !== ""
            && Number.isFinite(Number(normalizado.preco_base_ex)) ? { preco_base_ex: Number(normalizado.preco_base_ex) } : {}),
        ...(Number(normalizado.extra_ex_usd) > 0 ? { extra_ex_usd: Number(normalizado.extra_ex_usd) } : {}),
        ...(Number.isFinite(Number(normalizado.preco_custo_figura)) && normalizado.preco_custo_figura !== undefined && normalizado.preco_custo_figura !== null
            ? { preco_custo_figura: Number(normalizado.preco_custo_figura) } : {}),
        ...(Number.isFinite(Number(normalizado.preco_custo_portes)) && normalizado.preco_custo_portes !== undefined && normalizado.preco_custo_portes !== null
            ? { preco_custo_portes: Number(normalizado.preco_custo_portes) } : {}),
        imagens
    };
}

function serializarItensPedidoFornecedor(itens) {
    return (itens || []).map(serializarItemPedidoFornecedor).filter(Boolean);
}

function obterEstadosPedidoFornecedor() {
    return ['A preparar', 'Encomendada', 'Caixote recebido', 'Recebida parcialmente', 'Recebida', 'Cancelada'];
}

// A data da encomenda é o momento em que o TXT é exportado para enviar ao fornecedor (encomenda ainda "A preparar").
// Cada nova exportação nesse estado atualiza a data; depois de "Encomendada" exportar já não mexe na data.
async function registarDataEncomendaNaExportacaoFornecedor(pedido) {
    if (!pedido?.id || !estadoPedidoFornecedorEhAPreparar(pedido.estado)) return;
    try {
        const agora = new Date().toISOString();
        const { data, error } = await fornecedoresClient.rpc('definir_data_encomendada_fornecedor_admin', {
            p_id: String(pedido.id),
            p_data: agora
        });
        if (error) throw error;
        const guardada = data?.data_encomendada || agora;
        fornecedorPedidos = fornecedorPedidos.map(item => String(item.id) === String(pedido.id) ? { ...item, data_encomendada: guardada } : item);
        guardarPedidosFornecedores();
        renderizarPedidosFornecedores();
        definirStatusFornecedor(`TXT da encomenda ${pedido.codigo || pedido.id} exportado. Data da encomenda: ${new Date(guardada).toLocaleString('pt-PT')}.`);
    } catch (erro) {
        console.warn('Nao foi possivel gravar a data da encomenda na exportacao.', erro);
        definirStatusFornecedor(`TXT exportado, mas a data da encomenda não foi gravada: ${erro?.message || 'erro desconhecido'}`, true);
    }
}

function normalizarEstadoPedidoFornecedor(estado) {
    return normalizarFornecedor(estado || "")
        .replace(/[\s-]+/g, "_")
        .replace(/[^a-z0-9_]/g, "");
}

function estadoPedidoFornecedorEhAPreparar(estado) {
    return normalizarEstadoPedidoFornecedor(estado) === "a_preparar";
}

function estadoPedidoFornecedorEhEncomendada(estado) {
    return normalizarEstadoPedidoFornecedor(estado) === "encomendada";
}

function estadoPedidoFornecedorEhRecebida(estado) {
    const normalizado = normalizarEstadoPedidoFornecedor(estado);
    return normalizado === "recebida" || normalizado === "recebida_parcialmente";
}

function deveConfirmarHistoricoPedidoFornecedor(estadoAnterior, estadoNovo) {
    // Sempre sincroniza marcações ao passar para Encomendada / Recebida
    // (inclui reaplicar depois de A preparar → Encomendada outra vez)
    if (!(estadoPedidoFornecedorEhEncomendada(estadoNovo) || estadoPedidoFornecedorEhRecebida(estadoNovo))) {
        return false;
    }
    if (normalizarEstadoPedidoFornecedor(estadoAnterior) === normalizarEstadoPedidoFornecedor(estadoNovo)) {
        return false;
    }
    return true;
}

function passouParaEncomendadaDesdeAPreparar(estadoAnterior, estadoNovo) {
    return deveConfirmarHistoricoPedidoFornecedor(estadoAnterior, estadoNovo);
}

function pedidoFornecedorPassaFiltroEstado(pedido, filtro) {
    const filtroNormalizado = normalizarEstadoPedidoFornecedor(filtro || 'todos');
    if (!filtroNormalizado || filtroNormalizado === 'todos') return true;
    return normalizarEstadoPedidoFornecedor(pedido.estado) === filtroNormalizado;
}

function obterTextoOrigemAjustePedidoFornecedor(origemAjuste) {
    if (origemAjuste === "substituicao") return "Adicionado depois";
    if (origemAjuste === "reforco") return "Quantidade aumentada";
    if (origemAjuste === "lista-final") return "Ajustado pela lista atual";
    if (origemAjuste === "ignorado-lista") return "Ignorado na lista";
    return "";
}

function formatarDataAjustePedidoFornecedor(valor) {
    if (!valor) return "";
    const texto = String(valor).trim();
    const isoDia = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoDia) return `${isoDia[3]}/${isoDia[2]}/${isoDia[1]}`;
    const data = new Date(texto);
    if (Number.isNaN(data.getTime())) return "";
    return new Intl.DateTimeFormat("pt-PT", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
    }).format(data);
}

function obterTextoOrigemAjusteItemPedidoFornecedor(item, pedido = null) {
    const origemAjuste = String(item?.origem_ajuste || "").trim();
    if (origemAjuste === "substituicao") {
        const data = formatarDataAjustePedidoFornecedor(
            item?.data_origem_ajuste || pedido?.atualizado_em || pedido?.criado_em
        );
        return data || obterTextoOrigemAjustePedidoFornecedor(origemAjuste);
    }
    return obterTextoOrigemAjustePedidoFornecedor(origemAjuste);
}

function obterDataOsProdutoFornecedor(produto, fornecedorNome) {
    if (!produto || !fornecedorNome) return "";
    const fornecedores = obterObjetoFornecedoresProduto(produto);
    const chaveNormalizada = normalizarChaveFornecedor(fornecedorNome);
    const chave = Object.keys(fornecedores).find((atual) => normalizarChaveFornecedor(atual) === chaveNormalizada);
    if (!chave) return "";
    const marcacao = normalizarMarcacaoFornecedor(fornecedores[chave]);
    const datasOs = (marcacao.historico || [])
        .filter((evento) => ["os", "encomendada_os"].includes(String(evento?.tipo || "").toLowerCase()) && evento.data)
        .map((evento) => evento.data)
        .sort();
    return formatarDataAjustePedidoFornecedor(datasOs[datasOs.length - 1] || "");
}

// Data da marcação EX: a gravada no item ao marcar EX (data_os) ou, nas antigas, a última
// marcação "ex" no histórico do produto com este fornecedor.
function obterDataExItemPedidoFornecedor(item, produto = null, fornecedorNome = "") {
    const doItem = formatarDataAjustePedidoFornecedor(item?.data_os || "");
    if (doItem) return doItem;
    if (!produto || !fornecedorNome) return "";
    const fornecedores = obterObjetoFornecedoresProduto(produto);
    const chaveNormalizada = normalizarChaveFornecedor(fornecedorNome);
    const chave = Object.keys(fornecedores).find((atual) => normalizarChaveFornecedor(atual) === chaveNormalizada);
    if (!chave) return "";
    const datasEx = (normalizarMarcacaoFornecedor(fornecedores[chave]).historico || [])
        .filter((evento) => String(evento?.tipo || "").toLowerCase() === "ex" && evento.data)
        .map((evento) => evento.data)
        .sort();
    return formatarDataAjustePedidoFornecedor(datasEx[datasEx.length - 1] || "");
}

function obterDataOsItemPedidoFornecedor(item, produto = null, fornecedorNome = "") {
    return formatarDataAjustePedidoFornecedor(item?.data_os || "")
        || obterDataOsProdutoFornecedor(produto, fornecedorNome);
}

function escaparHtmlFornecedor(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, (caracter) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[caracter]));
}

function fundirProdutosFornecedor(produtos) {
    if (!Array.isArray(produtos) || !produtos.length) return;
    produtos.forEach(produto => {
        if (!produto) return;
        const indice = fornecedorProdutos.findIndex(item => (
            (produto.id && String(item.id) === String(produto.id))
            || (produto.sku && String(item.sku || '').trim().toUpperCase() === String(produto.sku).trim().toUpperCase())
            || (!produto.id && !produto.sku && produto.referencia && String(item.referencia || '').trim().toUpperCase() === String(produto.referencia).trim().toUpperCase())
        ));
        const produtoNormalizado = {
            ...produto,
            stock: Number.isFinite(Number(produto.stock)) ? Number(produto.stock) : 0,
            preco: Number.isFinite(Number(produto.preco)) ? Number(produto.preco) : 0,
            preco_compra: Number.isFinite(Number(produto.preco_compra)) ? Number(produto.preco_compra) : 0
        };
        produtoNormalizado._pesquisaFornecedor = {
            nome: normalizarFornecedor(produtoNormalizado.nome),
            sku: normalizarFornecedor(produtoNormalizado.sku),
            referencia: normalizarFornecedor(produtoNormalizado.referencia),
            tema: normalizarFornecedor(produtoNormalizado.tema),
            subtema: normalizarFornecedor(produtoNormalizado.subtema)
        };
        if (indice >= 0) fornecedorProdutos[indice] = { ...fornecedorProdutos[indice], ...produtoNormalizado };
        else fornecedorProdutos.push(produtoNormalizado);
    });
}

async function carregarProdutosCompletosPedidoFornecedor(pedido) {
    if (!pedido?.itens?.length) return [];

    const ids = [...new Set(pedido.itens.map(item => item.id).filter(Boolean).map(String))];
    const skus = [...new Set(pedido.itens.map(item => String(item.sku || '').trim()).filter(Boolean))];
    const referencias = [...new Set(pedido.itens.map(item => String(item.referencia || '').trim()).filter(Boolean))];
    const produtos = fornecedorProdutos.filter(produto => {
        const id = String(produto.id || '');
        const sku = String(produto.sku || '').trim();
        const referencia = String(produto.referencia || '').trim();
        return ids.includes(id) || skus.includes(sku) || referencias.includes(referencia);
    });

    const unicos = [];
    const vistos = new Set();
    produtos.forEach(produto => {
        const chave = String(produto.id || produto.sku || produto.referencia || produto.nome || '');
        if (!chave || vistos.has(chave)) return;
        vistos.add(chave);
        unicos.push(produto);
    });
    fundirProdutosFornecedor(unicos);
    return unicos;
}

async function carregarPedidosFornecedoresRemotos() {
    try {
        const { data, error } = await fornecedoresClient.rpc('listar_encomendas_fornecedores_admin');
        if (error) throw error;
        const pedidos = Array.isArray(data) ? data : [];
        fornecedorPedidos = pedidos.map(normalizarPedidoFornecedor).filter(Boolean);
        guardarPedidosFornecedores();
    } catch (error) {
        console.warn('Tabela de fornecedores indisponivel; a usar copia local.', error);
        definirStatusFornecedor('A tabela de fornecedores ainda nao esta ativa no Supabase. Execute o SQL criado.', true);
    }
}
function gerarCodigoFornecedor() {
    const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let codigo = 'F';
    const bytes = new Uint8Array(5);
    if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i += 1) {
        const valor = bytes[i] || Math.floor(Math.random() * 255);
        codigo += alfabeto[valor % alfabeto.length];
    }
    return codigo;
}

function obterImagemFornecedor(produto) {
    const imagens = produto?.imagens;
    if (Array.isArray(imagens) && imagens.length) return imagens[0];
    if (typeof imagens === 'string' && imagens.trim()) {
        try {
            const parsed = JSON.parse(imagens);
            if (Array.isArray(parsed) && parsed.length) return parsed[0];
        } catch (_) {
            const primeira = imagens.split(/\r?\n|,/).map(item => item.trim()).filter(Boolean)[0];
            if (primeira) return primeira;
        }
    }
    return FORNECEDORES_SEM_IMAGEM;
}

function obterImagemProdutoFornecedor(produto) {
    return obterImagemFornecedor(produto);
}

function imagensProdutoParaTextoFornecedor(produto) {
    const imagens = produto?.imagens;
    if (Array.isArray(imagens)) return imagens.join('\n');
    if (typeof imagens === 'string') {
        try {
            const parsed = JSON.parse(imagens);
            if (Array.isArray(parsed)) return parsed.join('\n');
        } catch (_) {
            return imagens;
        }
    }
    return '';
}

function textoParaImagensProdutoFornecedor(texto) {
    return String(texto || '')
        .split(/[\n,]+/)
        .map(url => url.trim())
        .filter(Boolean);
}

function abrirImagemFornecedorModal(url, alt) {
    const modal = document.getElementById('admin-imagem-modal');
    const foto = document.getElementById('admin-imagem-modal-foto');
    const fechar = document.getElementById('admin-imagem-modal-fechar');
    if (!modal || !foto || !url || url === FORNECEDORES_SEM_IMAGEM) return;
    foto.src = url;
    foto.alt = alt || 'Produto';
    modal.hidden = false;
    document.body.classList.add('admin-imagem-modal-aberto');
    fechar?.focus();
}

function fecharImagemFornecedorModal() {
    const modal = document.getElementById('admin-imagem-modal');
    const foto = document.getElementById('admin-imagem-modal-foto');
    if (!modal) return;
    modal.hidden = true;
    if (foto) {
        foto.removeAttribute('src');
        foto.alt = '';
    }
    document.body.classList.remove('admin-imagem-modal-aberto');
}

function criarImagemFornecedor(produto, classe = 'fornecedor-miniatura') {
    const url = obterImagemFornecedor(produto);
    const nome = produto?.nome || 'Produto';
    const temFoto = Boolean(url && url !== FORNECEDORES_SEM_IMAGEM);
    const modal = document.getElementById('admin-imagem-modal');

    if (modal) {
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.className = 'admin-encomenda-produto-foto fornecedor-produto-foto';
        botao.disabled = !temFoto;
        botao.title = temFoto ? 'Ampliar fotografia' : 'Produto sem fotografia';
        const img = document.createElement('img');
        img.className = classe;
        img.alt = nome;
        img.src = temFoto ? url : FORNECEDORES_SEM_IMAGEM;
        img.loading = 'lazy';
        img.onerror = () => {
            img.onerror = null;
            img.src = FORNECEDORES_SEM_IMAGEM;
            botao.disabled = true;
            botao.title = 'Produto sem fotografia';
        };
        if (temFoto) {
            botao.addEventListener('click', () => abrirImagemFornecedorModal(url, nome));
        }
        botao.appendChild(img);
        return botao;
    }

    const img = document.createElement('img');
    img.className = classe;
    img.alt = nome;
    img.src = url;
    img.onerror = () => {
        img.onerror = null;
        img.src = FORNECEDORES_SEM_IMAGEM;
    };
    return img;
}

function textoIdentificacaoProduto(produto) {
    return `Ref. ${produto.referencia || '-'} | SKU ${produto.sku || '-'}`;
}


function normalizarChaveFornecedor(texto) {
    return normalizarFornecedor(texto).replace(/[^a-z0-9]/g, "");
}

function obterAliasesFornecedor(nome) {
    return [nome].map(normalizarChaveFornecedor).filter(Boolean);
}

function lerValorPorAlias(objeto, aliases) {
    if (typeof objeto === "string" && objeto.trim()) {
        try {
            objeto = JSON.parse(objeto);
        } catch (_) {
            return "";
        }
    }
    if (!objeto || typeof objeto !== "object") return "";
    for (const [chave, valor] of Object.entries(objeto)) {
        const chaveNormalizada = normalizarChaveFornecedor(chave);
        if (aliases.includes(chaveNormalizada) || aliases.includes(chave)) return valor;
    }
    return "";
}

function obterValorFornecedorProduto(produto, fornecedorNome) {
    if (!produto || !fornecedorNome || fornecedorNome === "Outro") return "";
    const aliases = [
        ...obterAliasesFornecedor(fornecedorNome),
        fornecedorNome
    ].filter(Boolean);
    const fontes = [
        produto.fornecedores,
        produto.fornecedor,
        produto.mapa_fornecedores,
        produto.mapaFornecedores,
        produto.stock_fornecedores,
        produto.stockFornecedores,
        produto,
    ];

    for (const fonte of fontes) {
        const valor = lerValorPorAlias(fonte, aliases);
        if (valor !== "" && valor !== null && valor !== undefined) return valor;
    }

    return "";
}

function obterFornecedorPorChaveProduto(produto, chave) {
    return lerValorPorAlias(produto?.fornecedores, [normalizarChaveFornecedor(chave)]);
}

function formatarDataOsCurtaFornecedor(valor) {
    if (!valor) return "";
    const texto = String(valor).trim();
    const isoDia = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoDia) return `${isoDia[3]}/${isoDia[2]}/${isoDia[1]}`;
    const data = new Date(texto);
    if (Number.isNaN(data.getTime())) return "";
    const soData = new Intl.DateTimeFormat("pt-PT", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
    }).format(data);
    if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return soData;
    const hora = String(data.getHours()).padStart(2, "0");
    const minuto = String(data.getMinutes()).padStart(2, "0");
    if (hora === "00" && minuto === "00" && /T00:00:00/.test(texto)) return soData;
    return `${soData} ${hora}:${minuto}`;
}

function extrairDataOsDeTextoFornecedor(texto) {
    const valor = String(texto || "").trim();
    const iso = valor.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    const pt = valor.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
    if (pt) {
        const dia = String(pt[1]).padStart(2, "0");
        const mes = String(pt[2]).padStart(2, "0");
        return `${pt[3]}-${mes}-${dia}`;
    }
    return null;
}

function dataOsHojeFornecedor() {
    return new Date().toISOString().slice(0, 10);
}

function dataOsAgoraFornecedor() {
    return new Date().toISOString();
}

function rotuloHistoricoFornecedor(tipo) {
    const normalizado = String(tipo || "").trim().toLowerCase();
    if (normalizado === "os") return "OS";
    if (normalizado === "solicitada" || normalizado === "solicitado") return "Solicitada";
    if (normalizado === "encomendada_os" || normalizado === "encomendada-os" || normalizado === "parcial") {
        return "Encomendada / OS";
    }
    if (normalizado === "encomendada" || normalizado === "encomendado") return "Encomendada";
    if (normalizado === "ex") return "EX";
    return String(tipo || "").trim() || "—";
}

function normalizarTipoHistoricoFornecedor(tipo) {
    const normalizado = String(tipo || "").trim().toLowerCase();
    if (normalizado === "encomendado") return "encomendada";
    if (normalizado === "solicitado") return "solicitada";
    if (normalizado === "encomendada-os" || normalizado === "parcial") return "encomendada_os";
    return normalizado;
}

function consolidarHistoricoParcialFornecedor(eventos) {
    const origem = Array.isArray(eventos) ? eventos : [];
    const lista = [];
    for (let i = 0; i < origem.length; i += 1) {
        const atual = origem[i];
        const proximo = origem[i + 1];
        if (atual?.tipo === "encomendada" && proximo?.tipo === "os") {
            lista.push({
                tipo: "encomendada_os",
                data: atual.data || proximo.data || null
            });
            i += 1;
            continue;
        }
        if (atual?.tipo === "os" && proximo?.tipo === "encomendada") {
            lista.push({
                tipo: "encomendada_os",
                data: proximo.data || atual.data || null
            });
            i += 1;
            continue;
        }
        lista.push(atual);
    }
    return lista;
}

function obterHistoricoFornecedor(valor) {
    const eventos = [];
    const adicionar = (tipo, data) => {
        const tipoNorm = normalizarTipoHistoricoFornecedor(tipo);
        if (!tipoNorm) return;
        const dataNorm = String(data || "").trim() || null;
        // Marcação atual (ex.: OS no mapa) não é histórico de encomenda — só conta com data real
        if (tipoNorm === "os" && !dataNorm) return;
        eventos.push({
            tipo: tipoNorm,
            data: dataNorm
        });
    };

    if (valor && typeof valor === "object" && !Array.isArray(valor)) {
        const lista = Array.isArray(valor.historico) ? valor.historico : [];
        if (lista.length) {
            lista.forEach((item) => {
                if (!item) return;
                if (typeof item === "string") {
                    const maiusculas = item.toUpperCase();
                    const temOs = maiusculas.includes("OS");
                    const temEncomend = maiusculas.includes("ENCOMEND");
                    if (temOs && temEncomend) adicionar("encomendada_os", extrairDataOsDeTextoFornecedor(item) || item);
                    else if (temOs) adicionar("os", extrairDataOsDeTextoFornecedor(item));
                    else if (maiusculas.includes("SOLICIT")) adicionar("solicitada", extrairDataOsDeTextoFornecedor(item) || item);
                    else if (temEncomend) adicionar("encomendada", extrairDataOsDeTextoFornecedor(item) || item);
                    return;
                }
                adicionar(item.tipo || item.estado || item.status, item.data || item.em || item.desde || null);
            });
        } else {
            // Só datas explícitas de OS antigo — nunca inventar histórico a partir da marcação atual
            const datasOs = Array.isArray(valor.datas) ? valor.datas : (Array.isArray(valor.historico_os) ? valor.historico_os : []);
            if (datasOs.length) datasOs.forEach((data) => adicionar("os", data));
        }
    } else {
        const texto = String(valor ?? "").trim();
        const maiusculas = texto.toUpperCase();
        if (!texto) return [];
        if (maiusculas === "OS" || maiusculas.startsWith("OS")) {
            const matches = texto.match(/\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{4}|\d{4}-\d{2}-\d{2}/g) || [];
            matches.forEach((match) => adicionar("os", extrairDataOsDeTextoFornecedor(match) || match));
        }
        // "OS" / "EX" / "Solicitada" / "Encomendada" sozinhos = marcação, não histórico
    }

    return consolidarHistoricoParcialFornecedor(
        eventos
            .filter((item) => !(item.tipo === "os" && !item.data))
            .sort((a, b) => String(a.data || "").localeCompare(String(b.data || "")))
    );
}

function formatarTextoHistoricoFornecedor(historico, estadoAtual = "") {
    const lista = Array.isArray(historico) ? historico : [];
    if (!lista.length) {
        const estado = String(estadoAtual || "").trim();
        return estado || "";
    }
    return lista
        .map((item) => {
            const data = item.data ? formatarDataOsCurtaFornecedor(item.data) : "sem data";
            return `${data} — ${rotuloHistoricoFornecedor(item.tipo)}`;
        })
        .join("\n");
}

function formatarResumoHistoricoFornecedor(historico, estadoAtual = "") {
    const lista = Array.isArray(historico) ? historico : [];
    const estado = String(estadoAtual || "").trim();
    if (estado) {
        const upper = estado.toUpperCase();
        if (upper === "OS") return "OS";
        if (upper === "EX") return "EX";
        if (upper === "SOLICITADA" || upper === "SOLICITADO") return "Solicitada";
        if (upper === "ENCOMENDADA" || upper === "ENCOMENDADO") return "Encomendada";
        if (/^-?\d+(?:[,.]\d+)?$/.test(estado)) return `Marcado no mapa: ${estado}`;
        return estado;
    }
    if (!lista.length) return "Disponível";
    const ultimo = lista[lista.length - 1];
    const rotulo = rotuloHistoricoFornecedor(ultimo.tipo);
    if (lista.length === 1) {
        return ultimo.data ? `${rotulo} · ${formatarDataOsCurtaFornecedor(ultimo.data)}` : rotulo;
    }
    return `${rotulo} · ${lista.length}×`;
}

function normalizarMarcacaoFornecedor(valor) {
    const historico = obterHistoricoFornecedor(valor);
    const marcacaoAtualLimpa = Boolean(valor && typeof valor === "object" && !Array.isArray(valor) && valor.marcacao_atual_limpa === true);
    let estadoObjeto = valor && typeof valor === "object" && !Array.isArray(valor)
        ? String(valor.estado || "").trim()
        : (historico.length ? "" : String(valor ?? "").trim());
    if (/^-?\d+(?:[,.]\d+)?$/.test(estadoObjeto)) estadoObjeto = "";
    // Se nao houver estado atual, a ultima linha do historico define a marcacao visivel.
    if (!estadoObjeto && historico.length && !marcacaoAtualLimpa) {
        const ultimo = historico[historico.length - 1];
        const tipoUltimo = normalizarTipoHistoricoFornecedor(ultimo?.tipo);
        if (tipoUltimo === "os" || tipoUltimo === "encomendada_os") estadoObjeto = "OS";
        else if (tipoUltimo === "encomendada") estadoObjeto = "Encomendada";
        else if (tipoUltimo === "solicitada") estadoObjeto = "Solicitada";
    }
    const estado = estadoObjeto;
    const estadoUpper = estado.toUpperCase();

    let tipo = "disponivel";
    if (estadoUpper === "OS") tipo = "os";
    else if (estadoUpper === "EX") tipo = "ex";
    else if (estadoUpper === "ENCOMENDADA" || estadoUpper === "ENCOMENDADO") tipo = "encomendado";
    else if (estadoUpper === "SOLICITADA" || estadoUpper === "SOLICITADO") tipo = "solicitada";
    else if (estado) tipo = "info";

    const datas = historico.filter((item) => item.tipo === "os").map((item) => item.data).filter(Boolean);
    // EX é uma característica da figura (cara, o fornecedor cobra extra), independente do estado atual (ex.: OS).
    const ex = tipo === "ex" || marcacaoTemCaracteristicaEx(valor);
    const textoBase = marcacaoAtualLimpa && !estado ? "Disponível" : formatarResumoHistoricoFornecedor(historico, estado);
    return {
        tipo,
        ex,
        estado: tipo === "os" ? "OS" : (tipo === "ex" ? "EX" : (tipo === "solicitada" ? "Solicitada" : estado)),
        desde: historico[0]?.data || null,
        datas,
        historico,
        texto: ex && tipo !== "ex" ? (tipo === "disponivel" && (!textoBase || textoBase === "Disponível") ? "EX" : `${textoBase}/EX`) : textoBase
    };
}

function marcacaoTemCaracteristicaEx(valor) {
    if (valor && typeof valor === "object" && !Array.isArray(valor)) return valor.ex === true;
    return String(valor ?? "").trim().toUpperCase() === "EX";
}

// Liga/desliga a característica EX sem mexer no estado atual nem no histórico.
function definirCaracteristicaExMarcacao(valor, ligar) {
    if (!valor || typeof valor !== "object" || Array.isArray(valor)) return valor;
    const copia = { ...valor };
    if (ligar) copia.ex = true;
    else delete copia.ex;
    return copia;
}

function formatarValorFornecedorParaInput(valor) {
    const texto = formatarValorFornecedorParaInputBase(valor);
    if (!marcacaoTemCaracteristicaEx(valor) || String(texto).toUpperCase() === "EX") return texto;
    return texto ? `${texto}/EX` : "EX";
}

function formatarValorFornecedorParaInputBase(valor) {
    if (valor && typeof valor === "object" && !Array.isArray(valor)) {
        if (valor.marcacao_atual_limpa === true) return "";
        const estado = String(valor.estado || "").trim();
        if (estado) {
            if (/^-?\d+(?:[,.]\d+)?$/.test(estado)) return "";
            const upper = estado.toUpperCase();
            if (upper === "OS") return "OS";
            if (upper === "EX") return "EX";
            if (upper === "SOLICITADA" || upper === "SOLICITADO") return "Solicitada";
            if (upper === "ENCOMENDADA" || upper === "ENCOMENDADO") return "Encomendada";
            return estado;
        }
        // Estado vazio: mostrar o último evento do histórico (encomendas antigas sem marcação atual)
        const historico = obterHistoricoFornecedor(valor);
        const ultimo = historico[historico.length - 1];
        if (ultimo?.tipo) return rotuloHistoricoFornecedor(ultimo.tipo);
        return "";
    }
    const marcacao = normalizarMarcacaoFornecedor(valor);
    if (marcacao.tipo === "disponivel") {
        const ultimo = marcacao.historico[marcacao.historico.length - 1];
        if (ultimo?.tipo) return rotuloHistoricoFornecedor(ultimo.tipo);
        return "";
    }
    if (marcacao.tipo === "os") return "OS";
    if (marcacao.tipo === "ex") return "EX";
    if (marcacao.tipo === "solicitada") return "Solicitada";
    if (marcacao.tipo === "encomendado") return "Encomendada";
    return marcacao.estado || "";
}

function obterEstadoMarcacaoPreservado(valor) {
    if (valor && typeof valor === "object" && !Array.isArray(valor)) {
        const estado = String(valor.estado || "").trim();
        return /^-?\d+(?:[,.]\d+)?$/.test(estado) ? "" : estado;
    }
    if (valor == null || valor === "") return "";
    if (/^-?\d+(?:[,.]\d+)?$/.test(String(valor).trim())) return "";
    const historico = obterHistoricoFornecedor(valor);
    // String antiga sem objeto: a própria string é a marcação
    if (!historico.length) return String(valor).trim();
    return String(valor).trim();
}

function obterExtrasMarcacaoFornecedor(valor) {
    if (!valor || typeof valor !== "object" || Array.isArray(valor)) return {};
    const {
        estado,
        desde,
        datas,
        historico,
        texto,
        tipo,
        detalhe,
        marcacao_atual_limpa,
        ...extras
    } = valor;
    return { ...extras };
}

function acrescentarHistoricoFornecedor(valorAnterior, tipo, novaData = dataOsAgoraFornecedor()) {
    const anterior = normalizarMarcacaoFornecedor(valorAnterior);
    const historico = [...(anterior.historico || [])];
    historico.push({
        tipo: normalizarTipoHistoricoFornecedor(tipo),
        data: String(novaData || dataOsAgoraFornecedor())
    });
    return montarMarcacaoComHistorico(historico, obterEstadoMarcacaoPreservado(valorAnterior), obterExtrasMarcacaoFornecedor(valorAnterior));
}

function montarMarcacaoComHistorico(historico, estadoAtual = "", extras = {}) {
    const lista = Array.isArray(historico) ? historico : [];
    return {
        ...extras,
        estado: String(estadoAtual || "").trim(),
        desde: lista[0]?.data || null,
        datas: lista.filter((item) => item.tipo === "os").map((item) => item.data).filter(Boolean),
        historico: lista
    };
}

function reconstruirMarcacaoHistoricoFornecedor(historico, estadoAtual = "", valorAnterior = null) {
    return montarMarcacaoComHistorico(historico, estadoAtual, obterExtrasMarcacaoFornecedor(valorAnterior));
}

function corrigirUltimaTentativaParaOs(valorAnterior, novaData = dataOsAgoraFornecedor()) {
    const anterior = normalizarMarcacaoFornecedor(valorAnterior);
    const historico = [...(anterior.historico || [])];
    let indice = -1;
    for (let i = historico.length - 1; i >= 0; i -= 1) {
        const tipo = historico[i]?.tipo;
        if (tipo === "solicitada" || tipo === "encomendada" || tipo === "encomendada_os") {
            indice = i;
            break;
        }
    }
    if (indice < 0) {
        return acrescentarHistoricoFornecedor(valorAnterior, "os", novaData);
    }
    historico[indice] = {
        tipo: "os",
        data: String(novaData || dataOsAgoraFornecedor())
    };
    // Histórico passa a OS; marcação atual só muda ao confirmar Encomendada
    return montarMarcacaoComHistorico(historico, obterEstadoMarcacaoPreservado(valorAnterior), obterExtrasMarcacaoFornecedor(valorAnterior));
}

function promoverUltimaSolicitadaParaEncomendada(valorAnterior, novaData = dataOsAgoraFornecedor()) {
    const anterior = normalizarMarcacaoFornecedor(valorAnterior);
    const historico = [...(anterior.historico || [])];
    let indice = -1;
    for (let i = historico.length - 1; i >= 0; i -= 1) {
        if (historico[i]?.tipo === "solicitada") {
            indice = i;
            break;
        }
    }
    if (indice < 0) return null;
    const data = String(novaData || dataOsAgoraFornecedor());
    historico[indice] = {
        tipo: "encomendada",
        data
    };
    // Histórico Encomendada + marcação atual Encomendada (stock disponível na encomenda)
    return montarMarcacaoComHistorico(historico, "Encomendada", obterExtrasMarcacaoFornecedor(valorAnterior));
}

function garantirMarcacaoEncomendadaFornecedor(valorAnterior, novaData = dataOsAgoraFornecedor()) {
    const anterior = normalizarMarcacaoFornecedor(valorAnterior);
    const historico = [...(anterior.historico || [])];
    const data = String(novaData || dataOsAgoraFornecedor());
    let indice = -1;
    for (let i = historico.length - 1; i >= 0; i -= 1) {
        const tipo = historico[i]?.tipo;
        if (tipo === "solicitada" || tipo === "encomendada" || tipo === "encomendada_os") {
            indice = i;
            break;
        }
    }
    if (indice >= 0) {
        if (historico[indice].tipo === "solicitada") {
            historico[indice] = { tipo: "encomendada", data };
        }
    } else {
        historico.push({ tipo: "encomendada", data });
    }
    return montarMarcacaoComHistorico(historico, "Encomendada", obterExtrasMarcacaoFornecedor(valorAnterior));
}

function confirmarTentativaParcialFornecedor(valorAnterior, novaData = dataOsAgoraFornecedor()) {
    const anterior = normalizarMarcacaoFornecedor(valorAnterior);
    const historico = [...(anterior.historico || [])];
    const data = String(novaData || dataOsAgoraFornecedor());
    let indice = -1;
    for (let i = historico.length - 1; i >= 0; i -= 1) {
        const tipo = historico[i]?.tipo;
        if (tipo === "solicitada" || tipo === "encomendada" || tipo === "encomendada_os" || tipo === "os") {
            indice = i;
            break;
        }
    }

    if (indice >= 0) {
        historico[indice] = { tipo: "encomendada_os", data };
        // Remove linha OS/Encomendada solta logo a seguir (legado com 2 linhas)
        while (
            historico[indice + 1]
            && (historico[indice + 1].tipo === "os" || historico[indice + 1].tipo === "encomendada")
        ) {
            historico.splice(indice + 1, 1);
        }
    } else {
        historico.push({ tipo: "encomendada_os", data });
    }

    return montarMarcacaoComHistorico(historico, "OS", obterExtrasMarcacaoFornecedor(valorAnterior));
}

function corrigirUltimaTentativaParaEx(valorAnterior, novaData = dataOsAgoraFornecedor()) {
    const anterior = normalizarMarcacaoFornecedor(valorAnterior);
    const historico = [...(anterior.historico || [])];
    let indice = -1;
    for (let i = historico.length - 1; i >= 0; i -= 1) {
        const tipo = historico[i]?.tipo;
        if (tipo === "solicitada" || tipo === "encomendada" || tipo === "encomendada_os" || tipo === "ex") {
            indice = i;
            break;
        }
    }

    const data = String(novaData || dataOsAgoraFornecedor());
    if (indice >= 0) {
        historico[indice] = { tipo: "ex", data };
    } else {
        historico.push({ tipo: "ex", data });
    }

    return montarMarcacaoComHistorico(historico, "EX", { ...obterExtrasMarcacaoFornecedor(valorAnterior), ex: true });
}

function aplicarMarcacaoAtualAposConfirmar(valorAnterior, estadoMarcacao, novaData = dataOsAgoraFornecedor()) {
    const anterior = normalizarMarcacaoFornecedor(valorAnterior);
    const extras = obterExtrasMarcacaoFornecedor(valorAnterior);
    if (String(estadoMarcacao || "").trim().toUpperCase() === "EX") extras.ex = true;
    // Uma figura EX que fica OS continua EX (a característica não se perde com o estado).
    else if (marcacaoTemCaracteristicaEx(valorAnterior)) extras.ex = true;
    return montarMarcacaoComHistorico(anterior.historico || [], estadoMarcacao, extras);
}

function corrigirUltimaEncomendadaParaOs(valorAnterior, novaData = dataOsAgoraFornecedor()) {
    return corrigirUltimaTentativaParaOs(valorAnterior, novaData);
}

function criarMarcacaoOsFornecedor(valorAnterior, novaData = dataOsAgoraFornecedor()) {
    return corrigirUltimaTentativaParaOs(valorAnterior, novaData);
}

function parseValorMarcacaoFornecedorInput(texto, valorAnterior) {
    // "OS/EX", "EX/OS", "os ex", "OS + EX": o EX liga a característica; o resto é o estado.
    const partes = String(texto || "").split(/[\s·+,/]+/).filter(Boolean);
    const ligarEx = partes.some((parte) => parte.toUpperCase() === "EX");
    const semEx = partes.filter((parte) => parte.toUpperCase() !== "EX").join(" ");
    const resultado = parseValorMarcacaoFornecedorInputBase(ligarEx && !semEx ? "EX" : semEx, valorAnterior);
    if (resultado && typeof resultado === "object") return definirCaracteristicaExMarcacao(resultado, ligarEx);
    if (ligarEx) return { estado: "EX", ex: true, historico: [], datas: [], desde: null };
    return resultado;
}

function parseValorMarcacaoFornecedorInputBase(texto, valorAnterior) {
    const valor = String(texto || "").trim();
    const anterior = normalizarMarcacaoFornecedor(valorAnterior);
    const extras = obterExtrasMarcacaoFornecedor(valorAnterior);
    const historico = [...(anterior.historico || [])];
    if (!valor) {
        return historico.length ? { ...extras, estado: "", marcacao_atual_limpa: true, historico, datas: anterior.datas || [], desde: anterior.desde || null } : "";
    }
    const maiusculas = valor.toUpperCase();
    if (maiusculas === "OS" || maiusculas.startsWith("OS")) {
        return {
            ...extras,
            estado: "OS",
            desde: anterior.desde || historico[0]?.data || null,
            datas: anterior.datas || [],
            historico
        };
    }
    if (maiusculas === "EX") {
        return { ...extras, estado: "EX", historico, desde: anterior.desde || null, datas: anterior.datas || [] };
    }
    if (/^-?\d+(?:[,.]\d+)?$/.test(valor)) {
        return historico.length ? { ...extras, estado: "", historico, desde: anterior.desde || null, datas: anterior.datas || [] } : "";
    }
    if (maiusculas === "SOLICITADA" || maiusculas === "SOLICITADO") {
        return { ...extras, estado: "Solicitada", historico, desde: anterior.desde || null, datas: anterior.datas || [] };
    }
    if (maiusculas === "ENCOMENDADA" || maiusculas === "ENCOMENDADO") {
        return { ...extras, estado: "Encomendada", historico, desde: anterior.desde || null, datas: anterior.datas || [] };
    }
    return { ...extras, estado: valor, historico, desde: anterior.desde || null, datas: anterior.datas || [] };
}

function classificarValorFornecedor(valor) {
    const marcacao = normalizarMarcacaoFornecedor(valor);
    return { tipo: marcacao.tipo, texto: marcacao.texto, ex: marcacao.ex };
}

function obterPrecoCompraMarcacaoFornecedor(valor) {
    if (!valor || typeof valor !== "object" || Array.isArray(valor)) return 0;
    const preco = Number(valor.preco_compra ?? valor.ultimo_preco_compra ?? valor.preco_custo ?? 0);
    return Number.isFinite(preco) ? Math.max(0, preco) : 0;
}

function obterTextoPrecoCompraMarcacaoFornecedor(valor) {
    const preco = obterPrecoCompraMarcacaoFornecedor(valor);
    return preco > 0 ? `Compra: ${formatarEuroFornecedor(preco)}` : "";
}

function criarBlocoHistoricoFornecedorFicha(form, id, rotulo, valor, opcoes = {}) {
    const marcacao = normalizarMarcacaoFornecedor(valor);
    let historicoAtual = (marcacao.historico || []).map((item) => ({
        tipo: item.tipo,
        data: item.data || null
    }));
    const historicoBruto = Array.isArray(valor?.historico) ? valor.historico : [];
    const tinhaOsSemData = historicoBruto.some((item) => {
        if (!item || typeof item === "string") {
            return String(item || "").toUpperCase().includes("OS") && !extrairDataOsDeTextoFornecedor(item);
        }
        const tipo = String(item.tipo || item.estado || "").toLowerCase();
        return tipo === "os" && !String(item.data || item.em || item.desde || "").trim();
    });
    const bloco = document.createElement("div");
    bloco.className = "mapas-produto-campo mapas-produto-fornecedor-historico";

    const cabecalho = document.createElement("div");
    cabecalho.className = "mapas-produto-fornecedor-cabecalho";
    const titulo = document.createElement("strong");
    titulo.className = "mapas-produto-fornecedor-titulo";
    titulo.textContent = rotulo;
    cabecalho.appendChild(titulo);

    const precoCompraTexto = obterTextoPrecoCompraMarcacaoFornecedor(valor);
    if (precoCompraTexto) {
        const precoCompra = document.createElement("span");
        precoCompra.className = "mapas-produto-fornecedor-preco-compra";
        precoCompra.textContent = precoCompraTexto;
        cabecalho.appendChild(precoCompra);
    }

    const botaoLimpar = document.createElement("button");
    botaoLimpar.type = "button";
    botaoLimpar.className = "mapas-produto-fornecedor-limpar-historico";
    botaoLimpar.textContent = "Limpar histórico";
    botaoLimpar.disabled = !historicoAtual.length;
    cabecalho.appendChild(botaoLimpar);
    bloco.appendChild(cabecalho);

    const lista = document.createElement("ul");
    lista.className = "fornecedor-historico-lista";

    const label = document.createElement("label");
    label.setAttribute("for", id);
    label.className = "mapas-produto-fornecedor-marcacao-atual";
    label.textContent = "Marcação atual";
    const input = document.createElement("input");
    input.id = id;
    input.name = id;
    input.type = "text";
    input.value = formatarValorFornecedorParaInput(valor);
    input.placeholder = "OS, EX, OS/EX, Solicitada, Encomendada ou vazio";
    input.dataset.historicoLimpo = "0";
    // Persistir limpeza (OS sem data) ou consolidação Encomendada+OS → Encomendada / OS
    const precisaPersistirHistorico = tinhaOsSemData
        || (Array.isArray(valor?.historico) && valor.historico.length > historicoAtual.length);
    input.dataset.historicoEditado = precisaPersistirHistorico ? "1" : "0";
    input.dataset.historicoJson = JSON.stringify(historicoAtual);
    label.appendChild(input);

    const sincronizarHistoricoInput = () => {
        input.dataset.historicoEditado = "1";
        input.dataset.historicoLimpo = historicoAtual.length ? "0" : "1";
        input.dataset.historicoJson = JSON.stringify(historicoAtual);
        botaoLimpar.disabled = !historicoAtual.length;
        // Marcação atual não muda ao editar o histórico (só ao confirmar Encomendada na encomenda)
    };

    const renderizarLista = () => {
        lista.replaceChildren();
        if (!historicoAtual.length) {
            const vazio = document.createElement("li");
            vazio.className = "fornecedor-historico-vazio";
            vazio.textContent = "Sem histórico de encomendas neste fornecedor.";
            lista.appendChild(vazio);
            return;
        }
        historicoAtual.forEach((item, indice) => {
            const li = document.createElement("li");
            li.className = `fornecedor-historico-item tipo-${item.tipo || "info"}`;
            const data = document.createElement("span");
            data.className = "fornecedor-historico-data";
            data.textContent = item.data ? formatarDataOsCurtaFornecedor(item.data) : "sem data";
            const estado = document.createElement("span");
            estado.className = "fornecedor-historico-estado";
            estado.textContent = rotuloHistoricoFornecedor(item.tipo);
            const apagar = document.createElement("button");
            apagar.type = "button";
            apagar.className = "fornecedor-historico-apagar";
            apagar.setAttribute("aria-label", `Apagar linha ${rotuloHistoricoFornecedor(item.tipo)}`);
            apagar.title = "Apagar esta linha";
            apagar.textContent = "×";
            apagar.addEventListener("click", async () => {
                const rotuloLinha = `${item.data ? formatarDataOsCurtaFornecedor(item.data) : "sem data"} — ${rotuloHistoricoFornecedor(item.tipo)}`;
                if (!(await mostrarConfirmacaoSite(
                    `Apagar esta linha do histórico de ${rotulo}?\n\n${rotuloLinha}\n\nSó fica definitivo ao gravar o produto.`,
                    { titulo: "Apagar histórico", textoConfirmar: "Apagar", textoCancelar: "Fechar" }
                ))) {
                    return;
                }
                historicoAtual = historicoAtual.filter((_, i) => i !== indice);
                sincronizarHistoricoInput();
                renderizarLista();
            });
            li.append(data, estado, apagar);
            lista.appendChild(li);
        });
    };

    renderizarLista();
    bloco.append(lista, label);
    if (opcoes.produto) {
        montarHistoricoEncomendasFornecedorEditor(bloco, opcoes.produto, rotulo);
    }

    botaoLimpar.addEventListener("click", async () => {
        if (!(await mostrarConfirmacaoSite(
            `Limpar o histórico de ${rotulo} nesta ficha?\n\nA marcação atual também fica vazia. Só fica definitivo ao gravar o produto.`,
            { titulo: "Limpar histórico", textoConfirmar: "Limpar", textoCancelar: "Fechar" }
        ))) {
            return;
        }
        historicoAtual = [];
        input.value = "";
        sincronizarHistoricoInput();
        renderizarLista();
    });

    form.appendChild(bloco);
    return input;
}

function produtoCorrespondeItemHistoricoFornecedorEditor(produto, item) {
    return produtoCorrespondeItemPedidoFornecedor(produto, item);
}

function obterDataHistoricoPedidoFornecedorEditor(pedido) {
    return pedido?.criado_em || pedido?.created_at || pedido?.data || "";
}

function obterDataHistoricoItemFornecedorEditor(pedido, item, pedidoQtd, recebido) {
    return obterDataHistoricoPedidoFornecedorEditor(pedido);
}

function obterLinhasHistoricoEncomendasFornecedorEditor(produto, fornecedorNome) {
    const fornecedorChave = normalizarChaveFornecedor(fornecedorNome);
    if (!produto?.referencia || !fornecedorChave) return [];
    const linhas = [];
    fornecedorPedidos.forEach((pedido) => {
        if (normalizarChaveFornecedor(pedido?.fornecedor) !== fornecedorChave) return;
        (pedido.itens || []).forEach((item) => {
            if (!produtoCorrespondeItemHistoricoFornecedorEditor(produto, item)) return;
            const pedidoQtd = Math.max(0, Math.floor(Number(item?.quantidade || 0)));
            if (pedidoQtd <= 0) return;
            const recebido = Math.max(0, Math.floor(Number(item?.recebido || 0)));
            linhas.push({
                pedido,
                item,
                pedidoQtd,
                recebido,
                data: obterDataHistoricoItemFornecedorEditor(pedido, item, pedidoQtd, recebido)
            });
        });
    });
    return linhas.sort((a, b) => {
        const dataA = Date.parse(a.data || 0) || 0;
        const dataB = Date.parse(b.data || 0) || 0;
        return dataB - dataA;
    });
}

function obterTextoEstadoLinhaHistoricoFornecedorEditor(linha) {
    const faltaOs = Math.max(0, Math.floor(Number(linha?.item?.falta_os || 0)));
    if (faltaOs > 0) return `OS: ${faltaOs}`;
    const estadoItem = String(linha?.item?.estado_fornecedor || "").trim();
    if (estadoItem) return estadoItem;
    return linha?.pedido?.estado || "—";
}

function montarHistoricoEncomendasFornecedorEditor(bloco, produto, fornecedorNome) {
    const linhas = obterLinhasHistoricoEncomendasFornecedorEditor(produto, fornecedorNome);
    if (!linhas.length) return;

    const titulo = document.createElement("span");
    titulo.className = "fornecedor-historico-encomendas-titulo";
    titulo.textContent = "Linhas em encomendas";
    bloco.appendChild(titulo);

    const lista = document.createElement("ul");
    lista.className = "fornecedor-historico-lista fornecedor-historico-encomendas-lista";

    linhas.forEach((linha) => {
        const li = document.createElement("li");
        li.className = "fornecedor-historico-item fornecedor-historico-item-encomenda";
        const data = document.createElement("span");
        data.className = "fornecedor-historico-data";
        data.textContent = linha.data ? formatarDataPedidoFornecedor(linha.data) : "sem data";

        const resumo = document.createElement("span");
        resumo.className = "fornecedor-historico-estado";
        const codigo = obterTextoCodigoPedidoFornecedor(linha.pedido);
        resumo.textContent = `${codigo} · pedido ${linha.pedidoQtd} · recebido ${linha.recebido} · ${obterTextoEstadoLinhaHistoricoFornecedorEditor(linha)}`;

        const apagar = document.createElement("button");
        apagar.type = "button";
        apagar.className = "fornecedor-historico-apagar";
        apagar.title = "Remover esta linha da encomenda";
        apagar.setAttribute("aria-label", `Remover linha ${codigo}`);
        apagar.textContent = "×";
        apagar.addEventListener("click", async () => {
            if (!(await mostrarConfirmacaoSite(
                `Remover ${produto.nome || "este produto"} da encomenda ${codigo}?\n\nIsto apaga esta linha do histórico a fornecedores.`,
                { titulo: "Remover da encomenda", textoConfirmar: "Remover", textoCancelar: "Fechar" }
            ))) {
                return;
            }
            apagar.disabled = true;
            try {
                await removerLinhaHistoricoEncomendaFornecedorProduto({
                    pedidoId: linha.pedido.id,
                    pedidoCodigo: codigo,
                    itemReferencia: linha.item.referencia || produto.referencia,
                    produtoId: produto.id || "",
                    produtoNome: produto.nome || "",
                    produtoReferencia: produto.referencia || ""
                });
                li.remove();
                if (!lista.children.length) {
                    titulo.remove();
                    lista.remove();
                }
            } catch (erro) {
                console.error(erro);
                await mostrarAvisoSite("Não foi possível remover esta linha: " + (erro.message || "erro desconhecido"), {
                    titulo: "Erro ao remover"
                });
                apagar.disabled = false;
            }
        });

        li.append(data, resumo, apagar);
        lista.appendChild(li);
    });

    bloco.appendChild(lista);
}

function obterNomesFornecedoresEditorProduto(produto) {
    const nomes = [];
    const vistos = new Set();
    const adicionar = (nome) => {
        const texto = String(nome || "").trim();
        const chave = normalizarChaveFornecedor(texto);
        if (!texto || !chave || vistos.has(chave)) return;
        vistos.add(chave);
        nomes.push(texto);
    };
    fornecedorFichas
        .filter((ficha) => ficha?.ativo !== false)
        .forEach((ficha) => adicionar(ficha.nome));
    fornecedorPedidos.forEach((pedido) => {
        if ((pedido.itens || []).some((item) => produtoCorrespondeItemHistoricoFornecedorEditor(produto, item))) {
            adicionar(pedido.fornecedor);
        }
    });
    Object.keys(obterObjetoFornecedoresProduto(produto)).forEach(adicionar);
    return nomes;
}

function obterValorFornecedorPorNomeEditor(produto, nome) {
    const fornecedores = obterObjetoFornecedoresProduto(produto);
    const chaveNormalizada = normalizarChaveFornecedor(nome);
    const chave = Object.keys(fornecedores).find((item) => normalizarChaveFornecedor(item) === chaveNormalizada);
    return chave ? fornecedores[chave] : "";
}

function montarSecaoFornecedoresProdutoEditor(campos, produto) {
    const nomes = obterNomesFornecedoresEditorProduto(produto);
    if (!nomes.length) return;
    const secao = criarSecaoEdicaoMapa("Fornecedores", "mapas-produto-secao-media mapas-produto-fornecedores");
    nomes.forEach((nome) => {
        const chave = normalizarChaveFornecedor(nome);
        const input = criarBlocoHistoricoFornecedorFicha(
            secao,
            `mapas-editar-fornecedor-${chave}`,
            nome,
            obterValorFornecedorPorNomeEditor(produto, nome),
            { produto }
        );
        input.dataset.fornecedorNome = nome;
        input.dataset.fornecedorChave = chave;
    });
    campos.appendChild(secao);
}

function lerFornecedoresProdutoEditor(produtoAtual) {
    const fornecedores = obterObjetoFornecedoresProduto(produtoAtual);
    document.querySelectorAll(".mapas-produto-fornecedores input[data-fornecedor-chave]").forEach((input) => {
        const nome = input.dataset.fornecedorNome || "";
        const chaveNormalizada = input.dataset.fornecedorChave || normalizarChaveFornecedor(nome);
        if (!chaveNormalizada) return;
        const chaveExistente = Object.keys(fornecedores).find((chave) => normalizarChaveFornecedor(chave) === chaveNormalizada);
        const chave = chaveExistente || nome || chaveNormalizada;
        const anterior = chaveExistente ? fornecedores[chaveExistente] : "";
        let valor = parseValorMarcacaoFornecedorInput(input.value, anterior);
        if (valor && typeof valor === "object" && input.dataset.historicoEditado === "1") {
            let historico = [];
            try {
                historico = JSON.parse(input.dataset.historicoJson || "[]");
            } catch (_) {
                historico = [];
            }
            valor = {
                ...valor,
                historico,
                datas: historico.filter((item) => item?.tipo === "os").map((item) => item.data).filter(Boolean),
                desde: historico[0]?.data || null,
                marcacao_atual_limpa: !String(valor.estado || "").trim() && historico.length > 0
            };
        }
        const temValor = valor && (
            typeof valor !== "object"
            || String(valor.estado || "").trim()
            || (Array.isArray(valor.historico) && valor.historico.length)
        );
        if (temValor) fornecedores[chave] = valor;
        else delete fornecedores[chave];
    });
    return fornecedores;
}

async function removerLinhaHistoricoEncomendaFornecedorProduto(dados) {
    const pedidoId = String(dados?.pedidoId || "").trim();
    const referencia = String(dados?.itemReferencia || dados?.produtoReferencia || "").trim();
    if (!pedidoId || !referencia) {
        throw new Error("Linha sem encomenda ou referência.");
    }
    const pedido = fornecedorPedidos.find(item => String(item.id) === pedidoId);
    if (!pedido) {
        throw new Error("Encomenda não encontrada.");
    }
    const itens = serializarItensPedidoFornecedor(pedido.itens || []);
    const restantes = itens.filter(item => !correspondeReferenciaListaFornecedor(item.referencia, referencia));
    if (restantes.length === itens.length) {
        throw new Error("Produto não encontrado nesta encomenda.");
    }
    const atualizado = await atualizarPedidoFornecedor(pedidoId, { itens: restantes });
    return atualizado;
}

window.FornecedoresProdutoEditorExt = {
    montarSecao: montarSecaoFornecedoresProdutoEditor,
    lerFornecedores: lerFornecedoresProdutoEditor,
    removerLinhaHistoricoEncomenda: removerLinhaHistoricoEncomendaFornecedorProduto
};

function obterFornecedorMarcacaoFiltro(fornecedorEncomenda) {
    const select = document.getElementById("fornecedor-filtro-marcacao-fornecedor");
    const escolha = select?.value || "mesmo";
    if (escolha && escolha !== "mesmo") return escolha;
    return fornecedorEncomenda || "";
}

function resolverFornecedorMarcacaoFiltro(escolha, fornecedorEncomenda) {
    if (escolha && escolha !== "mesmo") return escolha;
    return fornecedorEncomenda || "";
}

function produtoPassaFiltroFornecedor(produto, fornecedorMarcacao, filtro) {
    if (!filtro || filtro === "todos" || !fornecedorMarcacao || fornecedorMarcacao === "Outro") return true;
    const valor = obterValorFornecedorProduto(produto, fornecedorMarcacao);
    const estado = classificarValorFornecedor(valor);
    if (filtro === "os-ou-ex") return estado.tipo === "os" || estado.ex;
    // Todas menos OS = disponíveis e também as EX (as que são EX e estão OS ficam de fora)
    if (filtro === "sem-os") return estado.tipo !== "os";
    // Sem OS nem EX (inclui vazio, Encomendada e Solicitada, desde que a figura não seja EX)
    if (filtro === "disponivel") {
        return !estado.ex && (estado.tipo === "disponivel"
            || estado.tipo === "encomendado"
            || estado.tipo === "solicitada");
    }
    if (filtro === "ex") return estado.ex;
    return estado.tipo === filtro;
}

function produtoPassaFiltrosMarcacaoFornecedor(produto, fornecedorEncomenda, filtrosMarcacao) {
    return (filtrosMarcacao || []).every(filtro => {
        const fornecedorMarcacao = resolverFornecedorMarcacaoFiltro(filtro.fornecedor, fornecedorEncomenda);
        return produtoPassaFiltroFornecedor(produto, fornecedorMarcacao, filtro.marcacao);
    });
}

function obterControlosResultadosFornecedor() {
    const fornecedor = document.getElementById("fornecedor-nome")?.value || "";
    const filtrosMarcacao = obterFiltrosMarcacaoFornecedor(true);
    const primeiroFiltro = filtrosMarcacao[0] || { fornecedor: "mesmo", marcacao: "disponivel" };
    return {
        termo: normalizarFornecedor(document.getElementById("fornecedor-pesquisa")?.value || ""),
        filtroTema: atualizarOpcoesTemaFornecedor(),
        fornecedor,
        fornecedorMarcacao: resolverFornecedorMarcacaoFiltro(primeiroFiltro.fornecedor, fornecedor),
        filtroFornecedor: primeiroFiltro.marcacao || "disponivel",
        filtrosMarcacao,
        filtroTop: document.getElementById("fornecedor-filtro-top")?.value || "todos",
        filtroArquivado: document.getElementById("fornecedor-filtro-arquivado")?.value || "nao",
        ordenacao: document.getElementById("fornecedor-ordenacao-stock")?.value || "stock-asc",
    };
}

// Seletor Tema (como nos Mapas): temas com os subtemas agrupados por baixo.
function subtemaValidoFornecedor(subtema) {
    const texto = normalizarFornecedor(subtema || "");
    return Boolean(texto) && texto !== "semsubtema" && texto !== "sem subtema";
}

function atualizarOpcoesTemaFornecedor() {
    const select = document.getElementById("fornecedor-filtro-tema");
    if (!select) return "";
    const atual = select.value;
    const temas = new Map();
    (fornecedorProdutos || []).forEach(produto => {
        const tema = String(produto?.tema || "").trim();
        if (!tema) return;
        const chave = normalizarFornecedor(tema);
        if (!temas.has(chave)) temas.set(chave, { nome: tema, subtemas: new Map() });
        const subtema = String(produto.subtema || "").trim();
        if (subtemaValidoFornecedor(subtema)) {
            const chaveSub = normalizarFornecedor(subtema);
            if (!temas.get(chave).subtemas.has(chaveSub)) temas.get(chave).subtemas.set(chaveSub, subtema);
        }
    });
    const opcoes = [new Option("Todos os temas", "")];
    const valores = new Set([""]);
    Array.from(temas.entries())
        .sort((a, b) => compararTextoFornecedor(a[1].nome, b[1].nome))
        .forEach(([chave, info]) => {
            const valorTema = `t:${chave}`;
            opcoes.push(new Option(info.nome, valorTema));
            valores.add(valorTema);
            Array.from(info.subtemas.entries())
                .sort((a, b) => compararTextoFornecedor(a[1], b[1]))
                .forEach(([chaveSub, nomeSub]) => {
                    const valorSub = `s:${chave}|${chaveSub}`;
                    opcoes.push(new Option(`\u00A0\u00A0\u00A0\u00A0${nomeSub}`, valorSub));
                    valores.add(valorSub);
                });
        });
    const assinatura = Array.from(valores).join("~");
    if (select.dataset.assinatura !== assinatura) {
        select.replaceChildren(...opcoes);
        select.dataset.assinatura = assinatura;
    }
    select.value = valores.has(atual) ? atual : "";
    select.classList.toggle("ativo", Boolean(select.value));
    return select.value;
}

function produtoPassaFiltroTemaFornecedor(produto, filtro) {
    if (!filtro) return true;
    const tema = normalizarFornecedor(produto?.tema || "");
    if (filtro.startsWith("t:")) return tema === filtro.slice(2);
    if (filtro.startsWith("s:")) {
        const [chaveTema, chaveSub] = filtro.slice(2).split("|");
        return tema === chaveTema && normalizarFornecedor(produto?.subtema || "") === chaveSub;
    }
    return true;
}

function calcularScoreResultadoFornecedor(produto, termo) {
    if (!termo) return 5;
    const pesquisa = produto._pesquisaFornecedor || {};
    const nome = pesquisa.nome ?? normalizarFornecedor(produto.nome);
    const sku = pesquisa.sku ?? normalizarFornecedor(produto.sku);
    const referencia = pesquisa.referencia ?? normalizarFornecedor(produto.referencia);
    const tema = pesquisa.tema ?? normalizarFornecedor(produto.tema);
    const subtema = pesquisa.subtema ?? normalizarFornecedor(produto.subtema);

    if (sku === termo || referencia === termo) return 0;
    if (nome === termo) return 1;
    if (sku.includes(termo) || referencia.includes(termo)) return 2;
    if (nome.includes(termo)) return 3;
    if (tema.includes(termo) || subtema.includes(termo)) return 4;
    return 99;
}

const COLLATOR_TEXTO_FORNECEDOR = new Intl.Collator("pt", { numeric: true, sensitivity: "base" });
function compararTextoFornecedor(a, b) {
    return COLLATOR_TEXTO_FORNECEDOR.compare(String(a || ""), String(b || ""));
}

function obterValorOrdenacaoFornecedor(item, coluna) {
    const produto = item.produto || item;
    if (coluna === "lego") return obterLegoProdutoFornecedor(produto);
    if (coluna === "sku") return produto.sku || "";
    if (coluna === "ref") return produto.referencia || "";
    if (coluna === "preco_compra") return Number(produto.preco_compra || 0);
    if (coluna === "preco") return Number(produto.preco || 0);
    if (coluna === "top") return obterTopProdutoFornecedor(produto) || "";
    if (coluna === "descontinuado") return obterBooleanoProdutoFornecedor(produto.descontinuado) ? 1 : 0;
    if (coluna === "novidade") return obterBooleanoProdutoFornecedor(produto.novidade) ? 1 : 0;
    if (coluna === "stock") return Number(produto.stock || 0);
    if (coluna === "tema") return produto.tema || "";
    if (coluna === "subtema") return produto.subtema || "";
    if (coluna === "peso") return Number(produto.peso || 0);
    if (coluna === "pendente") return obterPendentesProdutoFornecedor(produto);
    if (coluna === "previsto") return Number(produto.stock || 0) + obterPendentesProdutoFornecedor(produto);
    if (coluna === "vendas_3m") return Number(item.vendas_3m ?? obterVendasRecentesProdutoFornecedor(produto));
    if (coluna === "qtd") {
        const selecionado = fornecedorSelecao.find(sel => String(sel.id) === String(produto.id));
        return Number(selecionado?.quantidade || 0);
    }
    return produto.nome || "";
}

function compararProdutosPorColunaFornecedor(a, b, coluna, direcao = "asc") {
    const valorA = obterValorOrdenacaoFornecedor(a, coluna);
    const valorB = obterValorOrdenacaoFornecedor(b, coluna);
    let resultado;
    if (typeof valorA === "number" || typeof valorB === "number") {
        resultado = Number(valorA || 0) - Number(valorB || 0);
    } else {
        resultado = compararTextoFornecedor(valorA, valorB);
    }
    if (resultado === 0 && coluna !== "nome") {
        resultado = compararTextoFornecedor(a.produto?.nome, b.produto?.nome);
    }
    return direcao === "desc" ? -resultado : resultado;
}

function compararProdutosFornecedor(a, b, ordenacao) {
    const direcao = ordenacao.endsWith("-desc") ? "desc" : "asc";
    const coluna = ordenacao.replace("-asc", "").replace("-desc", "");

    if (coluna === "stock") {
        return compararProdutosPorColunaFornecedor(a, b, "stock", direcao);
    }
    if (["nome", "sku", "ref", "top", "pendente", "previsto", "qtd", "vendas_3m"].includes(coluna)) {
        return compararProdutosPorColunaFornecedor(a, b, coluna, direcao);
    }

    if (a.score !== b.score) return a.score - b.score;
    return compararTextoFornecedor(a.produto.nome, b.produto.nome);
}

function definirQuantidadeFornecedor(id, valor) {
    const item = fornecedorSelecao.find((selecionado) => String(selecionado.id) === String(id));
    if (!item) return;
    const quantidade = Math.max(1, Math.floor(Number(valor) || 1));
    const chaveReferencia = normalizarReferenciaListaFornecedor(item.referencia);
    fornecedorSelecao.forEach((selecionado) => {
        if (chaveReferencia && normalizarReferenciaListaFornecedor(selecionado.referencia) === chaveReferencia) {
            selecionado.quantidade = quantidade;
        } else if (String(selecionado.id) === String(id)) {
            selecionado.quantidade = quantidade;
        }
    });
    guardarSelecaoFornecedor();
    executarPreservandoScrollFornecedor(renderizarSelecionadosFornecedor);
}

function obterProdutoAtual(id) {
    return fornecedorProdutos.find(produto => String(produto.id) === String(id));
}

function obterProdutoParaPedidoFornecedor(item, listaProdutos = fornecedorProdutos) {
    if (!item) return null;
    const itemId = obterIdProdutoItemFornecedor(item);
    if (itemId) {
        const porId = listaProdutos.find(produto => String(produto.id || "").trim() === itemId);
        if (porId) return porId;
    }

    const itemSku = normalizarSkuFornecedor(item.sku);
    if (itemSku) {
        const porSku = listaProdutos.filter(produto => normalizarSkuFornecedor(produto.sku) === itemSku);
        if (porSku.length === 1) return porSku[0];
    }

    const porReferencia = obterProdutosPorReferenciaFornecedor(item.referencia, listaProdutos);
    if (porReferencia.length === 1) return porReferencia[0];

    return null;
}

function obterProdutosEncomendaClienteFornecedor(encomenda) {
    let produtos = encomenda?.produtos || encomenda?.artigos || [];
    if (typeof produtos === "string") {
        try {
            produtos = JSON.parse(produtos);
        } catch (_) {
            produtos = [];
        }
    }
    return Array.isArray(produtos) ? produtos : [];
}

function normalizarEncomendaClienteFornecedor(encomenda) {
    if (!encomenda) return null;
    return {
        id: encomenda.id || "",
        estado: encomenda.estado || "",
        criado_em: encomenda.created_at || encomenda.criado_em || "",
        produtos: obterProdutosEncomendaClienteFornecedor(encomenda)
    };
}

async function carregarVendasClienteFornecedor(forcar = false) {
    if (!forcar && Array.isArray(fornecedorVendasRecentesCache)) return fornecedorVendasRecentesCache;
    if (!forcar && fornecedorVendasRecentesPromessa) return fornecedorVendasRecentesPromessa;

    fornecedorVendasRecentesPromessa = (async () => {
        try {
            if (!fornecedoresClient) throw new Error("Supabase indisponivel.");
            const { data, error } = await fornecedoresClient
                .from("encomendas")
                .select("id,estado,created_at,produtos")
                .order("created_at", { ascending: false })
                .limit(2000);
            if (error) throw error;
            fornecedorVendasRecentesCache = (data || []).map(normalizarEncomendaClienteFornecedor).filter(Boolean);
            return fornecedorVendasRecentesCache;
        } catch (erro) {
            console.warn("Historico de vendas indisponivel para fornecedores.", erro);
            fornecedorVendasRecentesCache = [];
            return fornecedorVendasRecentesCache;
        } finally {
            fornecedorVendasRecentesPromessa = null;
        }
    })();

    return fornecedorVendasRecentesPromessa;
}

function produtoCorrespondeVendaFornecedor(produto, item) {
    if (!produto || !item) return false;
    const produtoId = String(produto.id || "").trim();
    const itemId = String(item.id_produto || item.produto_id || item.id || "").trim();
    if (produtoId && itemId && produtoId === itemId) return true;
    const produtoSku = String(produto.sku || "").trim().toUpperCase();
    const itemSku = String(item.sku || "").trim().toUpperCase();
    return Boolean(produtoSku && itemSku && produtoSku === itemSku);
}

function obterQuantidadeVendaFornecedor(item) {
    return Math.max(1, Math.floor(Number(item?.quantidade ?? item?.qtd ?? 1) || 1));
}

function vendaClienteCanceladaFornecedor(encomenda) {
    const estado = normalizarEstadoPedidoFornecedor(encomenda?.estado);
    return estado === "cancelado"
        || estado === "cancelada"
        || estado === "devolvido"
        || estado === "devolvida";
}

function obterVendasRecentesProdutoFornecedor(produto) {
    if (!Array.isArray(fornecedorVendasRecentesCache)) return 0;
    const limite = Date.now() - (90 * 24 * 60 * 60 * 1000);
    return fornecedorVendasRecentesCache.reduce((total, encomenda) => {
        const data = Date.parse(encomenda.criado_em || "");
        if (!data || data < limite) return total;
        if (vendaClienteCanceladaFornecedor(encomenda)) return total;
        return total + obterProdutosEncomendaClienteFornecedor(encomenda)
            .filter((item) => produtoCorrespondeVendaFornecedor(produto, item))
            .reduce((subtotal, item) => subtotal + obterQuantidadeVendaFornecedor(item), 0);
    }, 0);
}

function criarIndiceVendasRecentesFornecedor() {
    const indice = new Map();
    if (!Array.isArray(fornecedorVendasRecentesCache)) return indice;
    const limite = Date.now() - (90 * 24 * 60 * 60 * 1000);
    fornecedorVendasRecentesCache.forEach((encomenda, indiceEncomenda) => {
        const data = Date.parse(encomenda.criado_em || "");
        if (!data || data < limite) return;
        if (vendaClienteCanceladaFornecedor(encomenda)) return;
        obterProdutosEncomendaClienteFornecedor(encomenda).forEach((item, indiceItem) => {
            const quantidade = obterQuantidadeVendaFornecedor(item);
            const itemKey = [
                encomenda.id || indiceEncomenda,
                item.id_produto || item.produto_id || item.id || "",
                item.sku || "",
                item.referencia || "",
                indiceItem
            ].join("|");
            [
                item.id_produto,
                item.produto_id,
                item.id,
                item.sku
            ].forEach((valor) => {
                const chave = normalizarReferenciaListaFornecedor(valor);
                if (!chave) return;
                if (!indice.has(chave)) indice.set(chave, []);
                indice.get(chave).push({ itemKey, quantidade });
            });
        });
    });
    return indice;
}

function obterVendasRecentesProdutoPorIndiceFornecedor(produto, indice) {
    if (!indice?.size) return 0;
    const chaves = new Set([
        normalizarReferenciaListaFornecedor(produto.id),
        normalizarReferenciaListaFornecedor(produto.sku)
    ].filter(Boolean));
    let total = 0;
    const contados = new Set();
    chaves.forEach((chave) => {
        (indice.get(chave) || []).forEach((entrada) => {
            if (!entrada?.itemKey || contados.has(entrada.itemKey)) return;
            contados.add(entrada.itemKey);
            total += Number(entrada.quantidade || 0);
        });
    });
    return total;
}

function produtoPassaFiltroTopFornecedor(produto, filtroTop) {
    if (!filtroTop || filtroTop === "todos") return true;
    const valorTop = String(obterTopProdutoFornecedor(produto) || "").trim();
    if (filtroTop === "sim" || filtroTop === "top") return Boolean(valorTop);
    if (filtroTop === "nao" || filtroTop === "sem-top") return !valorTop;
    return true;
}

function produtoPassaFiltroArquivadoFornecedor(produto, filtroArquivado) {
    if (!filtroArquivado || filtroArquivado === "todos") return true;
    const arquivado = obterBooleanoProdutoFornecedor(produto?.arquivado);
    if (filtroArquivado === "sim" || filtroArquivado === "arquivado") return arquivado;
    if (filtroArquivado === "nao" || filtroArquivado === "sem-arquivado") return !arquivado;
    return true;
}

function obterQuantidadeSelecionadaFornecedor(id) {
    const item = fornecedorSelecao.find(selecionado => String(selecionado.id) === String(id));
    return Number(item?.quantidade || 0);
}

// Referências que não identificam um conjunto ("Personalizado", "-", ...): cada figura é independente.
function referenciaGenericaFornecedor(referencia) {
    const ref = normalizarReferenciaListaFornecedor(referencia);
    return !ref || ["PERSONALIZADO", "PERSONALIZADA", "CUSTOM", "-", "--"].includes(ref);
}

function obterProdutosRelacionadosQuantidadeFornecedor(produto) {
    if (referenciaGenericaFornecedor(produto?.referencia)) return produto ? [produto] : [];
    const relacionados = obterProdutosPorReferenciaFornecedor(produto?.referencia);
    if (relacionados.length > 1) return relacionados;
    return produto ? [produto] : [];
}

function definirQuantidadeMapaFornecedor(produto, valor, opcoes = {}) {
    const quantidade = Math.max(0, Math.floor(Number(valor) || 0));
    const produtos = obterProdutosRelacionadosQuantidadeFornecedor(produto);

    produtos.forEach((produtoRelacionado) => {
        const id = String(produtoRelacionado.id);
        const indice = fornecedorSelecao.findIndex(item => String(item.id) === id);

        if (quantidade <= 0) {
            if (indice >= 0) fornecedorSelecao.splice(indice, 1);
        } else if (indice >= 0) {
            fornecedorSelecao[indice] = { ...fornecedorSelecao[indice], ...produtoRelacionado, quantidade };
        } else {
            fornecedorSelecao.push({ ...produtoRelacionado, quantidade });
        }
    });

    guardarSelecaoFornecedor();
    executarPreservandoScrollFornecedor(() => {
        if (opcoes.atualizarResultados) renderizarResultadosFornecedor();
        renderizarSelecionadosFornecedor();
    });
}

function normalizarReferenciaListaFornecedor(valor) {
    return String(valor || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "");
}

function obterCandidatosReferenciaListaFornecedor(referencia) {
    const texto = String(referencia || "").trim();
    if (!texto) return [];
    const candidatos = [texto];
    texto.split("/").forEach(parte => {
        const limpa = parte.trim();
        if (limpa) candidatos.push(limpa);
    });
    return [...new Set(candidatos.map(normalizarReferenciaListaFornecedor).filter(Boolean))];
}

function correspondeReferenciaListaFornecedor(referenciaA, referenciaB) {
    const candidatosA = obterCandidatosReferenciaListaFornecedor(referenciaA);
    const candidatosB = obterCandidatosReferenciaListaFornecedor(referenciaB);
    if (!candidatosA.length || !candidatosB.length) return false;
    return candidatosA.some(valor => candidatosB.includes(valor));
}

function encontrarProdutoListaFinalFornecedor(referencia) {
    if (!String(referencia || "").trim()) return null;
    const produtos = obterProdutosPorReferenciaFornecedor(referencia);
    return produtos.length === 1 ? produtos[0] : null;
}

function criarItemFornecedorAPartirListaFinal(analisada, produto = null) {
    const quantidade = Math.max(1, Math.floor(Number(analisada.quantidade) || 1));
    const precoCusto = Math.max(0, Number(analisada.preco_custo) || 0);
    if (produto) {
        return criarItemFornecedorAPartirSelecao({
            ...produto,
            quantidade,
            preco_custo: precoCusto
        }, "lista-final");
    }
    return normalizarItemPedidoFornecedor({
        id: "",
        nome: `Ref. ${analisada.referencia}`,
        referencia: analisada.referencia,
        sku: "",
        tema: "",
        subtema: "",
        quantidade,
        quantidade_original: quantidade,
        falta_os: 0,
        estado_fornecedor: "",
        origem_ajuste: "lista-final",
        data_origem_ajuste: dataOsAgoraFornecedor(),
        recebido: 0,
        preco_custo: precoCusto,
        preco: precoCusto,
        sem_catalogo: true
    });
}

function chaveProdutoListaFinalFornecedor(produto, referenciaLista) {
    if (produto?.id) return `id:${String(produto.id)}`;
    return `ref:${normalizarReferenciaListaFornecedor(referenciaLista)}`;
}

function localizarEntradaListaImportadaFornecedor(referenciaLinha, porReferencia) {
    for (const [chave, entrada] of porReferencia.entries()) {
        if (chave === normalizarReferenciaListaFornecedor(referenciaLinha)) return entrada;
        if (correspondeReferenciaListaFornecedor(entrada.referencia, referenciaLinha)) return entrada;
    }
    return null;
}

function converterNumeroListaFornecedor(valor) {
    const texto = String(valor || "")
        .replace(/[€\s]/g, "")
        .replace(",", ".")
        .replace(/[^0-9.-]/g, "");
    const numero = Number(texto);
    return Number.isFinite(numero) ? numero : 0;
}

function dividirLinhaListaFinalFornecedor(linha) {
    const texto = String(linha || "").trim();
    if (!texto) return [];
    if (texto.includes("\t")) return texto.split("\t");
    if (texto.includes(";")) return texto.split(";");
    if (/^[^,]+,\s*\d+,\s*[\d,.]+\s*€?$/i.test(texto)) return texto.split(",");
    return texto.split(/\s+/);
}

function limparListaOsEdicaoFornecedor() {
    const modal = document.getElementById("fornecedor-edicao-modal");
    const area = modal?.querySelector("#fornecedor-edicao-lista-os");
    if (area) area.value = "";
}

function definirSelecaoLinhaQuantidadeMapa(input, ativa) {
    const linha = input?.closest("tr");
    if (!linha) return;
    linha.classList.toggle("mapa-linha-quantidade-ativa", ativa);
}

function ligarSelecaoLinhaQuantidadeMapa(input) {
    input.addEventListener("focus", () => {
        const tabela = input.closest(".mapas-produtos-tabela");
        if (!tabela) return;
        tabela.querySelectorAll("tbody tr.mapa-linha-quantidade-ativa")
            .forEach(linha => linha.classList.remove("mapa-linha-quantidade-ativa"));
        definirSelecaoLinhaQuantidadeMapa(input, true);
    });
    input.addEventListener("blur", () => definirSelecaoLinhaQuantidadeMapa(input, false));
}

function obterCaixaScrollQuantidadeMapa(input) {
    return input?.closest("#fornecedor-resultados, #fornecedor-selecionados") || null;
}

function elementoTemScrollVerticalFornecedor(elemento) {
    if (!elemento) return false;
    const estilos = window.getComputedStyle(elemento);
    return ["auto", "scroll", "overlay"].includes(estilos.overflowY)
        && elemento.scrollHeight > elemento.clientHeight + 1;
}

function obterInputNumeroRodaFornecedor(alvo) {
    if (alvo instanceof HTMLInputElement) return alvo;
    if (alvo instanceof Element) return alvo.closest("input");
    return null;
}

function inputNumeroPertenceFornecedores(input) {
    return input instanceof HTMLInputElement
        && input.type === "number"
        && Boolean(input.closest("#fornecedores-aplicacao, #fornecedor-pedido-modal, #fornecedor-edicao-modal"));
}

function obterContentorScrollNumeroFornecedor(input) {
    let atual = input?.parentElement || null;
    while (atual && atual !== document.body) {
        if (elementoTemScrollVerticalFornecedor(atual)) return atual;
        atual = atual.parentElement;
    }
    return null;
}

function bloquearAlteracaoNumeroPorRodaFornecedor(evento) {
    const input = obterInputNumeroRodaFornecedor(evento.target);
    if (!inputNumeroPertenceFornecedores(input)) return;
    // Sem foco, a roda nao altera o numero: deixa o scroll normal (suave) do navegador.
    if (document.activeElement !== input) return;

    evento.preventDefault();
    if (document.activeElement === input) input.blur();

    const contentor = obterContentorScrollNumeroFornecedor(input);
    if (contentor) {
        contentor.scrollTop += evento.deltaY;
        contentor.scrollLeft += evento.deltaX;
    } else {
        window.scrollBy({ top: evento.deltaY, left: evento.deltaX, behavior: "auto" });
    }
}

function ajustarScrollJanelaParaElementoFornecedor(elemento) {
    if (!elemento) return;
    const rect = elemento.getBoundingClientRect();
    const alturaCabecalho = document.querySelector(".cabecalho-site-admin")?.getBoundingClientRect().height || 0;
    const topoMinimo = Math.max(12, alturaCabecalho + 10);
    const fundoMaximo = window.innerHeight - 72;

    if (rect.bottom > fundoMaximo) {
        window.scrollBy({ top: rect.bottom - fundoMaximo, left: 0, behavior: "auto" });
    } else if (rect.top < topoMinimo) {
        window.scrollBy({ top: rect.top - topoMinimo, left: 0, behavior: "auto" });
    }
}

function garantirInputVisivelNoScroll(caixa, input) {
    if (!input) return;
    const linha = input.closest("tr") || input;

    const ajustar = () => {
        if (elementoTemScrollVerticalFornecedor(caixa)) {
            const margem = 12;
            const caixaRect = caixa.getBoundingClientRect();
            const inputRect = linha.getBoundingClientRect();

            if (inputRect.bottom > caixaRect.bottom - margem) {
                caixa.scrollTop += inputRect.bottom - caixaRect.bottom + margem;
            } else if (inputRect.top < caixaRect.top + margem) {
                caixa.scrollTop -= caixaRect.top - inputRect.top + margem;
            }
        }

        ajustarScrollJanelaParaElementoFornecedor(linha);
    };

    ajustar();
    requestAnimationFrame(ajustar);
}

function obterIndiceCelulaQuantidadeMapa(input) {
    const celula = input?.closest("td");
    const linha = celula?.parentElement;
    if (!celula || !linha) return -1;
    return Array.from(linha.children).indexOf(celula);
}

function obterInputsQuantidadeMesmaColunaMapa(inputAtual, container) {
    const indiceCelula = obterIndiceCelulaQuantidadeMapa(inputAtual);
    if (indiceCelula < 0) return [];

    return Array.from(container.querySelectorAll("tbody tr"))
        .map((linha) => linha.children[indiceCelula]?.querySelector(".mapa-quantidade-input"))
        .filter(input => input && !input.disabled && input.offsetParent !== null);
}

function inputEhQuantidadeFornecedor(elemento) {
    return elemento instanceof HTMLInputElement
        && (
            elemento.classList.contains("mapa-quantidade-input")
            || elemento.classList.contains("fornecedor-quantidade-input")
            || elemento.classList.contains("fornecedor-recebido-input")
        );
}

function obterInputsQuantidadeMesmoBlocoFornecedor(inputAtual) {
    const tabela = inputAtual?.closest(".mapas-produtos-tabela");
    if (tabela) return obterInputsQuantidadeMesmaColunaMapa(inputAtual, tabela);

    const bloco = inputAtual?.closest("#fornecedor-selecionados, .fornecedor-pedido-produtos-lista, .fornecedor-pedido-produtos");
    if (!bloco) return [];

    const seletor = inputAtual.classList.contains("fornecedor-recebido-input")
        ? ".fornecedor-recebido-input"
        : ".mapa-quantidade-input, .fornecedor-quantidade-input";

    return Array.from(bloco.querySelectorAll(seletor))
        .filter(input => inputEhQuantidadeFornecedor(input) && !input.disabled && input.offsetParent !== null);
}

function focarQuantidadeMapaRelativa(inputAtual, direcao, caixa) {
    const inputs = obterInputsQuantidadeMesmoBlocoFornecedor(inputAtual);
    const indiceAtual = inputs.indexOf(inputAtual);
    if (indiceAtual < 0) return false;

    const proximo = inputs[indiceAtual + direcao];
    if (!proximo) return true;

    proximo.focus({ preventScroll: true });
    proximo.select();
    garantirInputVisivelNoScroll(caixa || obterCaixaScrollQuantidadeMapa(proximo), proximo);
    return true;
}

function tratarTeclaQuantidadeMapa(evento) {
    if (evento.key !== "Tab") return;
    const inputAtual = inputEhQuantidadeFornecedor(evento.target) ? evento.target : evento.currentTarget;
    if (!inputEhQuantidadeFornecedor(inputAtual)) return;

    const caixa = obterCaixaScrollQuantidadeMapa(inputAtual);

    evento.preventDefault();
    evento.stopPropagation();
    evento.stopImmediatePropagation?.();
    const direcao = evento.shiftKey ? -1 : 1;
    focarQuantidadeMapaRelativa(inputAtual, direcao, caixa);
}

function capturarTabQuantidadeFornecedor(evento) {
    if (evento.key !== "Tab") return;
    if (!inputEhQuantidadeFornecedor(evento.target)) return;
    tratarTeclaQuantidadeMapa(evento);
}

function obterPendentesProdutoFornecedor(produto) {
    return obterPendentesDetalhadosProdutoFornecedor(produto).total;
}

function obterQuantidadePedidaPendenteFornecedor(item) {
    if (itemPedidoExNaoCompradoFornecedor(item)) return 0;
    return Math.max(0, Math.floor(Number(
        item?.quantidade ?? item?.qtd ?? item?.quantidade_original ?? item?.quantidade_inicial ?? 0
    )));
}

// Índice das linhas por receber (encomendas abertas), com as chaves já normalizadas.
// É reconstruído no máximo uma vez por tarefa (limpo no fim da tarefa atual), para que
// ordenar/desenhar centenas de produtos não volte a percorrer todas as encomendas por produto.
let fornecedorIndicePendentesCache = null;

function obterIndicePendentesFornecedor() {
    if (fornecedorIndicePendentesCache) return fornecedorIndicePendentesCache;
    const indice = { porId: new Map(), porSku: new Map(), porRef: new Map(), cache: new Map() };
    const juntar = (mapa, chave, entrada) => {
        if (!chave) return;
        if (!mapa.has(chave)) mapa.set(chave, []);
        mapa.get(chave).push(entrada);
    };
    let ordem = 0;
    fornecedorPedidos.forEach(pedido => {
        if (!pedido || pedido.estado === "Recebida" || pedido.estado === "Cancelada" || !Array.isArray(pedido.itens)) return;
        pedido.itens.forEach(item => {
            if (!item) return;
            const quantidade = obterQuantidadePedidaPendenteFornecedor(item);
            const recebido = Math.max(0, Math.floor(Number(item.recebido || 0)));
            const pendente = Math.max(0, quantidade - recebido);
            if (pendente <= 0) return;
            const entrada = {
                ordem: ordem++,
                pendente,
                texto: `${pedido.codigo || "Encomenda"}${pedido.fornecedor ? ` - ${pedido.fornecedor}` : ""}: ${pendente}`
            };
            juntar(indice.porId, obterIdProdutoItemFornecedor(item), entrada);
            juntar(indice.porSku, normalizarSkuFornecedor(item.sku), entrada);
            obterCandidatosReferenciaListaFornecedor(item.referencia).forEach(chave => juntar(indice.porRef, chave, entrada));
        });
    });
    fornecedorIndicePendentesCache = indice;
    const limpar = () => { fornecedorIndicePendentesCache = null; };
    if (typeof window.setTimeout === "function") window.setTimeout(limpar, 0); else limpar();
    return indice;
}

function obterPendentesDetalhadosProdutoFornecedor(produto) {
    if (!produto) return { total: 0, detalhes: [] };
    const indice = obterIndicePendentesFornecedor();
    const chaveCache = produto;
    const emCache = indice.cache.get(chaveCache);
    if (emCache) return emCache;

    const encontradas = new Set();
    const somar = (lista) => (lista || []).forEach(entrada => encontradas.add(entrada));
    somar(indice.porId.get(String(produto.id || "").trim()));
    const sku = normalizarSkuFornecedor(produto.sku);
    if (sku) somar(indice.porSku.get(sku));
    const produtoRef = normalizarReferenciaListaFornecedor(produto.referencia);
    if (!["PERSONALIZADO", "PERSONALIZADA", "CUSTOM"].includes(produtoRef)) {
        obterCandidatosReferenciaListaFornecedor(produto.referencia).forEach(chave => somar(indice.porRef.get(chave)));
    }

    const entradas = Array.from(encontradas).sort((a, b) => a.ordem - b.ordem);
    const resultado = {
        total: entradas.reduce((soma, entrada) => soma + entrada.pendente, 0),
        detalhes: entradas.map(entrada => entrada.texto)
    };
    indice.cache.set(chaveCache, resultado);
    return resultado;
}

async function carregarCatalogoFornecedores() {
    const respostaAdmin = await fornecedoresClient.rpc('listar_produtos_plataforma_admin');
    const produtos = Array.isArray(respostaAdmin.data) ? respostaAdmin.data : [];

    if (respostaAdmin.error) {
        console.warn('Catalogo administrativo indisponivel.', respostaAdmin.error);
        throw new Error('Execute o SQL atualizado no Supabase para carregar o catalogo administrativo.');
    } else if (produtos.length && !produtos.some(produto =>
        Object.prototype.hasOwnProperty.call(produto, "lego")
        && Object.prototype.hasOwnProperty.call(produto, "top")
        && Object.prototype.hasOwnProperty.call(produto, "fornecedores")
        && Object.prototype.hasOwnProperty.call(produto, "tema")
        && Object.prototype.hasOwnProperty.call(produto, "subtema")
        && Object.prototype.hasOwnProperty.call(produto, "referencia")
        && Object.prototype.hasOwnProperty.call(produto, "novidade")
    )) {
        definirStatusFornecedor('O Supabase ainda nao esta a devolver todos os campos dos fornecedores. Execute o SQL atualizado.', true);
    }

    fornecedorProdutos = [];
    fundirProdutosFornecedor(produtos);

    fornecedorSelecao = fornecedorSelecao.map(item => {
        const atual = obterProdutoAtual(item.id);
        if (!atual) return null;
        return { ...atual, quantidade: Math.max(1, Number(item.quantidade) || 1) };
    }).filter(Boolean);
    guardarSelecaoFornecedor();
}

function estaPaginaFornecedoresUnificada() {
    return Boolean(
        document.body?.classList.contains("pagina-fornecedores-unificada")
    );
}

function obterTopProdutoFornecedor(produto) {
    return produto?.top || produto?.tipo || produto?.destaque || "";
}

function obterLegoProdutoFornecedor(produto) {
    return String(produto?.lego || produto?.marca || "").trim();
}

function criarCelulaMapaFornecedor(texto, className = "") {
    const celula = document.createElement("td");
    if (className) celula.className = className;
    celula.textContent = texto ?? "";
    return celula;
}

function criarInputEdicaoMapa(form, id, rotulo, valor, tipo = "text", opcoes = {}) {
    const label = document.createElement("label");
    label.setAttribute("for", id);
    label.className = opcoes.largo ? "mapas-produto-campo mapas-produto-campo-largo" : "mapas-produto-campo";
    label.textContent = rotulo;

    const input = document.createElement(opcoes.multilinha ? "textarea" : "input");
    input.id = id;
    input.name = id;
    if (!opcoes.multilinha) input.type = tipo;
    input.value = valor ?? "";
    if (opcoes.required) input.required = true;
    if (opcoes.min !== undefined) input.min = String(opcoes.min);
    if (opcoes.step !== undefined) input.step = String(opcoes.step);
    if (opcoes.rows) input.rows = opcoes.rows;

    label.appendChild(input);
    form.appendChild(label);
    return input;
}

function criarCheckboxEdicaoMapa(form, id, rotulo, marcado) {
    const label = document.createElement("label");
    label.className = "mapas-edicao-checkbox";
    const input = document.createElement("input");
    input.id = id;
    input.name = id;
    input.type = "checkbox";
    input.checked = Boolean(marcado);
    const texto = document.createElement("span");
    texto.textContent = rotulo;
    label.append(input, texto);
    form.appendChild(label);
    return input;
}

function criarSelectEdicaoMapa(form, id, rotulo, valor, opcoes = []) {
    const label = document.createElement("label");
    label.setAttribute("for", id);
    label.className = "mapas-produto-campo";
    label.textContent = rotulo;

    const select = document.createElement("select");
    select.id = id;
    select.name = id;

    opcoes.forEach(({ valor: valorOpcao, texto }) => {
        const option = document.createElement("option");
        option.value = valorOpcao;
        option.textContent = texto;
        select.appendChild(option);
    });

    select.value = valor ?? "";
    label.appendChild(select);
    form.appendChild(label);
    return select;
}

function criarSecaoEdicaoMapa(titulo, classe = "") {
    const secao = document.createElement("fieldset");
    secao.className = `mapas-produto-secao ${classe}`.trim();
    const legenda = document.createElement("legend");
    legenda.textContent = titulo;
    secao.appendChild(legenda);
    return secao;
}

function obterTotalUnidadesEncomendaFornecedor() {
    return fornecedorSelecao.reduce((soma, item) => soma + Math.max(0, Number(item.quantidade || 0)), 0);
}

function obterTextoTotalFigurasEncomendaFornecedor() {
    return String(obterTotalUnidadesEncomendaFornecedor());
}

const CHAVE_ALVO_UNIDADES_FORNECEDOR = "fp-fornecedor-alvo-unidades";
var fornecedorSoNaEncomenda = false;

function garantirBotaoSoNaEncomendaFornecedor(referencia) {
    let botao = document.getElementById("fornecedor-so-na-encomenda");
    if (botao || !referencia?.parentNode) return botao;
    botao = document.createElement("button");
    botao.type = "button";
    botao.id = "fornecedor-so-na-encomenda";
    botao.className = "wallapop-botao fornecedor-so-na-encomenda";
    const atualizarTextoBotao = () => {
        botao.textContent = fornecedorSoNaEncomenda ? "Ver todas" : "Ver selecionadas";
        botao.title = fornecedorSoNaEncomenda
            ? "Mostrar todas as figuras"
            : "Mostrar só as figuras selecionadas (com quantidade)";
    };
    atualizarTextoBotao();
    botao.addEventListener("click", () => {
        fornecedorSoNaEncomenda = !fornecedorSoNaEncomenda;
        atualizarTextoBotao();
        if (typeof reiniciarLimiteResultadosFornecedor === "function") reiniciarLimiteResultadosFornecedor();
        renderizarResultadosFornecedor();
    });
    referencia.insertAdjacentElement("afterend", botao);
    return botao;
}

/* ===== Sugerir quantidades (vendas dos ultimos 3 meses x meses a cobrir - previsto) ===== */
const CHAVE_SUGERIR_MESES_FORNECEDOR = "fp-fornecedor-sugerir-meses";
// Cada figura sugerida leva pelo menos esta quantidade.
const MINIMO_SUGERIR_FORNECEDOR = 3;

function obterResultadosFiltradosSugestaoFornecedor() {
    const { termo, fornecedor, filtrosMarcacao, filtroTop, filtroArquivado, filtroTema } = obterControlosResultadosFornecedor();
    const indiceVendasRecentes = criarIndiceVendasRecentesFornecedor();
    return fornecedorProdutos
        .map((produto) => ({
            produto,
            score: calcularScoreResultadoFornecedor(produto, termo),
            vendas_3m: obterVendasRecentesProdutoPorIndiceFornecedor(produto, indiceVendasRecentes),
        }))
        .filter((item) => (
            (!termo || item.score < 99)
            && produtoPassaFiltrosMarcacaoFornecedor(item.produto, fornecedor, filtrosMarcacao)
            && produtoPassaFiltroTopFornecedor(item.produto, filtroTop)
            && produtoPassaFiltroArquivadoFornecedor(item.produto, filtroArquivado)
            && produtoPassaFiltroTemaFornecedor(item.produto, filtroTema)
        ));
}

function calcularSugestoesFornecedor(meses, substituir) {
    const grupos = new Set();
    const sugestoes = [];
    obterResultadosFiltradosSugestaoFornecedor().forEach(({ produto, vendas_3m }) => {
        const vendas = Math.max(0, Number(vendas_3m) || 0);
        if (vendas <= 0) return;
        const referencia = referenciaGenericaFornecedor(produto?.referencia) ? "" : normalizarReferenciaListaFornecedor(produto?.referencia);
        const grupo = referencia ? `ref:${referencia}` : `id:${produto.id}`;
        if (grupos.has(grupo)) return;
        grupos.add(grupo);
        const atual = obterQuantidadeSelecionadaFornecedor(produto.id);
        if (atual > 0 && !substituir) return;
        const previsto = Number(produto.stock || 0) + obterPendentesProdutoFornecedor(produto);
        let necessario = Math.ceil((vendas / 3) * meses - previsto);
        if (necessario <= 0) return;
        // Falta só 1 (o mínimo daria 2 a mais): se o previsto já cobre 2 meses de vendas, não sugere.
        if (necessario === 1 && previsto >= Math.ceil((vendas / 3) * 2)) return;
        necessario = Math.max(necessario, MINIMO_SUGERIR_FORNECEDOR);
        const embalagem = Math.max(1, Math.floor(Number(produto.unidades_por_embalagem) || 1));
        if (embalagem > 1) necessario = Math.ceil(necessario / embalagem) * embalagem;
        sugestoes.push({ produto, vendas, necessario, embalagem, atual });
    });
    return sugestoes;
}

function aplicarSugestoesFornecedor(meses, substituir) {
    let sugestoes = calcularSugestoesFornecedor(meses, substituir);
    const alvo = lerAlvoUnidadesFornecedor();
    // Unidades que ficam como estao (escritas a mao e nao substituidas).
    const idsSugeridos = new Set(sugestoes.map(item => String(item.produto.id)));
    const existentes = fornecedorSelecao
        .filter(item => !idsSugeridos.has(String(item.id)))
        .reduce((soma, item) => soma + Math.max(0, Number(item.quantidade || 0)), 0);
    let avisoAlvo = "";

    if (alvo > 0) {
        let restante = Math.max(0, alvo - existentes);
        const ordenadas = sugestoes.slice().sort((a, b) => b.vendas - a.vendas || b.necessario - a.necessario);
        const escolhidas = [];
        ordenadas.forEach(item => {
            if (restante <= 0) return;
            let quantidade = Math.min(item.necessario, restante);
            if (item.embalagem > 1) quantidade = Math.floor(quantidade / item.embalagem) * item.embalagem;
            // Nunca abaixo do mínimo: sem unidades suficientes para o alvo, a figura fica de fora.
            if (quantidade <= 0 || quantidade < MINIMO_SUGERIR_FORNECEDOR) return;
            escolhidas.push({ ...item, necessario: quantidade });
            restante -= quantidade;
        });
        sugestoes = escolhidas;
        const totalFinal = existentes + sugestoes.reduce((soma, item) => soma + item.necessario, 0);
        if (totalFinal < alvo) avisoAlvo = ` Faltam ${alvo - totalFinal} un. para o alvo de ${alvo}.`;
    }

    // Figuras com a mesma referência (ex.: as 17 do "Lote 17", que se compram juntas) entram com a mesma
    // quantidade, mas só as que passam nos filtros de marcação: as OS/EX no fornecedor ficam de fora.
    const { fornecedor: fornecedorSugerir, filtrosMarcacao: filtrosSugerir } = obterControlosResultadosFornecedor();
    sugestoes.forEach(({ produto, necessario }) => {
        obterProdutosRelacionadosQuantidadeFornecedor(produto)
            .filter((relacionado) => String(relacionado.id) === String(produto.id)
                || produtoPassaFiltrosMarcacaoFornecedor(relacionado, fornecedorSugerir, filtrosSugerir))
            .forEach((relacionado) => {
            const id = String(relacionado.id);
            const indice = fornecedorSelecao.findIndex(item => String(item.id) === id);
            if (indice >= 0) fornecedorSelecao[indice] = { ...fornecedorSelecao[indice], ...relacionado, quantidade: necessario };
            else fornecedorSelecao.push({ ...relacionado, quantidade: necessario });
        });
    });

    const unidades = sugestoes.reduce((soma, item) => soma + item.necessario, 0);
    if (!sugestoes.length) {
        definirStatusFornecedor(`Nada a sugerir: com as vendas dos últimos 3 meses, o previsto já cobre ${meses} ${meses === 1 ? "mês" : "meses"}.${avisoAlvo}`);
        return;
    }
    guardarSelecaoFornecedor();
    if (!fornecedorSoNaEncomenda) {
        document.getElementById("fornecedor-so-na-encomenda")?.click();
    }
    executarPreservandoScrollFornecedor(() => {
        renderizarResultadosFornecedor();
        renderizarSelecionadosFornecedor();
    });
    definirStatusFornecedor(`Sugeridas ${sugestoes.length} ${sugestoes.length === 1 ? "figura" : "figuras"} · ${unidades} un. (cobrir ${meses} ${meses === 1 ? "mês" : "meses"}).${avisoAlvo}`);
}

function fecharModalSugerirFornecedor() {
    const modal = document.getElementById("fornecedor-sugerir-modal");
    if (modal) modal.hidden = true;
    document.removeEventListener("keydown", teclaModalSugerirFornecedor);
}

function teclaModalSugerirFornecedor(evento) {
    if (evento.key === "Escape") fecharModalSugerirFornecedor();
}

function abrirModalSugerirFornecedor() {
    let modal = document.getElementById("fornecedor-sugerir-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "fornecedor-sugerir-modal";
        modal.className = "fornecedor-edicao-modal";
        modal.setAttribute("role", "dialog");
        modal.setAttribute("aria-modal", "true");
        modal.setAttribute("aria-labelledby", "fornecedor-sugerir-titulo");
        modal.innerHTML = `
            <div class="fornecedor-edicao-dialog fornecedor-sugerir-dialog">
                <div class="fornecedor-edicao-topo fornecedor-sugerir-topo">
                    <h3 id="fornecedor-sugerir-titulo">Sugerir quantidades</h3>
                    <div class="fornecedor-edicao-topo-acoes">
                        <button type="button" id="fornecedor-sugerir-aplicar" class="wallapop-botao wallapop-botao-destaque wallapop-botao-guardar">Sugerir</button>
                        <button type="button" id="fornecedor-sugerir-fechar" class="fornecedor-edicao-fechar">Fechar</button>
                    </div>
                </div>
                <div class="fornecedor-sugerir-corpo">
                    <label for="fornecedor-sugerir-meses">
                        Cobrir vendas de
                        <select id="fornecedor-sugerir-meses">
                            <option value="1">1 mês</option>
                            <option value="2">2 meses</option>
                            <option value="3">3 meses</option>
                            <option value="6">6 meses</option>
                        </select>
                    </label>
                    <label class="fornecedor-sugerir-substituir">
                        <input type="checkbox" id="fornecedor-sugerir-substituir">
                        Substituir quantidades já escritas
                    </label>
                    <p class="fornecedor-sugerir-ajuda">Por figura: vendas dos últimos 3 meses ÷ 3 × meses a cobrir − Prev. (stock + a caminho), no mínimo 3 unidades (se faltar só 1 e o Prev. já cobrir 2 meses, não sugere), arredondado à embalagem. Só entram as figuras da lista com os filtros atuais.</p>
                </div>
            </div>`;
        document.body.appendChild(modal);
        modal.querySelector("#fornecedor-sugerir-fechar").addEventListener("click", fecharModalSugerirFornecedor);
        modal.querySelector("#fornecedor-sugerir-aplicar").addEventListener("click", () => {
            const meses = Math.max(1, Number(modal.querySelector("#fornecedor-sugerir-meses").value) || 3);
            const substituir = modal.querySelector("#fornecedor-sugerir-substituir").checked;
            try { localStorage.setItem(CHAVE_SUGERIR_MESES_FORNECEDOR, String(meses)); } catch (erro) { /* sem armazenamento */ }
            fecharModalSugerirFornecedor();
            aplicarSugestoesFornecedor(meses, substituir);
        });
    }
    let mesesGuardados = "3";
    try { mesesGuardados = localStorage.getItem(CHAVE_SUGERIR_MESES_FORNECEDOR) || "3"; } catch (erro) { mesesGuardados = "3"; }
    const select = modal.querySelector("#fornecedor-sugerir-meses");
    select.value = ["1", "2", "3", "6"].includes(mesesGuardados) ? mesesGuardados : "3";
    modal.querySelector("#fornecedor-sugerir-substituir").checked = false;
    modal.hidden = false;
    document.addEventListener("keydown", teclaModalSugerirFornecedor);
    modal.querySelector("#fornecedor-sugerir-aplicar").focus();
}

function lerAlvoUnidadesFornecedor() {
    const campo = document.getElementById("fornecedor-alvo-unidades");
    const valor = Math.floor(Number(String(campo?.value || "").replace(/[^0-9]/g, "")) || 0);
    return valor > 0 ? valor : 0;
}

function limparAlvoUnidadesFornecedor() {
    const campo = document.getElementById("fornecedor-alvo-unidades");
    if (campo) campo.value = "";
    try { localStorage.removeItem(CHAVE_ALVO_UNIDADES_FORNECEDOR); } catch (erro) { /* sem armazenamento */ }
    atualizarTotalFigurasEncomendaFornecedor();
}

function garantirCampoAlvoUnidadesFornecedor(contador) {
    let campo = document.getElementById("fornecedor-alvo-unidades");
    if (campo || !contador?.parentNode) return campo;
    campo = document.createElement("input");
    campo.type = "text";
    campo.id = "fornecedor-alvo-unidades";
    campo.className = "fornecedor-alvo-unidades";
    campo.inputMode = "numeric";
    campo.autocomplete = "off";
    campo.placeholder = "Alvo";
    campo.title = "Unidades que queres nesta encomenda (só informativo)";
    campo.setAttribute("aria-label", "Unidades alvo da encomenda");
    campo.dataset.semLimparCampo = "1";
    try { campo.value = localStorage.getItem(CHAVE_ALVO_UNIDADES_FORNECEDOR) || ""; } catch (erro) { campo.value = ""; }
    campo.addEventListener("input", () => {
        const limpo = campo.value.replace(/[^0-9]/g, "").slice(0, 5);
        if (limpo !== campo.value) campo.value = limpo;
        try {
            if (limpo) localStorage.setItem(CHAVE_ALVO_UNIDADES_FORNECEDOR, limpo);
            else localStorage.removeItem(CHAVE_ALVO_UNIDADES_FORNECEDOR);
        } catch (erro) { /* sem armazenamento */ }
        atualizarTotalFigurasEncomendaFornecedor();
    });
    contador.insertAdjacentElement("afterend", campo);
    return campo;
}

function atualizarTotalFigurasEncomendaFornecedor() {
    const alvo = document.getElementById("fornecedor-total-figuras-encomenda");
    if (!alvo || !estaPaginaFornecedoresUnificada()) return;
    const botaoSelecionadas = garantirBotaoSoNaEncomendaFornecedor(alvo);
    const campoAlvo = garantirCampoAlvoUnidadesFornecedor(alvo);
    // Ordem fixa: ... Criar | Alvo | contador | Selecionadas
    if (campoAlvo && campoAlvo.nextElementSibling !== alvo) alvo.before(campoAlvo);
    if (botaoSelecionadas && alvo.nextElementSibling !== botaoSelecionadas) alvo.after(botaoSelecionadas);
    const total = obterTotalUnidadesEncomendaFornecedor();
    const objetivo = lerAlvoUnidadesFornecedor();
    alvo.classList.remove("alvo-abaixo", "alvo-atingido", "alvo-acima");
    if (objetivo > 0) {
        alvo.textContent = `${total} un.`;
        alvo.classList.add(total === objetivo ? "alvo-atingido" : (total > objetivo ? "alvo-acima" : "alvo-abaixo"));
        alvo.title = total === objetivo
            ? "Alvo atingido"
            : (total > objetivo ? `${total - objetivo} unidade(s) acima do alvo` : `Faltam ${objetivo - total} unidade(s) para o alvo`);
    } else {
        alvo.textContent = `${obterTextoTotalFigurasEncomendaFornecedor()} un.`;
        alvo.title = "Total de unidades na encomenda";
    }
    alvo.hidden = false;
}

function atualizarBotoesAcaoEncomendaFornecedor() {
    if (!estaPaginaFornecedoresUnificada()) return;
    const temSelecao = fornecedorSelecao.length > 0;
    const botaoLimpar = document.getElementById("btn-limpar-fornecedor");
    const botaoCriar = document.getElementById("btn-criar-fornecedor");
    const botaoJuntar = document.getElementById("btn-juntar-selecao-fornecedor");
    if (botaoLimpar) botaoLimpar.disabled = false;
    if (botaoCriar) botaoCriar.disabled = false;
    if (botaoJuntar) botaoJuntar.disabled = !temSelecao;
}

function atualizarResumoEncomendaFornecedor(opcoes = {}) {
    const alvo = document.getElementById("fornecedor-resumo-encomenda");
    if (!alvo || !estaPaginaFornecedoresUnificada()) return;

    if (typeof opcoes.totalFiltrados === "number") {
        fornecedorResumoEncomenda.totalFiltrados = opcoes.totalFiltrados;
    }
    if (typeof opcoes.apresentados === "number") {
        fornecedorResumoEncomenda.apresentados = opcoes.apresentados;
    }
    if (typeof opcoes.limite === "number") {
        fornecedorResumoEncomenda.limite = opcoes.limite;
    }

    const centro = alvo.querySelector(".fornecedor-resumo-encomenda-centro");
    const totalFiguras = document.getElementById("fornecedor-total-figuras-encomenda");
    if (centro) {
        const status = document.getElementById("fornecedores-status");
        if (totalFiguras && status?.parentElement === centro) {
            centro.insertBefore(totalFiguras, status);
        } else if (totalFiguras) {
            centro.appendChild(totalFiguras);
        }
    } else {
        if (totalFiguras) alvo.appendChild(totalFiguras);
    }

    atualizarTotalFigurasEncomendaFornecedor();
    atualizarBotoesAcaoEncomendaFornecedor();
    atualizarBotaoJuntarSelecaoFornecedor();
}

function obterTextoResumoMarcacaoFornecedor(fornecedor, fornecedorMarcacao, filtroFornecedor) {
    if (!filtroFornecedor || filtroFornecedor === "todos") return "";
    const rotulos = {
        os: "OS",
        ex: "EX",
        "os-ou-ex": "OS ou EX",
        disponivel: "Sem OS nem EX",
        "sem-os": "Todas menos OS"
    };
    const rotulo = rotulos[filtroFornecedor] || filtroFornecedor;
    if (fornecedorMarcacao && fornecedor && fornecedorMarcacao !== fornecedor) {
        return ` | Marcação ${rotulo} de ${fornecedorMarcacao} (encomenda a ${fornecedor})`;
    }
    if (fornecedorMarcacao) {
        return ` | Marcação ${rotulo} de ${fornecedorMarcacao}`;
    }
    return "";
}

function obterTextoResumoFiltrosMarcacaoFornecedor(fornecedor, filtrosMarcacao) {
    const ativos = (filtrosMarcacao || []).filter(filtro => filtro.marcacao && filtro.marcacao !== "todos");
    if (ativos.length <= 1) {
        const filtro = ativos[0];
        return filtro
            ? obterTextoResumoMarcacaoFornecedor(fornecedor, resolverFornecedorMarcacaoFiltro(filtro.fornecedor, fornecedor), filtro.marcacao)
            : "";
    }
    const rotulos = {
        os: "OS",
        ex: "EX",
        "os-ou-ex": "OS ou EX",
        disponivel: "Sem OS nem EX",
        "sem-os": "Todas menos OS"
    };
    const texto = ativos.map(filtro => {
        const fornecedorMarcacao = resolverFornecedorMarcacaoFiltro(filtro.fornecedor, fornecedor);
        return `${fornecedorMarcacao}: ${rotulos[filtro.marcacao] || filtro.marcacao}`;
    }).join(" + ");
    return texto ? ` | Marcações ${texto}` : "";
}

function obterCabecalhoFixoTabelaEncomendaFornecedor() {
    const caixa = document.getElementById("fornecedor-resultados");
    const bloc = caixa?.closest(".fornecedor-tabela-encomenda-bloco");
    if (!bloc || !estaPaginaFornecedoresUnificada()) return null;

    let cabecalhoFixo = bloc.querySelector(".fornecedor-tabela-cabecalho-fixo");
    if (!cabecalhoFixo) {
        cabecalhoFixo = document.createElement("div");
        cabecalhoFixo.className = "fornecedor-tabela-cabecalho-fixo";
        bloc.insertBefore(cabecalhoFixo, caixa);
    }
    return cabecalhoFixo;
}

function removerCabecalhoFixoTabelaEncomendaFornecedor() {
    document.querySelector(".fornecedor-tabela-cabecalho-fixo")?.remove();
}

function limparCabecalhoFixoTabelaEncomendaFornecedor() {
    obterCabecalhoFixoTabelaEncomendaFornecedor()?.replaceChildren();
}

function ligarScrollHorizontalTabelaEncomendaFornecedor() {
    const caixa = document.getElementById("fornecedor-resultados");
    const cabecalhoFixo = document.querySelector(".fornecedor-tabela-cabecalho-fixo");
    if (!caixa || !cabecalhoFixo || caixa.dataset.scrollSync === "1") return;

    caixa.dataset.scrollSync = "1";
    caixa.addEventListener("scroll", () => {
        cabecalhoFixo.scrollLeft = caixa.scrollLeft;
    }, { passive: true });
}

function aplicarColgroupTabelaEncomendaFornecedor(tabela, larguras) {
    let colgroup = tabela.querySelector("colgroup");
    if (!colgroup) {
        colgroup = document.createElement("colgroup");
        tabela.insertBefore(colgroup, tabela.firstChild);
    }
    colgroup.replaceChildren();
    larguras.forEach((largura) => {
        const col = document.createElement("col");
        col.style.width = `${largura}px`;
        colgroup.appendChild(col);
    });
    const larguraTotal = larguras.reduce((total, largura) => total + largura, 0);
    tabela.style.tableLayout = "fixed";
    tabela.style.width = `${larguraTotal}px`;
}

function sincronizarLargurasColunasTabelaEncomendaFornecedor() {
    const cabecalho = document.querySelector(".fornecedor-tabela-cabecalho-fixo .fornecedor-tabela-encomenda");
    const corpo = document.querySelector("#fornecedor-resultados .fornecedor-tabela-encomenda");
    if (!cabecalho || !corpo) return;

    cabecalho.style.tableLayout = "auto";
    corpo.style.tableLayout = "auto";
    cabecalho.style.width = "max-content";
    corpo.style.width = "max-content";
    cabecalho.querySelector("colgroup")?.remove();
    corpo.querySelector("colgroup")?.remove();

    requestAnimationFrame(() => {
        const ths = [...cabecalho.querySelectorAll("th")];
        const linhas = [...corpo.querySelectorAll("tbody tr")];
        if (!ths.length || !linhas.length) return;

        const minimos = [58, 88, 68, 42, 52, 56, 56];
        const larguras = ths.map((_, indice) => minimos[indice] || 0);

        linhas.forEach((linha) => {
            [...linha.children].forEach((celula, indice) => {
                larguras[indice] = Math.max(larguras[indice], celula.offsetWidth);
            });
        });
        ths.forEach((th, indice) => {
            larguras[indice] = Math.max(larguras[indice], th.offsetWidth);
        });

        aplicarColgroupTabelaEncomendaFornecedor(cabecalho, larguras);
        aplicarColgroupTabelaEncomendaFornecedor(corpo, larguras);
    });
}

function observarImagensTabelaEncomendaFornecedor() {
    const corpo = document.querySelector("#fornecedor-resultados .fornecedor-tabela-encomenda");
    if (!corpo) return;

    corpo.querySelectorAll("img").forEach((img) => {
        if (img.complete) return;
        img.addEventListener("load", () => {
            sincronizarLargurasColunasTabelaEncomendaFornecedor();
        }, { once: true });
    });
}

// Soma das quantidades das figuras à vista (todas as que passam nos filtros, não só as já desenhadas).
function textoQtdVistaFornecedor(total) {
    return total > 0 ? ` (${total})` : "";
}

function atualizarQtdVistaFornecedor(idsVista) {
    const total = (idsVista || []).reduce((soma, id) => soma + Math.max(0, obterQuantidadeSelecionadaFornecedor(id)), 0);
    document.querySelectorAll(".fornecedor-qtd-vista").forEach((el) => { el.textContent = textoQtdVistaFornecedor(total); });
}

function criarTheadTabelaEncomendaFornecedor(totalQtdVista = 0) {
    const thead = document.createElement("thead");
    const cabecalho = document.createElement("tr");
    [
        ["", "mapas-col-foto", ""],
        ["Nome", "mapas-col-nome", "nome"],
        ["Ref.", "mapas-col-ref", "ref"],
        ["Stock", "mapas-col-stock", "stock"],
        ["Prev.", "mapas-col-previsto", "previsto"],
        ["Qtd", "mapas-col-qtd", "qtd"],
        ["3 meses", "mapas-col-vendas-3m", "vendas_3m"],
    ].forEach(([texto, classe, coluna]) => {
        const th = document.createElement("th");
        th.className = `${classe} mapas-th-ordenavel`;
        const botao = document.createElement("button");
        botao.type = "button";
        botao.textContent = texto;
        botao.tabIndex = -1;
        if (coluna === "qtd") {
            const soma = document.createElement("span");
            soma.className = "fornecedor-qtd-vista";
            soma.title = "Unidades das figuras à vista";
            soma.textContent = textoQtdVistaFornecedor(totalQtdVista);
            botao.appendChild(soma);
        }
        if (!coluna) {
            botao.disabled = true;
            botao.classList.add("mapas-th-sem-ordenacao");
        } else {
            const ativo = fornecedorMapaOrdenacao.coluna === coluna;
            if (ativo) {
                botao.setAttribute("aria-sort", fornecedorMapaOrdenacao.direcao === "asc" ? "ascending" : "descending");
                botao.textContent += fornecedorMapaOrdenacao.direcao === "asc" ? " ▲" : " ▼";
            }
            botao.addEventListener("click", () => {
                const mesmaColuna = fornecedorMapaOrdenacao.coluna === coluna;
                fornecedorMapaOrdenacao = {
                    coluna,
                    direcao: mesmaColuna && fornecedorMapaOrdenacao.direcao === "asc" ? "desc" : "asc"
                };
                reiniciarLimiteResultadosFornecedor();
                renderizarResultadosFornecedor();
            });
        }
        th.appendChild(botao);
        cabecalho.appendChild(th);
    });
    thead.appendChild(cabecalho);
    return thead;
}

function renderizarResultadosFornecedorTabelaEncomenda(caixa, resultados) {
    caixa.classList.add("fornecedor-resultados-mapa");
    const limiteResultados = Math.max(FORNECEDOR_RESULTADOS_INCREMENTO, Number(fornecedorResumoEncomenda.limite || FORNECEDOR_RESULTADOS_INCREMENTO));

    atualizarResumoEncomendaFornecedor({
        totalFiltrados: resultados.length,
        apresentados: Math.min(resultados.length, limiteResultados),
        limite: limiteResultados
    });

    if (!resultados.length) {
        removerCabecalhoFixoTabelaEncomendaFornecedor();
        return;
    }

    removerCabecalhoFixoTabelaEncomendaFornecedor();

    const envoltorio = document.createElement("div");
    envoltorio.className = "mapas-tabela-wrapper fornecedor-tabela-wrapper-centro";

    const tabela = document.createElement("table");
    tabela.className = "mapas-produtos-tabela fornecedor-tabela-encomenda";
    tabela.dataset.colunaAtiva = fornecedorMapaOrdenacao.coluna || "";

    const idsVista = resultados.map(({ produto }) => produto.id);
    const totalQtdVista = idsVista.reduce((soma, id) => soma + Math.max(0, obterQuantidadeSelecionadaFornecedor(id)), 0);
    tabela.appendChild(criarTheadTabelaEncomendaFornecedor(totalQtdVista));

    const tbody = document.createElement("tbody");
    const resultadosOrdenados = resultados
        .slice()
        .sort((a, b) => compararProdutosPorColunaFornecedor(a, b, fornecedorMapaOrdenacao.coluna, fornecedorMapaOrdenacao.direcao))
        .slice(0, limiteResultados);

    resultadosOrdenados.forEach(({ produto, vendas_3m }) => {
        const atual = produto;
        const linha = document.createElement("tr");
        const stockNumero = Number(atual.stock || 0);
        const pendentes = obterPendentesDetalhadosProdutoFornecedor(atual);
        const pendente = pendentes.total;
        const previsto = stockNumero + pendente;

        const fotoCelula = document.createElement("td");
        fotoCelula.className = "mapas-col-foto";
        fotoCelula.appendChild(criarImagemFornecedor(atual, "fornecedor-miniatura pequena"));
        linha.appendChild(fotoCelula);

        const nomeCelula = document.createElement("td");
        nomeCelula.className = "mapas-col-nome";
        const nomeBotao = document.createElement("button");
        nomeBotao.type = "button";
        nomeBotao.className = "mapas-produto-nome-botao";
        nomeBotao.textContent = atual.nome || "Produto sem nome";
        nomeBotao.title = "Editar produto";
        nomeBotao.tabIndex = -1;
        nomeBotao.addEventListener("click", () => abrirEdicaoProdutoMapa(atual.id));
        nomeCelula.appendChild(nomeBotao);
        linha.appendChild(nomeCelula);

        const refCelula = document.createElement("td");
        refCelula.className = "mapas-col-ref";
        refCelula.textContent = atual.referencia || "-";
        linha.appendChild(refCelula);

        linha.appendChild(criarCelulaMapaFornecedor(stockNumero, `mapas-col-stock mapa-stock-celula ${stockNumero < 0 ? "sem-stock" : ""} ${stockNumero === 0 ? "valor-zero" : ""}`));
        const previstoClasses = [
            "mapas-col-previsto",
            "mapa-previsto-celula",
            previsto < 0 ? "sem-stock" : "",
            previsto === 0 && pendente <= 0 ? "valor-zero" : "",
            pendente > 0 ? "com-pendente" : "",
        ].filter(Boolean).join(" ");
        const previstoCelula = criarCelulaMapaFornecedor(previsto, previstoClasses);
        if (pendentes.detalhes.length) {
            previstoCelula.title = pendentes.detalhes.join("\n");
        }
        linha.appendChild(previstoCelula);

        const qtdCelula = document.createElement("td");
        qtdCelula.className = "mapas-col-qtd";
        const input = document.createElement("input");
        input.type = "number";
        input.min = "0";
        input.step = "1";
        const quantidadeSelecionada = obterQuantidadeSelecionadaFornecedor(atual.id);
        input.value = quantidadeSelecionada > 0 ? String(quantidadeSelecionada) : "";
        if (quantidadeSelecionada <= 0) input.removeAttribute("value");
        input.className = "mapa-quantidade-input";
        input.setAttribute("aria-label", `Quantidade de ${atual.nome || "produto"}`);
        if (quantidadeSelecionada > 0) linha.classList.add("fornecedor-linha-com-quantidade");
        input.addEventListener("input", () => {
            linha.classList.toggle("fornecedor-linha-com-quantidade", Math.floor(Number(input.value) || 0) > 0);
            definirQuantidadeMapaFornecedor(atual, input.value);
            atualizarQtdVistaFornecedor(idsVista);
        });
        input.addEventListener("change", () => { definirQuantidadeMapaFornecedor(atual, input.value); atualizarQtdVistaFornecedor(idsVista); });
        input.addEventListener("blur", () => { definirQuantidadeMapaFornecedor(atual, input.value); atualizarQtdVistaFornecedor(idsVista); });
        ligarSelecaoLinhaQuantidadeMapa(input);
        input.addEventListener("keydown", (evento) => {
            if (evento.key !== "Enter") return;
            evento.preventDefault();
            definirQuantidadeMapaFornecedor(atual, input.value);
            const proximo = linha.nextElementSibling?.querySelector(".mapa-quantidade-input");
            if (proximo) {
                proximo.focus();
                proximo.select?.();
            } else {
                input.blur();
            }
        });
        qtdCelula.appendChild(input);
        linha.appendChild(qtdCelula);

        const vendasRecentes = Number(vendas_3m || 0);
        const vendasCelula = criarCelulaMapaFornecedor(vendasRecentes, `mapas-col-vendas-3m ${vendasRecentes > 0 ? "com-vendas-recentes" : ""}`);
        vendasCelula.title = "Unidades vendidas nos ultimos 3 meses";
        linha.appendChild(vendasCelula);

        tbody.appendChild(linha);
    });

    tabela.appendChild(tbody);
    envoltorio.appendChild(tabela);
    caixa.appendChild(envoltorio);
    verificarCarregamentoProgressivoFornecedor();
}

function renderizarResultadosFornecedor() {
    const caixa = document.getElementById("fornecedor-resultados");
    if (!caixa) return;

    if (estaPaginaFornecedoresUnificada()) {
        caixa.classList.add("fornecedor-resultados-mapa");
    } else {
        removerCabecalhoFixoTabelaEncomendaFornecedor();
        delete caixa.dataset.scrollSync;
        caixa.classList.remove("fornecedor-resultados-mapa");
    }

    const { termo, fornecedor, fornecedorMarcacao, filtroFornecedor, filtrosMarcacao, filtroTop, filtroArquivado, filtroTema, ordenacao } = obterControlosResultadosFornecedor();
    caixa.replaceChildren();
    const indiceVendasRecentes = criarIndiceVendasRecentesFornecedor();

    const resultados = fornecedorProdutos
        .map((produto) => ({
            produto,
            score: calcularScoreResultadoFornecedor(produto, termo),
            vendas_3m: obterVendasRecentesProdutoPorIndiceFornecedor(produto, indiceVendasRecentes),
        }))
        .filter((item) => (
            (!termo || item.score < 99)
            && produtoPassaFiltrosMarcacaoFornecedor(item.produto, fornecedor, filtrosMarcacao)
            && produtoPassaFiltroTopFornecedor(item.produto, filtroTop)
            && produtoPassaFiltroArquivadoFornecedor(item.produto, filtroArquivado)
            && produtoPassaFiltroTemaFornecedor(item.produto, filtroTema)
        ))
        .sort((a, b) => compararProdutosFornecedor(a, b, ordenacao));

    if (estaPaginaFornecedoresUnificada()) {
        if (fornecedorSoNaEncomenda) {
            const naEncomenda = fornecedorProdutos
                .filter((produto) => obterQuantidadeSelecionadaFornecedor(produto.id) > 0)
                .map((produto) => ({
                    produto,
                    score: calcularScoreResultadoFornecedor(produto, termo),
                    vendas_3m: obterVendasRecentesProdutoPorIndiceFornecedor(produto, indiceVendasRecentes),
                }))
                // Também os filtros de marcação (ex.: ver quais das figuras da encomenda estão OS noutro fornecedor).
                .filter((item) => (!termo || item.score < 99)
                    && produtoPassaFiltroTemaFornecedor(item.produto, filtroTema)
                    && produtoPassaFiltrosMarcacaoFornecedor(item.produto, fornecedor, filtrosMarcacao));
            renderizarResultadosFornecedorTabelaEncomenda(caixa, naEncomenda);
            if (!naEncomenda.length) {
                const vazio = document.createElement("p");
                vazio.className = "fornecedor-vazio";
                const temProdutos = fornecedorProdutos.some((produto) => obterQuantidadeSelecionadaFornecedor(produto.id) > 0);
                vazio.textContent = temProdutos
                    ? "Nenhuma figura da encomenda passa nos filtros de marcação."
                    : "Ainda não há produtos nesta encomenda.";
                caixa.appendChild(vazio);
            }
            return;
        }
        renderizarResultadosFornecedorTabelaEncomenda(caixa, resultados);
        return;
    }

    caixa.classList.remove("fornecedor-resultados-mapa");

    const resumo = document.createElement("p");
    resumo.className = "fornecedor-contagem-lista";
    const resumoMarcacao = obterTextoResumoFiltrosMarcacaoFornecedor(fornecedor, filtrosMarcacao);
    resumo.textContent = resultados.length
        ? `${resultados.length} produto(s) apresentados${resumoMarcacao}`
        : "Nenhum produto encontrado.";
    caixa.appendChild(resumo);

    resultados.forEach(({ produto }) => {
        const atual = produto;
        const linha = document.createElement("div");
        linha.className = "fornecedor-produto";
        linha.appendChild(criarImagemFornecedor(atual, "fornecedor-miniatura"));

        const info = document.createElement("div");
        info.className = "fornecedor-info";

        const nome = document.createElement("strong");
        nome.textContent = atual.nome || "Produto sem nome";
        info.appendChild(nome);

        const ids = document.createElement("span");
        ids.className = "fornecedor-identificadores";
        ids.textContent = `${atual.referencia ? `Ref. ${atual.referencia} | ` : ""}SKU ${atual.sku || "-"}`;
        info.appendChild(ids);

        const valorFornecedorProduto = obterValorFornecedorProduto(atual, fornecedorMarcacao);
        const estadoFornecedor = classificarValorFornecedor(valorFornecedorProduto);
        if (fornecedorMarcacao && fornecedorMarcacao !== "Outro" && filtroFornecedor !== "todos") {
            const fornecedorLinha = document.createElement("span");
            fornecedorLinha.className = `fornecedor-marcacao ${estadoFornecedor.tipo}`;
            const precoCompraFornecedor = obterTextoPrecoCompraMarcacaoFornecedor(valorFornecedorProduto);
            fornecedorLinha.textContent = `${fornecedorMarcacao}: ${estadoFornecedor.texto}${precoCompraFornecedor ? ` | ${precoCompraFornecedor}` : ""}`;
            info.appendChild(fornecedorLinha);
        }

        const stock = document.createElement("span");
        stock.className = `fornecedor-stock ${Number(atual.stock || 0) <= 0 ? "sem-stock" : ""}`;
        stock.textContent = `Stock: ${Number(atual.stock || 0)}`;
        info.appendChild(stock);

        const preco = document.createElement("span");
        preco.className = "fornecedor-preco";
        preco.textContent = formatarEuroFornecedor(atual.preco || 0);
        info.appendChild(preco);

        linha.appendChild(info);

        const botao = document.createElement("button");
        botao.type = "button";
        botao.className = "wallapop-botao wallapop-botao-destaque";
        botao.textContent = "Adicionar";
        botao.addEventListener("click", () => adicionarProdutoFornecedor(atual));
        linha.appendChild(botao);

        caixa.appendChild(linha);
    });
}

function reiniciarLimiteResultadosFornecedor() {
    fornecedorResumoEncomenda.limite = FORNECEDOR_RESULTADOS_INCREMENTO;
}

function agendarRenderizacaoResultadosFornecedor() {
    reiniciarLimiteResultadosFornecedor();
    if (fornecedorRenderizacaoPendente) {
        clearTimeout(fornecedorRenderizacaoPendente);
    }
    fornecedorRenderizacaoPendente = setTimeout(() => {
        fornecedorRenderizacaoPendente = null;
        renderizarResultadosFornecedor();
    }, 120);
}

function verificarCarregamentoProgressivoFornecedor() {
    if (!estaPaginaFornecedoresUnificada()) return;
    if (fornecedorCarregamentoScrollPendente) return;
    if (fornecedorResumoEncomenda.totalFiltrados <= fornecedorResumoEncomenda.limite) return;

    const caixa = document.getElementById("fornecedor-resultados");
    if (!caixa) return;
    // Com a tabela escondida (vista da lista de compras) o retângulo é 0 e isto carregava
    // o catálogo inteiro de 250 em 250, redesenhando tudo de cada vez. Só carrega mais quando está visível.
    if (!caixa.getClientRects().length) return;
    const distanciaAteFim = caixa.getBoundingClientRect().bottom - window.innerHeight;
    if (distanciaAteFim > FORNECEDOR_RESULTADOS_LIMIAR_SCROLL) return;

    fornecedorCarregamentoScrollPendente = true;
    const reagendar = window.requestAnimationFrame || ((callback) => window.setTimeout(callback, 16));
    reagendar(() => {
        fornecedorCarregamentoScrollPendente = false;
        if (fornecedorResumoEncomenda.totalFiltrados <= fornecedorResumoEncomenda.limite) return;
        fornecedorResumoEncomenda.limite += FORNECEDOR_RESULTADOS_INCREMENTO;
        renderizarResultadosFornecedor();
    });
}

function adicionarProdutoFornecedor(produto, quantidade = 1) {
    const quantidadeAdicionar = Math.max(1, Math.floor(Number(quantidade) || 1));
    const existente = fornecedorSelecao.find(item => String(item.id) === String(produto.id));
    if (existente) existente.quantidade += quantidadeAdicionar;
    else fornecedorSelecao.push({ ...produto, quantidade: quantidadeAdicionar });
    guardarSelecaoFornecedor();
    renderizarSelecionadosFornecedor();
    definirStatusFornecedor(quantidadeAdicionar > 1 ? `${quantidadeAdicionar} unidades adicionadas.` : 'Produto adicionado.');
}

function alterarQuantidadeFornecedor(id, delta) {
    const item = fornecedorSelecao.find(selecionado => String(selecionado.id) === String(id));
    if (!item) return;
    const quantidade = Math.max(1, Number(item.quantidade || 1) + delta);
    const chaveReferencia = normalizarReferenciaListaFornecedor(item.referencia);
    fornecedorSelecao = fornecedorSelecao.map(selecionado => {
        if (chaveReferencia && normalizarReferenciaListaFornecedor(selecionado.referencia) === chaveReferencia) {
            return { ...selecionado, quantidade };
        }
        if (String(selecionado.id) === String(id)) {
            return { ...selecionado, quantidade };
        }
        return selecionado;
    });
    guardarSelecaoFornecedor();
    executarPreservandoScrollFornecedor(renderizarSelecionadosFornecedor);
}

function definirPrecoCustoFornecedor(id, valor) {
    const precoCusto = Math.max(0, Number(String(valor || '').replace(',', '.')) || 0);
    fornecedorSelecao = fornecedorSelecao.map(item => {
        if (String(item.id) !== String(id)) return item;
        return { ...item, preco_custo: precoCusto };
    });
    guardarSelecaoFornecedor();
}

function removerProdutoFornecedor(id) {
    fornecedorSelecao = fornecedorSelecao.filter(item => String(item.id) !== String(id));
    guardarSelecaoFornecedor();
    executarPreservandoScrollFornecedor(renderizarSelecionadosFornecedor);
}

function renderizarSelecionadosFornecedorTabela(caixa) {
    const envoltorio = document.createElement("div");
    envoltorio.className = "mapas-tabela-wrapper fornecedor-tabela-wrapper-centro";

    const tabela = document.createElement("table");
    tabela.className = "mapas-produtos-tabela fornecedor-tabela-encomenda";

    const thead = document.createElement("thead");
    const cabecalho = document.createElement("tr");
    [
        ["", "mapas-col-foto", ""],
        ["Nome", "mapas-col-nome", "nome"],
        ["Ref.", "mapas-col-ref", "ref"],
        ["Qtd", "mapas-col-qtd", "qtd"],
        ["", "mapas-col-remover", ""],
    ].forEach(([texto, classe, coluna]) => {
        const th = document.createElement("th");
        th.className = `${classe} mapas-th-ordenavel`;
        const botao = document.createElement("button");
        botao.type = "button";
        botao.textContent = texto;
        botao.tabIndex = -1;
        botao.disabled = true;
        botao.classList.add("mapas-th-sem-ordenacao");
        th.appendChild(botao);
        cabecalho.appendChild(th);
    });
    thead.appendChild(cabecalho);
    tabela.appendChild(thead);

    const tbody = document.createElement("tbody");
    fornecedorSelecao.forEach((item) => {
        const atual = obterProdutoAtual(item.id) || item;
        const linha = document.createElement("tr");

        const fotoCelula = document.createElement("td");
        fotoCelula.className = "mapas-col-foto";
        fotoCelula.appendChild(criarImagemFornecedor(atual, "fornecedor-miniatura pequena"));
        linha.appendChild(fotoCelula);

        const nomeCelula = document.createElement("td");
        nomeCelula.className = "mapas-col-nome";
        const nomeBotao = document.createElement("button");
        nomeBotao.type = "button";
        nomeBotao.className = "mapas-produto-nome-botao";
        nomeBotao.textContent = atual.nome || "Produto sem nome";
        nomeBotao.title = "Editar produto";
        nomeBotao.tabIndex = -1;
        nomeBotao.addEventListener("click", () => abrirEdicaoProdutoMapa(atual.id));
        nomeCelula.appendChild(nomeBotao);
        linha.appendChild(nomeCelula);

        const refCelula = document.createElement("td");
        refCelula.className = "mapas-col-ref";
        refCelula.textContent = atual.referencia || "-";
        linha.appendChild(refCelula);

        const qtdCelula = document.createElement("td");
        qtdCelula.className = "mapas-col-qtd";
        const qtd = document.createElement("input");
        qtd.type = "number";
        qtd.min = "1";
        qtd.step = "1";
        qtd.inputMode = "numeric";
        qtd.className = "mapa-quantidade-input";
        qtd.dataset.semLimparCampo = "1";
        qtd.value = String(Math.max(1, Number(item.quantidade) || 1));
        qtd.setAttribute("aria-label", `Quantidade de ${atual.nome || "produto"}`);
        qtd.addEventListener("change", () => definirQuantidadeFornecedor(atual.id, qtd.value));
        qtd.addEventListener("blur", () => definirQuantidadeFornecedor(atual.id, qtd.value));
        qtdCelula.appendChild(qtd);
        linha.appendChild(qtdCelula);

        const removerCelula = document.createElement("td");
        removerCelula.className = "mapas-col-remover";
        const remover = document.createElement("button");
        remover.type = "button";
        remover.className = "fornecedor-remover-linha";
        remover.textContent = "×";
        remover.setAttribute("aria-label", `Remover ${atual.nome || "produto"}`);
        remover.addEventListener("click", () => removerProdutoFornecedor(atual.id));
        removerCelula.appendChild(remover);
        linha.appendChild(removerCelula);

        tbody.appendChild(linha);
    });

    tabela.appendChild(tbody);
    envoltorio.appendChild(tabela);
    caixa.appendChild(envoltorio);
}

function renderizarSelecionadosFornecedor() {
    const caixa = document.getElementById("fornecedor-selecionados");
    if (!caixa) {
        atualizarResumoEncomendaFornecedor();
        return;
    }
    caixa.replaceChildren();

    if (!fornecedorSelecao.length) {
        const vazio = document.createElement('p');
        vazio.className = 'fornecedor-vazio';
        vazio.textContent = 'A lista esta vazia.';
        caixa.appendChild(vazio);
        atualizarResumoEncomendaFornecedor();
        return;
    }

    if (estaPaginaFornecedoresUnificada()) {
        renderizarSelecionadosFornecedorTabela(caixa);
        atualizarResumoEncomendaFornecedor();
        return;
    }

    fornecedorSelecao.forEach((item) => {
        const atual = obterProdutoAtual(item.id) || item;
        const linha = document.createElement("div");
        linha.className = "fornecedor-item";
        linha.appendChild(criarImagemFornecedor(atual, "fornecedor-miniatura"));

        const info = document.createElement("div");
        info.className = "fornecedor-info";
        const nome = document.createElement("strong");
        nome.textContent = atual.nome || "Produto sem nome";
        info.appendChild(nome);
        const ids = document.createElement("span");
        ids.className = "fornecedor-identificadores";
        ids.textContent = `${atual.referencia ? `Ref. ${atual.referencia} | ` : ""}SKU ${atual.sku || "-"}`;
        info.appendChild(ids);
        const stock = document.createElement("span");
        stock.className = Number(atual.stock || 0) <= 0 ? "fornecedor-stock sem-stock" : "fornecedor-stock";
        stock.textContent = `Stock atual: ${Number(atual.stock || 0)}`;
        info.appendChild(stock);
        linha.appendChild(info);

        const controlos = document.createElement("div");
        controlos.className = "fornecedor-quantidade";

        const menos = document.createElement("button");
        menos.type = "button";
        menos.textContent = "-";
        menos.addEventListener("click", () => alterarQuantidadeFornecedor(atual.id, -1));

        const qtd = document.createElement("input");
        qtd.type = "number";
        qtd.min = "1";
        qtd.step = "1";
        qtd.inputMode = "numeric";
        qtd.className = "fornecedor-quantidade-input";
        qtd.value = Math.max(1, Number(item.quantidade) || 1);
        qtd.setAttribute("aria-label", `Quantidade de ${atual.nome || "produto"}`);
        qtd.addEventListener("change", () => definirQuantidadeFornecedor(atual.id, qtd.value));
        qtd.addEventListener("blur", () => definirQuantidadeFornecedor(atual.id, qtd.value));

        const precoCusto = document.createElement("label");
        precoCusto.className = "fornecedor-preco-custo-label";
        precoCusto.textContent = "preço compra";
        const precoCustoInput = document.createElement("input");
        precoCustoInput.type = "number";
        precoCustoInput.min = "0";
        precoCustoInput.step = "0.01";
        precoCustoInput.inputMode = "decimal";
        precoCustoInput.className = "fornecedor-preco-custo-input";
        precoCustoInput.value = Number(item.preco_custo ?? item.custo ?? 0).toFixed(2);
        precoCustoInput.setAttribute("aria-label", `preço compra de ${atual.nome || "produto"}`);
        precoCustoInput.addEventListener("change", () => definirPrecoCustoFornecedor(atual.id, precoCustoInput.value));
        precoCustoInput.addEventListener("blur", () => definirPrecoCustoFornecedor(atual.id, precoCustoInput.value));
        precoCusto.appendChild(precoCustoInput);

        const mais = document.createElement("button");
        mais.type = "button";
        mais.textContent = "+";
        mais.addEventListener("click", () => alterarQuantidadeFornecedor(atual.id, 1));

        const remover = document.createElement("button");
        remover.type = "button";
        remover.textContent = "x";
        remover.className = "fornecedor-remover";
        remover.addEventListener("click", () => removerProdutoFornecedor(atual.id));

        controlos.append(menos, qtd, mais, precoCusto, remover);
        linha.appendChild(controlos);
        caixa.appendChild(linha);
    });
    atualizarResumoEncomendaFornecedor();
}

async function limparSelecaoFornecedor() {
    if (!fornecedorSelecao.length) {
        definirStatusFornecedor('A lista ja esta vazia.');
        atualizarResumoEncomendaFornecedor();
        return;
    }
    if (!(await mostrarConfirmacaoSite('Limpar todos os produtos da encomenda a fornecedor?', {
        titulo: "Limpar lista",
        textoConfirmar: "Limpar",
        textoCancelar: "Fechar"
    }))) return;
    fornecedorSelecao = [];
    limparAlvoUnidadesFornecedor();
    guardarSelecaoFornecedor();
    renderizarResultadosFornecedor();
    renderizarSelecionadosFornecedor();
    definirStatusFornecedor('Lista limpa.');
}

async function criarPedidoFornecedor() {
    if (!fornecedorSelecao.length) {
        definirStatusFornecedor('Adicione produtos antes de criar a encomenda.', true);
        return;
    }
    const fornecedor = document.getElementById('fornecedor-nome').value;
    const itens = fornecedorSelecao.map(item => ({
        id: item.id,
        nome: item.nome,
        sku: item.sku || '',
        referencia: item.referencia || '',
        tema: item.tema || '',
        subtema: item.subtema || '',
        quantidade: Math.max(1, Number(item.quantidade) || 1),
        quantidade_original: Math.max(1, Number(item.quantidade) || 1),
        falta_os: 0,
        estado_fornecedor: '',
        origem_ajuste: '',
        recebido: 0,
        novidade: obterNovidadeParaItemPedidoFornecedor(item),
        stock_no_momento: Number(item.stock || 0),
        preco_custo: Number(item.preco_custo ?? item.custo ?? 0) || 0,
        preco: Number(item.preco_custo ?? item.custo ?? 0) || 0,
        preco_custo_moeda: obterMoedaPrecoCustoItemFornecedor(item),
        preco_custo_provisorio: obterMoedaPrecoCustoItemFornecedor(item) === "USD",
        imagens: item.imagens || []
    }));
    if (!(await confirmarReferenciasItensFornecedor(itens, "criar a encomenda"))) return;

    try {
        definirStatusFornecedor('A criar encomenda no Supabase...', false, { temporario: false });
        const { data, error } = await fornecedoresClient.rpc('criar_encomenda_fornecedor_admin', {
            p_fornecedor: fornecedor,
            p_referencia: '',
            p_itens: itens
        });
        if (error) throw error;
        const pedido = normalizarPedidoFornecedor(data);
        fornecedorPedidos.unshift(pedido);
        guardarPedidosFornecedores();
        try {
            await sincronizarHistoricoPedidosFornecedor(itens, fornecedor, { modo: "criar" });
        } catch (erroHistorico) {
            console.warn("Nao foi possivel registar histórico Solicitada na ficha.", erroHistorico);
        }
        fornecedorSelecao = [];
        limparAlvoUnidadesFornecedor();
        guardarSelecaoFornecedor();
        renderizarResultadosFornecedor();
        renderizarSelecionadosFornecedor();
        renderizarPedidosFornecedores();
        exportarTxtPedidoFornecedor(pedido);
        // O TXT sai já ao criar: a data da encomenda fica a deste momento.
        await registarDataEncomendaNaExportacaoFornecedor(pedido);
        mostrarVistaFornecedores("lista");
        definirStatusFornecedor(
            pedido.codigo
                ? `Encomenda ${pedido.codigo} criada.`
                : "Encomenda criada. Adicione o código de seguimento quando o receber."
        );
    } catch (error) {
        console.error(error);
        definirStatusFornecedor('Erro ao criar encomenda de fornecedor: ' + (error.message || 'erro desconhecido'), true);
    }
}
async function alterarEstadoPedidoFornecedor(id, estado) {
    const pedido = fornecedorPedidos.find(item => item.id === id);
    if (!pedido) return;
    const estadoAnterior = pedido.estado;
    try {
        const { data, error } = await fornecedoresClient.rpc('alterar_estado_encomenda_fornecedor_admin', {
            p_id: id,
            p_estado: estado
        });
        if (error) throw error;
        const atualizado = normalizarPedidoFornecedor(data);
        if (
            estadoPedidoFornecedorEhEncomendada(atualizado.estado)
            && !estadoPedidoFornecedorEhEncomendada(estadoAnterior)
            && !atualizado.data_encomendada
        ) {
            atualizado.data_encomendada = dataOsAgoraFornecedor();
        }
        fornecedorPedidos = fornecedorPedidos.map(item => item.id === id ? atualizado : item);
        guardarPedidosFornecedores();
        if (deveConfirmarHistoricoPedidoFornecedor(estadoAnterior, atualizado.estado)) {
            try {
                const atualizados = await sincronizarHistoricoPedidosFornecedor(atualizado.itens || [], atualizado.fornecedor, {
                    modo: "confirmar",
                    dataPedido: atualizado.data_encomendada || atualizado.criado_em || ""
                });
                try {
                    await carregarCatalogoFornecedores();
                } catch (erroCatalogo) {
                    console.warn("Catalogo nao recarregado apos sincronizar marcacoes.", erroCatalogo);
                }
                renderizarResultadosFornecedor();
                renderizarPedidosFornecedores();
                definirStatusFornecedor(
                    atualizados > 0
                        ? `Estado da encomenda ${atualizado.codigo} atualizado. Marcação atualizada em ${atualizados} produto(s).`
                        : `Estado da encomenda ${atualizado.codigo} atualizado, mas nenhuma marcação de produto foi alterada. Confirma se os itens têm quantidade/OS e existem no catálogo.`
                );
                return;
            } catch (erroHistorico) {
                console.warn("Nao foi possivel atualizar o histórico na ficha.", erroHistorico);
                definirStatusFornecedor(`Estado atualizado, mas falhou a atualização do histórico na ficha: ${erroHistorico.message || "erro"}`, true);
                renderizarResultadosFornecedor();
                renderizarPedidosFornecedores();
                return;
            }
        }
        renderizarResultadosFornecedor();
        renderizarPedidosFornecedores();
        definirStatusFornecedor(`Estado da encomenda ${atualizado.codigo} atualizado.`);
    } catch (error) {
        console.error(error);
        definirStatusFornecedor('Erro ao alterar estado: ' + (error.message || 'erro desconhecido'), true);
        renderizarPedidosFornecedores();
    }
}

async function apagarPedidoFornecedor(id) {
    const pedido = fornecedorPedidos.find(item => item.id === id);
    if (!pedido) return;
    if (!(await mostrarConfirmacaoSite(`Apagar a encomenda ${obterTextoCodigoPedidoFornecedor(pedido)}? Isto nao altera o stock.`, {
        titulo: "Apagar encomenda",
        textoConfirmar: "Apagar",
        textoCancelar: "Fechar"
    }))) return;
    try {
        const { error } = await fornecedoresClient.rpc('apagar_encomenda_fornecedor_admin', { p_id: id });
        if (error) throw error;
        fornecedorPedidos = fornecedorPedidos.filter(item => item.id !== id);
        guardarPedidosFornecedores();
        renderizarResultadosFornecedor();
        renderizarPedidosFornecedores();
        definirStatusFornecedor(`Encomenda ${pedido.codigo} apagada.`);
    } catch (error) {
        console.error(error);
        definirStatusFornecedor('Erro ao apagar encomenda: ' + (error.message || 'erro desconhecido'), true);
    }
}

async function atualizarPedidoFornecedor(id, alteracoes) {
    const idPedido = String(id);
    const pedidoAntes = fornecedorPedidos.find(item => String(item.id) === idPedido);
    const payload = { ...(alteracoes || {}) };
    if (Array.isArray(payload.itens)) {
        payload.itens = consolidarItensPedidoFornecedor(serializarItensPedidoFornecedor(payload.itens));
    }
    const { data, error } = await fornecedoresClient.rpc('atualizar_encomenda_fornecedor_admin', {
        p_id: idPedido,
        p_dados: payload
    });
    if (error) throw error;
    const atualizado = normalizarPedidoFornecedor(data);
    if (
        estadoPedidoFornecedorEhEncomendada(atualizado.estado)
        && pedidoAntes
        && !estadoPedidoFornecedorEhEncomendada(pedidoAntes.estado)
        && !atualizado.data_encomendada
    ) {
        atualizado.data_encomendada = dataOsAgoraFornecedor();
    }
    fornecedorPedidos = fornecedorPedidos.map(item => String(item.id) === idPedido ? atualizado : item);
    guardarPedidosFornecedores();
    renderizarResultadosFornecedor();
    renderizarSelecionadosFornecedor();
    renderizarPedidosFornecedores();
    return atualizado;
}

function criarItemFornecedorAPartirSelecao(item, origemAjuste = '') {
    const quantidade = Math.max(1, Math.floor(Number(item.quantidade) || 1));
    const origem = String(origemAjuste || '').trim();
    return normalizarItemPedidoFornecedor({
        id: item.id,
        nome: item.nome,
        sku: item.sku || '',
        referencia: item.referencia || '',
        tema: item.tema || '',
        subtema: item.subtema || '',
        quantidade,
        quantidade_original: quantidade,
        falta_os: 0,
        estado_fornecedor: '',
        origem_ajuste: origem,
        data_origem_ajuste: origem ? dataOsAgoraFornecedor() : null,
        recebido: 0,
        novidade: obterNovidadeParaItemPedidoFornecedor(item),
        stock_no_momento: Number(item.stock || 0),
        preco_custo: Number(item.preco_custo ?? item.custo ?? 0) || 0,
        preco: Number(item.preco_custo ?? item.custo ?? 0) || 0,
        preco_custo_moeda: obterMoedaPrecoCustoItemFornecedor(item),
        preco_custo_provisorio: obterMoedaPrecoCustoItemFornecedor(item) === "USD",
        imagens: item.imagens || []
    });
}

function obterObjetoFornecedoresProduto(produto) {
    if (!produto?.fornecedores) return {};
    if (typeof produto.fornecedores === 'string') {
        try {
            const convertido = JSON.parse(produto.fornecedores);
            return convertido && typeof convertido === 'object' ? convertido : {};
        } catch (_) {
            return {};
        }
    }
    return typeof produto.fornecedores === 'object' ? { ...produto.fornecedores } : {};
}

function definirFornecedorOsNoProduto(produto, fornecedorNome) {
    const chaveNormalizada = normalizarChaveFornecedor(fornecedorNome);
    if (!produto || !chaveNormalizada) return null;
    const fornecedores = obterObjetoFornecedoresProduto(produto);
    const chaveExistente = Object.keys(fornecedores).find(chave => normalizarChaveFornecedor(chave) === chaveNormalizada);
    const chave = chaveExistente || fornecedorNome;
    fornecedores[chave] = criarMarcacaoOsFornecedor(fornecedores[chave], dataOsAgoraFornecedor());
    return fornecedores;
}

function definirEventoFornecedorNoProduto(produto, fornecedorNome, tipo, data = dataOsAgoraFornecedor()) {
    const chaveNormalizada = normalizarChaveFornecedor(fornecedorNome);
    if (!produto || !chaveNormalizada) return null;
    const fornecedores = obterObjetoFornecedoresProduto(produto);
    const chaveExistente = Object.keys(fornecedores).find(chave => normalizarChaveFornecedor(chave) === chaveNormalizada);
    const chave = chaveExistente || fornecedorNome;
    fornecedores[chave] = acrescentarHistoricoFornecedor(fornecedores[chave], tipo, data);
    return fornecedores;
}

function definirPrecoCompraFornecedorNoProduto(produto, fornecedorNome, precoCompra, data = dataOsAgoraFornecedor(), divisao = null, opcoes = {}) {
    const chaveNormalizada = normalizarChaveFornecedor(fornecedorNome);
    const preco = Math.max(0, Number(precoCompra || 0) || 0);
    if (!produto || !chaveNormalizada || fornecedorNome === "Outro" || preco <= 0) return null;
    const fornecedores = obterObjetoFornecedoresProduto(produto);
    const chaveExistente = Object.keys(fornecedores).find(chave => normalizarChaveFornecedor(chave) === chaveNormalizada);
    const chave = chaveExistente || fornecedorNome;
    const anterior = fornecedores[chave];
    const marcacao = normalizarMarcacaoFornecedor(anterior);
    const base = anterior && typeof anterior === "object" && !Array.isArray(anterior)
        ? { ...anterior }
        : montarMarcacaoComHistorico(marcacao.historico || [], obterEstadoMarcacaoPreservado(anterior));
    const figura = Number(divisao?.figura);
    const portes = Number(divisao?.portes);
    const temDivisao = Number.isFinite(figura) && Number.isFinite(portes) && figura >= 0 && portes >= 0 && (figura + portes) > 0;
    const novo = {
        ...base,
        preco_compra: preco,
        data_preco_compra: String(data || dataOsAgoraFornecedor())
    };
    if (temDivisao) {
        novo.preco_compra_figura = Math.round(figura * 100) / 100;
        novo.preco_compra_portes = Math.round(portes * 100) / 100;
    } else {
        delete novo.preco_compra_figura;
        delete novo.preco_compra_portes;
    }
    // Último preço deste fornecedor: comprado, ou estimado de uma figura não comprada (Não comprar / EX).
    if (opcoes?.estimado) novo.preco_estimado = true;
    else delete novo.preco_estimado;
    if (opcoes?.pedidoId) novo.pedido_preco_compra = String(opcoes.pedidoId);
    fornecedores[chave] = novo;
    return fornecedores;
}

function chaveItemHistoricoPedidoFornecedor(item) {
    return normalizarReferenciaListaFornecedor(item?.referencia)
        || String(item?.id || item?.sku || "").trim().toUpperCase();
}

function itemPedidoEstavaOsFornecedor(item) {
    if (!item) return false;
    if (itemPedidoIgnoradoListaFornecedor(item)) return false;
    if (itemPedidoEstaExFornecedor(item)) return false;
    return Math.max(0, Number(item.falta_os || 0)) > 0
        || String(item.estado_fornecedor || "").trim().toUpperCase() === "OS";
}

function itemPedidoIgnoradoListaFornecedor(item) {
    if (!item) return false;
    const estado = String(item.estado_fornecedor || "").trim().toUpperCase();
    const origem = String(item.origem_ajuste || "").trim();
    return estado === "IGNORADO_LISTA" || origem === "ignorado-lista";
}

// "Não comprar": figura que fica na encomenda com 0 a receber só para guardar o preço e a data do fornecedor.
function itemPedidoNaoComprarFornecedor(item) {
    if (!item) return false;
    return String(item.estado_fornecedor || "").trim().toUpperCase() === "NAO_COMPRAR"
        || String(item.origem_ajuste || "").trim() === "nao-comprar";
}

function itemPedidoEstaExFornecedor(item) {
    if (!item) return false;
    return Boolean(item.marcado_ex)
        || String(item.estado_fornecedor || "").trim().toUpperCase() === "EX";
}

// EX sem quantidade = não comprada (cara demais). EX com quantidade = comprada apesar do preço,
// mantém a marcação EX mas conta como compra normal (a receber, preço de compra, histórico).
function itemPedidoExNaoCompradoFornecedor(item) {
    return itemPedidoEstaExFornecedor(item) && Math.max(0, Math.floor(Number(item?.quantidade || 0))) <= 0;
}

// Gravar sem alterar linhas: acerta só a "Marcação atual" das figuras OS total / EX,
// sem mexer no histórico. Poucas gravações (só as que estão diferentes).
async function acertarMarcacoesAtuaisOsExFornecedor(itens, fornecedorNome) {
    if (!fornecedoresClient || !fornecedorNome || fornecedorNome === "Outro") return 0;
    const chaveNormalizada = normalizarChaveFornecedor(fornecedorNome);
    let acertados = 0;
    for (const item of (itens || [])) {
        if (itemPedidoIgnoradoListaFornecedor(item)) continue;
        const quantidade = Math.max(0, Number(item?.quantidade || 0));
        const ex = itemPedidoEstaExFornecedor(item);
        const os = !ex && quantidade <= 0
            && (Math.max(0, Number(item?.falta_os || 0)) > 0 || String(item?.estado_fornecedor || "").trim().toUpperCase() === "OS");
        if (!ex && !os) continue;
        const alvo = ex ? "EX" : "OS";
        const produtoAtual = obterProdutoParaPedidoFornecedor(item);
        if (!produtoAtual?.id) continue;
        const fornecedores = obterObjetoFornecedoresProduto(produtoAtual);
        const chave = Object.keys(fornecedores).find(k => normalizarChaveFornecedor(k) === chaveNormalizada) || fornecedorNome;
        const atual = fornecedores[chave];
        if (normalizarMarcacaoFornecedor(atual).estado.toUpperCase() === alvo) continue;
        const novos = { ...fornecedores, [chave]: aplicarMarcacaoAtualAposConfirmar(atual, alvo) };
        const { error } = await fornecedoresClient.rpc("atualizar_fornecedores_produto_admin", {
            p_id: String(produtoAtual.id),
            p_fornecedores: novos
        });
        if (error) throw error;
        fornecedorProdutos = fornecedorProdutos.map(produto =>
            String(produto.id) === String(produtoAtual.id) ? { ...produto, fornecedores: novos } : produto
        );
        acertados += 1;
    }
    return acertados;
}

async function sincronizarHistoricoPedidosFornecedor(itens, fornecedorNome, opcoes = {}) {
    if (!fornecedoresClient || !fornecedorNome || fornecedorNome === "Outro") return 0;
    const modoBruto = String(opcoes.modo || "criar").trim().toLowerCase();
    const modo = modoBruto === "editar" ? "editar" : (modoBruto === "confirmar" ? "confirmar" : "criar");
    const mapaAnterior = new Map(
        (opcoes.itensAnteriores || []).map((item) => [chaveItemHistoricoPedidoFornecedor(item), item])
    );
    const agora = dataOsAgoraFornecedor();
    const dataPedido = String(opcoes.dataPedido || opcoes.dataEncomendada || "").trim() || agora;
    let atualizados = 0;
    let semProduto = 0;

    for (const item of (itens || [])) {
        const quantidade = Math.max(0, Number(item?.quantidade || 0));
        const faltaOs = Math.max(0, Number(item?.falta_os || 0));
        const estadoItem = String(item?.estado_fornecedor || "").trim().toUpperCase();
        const agoraEx = itemPedidoEstaExFornecedor(item);
        if (quantidade <= 0 && faltaOs <= 0 && estadoItem !== "OS" && !agoraEx) {
            continue;
        }

        let produtoAtual = obterProdutoParaPedidoFornecedor(item);
        if (!produtoAtual?.id) {
            semProduto += 1;
            continue;
        }

        // Relê fornecedores frescos da memória (após updates anteriores neste loop)
        produtoAtual = obterProdutoParaPedidoFornecedor(item) || produtoAtual;

        const anterior = mapaAnterior.get(chaveItemHistoricoPedidoFornecedor(item));
        const eraOs = itemPedidoEstavaOsFornecedor(anterior);
        const eraEx = itemPedidoEstaExFornecedor(anterior);
        const agoraOs = !agoraEx && (faltaOs > 0 || estadoItem === "OS");

        // Ao editar, só mexe na ficha das figuras que mudaram nesta edição (EX/OS, quantidade ou falta).
        // Antes gravava todas as EX/OS da encomenda, uma a uma, e voltava a pôr a data de hoje no histórico.
        if (modo === "editar" && anterior) {
            const qtdAnterior = Math.max(0, Number(anterior?.quantidade || 0));
            const faltaAnterior = Math.max(0, Number(anterior?.falta_os || 0));
            if (eraEx === agoraEx && eraOs === agoraOs && qtdAnterior === quantidade && faltaAnterior === faltaOs) {
                continue;
            }
        }

        let fornecedores = obterObjetoFornecedoresProduto(produtoAtual);
        const chaveNormalizada = normalizarChaveFornecedor(fornecedorNome);
        const chaveExistente = Object.keys(fornecedores).find(chave => normalizarChaveFornecedor(chave) === chaveNormalizada);
        const chave = chaveExistente || fornecedorNome;
        let atual = fornecedores[chave];
        let alterou = false;

        if (modo === "criar") {
            if (agoraEx) {
                atual = acrescentarHistoricoFornecedor(atual, "ex", agora);
                atual = aplicarMarcacaoAtualAposConfirmar(atual, "EX", agora);
                alterou = true;
            } else if (agoraOs) {
                atual = acrescentarHistoricoFornecedor(atual, "os", agora);
                // Sem unidades a receber: a marcação atual passa logo a OS (como no EX).
                if (quantidade <= 0) atual = aplicarMarcacaoAtualAposConfirmar(atual, "OS", agora);
                alterou = true;
            } else if (quantidade > 0) {
                atual = acrescentarHistoricoFornecedor(atual, "solicitada", agora);
                alterou = true;
            }
        } else if (modo === "editar") {
            // OS total (nada a receber): atualiza historico já na edição
            // OS parcial: historico "Encomendada / OS" só ao confirmar estado Encomendada/Recebida
            if (agoraEx) {
                atual = corrigirUltimaTentativaParaEx(atual, agora);
                alterou = true;
            } else if (agoraOs && quantidade <= 0) {
                if (!eraOs) {
                    atual = corrigirUltimaTentativaParaOs(atual, agora);
                }
                const encomendaJaConfirmada = estadoPedidoFornecedorEhEncomendada(opcoes.estadoPedido)
                    || estadoPedidoFornecedorEhRecebida(opcoes.estadoPedido);
                if (!encomendaJaConfirmada && normalizarMarcacaoFornecedor(atual).estado.toUpperCase() !== "OS") {
                    // Encomenda ainda "A preparar": a marcação atual passa logo a OS (como no EX).
                    atual = aplicarMarcacaoAtualAposConfirmar(atual, "OS", agora);
                }
                if (encomendaJaConfirmada) {
                    // A encomenda já estava Encomendada/Recebida antes desta edição, por isso o
                    // modo "confirmar" não volta a correr (só dispara em mudança de estado).
                    const marcacaoAtual = normalizarMarcacaoFornecedor(atual);
                    if (!marcacaoAtual.historico.length) {
                        // Sem nenhuma entrada de histórico (artigo ficou OS antes de este
                        // registo existir) - cria uma entrada com a data real da encomenda
                        // (não a de hoje), para não ficar "Sem histórico" apesar de já
                        // estar marcado OS. Corre sempre, independentemente da marcação
                        // atual já estar ou não em OS.
                        atual = acrescentarHistoricoFornecedor(atual, "os", opcoes.dataPedido || agora);
                    }
                    if (marcacaoAtual.estado.toUpperCase() !== "OS") {
                        atual = aplicarMarcacaoAtualAposConfirmar(atual, "OS", agora);
                    }
                }
                alterou = true;
            } else if (quantidade > 0) {
                const marcacaoAtual = normalizarMarcacaoFornecedor(atual);
                const encomendaJaConfirmada = estadoPedidoFornecedorEhEncomendada(opcoes.estadoPedido)
                    || estadoPedidoFornecedorEhRecebida(opcoes.estadoPedido);
                const estadoDisponivel = encomendaJaConfirmada ? "Encomendada" : "Solicitada";
                if (!anterior) {
                    atual = acrescentarHistoricoFornecedor(atual, encomendaJaConfirmada ? "encomendada" : "solicitada", encomendaJaConfirmada ? dataPedido : agora);
                    alterou = true;
                }
                if (marcacaoAtual.estado.toUpperCase() === "OS" || marcacaoAtual.estado.toUpperCase() === "EX") {
                    atual = aplicarMarcacaoAtualAposConfirmar(atual, estadoDisponivel, agora);
                    alterou = true;
                }
            }
        } else if (modo === "confirmar") {
            // A preparar → Encomendada
            const parcial = quantidade > 0 && agoraOs;
            if (agoraEx) {
                atual = corrigirUltimaTentativaParaEx(atual, dataPedido);
                alterou = true;
            } else if (parcial) {
                // Histórico: uma linha "Encomendada / OS" | Marcação atual: OS
                atual = confirmarTentativaParcialFornecedor(atual, dataPedido);
                alterou = true;
            } else if (agoraOs) {
                // Sem unidades a receber: só OS
                let base = atual;
                const marcacao = normalizarMarcacaoFornecedor(atual);
                const ultimo = marcacao.historico[marcacao.historico.length - 1];
                if (!ultimo || ultimo.tipo !== "os") {
                    base = corrigirUltimaTentativaParaOs(atual, dataPedido);
                }
                atual = aplicarMarcacaoAtualAposConfirmar(base, "OS", dataPedido);
                alterou = true;
            } else if (quantidade > 0) {
                // Tudo disponível: Encomendada no histórico e na marcação atual
                const promovido = promoverUltimaSolicitadaParaEncomendada(atual, dataPedido);
                atual = promovido || garantirMarcacaoEncomendadaFornecedor(atual, dataPedido);
                alterou = true;
            }
        }

        if (!alterou) continue;
        fornecedores = { ...fornecedores, [chave]: atual };

        const { error } = await fornecedoresClient.rpc("atualizar_fornecedores_produto_admin", {
            p_id: String(produtoAtual.id),
            p_fornecedores: fornecedores
        });
        if (error) throw error;
        fornecedorProdutos = fornecedorProdutos.map(produto =>
            String(produto.id) === String(produtoAtual.id) ? { ...produto, fornecedores } : produto
        );
        atualizados += 1;
    }

    if (semProduto > 0) {
        console.warn(`Sincronização de marcações: ${semProduto} item(ns) sem produto no catálogo.`);
    }

    return atualizados;
}

async function sincronizarOsProdutosFornecedor(itens, fornecedorNome) {
    return sincronizarHistoricoPedidosFornecedor(itens, fornecedorNome, { modo: "criar" });
}

async function sincronizarPrecoCompraProdutosFornecedor(itens, fornecedorNome = "", dataPedido = "", pedidoId = "", opcoesSync = {}) {
    // Encomenda antiga (soPreencher): só preenche preços em falta ou mais antigos com data; nunca substitui
    // um preço sem data/encomenda (pode ser manual) nem um mais recente.
    const soPreencher = opcoesSync?.soPreencher === true;
    // Data guardada com o preço = data da encomenda (a mesma do "Histórico a fornecedores"), não o dia em que se grava.
    const dataPreco = dataPedido || undefined;
    const tempoPedido = Date.parse(dataPedido || "") || 0;
    const idPedido = String(pedidoId || "");
    // Uma encomenda só substitui um preço se for a mesma encomenda ou se for igual/mais recente.
    // Preços antigos sem encomenda registada podem ser substituídos (como antes).
    const podeSubstituirEntrada = (entrada) => {
        if (soPreencher) {
            if (!entrada || typeof entrada !== "object" || !(Number(entrada.preco_compra) > 0)) return true;
            const dataEntrada = Date.parse(entrada.data_preco_compra || "") || 0;
            return Boolean(tempoPedido && dataEntrada && tempoPedido > dataEntrada);
        }
        if (!tempoPedido || !entrada || typeof entrada !== "object") return true;
        const origem = String(entrada.pedido_preco_compra || "");
        if (!origem || (idPedido && origem === idPedido)) return true;
        return tempoPedido >= (Date.parse(entrada.data_preco_compra || "") || 0);
    };
    const entradaFornecedor = (produto) => {
        const fornecedores = obterObjetoFornecedoresProduto(produto);
        const chave = Object.keys(fornecedores).find(atual => normalizarChaveFornecedor(atual) === normalizarChaveFornecedor(fornecedorNome));
        return chave ? fornecedores[chave] : null;
    };
    // Preço compra geral: não muda se algum fornecedor tiver uma compra registada mais recente (de outra encomenda).
    const podeSubstituirPrecoGeral = (produto) => {
        if (soPreencher) {
            if (!(Number(produto?.preco_compra || 0) > 0)) return true;
            const comPreco = Object.values(obterObjetoFornecedoresProduto(produto))
                .filter(entrada => entrada && typeof entrada === "object" && !entrada.preco_estimado && Number(entrada.preco_compra) > 0);
            if (!comPreco.length || !tempoPedido) return false;
            return comPreco.every(entrada => {
                const dataEntrada = Date.parse(entrada.data_preco_compra || "") || 0;
                return dataEntrada && tempoPedido > dataEntrada;
            });
        }
        if (!tempoPedido) return true;
        return Object.values(obterObjetoFornecedoresProduto(produto)).every((entrada) => {
            if (!entrada || typeof entrada !== "object" || entrada.preco_estimado) return true;
            const origem = String(entrada.pedido_preco_compra || "");
            if (!origem || (idPedido && origem === idPedido)) return true;
            return tempoPedido >= (Date.parse(entrada.data_preco_compra || "") || 0);
        });
    };
    if (!fornecedoresClient) return 0;
    const porProduto = new Map();
    (itens || []).forEach(item => {
        if (item?.preco_custo_provisorio || String(item?.preco_custo_moeda || "").trim().toUpperCase() === "USD") return;
        // Figuras EX (caras, não compradas) e sem unidades a receber guardam o preço só na encomenda:
        // não mudam o preço compra do produto.
        if (itemPedidoExNaoCompradoFornecedor(item) || itemPedidoIgnoradoListaFornecedor(item)) return;
        if (Math.max(0, Math.floor(Number(item?.quantidade || 0))) <= 0) return;
        const precoCompra = Math.max(0, Number(item?.preco_custo ?? item?.preco_compra ?? item?.custo ?? 0) || 0);
        if (precoCompra <= 0) return;
        const produtoAtual = obterProdutoParaPedidoFornecedor(item);
        // Por produto (id): figuras diferentes com a mesma referência (conjunto) recebem cada uma o preço.
        const chave = produtoAtual?.id
            ? `id:${produtoAtual.id}`
            : normalizarReferenciaListaFornecedor(produtoAtual?.referencia || item?.referencia);
        if (!chave) return;
        porProduto.set(chave, { item, produtoAtual, precoCompra });
    });

    let atualizados = 0;
    for (const { item, produtoAtual, precoCompra } of porProduto.values()) {
        if (!produtoAtual?.id) continue;
        const produtoAntes = fornecedorProdutos.find(produto => String(produto.id || "") === String(produtoAtual.id)) || produtoAtual;
        const atualizarGeral = podeSubstituirPrecoGeral(produtoAntes);
        const atualizarFornecedor = podeSubstituirEntrada(entradaFornecedor(produtoAntes));
        if (!atualizarGeral && !atualizarFornecedor) continue;
        // Já está tudo igual na ficha (mesmo preço desta encomenda): não grava outra vez.
        const entradaAtualPreco = entradaFornecedor(produtoAntes);
        const fornecedorJaIgual = !atualizarFornecedor || Boolean(entradaAtualPreco && typeof entradaAtualPreco === "object"
            && !entradaAtualPreco.preco_estimado
            && Math.abs(Number(entradaAtualPreco.preco_compra || 0) - precoCompra) < 0.005
            && (!idPedido || String(entradaAtualPreco.pedido_preco_compra || "") === idPedido)
            && String(entradaAtualPreco.data_preco_compra || "") === String(dataPreco || entradaAtualPreco.data_preco_compra || ""));
        const geralJaIgual = !atualizarGeral || Math.abs(Number(produtoAntes?.preco_compra || 0) - precoCompra) < 0.005;
        if (fornecedorJaIgual && geralJaIgual) continue;
        let idAtualizado = String(produtoAtual.id);
        if (atualizarGeral) {
            const { data, error } = await fornecedoresClient.rpc("atualizar_preco_compra_produto_admin", {
                p_id: produtoAtual.id,
                p_sku: null,
                // Com id, só esse produto: pela referência o Supabase apanhava também cópias com a mesma ref. e dava erro.
                p_referencia: produtoAtual?.id ? null : (produtoAtual?.referencia || item.referencia || null),
                p_preco_compra: precoCompra
            });
            if (error) throw error;
            idAtualizado = String(data?.id || produtoAtual?.id || item.id || "");
        }
        let fornecedoresAtualizados = null;
        const produtoLocal = fornecedorProdutos.find(produto => String(produto.id || "") === idAtualizado) || produtoAtual;
        fornecedoresAtualizados = atualizarFornecedor
            ? definirPrecoCompraFornecedorNoProduto(produtoLocal, fornecedorNome, precoCompra, dataPreco, {
                figura: item?.preco_custo_figura,
                portes: item?.preco_custo_portes
            }, { pedidoId: idPedido })
            : null;
        if (fornecedoresAtualizados) {
            const { error: erroFornecedores } = await fornecedoresClient.rpc("atualizar_fornecedores_produto_admin", {
                p_id: String(produtoAtual.id),
                p_fornecedores: fornecedoresAtualizados
            });
            if (erroFornecedores) throw erroFornecedores;
        }
        fornecedorProdutos = fornecedorProdutos.map(produto => {
            const mesmoId = idAtualizado && String(produto.id || "") === idAtualizado;
            return mesmoId
                ? { ...produto, ...(atualizarGeral ? { preco_compra: precoCompra } : {}), ...(fornecedoresAtualizados ? { fornecedores: fornecedoresAtualizados } : {}) }
                : produto;
        });
        fornecedorSelecao = fornecedorSelecao.map(produto =>
            String(produto.id || "") === idAtualizado
                ? { ...produto, ...(atualizarGeral ? { preco_compra: precoCompra } : {}), ...(fornecedoresAtualizados ? { fornecedores: fornecedoresAtualizados } : {}) }
                : produto
        );
        atualizados += 1;
    }

    if (atualizados) guardarSelecaoFornecedor();
    // Figuras não compradas (Não comprar / EX) com preço estimado em €: passam a ser o último preço
    // deste fornecedor na ficha do produto, sem mexer no "preço compra" geral do produto.
    const estimados = new Map();
    (itens || []).forEach(item => {
        if (!itemPedidoNaoComprarFornecedor(item) && !itemPedidoExNaoCompradoFornecedor(item)) return;
        // Sem estimativa (encomendas com preço fixo em €, ex. Lote 50): usa o preço de compra em € escrito na figura.
        const precoEurEscrito = !item?.preco_custo_provisorio && String(item?.preco_custo_moeda || "EUR").trim().toUpperCase() !== "USD"
            ? Math.max(0, Number(item?.preco_custo ?? item?.preco ?? 0) || 0)
            : 0;
        const precoEstimado = Math.max(0, Number(item?.preco_estimado_eur || 0) || 0) || precoEurEscrito;
        if (precoEstimado <= 0) return;
        const produtoAtual = obterProdutoParaPedidoFornecedor(item);
        const chave = produtoAtual?.id ? `id:${produtoAtual.id}` : "";
        if (!chave || porProduto.has(chave) || !produtoAtual?.id) return;
        estimados.set(chave, { produtoAtual, precoEstimado });
    });
    for (const { produtoAtual, precoEstimado } of estimados.values()) {
        let produtoLocal = fornecedorProdutos.find(produto => String(produto.id || "") === String(produtoAtual.id)) || produtoAtual;
        // Sem preço de compra geral (0): fica com o estimado. Um custo real já existente nunca é substituído.
        if (!(Number(produtoLocal?.preco_compra || 0) > 0)) {
            const { error: erroGeral } = await fornecedoresClient.rpc("atualizar_preco_compra_produto_admin", {
                p_id: produtoAtual.id,
                p_sku: null,
                p_referencia: produtoAtual?.id ? null : (produtoAtual?.referencia || null),
                p_preco_compra: precoEstimado
            });
            if (erroGeral) throw erroGeral;
            fornecedorProdutos = fornecedorProdutos.map(produto => String(produto.id || "") === String(produtoAtual.id)
                ? { ...produto, preco_compra: precoEstimado }
                : produto);
            produtoLocal = { ...produtoLocal, preco_compra: precoEstimado };
        }
        const entradaEstimada = entradaFornecedor(produtoLocal);
        if (!podeSubstituirEntrada(entradaEstimada)) continue;
        if (entradaEstimada && typeof entradaEstimada === "object" && entradaEstimada.preco_estimado
            && Math.abs(Number(entradaEstimada.preco_compra || 0) - precoEstimado) < 0.005
            && (!idPedido || String(entradaEstimada.pedido_preco_compra || "") === idPedido)) continue;
        const fornecedoresAtualizados = definirPrecoCompraFornecedorNoProduto(produtoLocal, fornecedorNome, precoEstimado, dataPreco, null, { estimado: true, pedidoId: idPedido });
        if (!fornecedoresAtualizados) continue;
        const { error: erroEstimado } = await fornecedoresClient.rpc("atualizar_fornecedores_produto_admin", {
            p_id: String(produtoAtual.id),
            p_fornecedores: fornecedoresAtualizados
        });
        if (erroEstimado) throw erroEstimado;
        fornecedorProdutos = fornecedorProdutos.map(produto => String(produto.id || "") === String(produtoAtual.id)
            ? { ...produto, fornecedores: fornecedoresAtualizados }
            : produto);
    }
    return atualizados;
}

function sincronizarPedidoAlvoJuntarSelecaoFornecedor() {
    if (fornecedorPedidoAlvoJuntar && fornecedorPedidosAbertos.has(fornecedorPedidoAlvoJuntar)) {
        return;
    }
    const abertos = [...fornecedorPedidosAbertos];
    fornecedorPedidoAlvoJuntar = abertos.length ? abertos[abertos.length - 1] : null;
}

function obterPedidoAlvoJuntarSelecaoFornecedor() {
    if (!fornecedorPedidoAlvoJuntar) return null;
    return fornecedorPedidos.find(pedido => String(pedido.id) === fornecedorPedidoAlvoJuntar) || null;
}

function obterPedidosDisponiveisParaJuntarFornecedor() {
    return fornecedorPedidos
        .filter(pedido => pedido && normalizarEstadoPedidoFornecedor(pedido.estado) !== "cancelada")
        .slice()
        .sort((a, b) => {
            const dataA = Date.parse(obterDataExibicaoPedidoFornecedor(a) || a.criado_em || 0) || 0;
            const dataB = Date.parse(obterDataExibicaoPedidoFornecedor(b) || b.criado_em || 0) || 0;
            return dataB - dataA;
        });
}

function atualizarBotaoJuntarSelecaoFornecedor() {
    const botao = document.getElementById("btn-juntar-selecao-fornecedor");
    if (!botao || !estaPaginaFornecedoresUnificada()) return;

    sincronizarPedidoAlvoJuntarSelecaoFornecedor();
    let pedido = obterPedidoAlvoJuntarSelecaoFornecedor();
    const temSelecao = fornecedorSelecao.length > 0;
    const temPedidos = obterPedidosDisponiveisParaJuntarFornecedor().length > 0;
    const podeJuntar = temSelecao;

    botao.disabled = !podeJuntar;

    if (!temSelecao) {
        botao.title = "Selecione primeiro produtos na lista acima.";
    } else if (!temPedidos) {
        botao.title = "Ainda nao existe encomenda a fornecedor onde juntar a seleção.";
    } else if (!pedido) {
        botao.title = "Escolher encomenda existente onde juntar a seleção.";
    } else {
        botao.title = `Juntar seleção à encomenda ${obterTextoCodigoPedidoFornecedor(pedido)}.`;
    }
}

function escolherPedidoParaJuntarSelecaoFornecedor() {
    return new Promise(resolve => {
        const pedidos = obterPedidosDisponiveisParaJuntarFornecedor();
        if (!pedidos.length) {
            resolve(null);
            return;
        }

        const modal = document.createElement("div");
        modal.className = "fornecedor-escolher-pedido-modal";
        modal.setAttribute("role", "dialog");
        modal.setAttribute("aria-modal", "true");
        modal.setAttribute("aria-labelledby", "fornecedor-escolher-pedido-titulo");

        const dialog = criarElementoPedidoFornecedor("div", "fornecedor-escolher-pedido-dialog");
        const topo = criarElementoPedidoFornecedor("div", "fornecedor-escolher-pedido-topo");
        const titulo = criarElementoPedidoFornecedor("h3", "", "Escolher encomenda");
        titulo.id = "fornecedor-escolher-pedido-titulo";
        const fechar = criarElementoPedidoFornecedor("button", "fornecedor-edicao-fechar", "Fechar");
        fechar.type = "button";
        fechar.setAttribute("aria-label", "Fechar escolha de encomenda");
        topo.append(titulo, fechar);

        const lista = criarElementoPedidoFornecedor("div", "fornecedor-escolher-pedido-lista");
        const fecharModal = pedido => {
            modal.remove();
            document.body.classList.remove("fornecedor-escolher-pedido-modal-aberto");
            resolve(pedido || null);
        };

        pedidos.forEach(pedido => {
            const totais = (pedido.itens || []).reduce((acc, item) => {
                acc.itens += 1;
                acc.quantidade += Math.max(0, Number(item.quantidade || 0));
                acc.recebido += Math.max(0, Number(item.recebido || 0));
                return acc;
            }, { itens: 0, quantidade: 0, recebido: 0 });
            const ultimaAberta = String(pedido.id) === String(fornecedorPedidoAlvoJuntar || "");
            const botao = criarElementoPedidoFornecedor("button", `fornecedor-escolher-pedido-opcao${ultimaAberta ? " fornecedor-escolher-pedido-ultima" : ""}`);
            botao.type = "button";
            if (ultimaAberta) botao.title = "Última encomenda que abriste";
            botao.append(
                criarElementoPedidoFornecedor("strong", "", obterTextoCodigoPedidoFornecedor(pedido)),
                criarElementoPedidoFornecedor("span", "", formatarDataPedidoFornecedor(obterDataExibicaoPedidoFornecedor(pedido))),
                criarElementoPedidoFornecedor("span", "", pedido.fornecedor || "Fornecedor"),
                criarElementoPedidoFornecedor("span", "", `${totais.itens} artigo(s) | ${totais.quantidade} unidade(s) | ${Math.max(0, totais.quantidade - totais.recebido)} por receber`),
                criarElementoPedidoFornecedor("span", `estado-encomenda ${obterClasseBadgeEstadoPedidoFornecedor(pedido.estado)}`, pedido.estado || "A preparar")
            );
            botao.addEventListener("click", () => fecharModal(pedido));
            lista.appendChild(botao);
        });

        fechar.addEventListener("click", () => fecharModal(null));
        modal.addEventListener("click", evento => {
            if (evento.target === modal) fecharModal(null);
        });
        modal.addEventListener("keydown", evento => {
            if (evento.key === "Escape") fecharModal(null);
        });

        dialog.append(topo, lista);
        modal.appendChild(dialog);
        document.body.appendChild(modal);
        document.body.classList.add("fornecedor-escolher-pedido-modal-aberto");
        (lista.querySelector(".fornecedor-escolher-pedido-ultima") || lista.querySelector("button"))?.focus();
    });
}

async function juntarSelecaoAEncomendaExistenteFornecedor() {
    if (!fornecedorSelecao.length) {
        definirStatusFornecedor('Escolha primeiro os produtos e depois junte a selecao a uma encomenda.', true);
        atualizarResumoEncomendaFornecedor();
        return;
    }
    sincronizarPedidoAlvoJuntarSelecaoFornecedor();
    const escolhido = await escolherPedidoParaJuntarSelecaoFornecedor();
    const pedido = escolhido || obterPedidoAlvoJuntarSelecaoFornecedor();
    if (escolhido) fornecedorPedidoAlvoJuntar = String(escolhido.id);
    if (!pedido) {
        definirStatusFornecedor("Abra acima a encomenda existente onde pretende juntar a seleção.", true);
        return;
    }
    await adicionarSelecaoAoPedidoFornecedor(pedido.id);
    atualizarBotaoJuntarSelecaoFornecedor();
}

async function adicionarSelecaoAoPedidoFornecedor(id) {
    const pedido = fornecedorPedidos.find(item => item.id === id);
    if (!pedido) return;
    if (!fornecedorSelecao.length) {
        definirStatusFornecedor('Escolha primeiro os produtos e depois junte a selecao a esta encomenda.', true);
        return;
    }
    if (!(await confirmarReferenciasItensFornecedor(fornecedorSelecao, "juntar a selecao a uma encomenda"))) return;
    const total = fornecedorSelecao.reduce((soma, item) => soma + Math.max(1, Math.floor(Number(item.quantidade) || 1)), 0);
    if (!(await confirmarFornecedorNoSite({
        titulo: "Adicionar a encomenda",
        texto: `Adicionar ${total} unidade(s) selecionada(s) a ${obterTextoCodigoPedidoFornecedor(pedido)}?`,
        textoCancelar: "Fechar",
        textoConfirmar: "Adicionar"
    }))) return;

    const itens = serializarItensPedidoFornecedor(pedido.itens);
    const itensExportar = [];
    const itensNovos = [];
    fornecedorSelecao.forEach(selecionado => {
        const existente = encontrarItemPedidoFornecedor(itens, selecionado);
        const quantidade = Math.max(1, Math.floor(Number(selecionado.quantidade) || 1));
        itensExportar.push(criarItemFornecedorAPartirSelecao(selecionado, existente ? 'reforco' : 'substituicao'));
        if (existente) {
            existente.quantidade = Math.max(0, Number(existente.quantidade || 0)) + quantidade;
            existente.quantidade_original = Math.max(0, Number(existente.quantidade_original || existente.quantidade || 0)) + quantidade;
            existente.origem_ajuste = existente.origem_ajuste || 'reforco';
            existente.data_origem_ajuste = existente.data_origem_ajuste || dataOsAgoraFornecedor();
            const precoCusto = Math.max(0, Number(selecionado.preco_custo ?? selecionado.custo ?? 0) || 0);
            if (precoCusto > 0) {
                existente.preco_custo = precoCusto;
                existente.preco = precoCusto;
                existente.preco_custo_moeda = obterMoedaPrecoCustoItemFornecedor(selecionado);
                existente.preco_custo_provisorio = existente.preco_custo_moeda === "USD";
            }
        } else {
            const novo = serializarItemPedidoFornecedor(criarItemFornecedorAPartirSelecao(selecionado, 'substituicao'));
            itens.push(novo);
            itensNovos.push(novo);
        }
    });

    try {
        definirStatusFornecedor('A completar encomenda com a selecao...', false, { temporario: false });
        const atualizado = await atualizarPedidoFornecedor(pedido.id, { itens: consolidarItensPedidoFornecedor(itens) });
        if (itensNovos.length) {
            // Linhas novas: mesmo registo na ficha que ao criar a encomenda (Solicitada / OS / EX).
            try {
                await sincronizarHistoricoPedidosFornecedor(itensNovos, atualizado.fornecedor || pedido.fornecedor, { modo: "criar" });
            } catch (erroHistorico) {
                console.warn('Nao foi possivel registar os produtos juntados na ficha.', erroHistorico);
            }
        }
        fornecedorSelecao = [];
        limparAlvoUnidadesFornecedor();
        guardarSelecaoFornecedor();
        renderizarSelecionadosFornecedor();
        exportarTxtItensFornecedor(itensExportar, `${atualizado.codigo}-selecao`);
        definirStatusFornecedor(`Encomenda ${atualizado.codigo} completada com os novos produtos.`);
    } catch (error) {
        console.error(error);
        definirStatusFornecedor('Erro ao completar encomenda: ' + (error.message || 'erro desconhecido'), true);
    }
}

function formatarDataPedidoFornecedor(valor) {
    if (!valor) return "Data indisponível";
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return String(valor);
    return new Intl.DateTimeFormat("pt-PT", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    }).format(data).replace(",", "");
}

// Só a data (sem hora): usado no topo da encomenda aberta, para poupar espaço.
function formatarDataSemHoraPedidoFornecedor(valor) {
    if (!valor) return "Data indisponível";
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return String(valor);
    return new Intl.DateTimeFormat("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric" }).format(data);
}

function obterClasseBadgeEstadoPedidoFornecedor(estado) {
    const mapa = {
        a_preparar: "estado-fornecedor-a-preparar",
        encomendada: "estado-fornecedor-encomendada",
        caixote_recebido: "estado-fornecedor-caixote-recebido",
        recebida_parcialmente: "estado-fornecedor-recebida-parcialmente",
        recebida: "estado-fornecedor-recebida",
        cancelada: "estado-fornecedor-cancelada"
    };
    return mapa[normalizarEstadoPedidoFornecedor(estado)] || "estado-fornecedor-a-preparar";
}

function obterValorOrdenacaoItemPedidoFornecedor(item, coluna) {
    const produtoAtual = obterProdutoParaPedidoFornecedor(item) || item;
    if (coluna === "nome") return item?.nome || "";
    if (coluna === "ref") return item?.referencia || "";
    if (coluna === "preco") return Math.max(0, Number(item?.preco_custo ?? item?.preco ?? item?.custo ?? 0) || 0);
    if (coluna === "pedido") {
        return Math.max(Math.max(0, Number(item?.quantidade || 0)), Math.max(0, Number(item?.quantidade_original || 0)));
    }
    if (coluna === "recebido") return Math.max(0, Number(item?.recebido || 0));
    if (coluna === "receber") {
        const recebido = Math.max(0, Number(item?.recebido || 0));
        return Math.max(0, Number(item?.quantidade || 0) - recebido);
    }
    if (coluna === "stock") return Number(produtoAtual?.stock || 0);
    if (coluna === "origem") {
        // Ordena por grupo (descendente): OS > EX não comprada > EX > Não comprar > outros ajustes > sem origem.
        const faltaOs = Math.max(0, Number(item?.falta_os || 0));
        const marcadoEx = itemPedidoEstaExFornecedor(item);
        const naoComprar = itemPedidoNaoComprarFornecedor(item);
        const grupo = faltaOs > 0 && !naoComprar ? 5
            : itemPedidoExNaoCompradoFornecedor(item) ? 4.5
            : marcadoEx ? 4
            : naoComprar ? 3
            : itemPedidoIgnoradoListaFornecedor(item) ? 2.5
            : item?.origem_ajuste ? 2
            : 1;
        const texto = naoComprar ? "" : String(obterTextoOrigemAjusteItemPedidoFornecedor(item) || "");
        return `${grupo} ${texto}`;
    }
    return item?.nome || "";
}

function compararItensPedidoFornecedorPorColuna(itemA, itemB, coluna, direcao = "asc") {
    const valorA = obterValorOrdenacaoItemPedidoFornecedor(itemA, coluna);
    const valorB = obterValorOrdenacaoItemPedidoFornecedor(itemB, coluna);
    let resultado;
    if (typeof valorA === "number" || typeof valorB === "number") {
        resultado = Number(valorA || 0) - Number(valorB || 0);
    } else {
        resultado = compararTextoFornecedor(valorA, valorB);
    }
    if (resultado === 0 && coluna !== "nome") {
        resultado = compararTextoFornecedor(itemA?.nome, itemB?.nome);
    }
    return direcao === "desc" ? -resultado : resultado;
}

function ordenarItensPedidoFornecedor(itens, pedido = null) {
    const { coluna, direcao } = fornecedorPedidoItensOrdenacao;
    const lista = (itens || []).slice();
    if (coluna === "receber" && pedido) {
        // Ordena pelo valor que está na célula (inclui o que foi mexido com Limpar/✓/escrito), não pelo que falta.
        const valorCelula = item => {
            const indice = (pedido.itens || []).indexOf(item);
            const restante = Math.max(0, Number(item.quantidade || 0) - Number(item.recebido || 0));
            const chave = `${pedido.id}:${indice}:${restante}`;
            return fornecedorReceberRascunho.has(chave) ? Number(fornecedorReceberRascunho.get(chave) || 0) : restante;
        };
        return lista.sort((a, b) => {
            let resultado = valorCelula(a) - valorCelula(b);
            if (resultado === 0) resultado = compararTextoFornecedor(a?.nome, b?.nome);
            return direcao === "desc" ? -resultado : resultado;
        });
    }
    return lista.sort((a, b) => compararItensPedidoFornecedorPorColuna(a, b, coluna, direcao));
}

function criarElementoPedidoFornecedor(tag, classe, texto) {
    const elemento = document.createElement(tag);
    if (classe) elemento.className = classe;
    if (texto !== undefined) elemento.textContent = texto;
    return elemento;
}

function obterTotaisPedidoFornecedor(pedido) {
    return (pedido?.itens || []).reduce((totais, item) => {
        const quantidade = Math.max(0, Number(item.quantidade || 0));
        const recebido = Math.max(0, Number(item.recebido || 0));
        const faltaOs = Math.max(0, Number(item.falta_os || 0));
        const quantidadeOriginal = Math.max(0, Number(item.quantidade_original ?? item.quantidade ?? 0));
        totais.itens += 1;
        totais.quantidade += quantidade;
        totais.os += faltaOs;
        if (itemPedidoEstaExFornecedor(item)) totais.ex += quantidadeOriginal;
        totais.pendente += Math.max(0, quantidade - recebido);
        if (quantidade > 0) totais.refsCompradas += 1;
        // Encomenda inicial: o que foi pedido na lista original (sem substitutas nem reforços).
        const origemAjuste = String(item.origem_ajuste || "").trim();
        if (origemAjuste !== "substituicao" && origemAjuste !== "reforco") totais.inicial += quantidadeOriginal;
        return totais;
    }, { itens: 0, quantidade: 0, os: 0, ex: 0, pendente: 0, inicial: 0, refsCompradas: 0 });
}

function formatarResumoCartaoPedidoFornecedor(totaisPedido) {
    const partes = [
        `${totaisPedido.itens} ${totaisPedido.itens === 1 ? "artigo" : "artigos"}`,
        `${totaisPedido.quantidade} ${totaisPedido.quantidade === 1 ? "unidade" : "unidades"}`
    ];
    return partes.join(" · ");
}

// "por receber" só quando já houve receção parcial e ainda falta algo (fica a vermelho).
function obterTextoPorReceberCartaoPedidoFornecedor(totaisPedido) {
    const pendente = Math.max(0, Number(totaisPedido?.pendente || 0));
    if (pendente <= 0 || pendente === Number(totaisPedido?.quantidade || 0)) return "";
    return `${pendente} por receber`;
}

function formatarResumoPedidoFornecedor(totaisPedido) {
    // Unidades e referências que vêm aparecem em "Compradas" (ao lado); "por receber" só quando já houve
    // receção parcial. Sem total de artigos: misturava linhas que vêm com OS/EX não compradas.
    const partes = [`Inicial: ${Math.max(0, Number(totaisPedido.inicial || 0))}`];
    if (totaisPedido.os > 0) partes.push(`${totaisPedido.os} OS`);
    if (totaisPedido.ex > 0) partes.push(`${totaisPedido.ex} EX`);
    const porReceber = obterTextoPorReceberCartaoPedidoFornecedor(totaisPedido);
    if (porReceber) partes.push(porReceber);
    return partes.join(" · ");
}

// Compradas (vêm nesta encomenda) vs encomenda inicial: para saber se as OS já foram todas substituídas.
function criarResumoCompradasPedidoFornecedor(totaisPedido) {
    const inicial = Math.max(0, Number(totaisPedido?.inicial || 0));
    const compradas = Math.max(0, Number(totaisPedido?.quantidade || 0));
    const diferenca = compradas - inicial;
    const elemento = criarElementoPedidoFornecedor("span", "fornecedor-pedido-modal-compradas");
    elemento.append(
        criarElementoPedidoFornecedor("span", "", `Compradas: ${compradas} (${Math.max(0, Number(totaisPedido?.refsCompradas || 0))} ref.) · `),
        criarElementoPedidoFornecedor(
            "strong",
            diferenca < 0 ? "fornecedor-compradas-faltam" : "fornecedor-compradas-completa",
            diferenca < 0 ? `faltam ${-diferenca}` : (diferenca > 0 ? `✓ +${diferenca}` : "✓ completa")
        )
    );
    elemento.title = "Inicial = unidades da lista original (sem substitutas). Compradas = unidades que vêm nesta encomenda (iniciais + substitutas, sem OS nem não compradas).";
    return elemento;
}

function renderizarPedidoFornecedorProdutosTabela(caixa, pedido) {
    const envoltorio = document.createElement("div");
    envoltorio.className = "mapas-tabela-wrapper fornecedor-tabela-wrapper-centro";

    const tabela = document.createElement("table");
    tabela.className = "mapas-produtos-tabela fornecedor-tabela-encomenda fornecedor-pedido-tabela";

    const thead = document.createElement("thead");
    const cabecalho = document.createElement("tr");
    [
        ["", "mapas-col-foto", ""],
        ["Nome", "mapas-col-nome", "nome"],
        ["Ref.", "mapas-col-ref", "ref"],
        ["Preço", "mapas-col-preco-compra", "preco"],
        ["Pedido", "mapas-col-pedido-qtd", "pedido"],
        ["Recebido", "mapas-col-recebido-qtd", "recebido"],
        ["Stock atual", "mapas-col-stock-atual", "stock"],
        ["Origem", "mapas-col-origem-ajuste", "origem"],
        ["Receber", "mapas-col-qtd", "receber"],
    ].forEach(([texto, classe, coluna]) => {
        const th = document.createElement("th");
        th.className = `${classe} mapas-th-ordenavel`;
        const botao = document.createElement("button");
        botao.type = "button";
        botao.textContent = texto;
        botao.tabIndex = -1;
        if (!coluna) {
            botao.disabled = true;
            botao.classList.add("mapas-th-sem-ordenacao");
        } else {
            const ativo = fornecedorPedidoItensOrdenacao.coluna === coluna;
            if (ativo) {
                botao.setAttribute("aria-sort", fornecedorPedidoItensOrdenacao.direcao === "asc" ? "ascending" : "descending");
                botao.textContent += fornecedorPedidoItensOrdenacao.direcao === "asc" ? " ▲" : " ▼";
                tabela.dataset.colunaAtiva = coluna;
            }
            botao.addEventListener("click", () => {
                const mesmaColuna = fornecedorPedidoItensOrdenacao.coluna === coluna;
                fornecedorPedidoItensOrdenacao = {
                    coluna,
                    direcao: mesmaColuna && fornecedorPedidoItensOrdenacao.direcao === "asc" ? "desc" : "asc"
                };
                renderizarPedidosFornecedores();
            });
        }
        th.appendChild(botao);
        cabecalho.appendChild(th);
    });
    thead.appendChild(cabecalho);
    tabela.appendChild(thead);

    const tbody = document.createElement("tbody");
    ordenarItensPedidoFornecedor(pedido.itens || [], pedido).forEach(item => {
        const indiceOriginal = (pedido.itens || []).indexOf(item);
        const produtoAtual = obterProdutoParaPedidoFornecedor(item) || item;
        const recebido = Number(item.recebido || 0);
        const restante = Math.max(0, Number(item.quantidade || 0) - recebido);
        const faltaOs = Math.max(0, Number(item.falta_os || 0));
        const marcadoEx = itemPedidoEstaExFornecedor(item);
        const linha = document.createElement("tr");
        if (faltaOs > 0) linha.classList.add("tem-os");

        const fotoCelula = document.createElement("td");
        fotoCelula.className = "mapas-col-foto";
        fotoCelula.appendChild(criarImagemFornecedor(produtoAtual, "fornecedor-miniatura pequena"));
        linha.appendChild(fotoCelula);

        const nomeCelula = document.createElement("td");
        nomeCelula.className = "mapas-col-nome";
        const nomeBotao = document.createElement("button");
        nomeBotao.type = "button";
        nomeBotao.className = "mapas-produto-nome-botao";
        nomeBotao.textContent = produtoAtual.nome || item.nome || "Produto sem nome";
        nomeBotao.title = "Editar produto";
        nomeBotao.tabIndex = -1;
        if (produtoAtual?.id) {
            nomeBotao.addEventListener("click", () => abrirEdicaoProdutoMapa(produtoAtual.id));
        } else {
            nomeBotao.disabled = true;
        }
        nomeCelula.appendChild(nomeBotao);
        linha.appendChild(nomeCelula);

        const refCelula = document.createElement("td");
        refCelula.className = "mapas-col-ref";
        refCelula.textContent = produtoAtual.referencia || item.referencia || "-";
        linha.appendChild(refCelula);

        const precoCelula = document.createElement("td");
        precoCelula.className = "mapas-col-preco-compra";
        const precoEstimadoEur = Math.max(0, Number(item?.preco_estimado_eur || 0) || 0);
        const naoComprado = itemPedidoNaoComprarFornecedor(item) || itemPedidoExNaoCompradoFornecedor(item);
        const precoTexto = naoComprado && precoEstimadoEur > 0
            ? `${formatarEuroFornecedor(precoEstimadoEur)} (est.)`
            : formatarPrecoCustoItemFornecedor(item);
        precoCelula.textContent = precoTexto;
        if (naoComprado && precoEstimadoEur > 0) {
            precoCelula.title = `Preço estimado em € (não comprada; lista: ${formatarPrecoCustoItemFornecedor(item)})`;
        } else if (precoTexto !== "-") {
            precoCelula.title = obterMoedaPrecoCustoItemFornecedor(item) === "USD"
                ? "Preço provisório em USD com envio incluído"
                : "Preço final em euros";
        }
        linha.appendChild(precoCelula);

        const pedidoCelula = document.createElement("td");
        pedidoCelula.className = "mapas-col-pedido-qtd";
        // Pedido = o que foi pedido ao fornecedor. Se veio menos (OS total/parcial, EX não comprada,
        // Não comprar), mostra a quantidade pedida com a cor da marcação; o Receber e os totais não mudam.
        const quantidadeReceberItem = Math.max(0, Math.floor(Number(item.quantidade || 0)));
        const quantidadePedidaItem = Math.max(quantidadeReceberItem, Math.floor(Number(item.quantidade_original || 0)) || 0);
        pedidoCelula.textContent = String(quantidadePedidaItem);
        if (quantidadePedidaItem > quantidadeReceberItem) {
            pedidoCelula.classList.add("fornecedor-pedido-nao-comprado");
            const estadoPedidoItem = itemPedidoEstaExFornecedor(item)
                ? "ex"
                : (itemPedidoNaoComprarFornecedor(item) ? "nc" : (itemPedidoEstavaOsFornecedor(item) ? "os" : ""));
            if (estadoPedidoItem) pedidoCelula.classList.add(`fornecedor-pedido-nao-comprado-${estadoPedidoItem}`);
            pedidoCelula.title = estadoPedidoItem === "os"
                ? `Pedido ao fornecedor: ${quantidadePedidaItem} | OS: ${quantidadePedidaItem - quantidadeReceberItem} | a receber: ${quantidadeReceberItem}`
                : `Pedido ao fornecedor: ${quantidadePedidaItem} | não comprada (a receber: ${quantidadeReceberItem})`;
        }
        linha.appendChild(pedidoCelula);

        const recebidoCelula = document.createElement("td");
        recebidoCelula.className = "mapas-col-recebido-qtd";
        recebidoCelula.textContent = String(recebido);
        linha.appendChild(recebidoCelula);

        const stockCelula = document.createElement("td");
        stockCelula.className = "mapas-col-stock-atual";
        const stockPrincipal = document.createElement("span");
        stockPrincipal.className = "fornecedor-pedido-info-linha";
        stockPrincipal.textContent = String(Number(produtoAtual.stock || 0));
        stockCelula.appendChild(stockPrincipal);
        linha.appendChild(stockCelula);

        const origemCelula = document.createElement("td");
        origemCelula.className = "mapas-col-origem-ajuste";
        if (faltaOs > 0) {
            const osSpan = document.createElement("span");
            osSpan.className = "fornecedor-ajuste-os ativo";
            // Falta total: só "OS". Falta parcial (ex. pedi 5, vêm 4): "OS/Falta: 1 de 5".
            const quantidadeOriginalOs = Number(item.quantidade_original || 0);
            osSpan.textContent = quantidadeOriginalOs > 0 && faltaOs >= quantidadeOriginalOs
                ? "OS"
                : `OS/Falta: ${faltaOs}${quantidadeOriginalOs ? ` de ${quantidadeOriginalOs}` : ""}`;
            origemCelula.appendChild(osSpan);
            const dataOs = obterDataOsItemPedidoFornecedor(item, produtoAtual, pedido.fornecedor);
            if (dataOs) {
                const dataOsSpan = document.createElement("span");
                dataOsSpan.className = "fornecedor-ajuste-os";
                dataOsSpan.textContent = dataOs;
                origemCelula.appendChild(dataOsSpan);
            }
        }
        const naoComprarItem = itemPedidoNaoComprarFornecedor(item);
        if (naoComprarItem) {
            const ncSpan = document.createElement("span");
            ncSpan.className = "fornecedor-ajuste-os fornecedor-ajuste-nc ativo";
            ncSpan.textContent = "Não comprar";
            origemCelula.appendChild(ncSpan);
            const dataNc = formatarDataAjustePedidoFornecedor(item.data_origem_ajuste || "");
            if (dataNc) {
                const dataNcSpan = document.createElement("span");
                dataNcSpan.className = "fornecedor-ajuste-os";
                dataNcSpan.textContent = dataNc;
                origemCelula.appendChild(dataNcSpan);
            }
        }
        if (marcadoEx) {
            const exSpan = document.createElement("span");
            exSpan.className = "fornecedor-ajuste-os fornecedor-ajuste-ex ativo";
            // EX sem unidades a receber = não comprada (EX + Não comprar).
            exSpan.textContent = itemPedidoExNaoCompradoFornecedor(item) ? "EX (não comprada)" : "EX";
            origemCelula.appendChild(exSpan);
            // Debaixo do EX vai a data em que foi marcado EX (não a data da substituição).
            const dataEx = obterDataExItemPedidoFornecedor(item, produtoAtual, pedido.fornecedor);
            if (dataEx) {
                const dataExSpan = document.createElement("span");
                dataExSpan.className = "fornecedor-ajuste-os";
                dataExSpan.textContent = dataEx;
                origemCelula.appendChild(dataExSpan);
            }
        }
        const ignoradoItem = itemPedidoIgnoradoListaFornecedor(item) && !marcadoEx && !naoComprarItem && !(faltaOs > 0);
        if (ignoradoItem) {
            const ignSpan = document.createElement("span");
            ignSpan.className = "fornecedor-ajuste-os fornecedor-ajuste-ign ativo";
            ignSpan.textContent = "Ignorado";
            ignSpan.title = "O fornecedor não pôs esta figura na lista.";
            origemCelula.appendChild(ignSpan);
        }
        // Uma só data por figura: OS/EX/Não comprar mostram a sua; a data de ajuste só aparece sem marcação.
        if (item.origem_ajuste && !marcadoEx && !naoComprarItem && !(faltaOs > 0)) {
            // Só a data em que a figura foi adicionada/ajustada (sem texto "Ajustado pela lista…").
            const dataAjuste = formatarDataAjustePedidoFornecedor(item.data_origem_ajuste || pedido?.atualizado_em || "");
            const dataOs = faltaOs > 0 ? obterDataOsItemPedidoFornecedor(item, produtoAtual, pedido.fornecedor) : "";
            if (dataAjuste && dataAjuste !== dataOs) {
                const origemSpan = document.createElement("span");
                origemSpan.className = "fornecedor-ajuste-os";
                origemSpan.textContent = dataAjuste;
                origemCelula.appendChild(origemSpan);
            }
        }
        if (!origemCelula.childElementCount) origemCelula.textContent = "-";
        linha.appendChild(origemCelula);

        const qtdCelula = document.createElement("td");
        qtdCelula.className = "mapas-col-qtd";
        const input = document.createElement("input");
        input.type = "number";
        input.min = "0";
        input.max = String(restante);
        input.step = "1";
        const chaveRascunho = `${pedido.id}:${indiceOriginal}:${restante}`;
        input.value = fornecedorReceberRascunho.has(chaveRascunho)
            ? fornecedorReceberRascunho.get(chaveRascunho)
            : (restante > 0 ? restante : 0);
        input.addEventListener("input", () => fornecedorReceberRascunho.set(chaveRascunho, input.value));
        input.className = "mapa-quantidade-input fornecedor-recebido-input";
        input.dataset.pedido = pedido.id;
        input.dataset.produto = item.id;
        input.dataset.indice = String(indiceOriginal);
        input.setAttribute("aria-label", `Quantidade a receber de ${item.nome || "produto"}`);
        // ✓ à direita: põe a quantidade em falta (ou volta a 0), para ir picando as figuras que chegaram.
        const picar = document.createElement("button");
        picar.type = "button";
        picar.className = "fornecedor-receber-picar";
        picar.textContent = "\u2713";
        picar.disabled = restante <= 0;
        const atualizarPicar = () => {
            const marcado = Number(input.value || 0) > 0;
            picar.classList.toggle("ativo", marcado);
            linha.classList.toggle("fornecedor-linha-a-receber", marcado && pedidoFornecedorPermitePicarRecebidas(pedido));
            picar.title = marcado ? "Voltar a 0" : `Recebida: pôr ${restante}`;
            picar.setAttribute("aria-label", `${marcado ? "Voltar a 0" : `Marcar como recebida (${restante})`}: ${item.nome || "produto"}`);
        };
        picar.addEventListener("click", () => {
            input.value = Number(input.value || 0) > 0 ? 0 : restante;
            input.dispatchEvent(new Event("input", { bubbles: true }));
        });
        input.addEventListener("input", atualizarPicar);
        input.addEventListener("change", atualizarPicar);
        atualizarPicar();
        const qtdGrupo = document.createElement("div");
        qtdGrupo.className = "fornecedor-receber-grupo";
        if (pedidoFornecedorPermitePicarRecebidas(pedido)) qtdGrupo.append(input, picar);
        else qtdGrupo.append(input);
        qtdCelula.appendChild(qtdGrupo);
        linha.appendChild(qtdCelula);

        tbody.appendChild(linha);
    });

    tabela.appendChild(tbody);
    envoltorio.appendChild(tabela);
    caixa.appendChild(envoltorio);
}

function criarDetalhesPedidoFornecedor(pedido) {
    const detalhes = criarElementoPedidoFornecedor("div", "admin-encomenda-detalhes fornecedor-pedido-detalhes");

    const produtos = criarElementoPedidoFornecedor("div", "admin-encomenda-produtos fornecedor-pedido-produtos");
    if (estaPaginaFornecedoresUnificada()) {
        renderizarPedidoFornecedorProdutosTabela(produtos, pedido);
    } else {
        const lista = criarElementoPedidoFornecedor("div", "fornecedor-pedido-produtos-lista");
        pedido.itens.forEach((item, indice) => {
            const produtoAtual = obterProdutoParaPedidoFornecedor(item) || item;
            const recebido = Number(item.recebido || 0);
            const restante = Math.max(0, Number(item.quantidade || 0) - recebido);
            const faltaOs = Math.max(0, Number(item.falta_os || 0));
            const marcadoEx = itemPedidoEstaExFornecedor(item);
            const linhaProduto = criarElementoPedidoFornecedor("div", "fornecedor-pedido-linha");
            if (faltaOs > 0) linhaProduto.classList.add("tem-os");
            linhaProduto.appendChild(criarImagemFornecedor(produtoAtual, "fornecedor-miniatura pequena"));
            const info = criarElementoPedidoFornecedor("div", "fornecedor-info");
            const dataOs = obterDataOsItemPedidoFornecedor(item, produtoAtual, pedido.fornecedor);
            const textoOrigem = item.origem_ajuste ? obterTextoOrigemAjusteItemPedidoFornecedor(item, pedido) : "";
            const textoOrigemVisivel = textoOrigem && textoOrigem !== dataOs ? textoOrigem : "";
            info.innerHTML = `<strong>${escaparHtmlFornecedor(produtoAtual.nome || item.nome)}</strong><span class="fornecedor-identificadores">Ref. ${escaparHtmlFornecedor(produtoAtual.referencia || item.referencia || "-")} | SKU ${escaparHtmlFornecedor(produtoAtual.sku || item.sku || "-")}</span><span>Pedido: ${Number(item.quantidade || 0)} | Recebido: ${recebido} | Stock atual: ${Number(produtoAtual.stock || 0)}</span>${faltaOs > 0 ? `<span class="fornecedor-ajuste-os ativo">OS/Falta: ${faltaOs}${item.quantidade_original ? ` de ${Number(item.quantidade_original || 0)}` : ""}</span>${dataOs ? `<span class="fornecedor-ajuste-os">${escaparHtmlFornecedor(dataOs)}</span>` : ""}` : ""}${marcadoEx ? `<span class="fornecedor-ajuste-os fornecedor-ajuste-ex ativo">EX</span>` : ""}${textoOrigemVisivel ? `<span class="fornecedor-ajuste-os">${escaparHtmlFornecedor(textoOrigemVisivel)}</span>` : ""}`;
            const input = document.createElement("input");
            input.type = "number";
            input.min = "0";
            input.max = String(restante);
            input.step = "1";
            input.value = restante > 0 ? restante : 0;
            input.className = "fornecedor-recebido-input";
            input.dataset.pedido = pedido.id;
            input.dataset.produto = item.id;
            input.dataset.indice = String(indice);
            linhaProduto.append(info, input);
            lista.appendChild(linhaProduto);
        });
        produtos.appendChild(lista);
    }

    const acoes = criarElementoPedidoFornecedor("div", "admin-encomenda-acoes fornecedor-pedido-acoes");
    const grupoEstado = criarElementoPedidoFornecedor("div", "admin-encomenda-estado-edicao");
    const estado = document.createElement("select");
    estado.className = "fornecedor-status-select";
    estado.setAttribute("aria-label", "Estado da encomenda");
    obterEstadosPedidoFornecedor().forEach(opcao => {
        const opt = document.createElement("option");
        opt.value = opcao;
        opt.textContent = opcao;
        opt.selected = pedido.estado === opcao;
        estado.appendChild(opt);
    });
    estado.addEventListener("change", async () => {
        const novoEstado = estado.value;
        // Confirma antes de mudar: evita trocar o estado por engano (ex.: confundir com o filtro geral).
        const confirmou = await mostrarConfirmacaoSite(
            `Mudar o estado da encomenda ${obterTextoCodigoPedidoFornecedor(pedido)} de «${pedido.estado}» para «${novoEstado}»?`,
            { titulo: "Mudar estado", textoConfirmar: "Mudar", textoCancelar: "Fechar" }
        );
        if (!confirmou) {
            estado.value = pedido.estado;
            return;
        }
        alterarEstadoPedidoFornecedor(pedido.id, novoEstado);
    });
    grupoEstado.appendChild(estado);

    const botoes = criarElementoPedidoFornecedor("div", "admin-encomenda-botoes");
    const editar = criarElementoPedidoFornecedor("button", "wallapop-botao wallapop-botao-destaque fornecedor-pedido-botao-editar", "Editar");
    editar.type = "button";
    editar.addEventListener("click", () => abrirEdicaoPedidoFornecedor(pedido.id));
    const exportarTxt = criarElementoPedidoFornecedor("button", "wallapop-botao wallapop-botao-exportar", "Exportar");
    exportarTxt.type = "button";
    exportarTxt.addEventListener("click", () => {
        const temItens = (pedido.itens || []).some(item => Math.max(0, Math.floor(Number(item.quantidade || 0))) > 0);
        if (!temItens) {
            definirStatusFornecedor("A encomenda nao tem produtos para exportar.", true);
            return;
        }
        exportarTxtPedidoFornecedor(pedido);
        definirStatusFornecedor(`TXT da encomenda ${pedido.codigo || pedido.id} exportado.`);
        registarDataEncomendaNaExportacaoFornecedor(pedido);
    });
    // Limpar: põe 0 em todas as quantidades a receber (ex.: chegou só um de dois caixotes) para ir picando com ✓.
    const limparReceber = criarElementoPedidoFornecedor("button", "wallapop-botao fornecedor-pedido-botao-limpar", "Limpar");
    limparReceber.type = "button";
    limparReceber.title = "Pôr 0 em todas as figuras a receber";
    limparReceber.addEventListener("click", () => {
        detalhes.querySelectorAll(".fornecedor-recebido-input").forEach(campo => {
            campo.value = 0;
            campo.dispatchEvent(new Event("input", { bubbles: true }));
        });
        definirStatusFornecedor("Quantidades a receber postas a 0. Usa o \u2713 em cada figura que chegou.");
    });
    const receber = criarElementoPedidoFornecedor("button", "wallapop-botao wallapop-botao-destaque wallapop-botao-guardar", "Receber");
    receber.type = "button";
    receber.addEventListener("click", () => receberPedidoFornecedor(pedido.id));
    const apagar = criarElementoPedidoFornecedor("button", "wallapop-botao admin-encomenda-apagar", "Apagar");
    apagar.type = "button";
    apagar.addEventListener("click", () => apagarPedidoFornecedor(pedido.id));
    if (pedidoFornecedorPermitePicarRecebidas(pedido)) botoes.append(editar, exportarTxt, limparReceber, receber, apagar);
    else botoes.append(editar, exportarTxt, receber, apagar);
    acoes.append(grupoEstado, botoes);

    detalhes.append(acoes, produtos);
    return detalhes;
}

function obterModalPedidoFornecedor() {
    let modal = document.getElementById("fornecedor-pedido-modal");
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = "fornecedor-pedido-modal";
    modal.className = "fornecedor-pedido-modal";
    modal.hidden = true;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "fornecedor-pedido-modal-titulo");

    const dialog = document.createElement("div");
    dialog.className = "fornecedor-pedido-modal-dialog";

    const topo = document.createElement("div");
    topo.className = "fornecedor-pedido-modal-topo";
    const titulo = document.createElement("h3");
    titulo.id = "fornecedor-pedido-modal-titulo";
    const fechar = document.createElement("button");
    fechar.type = "button";
    fechar.className = "fornecedor-edicao-fechar fornecedor-pedido-modal-fechar";
    fechar.textContent = "Fechar";
    fechar.addEventListener("click", fecharModalPedidoFornecedor);
    topo.append(titulo, fechar);

    const corpo = document.createElement("div");
    corpo.className = "fornecedor-pedido-modal-corpo";

    dialog.append(topo, corpo);
    modal.appendChild(dialog);
    document.body.appendChild(modal);
    return modal;
}

function fecharModalPedidoFornecedor() {
    const modal = document.getElementById("fornecedor-pedido-modal");
    if (!modal) return;
    modal.hidden = true;
    modal.dataset.pedidoId = "";
    document.body.classList.remove("fornecedor-pedido-modal-aberto");
    fornecedorPedidosAbertos.clear();
    renderizarPedidosFornecedores();
}

function renderizarModalPedidoFornecedor(id) {
    const pedido = fornecedorPedidos.find(item => String(item.id) === String(id));
    const modal = obterModalPedidoFornecedor();
    if (!pedido) {
        fecharModalPedidoFornecedor();
        return;
    }

    const titulo = modal.querySelector("#fornecedor-pedido-modal-titulo");
    const corpo = modal.querySelector(".fornecedor-pedido-modal-corpo");
    const totaisPedido = obterTotaisPedidoFornecedor(pedido);
    const resumo = formatarResumoPedidoFornecedor(totaisPedido);
    if (titulo) {
        titulo.classList.add("fornecedor-pedido-modal-titulo-resumo");
        titulo.replaceChildren(
            criarElementoPedidoFornecedor("span", "admin-encomenda-modal-titulo-codigo", obterTextoCodigoPedidoFornecedor(pedido)),
            criarElementoPedidoFornecedor("span", "admin-encomenda-modal-titulo-data", formatarDataSemHoraPedidoFornecedor(obterDataExibicaoPedidoFornecedor(pedido))),
            criarElementoPedidoFornecedor("span", "admin-encomenda-modal-titulo-origem fornecedor-pedido-modal-fornecedor", pedido.fornecedor || "Fornecedor"),
            criarElementoPedidoFornecedor("span", "fornecedor-pedido-modal-resumo", resumo),
            criarResumoCompradasPedidoFornecedor(totaisPedido)
        );
    }
    if (!corpo) return;
    corpo.replaceChildren();

    const card = criarElementoPedidoFornecedor("article", "admin-encomenda-card fornecedor-pedido-card aberta fornecedor-pedido-card-modal");
    const detalhes = criarDetalhesPedidoFornecedor(pedido);
    const acoes = detalhes.querySelector(".fornecedor-pedido-acoes");
    const topo = modal.querySelector(".fornecedor-pedido-modal-topo");
    const fecharTopo = modal.querySelector(".fornecedor-pedido-modal-fechar");
    const grupoAnterior = topo?.querySelector(".fornecedor-pedido-modal-acoes");
    if (topo && fecharTopo) {
        const grupoTopo = criarElementoPedidoFornecedor("div", "fornecedor-pedido-modal-acoes");
        if (acoes) grupoTopo.appendChild(acoes);
        grupoTopo.appendChild(fecharTopo);
        topo.appendChild(grupoTopo);
    }
    grupoAnterior?.remove();
    card.append(detalhes);
    corpo.appendChild(card);

    modal.hidden = false;
    modal.dataset.pedidoId = String(pedido.id);
    document.body.classList.add("fornecedor-pedido-modal-aberto");
    modal.querySelector(".fornecedor-pedido-modal-fechar")?.focus();
}

function abrirModalPedidoFornecedor(id) {
    fornecedorPedidosAbertos.clear();
    fornecedorPedidosAbertos.add(String(id));
    fornecedorPedidoAlvoJuntar = String(id);
    sincronizarPedidoAlvoJuntarSelecaoFornecedor();
    renderizarPedidosFornecedores();
    renderizarModalPedidoFornecedor(id);
}

const ESTADOS_PEDIDO_FORNECEDOR_A_CAMINHO = ["encomendada", "caixote_recebido", "recebida_parcialmente"];
// Picar figuras recebidas (✓ e Limpar) só faz sentido depois de o caixote chegar.
function pedidoFornecedorPermitePicarRecebidas(pedido) {
    return ["caixote_recebido", "recebida_parcialmente"].includes(normalizarEstadoPedidoFornecedor(pedido?.estado));
}

function pedidoFornecedorEstaACaminho(pedido) {
    return ESTADOS_PEDIDO_FORNECEDOR_A_CAMINHO.includes(normalizarEstadoPedidoFornecedor(pedido?.estado));
}

function formatarTempoDesdePedidoFornecedor(valor) {
    if (!valor) return "";
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return "";
    const inicioDia = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const dias = Math.max(0, Math.round((inicioDia(new Date()) - inicioDia(data)) / 86400000));
    if (dias === 0) return "hoje";
    return dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}

// Dias da encomenda: contam desde "Encomendada" e param quando o caixote é recebido.
// "A preparar" e "Cancelada" não mostram dias.
function textoDiasEncomendaFornecedor(pedido) {
    const estado = normalizarEstadoPedidoFornecedor(pedido?.estado);
    if (!pedido || estado === "a_preparar" || estado === "cancelada") return "";
    const inicio = pedido.data_encomendada || pedido.criado_em || "";
    const chegou = ["caixote_recebido", "recebida_parcialmente", "recebida"].includes(estado);
    const fim = chegou ? (pedido.data_caixote_recebido || pedido.atualizado_em || "") : "";
    const tInicio = new Date(inicio);
    if (!inicio || Number.isNaN(tInicio.getTime())) return "";
    const tFim = fim ? new Date(fim) : new Date();
    if (Number.isNaN(tFim.getTime())) return "";
    const inicioDia = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const dias = Math.max(0, Math.round((inicioDia(tFim) - inicioDia(tInicio)) / 86400000));
    if (fim) return dias === 1 ? "demorou 1 dia" : `demorou ${dias} dias`;
    if (dias === 0) return "hoje";
    return dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}

function obterFiltroFornecedorListaPedidos() {
    return String(document.getElementById("fornecedor-filtro-fornecedor-lista")?.value || "");
}

function pedidoFornecedorPassaFiltroFornecedorLista(pedido, filtro = obterFiltroFornecedorListaPedidos()) {
    if (!filtro) return true;
    return normalizarChaveFornecedor(pedido?.fornecedor || "") === filtro;
}

// Preenche o filtro de fornecedor com os fornecedores que têm encomendas (com a contagem no estado escolhido).
function atualizarOpcoesFiltroFornecedorListaPedidos() {
    const select = document.getElementById("fornecedor-filtro-fornecedor-lista");
    if (!select) return;
    const atual = select.value;
    const filtroEstado = document.getElementById("fornecedor-filtro-estado")?.value || "encomendada";
    const nomes = new Map();
    fornecedorPedidos.forEach(pedido => {
        const nome = String(pedido?.fornecedor || "").trim();
        if (!nome) return;
        const chave = normalizarChaveFornecedor(nome);
        if (!nomes.has(chave)) nomes.set(chave, { nome, total: 0 });
        if (pedidoFornecedorPassaFiltroEstado(pedido, filtroEstado)) nomes.get(chave).total += 1;
    });
    const totalTodos = fornecedorPedidos.filter(pedido => pedidoFornecedorPassaFiltroEstado(pedido, filtroEstado)).length;
    const opcoes = [new Option(`Todos os fornecedores (${totalTodos})`, "")];
    Array.from(nomes.entries())
        .sort((a, b) => compararTextoFornecedor(a[1].nome, b[1].nome))
        .forEach(([chave, info]) => opcoes.push(new Option(`${info.nome} (${info.total})`, chave)));
    select.replaceChildren(...opcoes);
    select.value = nomes.has(atual) ? atual : "";
}

function atualizarContagensFiltroEstadoPedidosFornecedor() {
    const select = document.getElementById("fornecedor-filtro-estado");
    if (!select) return;
    const filtroFornecedor = obterFiltroFornecedorListaPedidos();
    Array.from(select.options).forEach(option => {
        if (!option.dataset.rotulo) option.dataset.rotulo = option.textContent.replace(/\s*\(\d+\)$/, "");
        const total = fornecedorPedidos.filter(pedido =>
            pedidoFornecedorPassaFiltroEstado(pedido, option.value)
            && pedidoFornecedorPassaFiltroFornecedorLista(pedido, filtroFornecedor)
        ).length;
        option.textContent = `${option.dataset.rotulo} (${total})`;
    });
}

function atualizarResumoACaminhoPedidosFornecedor(caixa) {
    let resumo = document.getElementById("fornecedor-pedidos-resumo");
    if (!resumo) {
        resumo = document.createElement("p");
        resumo.id = "fornecedor-pedidos-resumo";
        resumo.className = "fornecedor-pedidos-resumo";
        caixa.before(resumo);
    }
    const aCaminho = fornecedorPedidos.filter(pedidoFornecedorEstaACaminho);
    if (!aCaminho.length) {
        resumo.hidden = true;
        return;
    }
    const unidades = aCaminho.reduce((total, pedido) => total + obterTotaisPedidoFornecedor(pedido).pendente, 0);
    resumo.hidden = false;
    resumo.replaceChildren(
        criarElementoPedidoFornecedor("span", "fornecedor-pedidos-resumo-rotulo", "A caminho (total)"),
        criarElementoPedidoFornecedor("span", "fornecedor-pedidos-resumo-valor",
            `${unidades} ${unidades === 1 ? "unidade" : "unidades"} em ${aCaminho.length} ${aCaminho.length === 1 ? "encomenda" : "encomendas"}`)
    );
}

const CHAVE_PAINEL_ENCOMENDAS_RECOLHIDO = "fp-fornecedores-painel-encomendas-recolhido";

function aplicarPainelEncomendasRecolhidoFornecedor(recolhido) {
    document.body.classList.toggle("fornecedores-painel-encomendas-recolhido", recolhido);
    const botao = document.getElementById("fornecedores-recolher-painel");
    if (botao) {
        botao.textContent = recolhido ? "\u25C2" : "\u25B8";
        botao.title = recolhido ? "Mostrar encomendas" : "Recolher encomendas";
        botao.setAttribute("aria-expanded", recolhido ? "false" : "true");
    }
}

function garantirBotaoRecolherPainelEncomendasFornecedor() {
    if (document.getElementById("fornecedores-recolher-painel")) return;
    const cabecalho = document.querySelector(".fornecedores-painel-lista .fornecedores-cabecalho-lista");
    if (!cabecalho) return;
    const botao = document.createElement("button");
    botao.type = "button";
    botao.id = "fornecedores-recolher-painel";
    botao.className = "fornecedores-recolher-painel";
    botao.addEventListener("click", () => {
        const recolhido = !document.body.classList.contains("fornecedores-painel-encomendas-recolhido");
        try { localStorage.setItem(CHAVE_PAINEL_ENCOMENDAS_RECOLHIDO, recolhido ? "1" : "0"); } catch (erro) { /* sem armazenamento */ }
        aplicarPainelEncomendasRecolhidoFornecedor(recolhido);
    });
    cabecalho.prepend(botao);
    let recolhido = false;
    try { recolhido = localStorage.getItem(CHAVE_PAINEL_ENCOMENDAS_RECOLHIDO) === "1"; } catch (erro) { recolhido = false; }
    aplicarPainelEncomendasRecolhidoFornecedor(recolhido);
}

function mostrarVistaFornecedores(vista, opcoes = {}) {
    const preparar = vista === "preparar";
    document.body.classList.toggle("fornecedores-vista-preparar", preparar);
    document.body.classList.toggle("fornecedores-vista-lista", !preparar);
    const hashDesejado = preparar ? "#preparar" : "";
    if (!opcoes.semHistorico && window.location.hash !== hashDesejado) {
        const url = window.location.pathname + window.location.search + hashDesejado;
        if (opcoes.substituir) history.replaceState(null, "", url);
        else history.pushState(null, "", url);
    }
    if (preparar) {
        requestAnimationFrame(() => {
            atualizarAlturaStickyControlesFornecedor();
            if (typeof sincronizarLargurasColunasTabelaEncomendaFornecedor === "function") sincronizarLargurasColunasTabelaEncomendaFornecedor();
            verificarCarregamentoProgressivoFornecedor();
        });
    }
    window.scrollTo(0, 0);
}

// Encomenda antiga (anterior ao site): pede fornecedor, código e data, cria-a já como Recebida
// (sem mexer no stock nem nas marcações) e abre o Editar para colar a lista e o preço.
function pedirDadosEncomendaAntigaFornecedor() {
    return new Promise(resolve => {
        const modal = document.createElement("div");
        modal.className = "fornecedor-escolher-pedido-modal fornecedor-encomenda-antiga-modal";
        modal.setAttribute("role", "dialog");
        modal.setAttribute("aria-modal", "true");
        const dialog = criarElementoPedidoFornecedor("form", "fornecedor-escolher-pedido-dialog fornecedor-encomenda-antiga-dialog");
        const topo = criarElementoPedidoFornecedor("div", "fornecedor-escolher-pedido-topo");
        const titulo = criarElementoPedidoFornecedor("h3", "", "Encomenda antiga");
        const fechar = criarElementoPedidoFornecedor("button", "fornecedor-edicao-fechar", "Fechar");
        fechar.type = "button";
        topo.append(titulo, fechar);
        const corpo = criarElementoPedidoFornecedor("div", "fornecedor-encomenda-antiga-corpo");
        const ajuda = criarElementoPedidoFornecedor("p", "fornecedor-encomenda-antiga-ajuda",
            "Só regista preços e histórico: fica como Recebida, não mexe no stock nem nas marcações das figuras, e só põe o preço de compra nas figuras sem preço (ou com um preço mais antigo). A seguir abre o Editar para colares a lista do fornecedor e o preço.");
        const campo = (rotulo, input) => {
            const label = criarElementoPedidoFornecedor("label", "", rotulo);
            label.appendChild(input);
            return label;
        };
        const fornecedorInput = document.createElement("input");
        fornecedorInput.type = "text";
        fornecedorInput.required = true;
        fornecedorInput.setAttribute("list", "fornecedor-encomenda-antiga-lista");
        const lista = document.createElement("datalist");
        lista.id = "fornecedor-encomenda-antiga-lista";
        const nomes = new Set();
        (fornecedorFichas || []).forEach(ficha => ficha?.nome && nomes.add(ficha.nome));
        fornecedorPedidos.forEach(pedido => pedido?.fornecedor && nomes.add(pedido.fornecedor));
        Array.from(nomes).sort(compararTextoFornecedor).forEach(nome => lista.appendChild(new Option(nome, nome)));
        const codigoInput = document.createElement("input");
        codigoInput.type = "text";
        codigoInput.placeholder = "Código de seguimento (opcional)";
        const dataInput = document.createElement("input");
        dataInput.type = "date";
        dataInput.required = true;
        const erro = criarElementoPedidoFornecedor("p", "fornecedor-encomenda-antiga-erro", "");
        const acoes = criarElementoPedidoFornecedor("div", "fornecedor-encomenda-antiga-acoes");
        const criar = criarElementoPedidoFornecedor("button", "wallapop-botao wallapop-botao-destaque", "Criar e editar");
        criar.type = "submit";
        acoes.appendChild(criar);
        corpo.append(ajuda, campo("Fornecedor", fornecedorInput), lista, campo("Código da encomenda", codigoInput), campo("Data da encomenda", dataInput), erro, acoes);
        dialog.append(topo, corpo);
        modal.appendChild(dialog);
        const terminar = valor => {
            modal.remove();
            document.body.classList.remove("fornecedor-escolher-pedido-modal-aberto");
            resolve(valor);
        };
        fechar.addEventListener("click", () => terminar(null));
        modal.addEventListener("click", evento => { if (evento.target === modal) terminar(null); });
        modal.addEventListener("keydown", evento => { if (evento.key === "Escape") terminar(null); });
        dialog.addEventListener("submit", evento => {
            evento.preventDefault();
            const fornecedor = fornecedorInput.value.trim();
            const data = dataInput.value;
            if (!fornecedor || !data) {
                erro.textContent = "Indica o fornecedor e a data.";
                return;
            }
            if (new Date(`${data}T12:00:00`) > new Date()) {
                erro.textContent = "A data não pode ser no futuro.";
                return;
            }
            terminar({ fornecedor, codigo: codigoInput.value.trim(), data: new Date(`${data}T12:00:00`).toISOString() });
        });
        document.body.appendChild(modal);
        document.body.classList.add("fornecedor-escolher-pedido-modal-aberto");
        fornecedorInput.focus();
    });
}

async function criarEncomendaAntigaFornecedor() {
    const dados = await pedirDadosEncomendaAntigaFornecedor();
    if (!dados) return;
    try {
        definirStatusFornecedor("A criar a encomenda antiga...", false, { temporario: false });
        const { data, error } = await fornecedoresClient.rpc("criar_encomenda_antiga_fornecedor_admin", {
            p_fornecedor: dados.fornecedor,
            p_codigo: dados.codigo || null,
            p_data: dados.data
        });
        if (error) throw error;
        const pedido = normalizarPedidoFornecedor(data);
        fornecedorPedidos = [pedido, ...fornecedorPedidos.filter(item => String(item.id) !== String(pedido.id))];
        guardarPedidosFornecedores();
        renderizarPedidosFornecedores();
        definirStatusFornecedor(`Encomenda antiga ${pedido.codigo} criada. Cola a lista do fornecedor e o preço no Editar.`);
        await abrirEdicaoPedidoFornecedor(pedido.id);
    } catch (erro) {
        console.error(erro);
        const semSql = /criar_encomenda_antiga_fornecedor_admin|function|does not exist|schema cache/i.test(String(erro?.message || ""));
        definirStatusFornecedor(semSql
            ? "Falta correr o SQL supabase-encomendas-antigas-fornecedor.sql no Supabase."
            : "Erro ao criar a encomenda antiga: " + (erro?.message || "erro desconhecido"), true);
    }
}

function iniciarVistasFornecedores() {
    if (document.body.dataset.vistasFornecedores === "1") return;
    document.body.dataset.vistasFornecedores = "1";

    const cabecalhoLista = document.querySelector(".fornecedores-painel-lista .fornecedores-cabecalho-lista");
    if (cabecalhoLista && !document.getElementById("btn-nova-encomenda-fornecedor")) {
        const nova = document.createElement("button");
        nova.type = "button";
        nova.id = "btn-nova-encomenda-fornecedor";
        nova.className = "wallapop-botao wallapop-botao-destaque fornecedores-btn-nova-encomenda";
        nova.textContent = "Selecionar figuras";
        nova.title = "Selecionar figuras para uma encomenda nova ou para juntar a uma existente";
        nova.addEventListener("click", () => mostrarVistaFornecedores("preparar"));
        const fichas = document.createElement("button");
        fichas.type = "button";
        fichas.id = "btn-fichas-fornecedores-lista";
        fichas.className = "wallapop-botao fornecedores-btn-fichas";
        fichas.textContent = "Fornecedores";
        fichas.title = "Abrir as fichas dos fornecedores";
        fichas.addEventListener("click", editarFornecedorSelecionado);
        const antiga = document.createElement("button");
        antiga.type = "button";
        antiga.id = "btn-encomenda-antiga-fornecedor";
        antiga.className = "wallapop-botao fornecedores-btn-fichas";
        antiga.textContent = "Encomenda antiga";
        antiga.title = "Registar uma encomenda feita antes do site (só preços e histórico; não mexe no stock nem nas marcações)";
        antiga.addEventListener("click", criarEncomendaAntigaFornecedor);
        cabecalhoLista.append(antiga, fichas, nova);
    }

    const controles = document.querySelector("#fornecedores-escolher .fornecedor-controles-unificados");
    if (controles && !document.getElementById("btn-voltar-encomendas-fornecedor")) {
        const voltar = document.createElement("button");
        voltar.type = "button";
        voltar.id = "btn-voltar-encomendas-fornecedor";
        voltar.className = "fornecedores-btn-voltar-lista";
        voltar.textContent = "\u2190 Compras";
        voltar.title = "Voltar à lista de compras a fornecedores (as figuras escolhidas ficam guardadas)";
        voltar.addEventListener("click", () => mostrarVistaFornecedores("lista"));
        controles.prepend(voltar);
    }

    window.addEventListener("popstate", () => {
        mostrarVistaFornecedores(window.location.hash === "#preparar" ? "preparar" : "lista", { semHistorico: true });
    });

    // Ao abrir a página: sempre a lista de compras (a seleção fica guardada). Só #preparar abre a seleção.
    const inicial = window.location.hash === "#preparar" ? "preparar" : "lista";
    mostrarVistaFornecedores(inicial, { substituir: true });
}

function renderizarPedidosFornecedores() {
    garantirBotaoRecolherPainelEncomendasFornecedor();
    const caixa = document.getElementById('fornecedor-pedidos');
    if (!caixa) return;
    // Pre-definição: começar por "Encomendada" (em vez de "A preparar")
    const filtro = document.getElementById('fornecedor-filtro-estado')?.value || 'encomendada';
    caixa.replaceChildren();
    atualizarOpcoesFiltroFornecedorListaPedidos();
    atualizarContagensFiltroEstadoPedidosFornecedor();
    atualizarResumoACaminhoPedidosFornecedor(caixa);
    const filtroFornecedorLista = obterFiltroFornecedorListaPedidos();
    // Ordem pela data da encomenda (a que aparece na linha), mais recente primeiro; as antigas ficam no sítio certo.
    const pedidos = fornecedorPedidos.filter(pedido =>
        pedidoFornecedorPassaFiltroEstado(pedido, filtro)
        && pedidoFornecedorPassaFiltroFornecedorLista(pedido, filtroFornecedorLista)
    ).sort((a, b) =>
        (Date.parse(obterDataExibicaoPedidoFornecedor(b) || b.criado_em || 0) || 0)
        - (Date.parse(obterDataExibicaoPedidoFornecedor(a) || a.criado_em || 0) || 0)
    );
    if (!pedidos.length) {
        const vazio = document.createElement('p');
        vazio.className = 'fornecedor-vazio';
        vazio.textContent = 'Ainda não existem encomendas neste estado.';
        caixa.appendChild(vazio);
        // A janela da encomenda aberta pode ser de outro estado: atualiza-a na mesma (ex.: ordenar colunas).
        const modalAberto = document.getElementById("fornecedor-pedido-modal");
        const idAberto = modalAberto && !modalAberto.hidden ? modalAberto.dataset.pedidoId : "";
        if (idAberto) renderizarModalPedidoFornecedor(idAberto);
        atualizarBotaoJuntarSelecaoFornecedor();
        return;
    }

    pedidos.forEach(pedido => {
        const aberto = fornecedorPedidosAbertos.has(String(pedido.id));
        // A etiqueta "Destino seleção" deixou de aparecer na lista: a encomenda escolhe-se na janela "Escolher encomenda".
        const alvoJuntar = false;
        const totaisPedido = obterTotaisPedidoFornecedor(pedido);

        const card = criarElementoPedidoFornecedor("article", `admin-encomenda-card fornecedor-pedido-card${aberto ? " aberta" : ""}${alvoJuntar ? " fornecedor-pedido-alvo-juntar" : ""}`);
        const cabecalho = criarElementoPedidoFornecedor("div", "admin-encomenda-cabecalho fornecedor-pedido-cabecalho");
        cabecalho.tabIndex = 0;
        cabecalho.setAttribute("role", "button");
        cabecalho.setAttribute("aria-expanded", aberto ? "true" : "false");

        const alternarPedido = () => abrirModalPedidoFornecedor(pedido.id);
        cabecalho.addEventListener("click", alternarPedido);
        cabecalho.addEventListener("keydown", (evento) => {
            if (evento.key === "Enter" || evento.key === " ") {
                evento.preventDefault();
                alternarPedido();
            }
        });

        const linha = criarElementoPedidoFornecedor("div", "admin-encomenda-linha fornecedor-pedido-linha-cabecalho");
        const resumo = formatarResumoCartaoPedidoFornecedor(totaisPedido);
        linha.append(
            criarElementoPedidoFornecedor("strong", "admin-encomenda-codigo", obterTextoCodigoPedidoFornecedor(pedido)),
            criarElementoPedidoFornecedor("span", "admin-encomenda-data", [
                formatarDataPedidoFornecedor(obterDataExibicaoPedidoFornecedor(pedido)),
                textoDiasEncomendaFornecedor(pedido)
            ].filter(Boolean).join(" · ")),
            criarElementoPedidoFornecedor("span", "fornecedor-pedido-fornecedor-nome", pedido.fornecedor || "Fornecedor"),
            (() => {
                const resumoEl = criarElementoPedidoFornecedor("span", "fornecedor-pedido-resumo", resumo);
                const porReceber = obterTextoPorReceberCartaoPedidoFornecedor(totaisPedido);
                if (porReceber) {
                    resumoEl.append(" · ", criarElementoPedidoFornecedor("span", "fornecedor-pedido-por-receber", porReceber));
                }
                return resumoEl;
            })(),
            criarElementoPedidoFornecedor("span", `estado-encomenda fornecedor-pedido-estado-linha ${obterClasseBadgeEstadoPedidoFornecedor(pedido.estado)}`, pedido.estado || "A preparar")
        );
        if (pedido.historico) {
            const antigaEl = criarElementoPedidoFornecedor("span", "fornecedor-pedido-antiga", "encomenda antiga");
            antigaEl.title = "Encomenda feita antes do site: só regista preços e histórico (não mexeu no stock nem nas marcações).";
            linha.appendChild(antigaEl);
        }
        if (alvoJuntar) {
            linha.classList.add("com-destino-selecao");
            const destino = criarElementoPedidoFornecedor("span", "fornecedor-pedido-destino-selecao", "Destino seleção");
            linha.appendChild(destino);
        }
        const imprimirRapido = criarElementoPedidoFornecedor("button", "wallapop-botao fornecedor-pedido-imprimir-rapido", "Imprimir");
        imprimirRapido.type = "button";
        imprimirRapido.title = `Imprimir encomenda ${obterTextoCodigoPedidoFornecedor(pedido)}`;
        imprimirRapido.addEventListener("click", evento => {
            evento.stopPropagation();
            imprimirPedidoFornecedor(pedido.id);
        });
        imprimirRapido.addEventListener("keydown", evento => evento.stopPropagation());
        linha.appendChild(imprimirRapido);
        cabecalho.appendChild(linha);

        card.appendChild(cabecalho);
        caixa.appendChild(card);
    });
    const modalPedido = document.getElementById("fornecedor-pedido-modal");
    const idModalAberto = modalPedido && !modalPedido.hidden ? modalPedido.dataset.pedidoId : "";
    if (idModalAberto) renderizarModalPedidoFornecedor(idModalAberto);
    atualizarBotaoJuntarSelecaoFornecedor();
}

async function iniciarFornecedoresAdmin() {
    const bloqueio = document.getElementById('fornecedores-bloqueio');
    try {
        await window.carregarScriptSupabase();
        if (typeof supabase === 'undefined') throw new Error('A biblioteca Supabase nao carregou.');
        fornecedoresClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
        const user = await validarAdminRapido(fornecedoresClient, bloqueio);
        if (!user) return;
        if (typeof window.mostrarNavegacaoAdminValidada === 'function') window.mostrarNavegacaoAdminValidada(); else document.addEventListener('DOMContentLoaded', () => window.mostrarNavegacaoAdminValidada?.(), { once: true });
        // Os 4 pedidos ao Supabase são independentes: correm em paralelo (antes eram um a seguir ao outro).
        const fichasPromessa = carregarFichasFornecedoresRemotas();
        const catalogoPromessa = carregarCatalogoFornecedores();
        const vendasPromessa = carregarVendasClienteFornecedor();
        const pedidosPromessa = carregarPedidosFornecedoresRemotos();
        await fichasPromessa;
        renderizarFornecedoresGuardados();
        // As fichas já chegaram do Supabase: o que se podia repor já foi reposto (um fornecedor guardado que entretanto
        // ficou inativo fica de fora). A partir daqui as alterações voltam a ser guardadas.
        filtrosPrepararFornecedorRestaurados = true;
        guardarFiltrosPrepararFornecedor();
        preencherFormularioFichaFornecedor();
        await Promise.all([catalogoPromessa, vendasPromessa, pedidosPromessa]);
        bloqueio.hidden = true;
        document.getElementById('fornecedores-aplicacao').hidden = false;
        iniciarVistasFornecedores();
        atualizarAlturaStickyControlesFornecedor();
        renderizarResultadosFornecedor();
        renderizarSelecionadosFornecedor();
        renderizarPedidosFornecedores();
        const prefetch = function () {
            garantirFornecedoresEdicaoPedido().catch(() => {});
            garantirFornecedoresProdutoModal().catch(() => {});
            garantirAvisosStockAdminFornecedor().catch(() => {});
            garantirFornecedoresPrintReceive().catch(() => {});
        };
        if ('requestIdleCallback' in window) window.requestIdleCallback(prefetch, { timeout: 4000 });
        else window.setTimeout(prefetch, 1200);
    } catch (error) {
        console.error(error);
        bloqueio.textContent = 'Erro ao abrir fornecedores: ' + (error.message || 'sem detalhe disponivel');
    }
}

function ligarBloqueioScrollExternoListaFornecedor() {
    const caixa = document.getElementById("fornecedor-resultados");
    if (!caixa || caixa.dataset.scrollChainBlock === "1") return;

    caixa.dataset.scrollChainBlock = "1";
    caixa.addEventListener("wheel", (evento) => {
        if (!estaPaginaFornecedoresUnificada()) return;

        const delta = evento.deltaY;
        if (delta === 0) return;
        if (caixa.scrollHeight <= caixa.clientHeight + 1) return;

        const { scrollTop, scrollHeight, clientHeight } = caixa;
        const noTopo = scrollTop <= 0;
        const noFundo = Math.ceil(scrollTop + clientHeight) >= scrollHeight;

        if ((delta < 0 && noTopo) || (delta > 0 && noFundo)) {
            evento.preventDefault();
        }
    }, { passive: false });
}

function atualizarTopoStickyFornecedor() {
    if (!estaPaginaFornecedoresUnificada()) return;
    const cabecalho = document.querySelector("header");
    if (!cabecalho) return;
    // Medidas exatas (com decimais). Arredondar deixava frestas de ~1px entre o menu, a barra dos filtros,
    // a linha da pesquisa e o cabeçalho da tabela, por onde se viam as linhas a passar (sobretudo com zoom != 100%).
    const fundoCabecalho = Math.max(0, cabecalho.getBoundingClientRect().bottom);
    // O conteúdo começa exatamente por baixo do menu: a barra dos filtros já está, ao abrir, onde fica presa (sem salto).
    const fundoTexto = `${fundoCabecalho}px`;
    if (document.body.style.getPropertyValue("--fornecedor-cabecalho-fundo") !== fundoTexto) {
        document.body.style.setProperty("--fornecedor-cabecalho-fundo", fundoTexto);
    }
    const painel = document.getElementById("fornecedores-escolher");
    let fundo = fundoCabecalho;
    if (painel && painel.getClientRects().length) {
        const estilos = getComputedStyle(painel);
        const topoNatural = painel.getBoundingClientRect().top + window.scrollY + (parseFloat(estilos.paddingTop) || 0) + (parseFloat(estilos.borderTopWidth) || 0);
        fundo = Math.max(fundoCabecalho, topoNatural);
    }
    if (document.body.dataset.fornecedorStickyTopo !== String(fundo)) {
        document.body.dataset.fornecedorStickyTopo = String(fundo);
        document.body.style.setProperty("--fornecedor-info-sticky-topo", `${fundo}px`);
    }
}

function atualizarAlturaStickyControlesFornecedor() {
    if (!estaPaginaFornecedoresUnificada()) return;
    atualizarTopoStickyFornecedor();
    const controles = document.querySelector(".fornecedor-controles-unificados");
    if (!controles) return;

    const altura = controles.getBoundingClientRect().height;
    document.body.style.setProperty("--fornecedor-controles-sticky-altura", `${altura}px`);
    const resumo = document.getElementById("fornecedor-resumo-encomenda");
    const alturaResumo = resumo ? resumo.getBoundingClientRect().height : 0;
    document.body.style.setProperty("--fornecedor-resumo-sticky-altura", `${alturaResumo}px`);
}

function ligarStickyInfoFornecedor() {
    if (!estaPaginaFornecedoresUnificada()) return;
    const controles = document.querySelector(".fornecedor-controles-unificados");
    if (!controles || controles.dataset.stickyInfoLigado === "1") return;

    controles.dataset.stickyInfoLigado = "1";
    atualizarAlturaStickyControlesFornecedor();
    window.addEventListener("resize", atualizarAlturaStickyControlesFornecedor);
    let topoAgendado = false;
    window.addEventListener("scroll", () => {
        if (topoAgendado) return;
        topoAgendado = true;
        requestAnimationFrame(() => {
            topoAgendado = false;
            atualizarTopoStickyFornecedor();
        });
    }, { passive: true });

    if ("ResizeObserver" in window) {
        const observador = new ResizeObserver(atualizarAlturaStickyControlesFornecedor);
        observador.observe(controles);
        const cabecalhoSite = document.querySelector("header");
        if (cabecalhoSite) observador.observe(cabecalhoSite);
        const resumo = document.getElementById("fornecedor-resumo-encomenda");
        if (resumo) observador.observe(resumo);
    }
}

function ligarEventoFornecedor(id, evento, handler) {
    const elemento = document.getElementById(id);
    if (elemento) {
        elemento.addEventListener(evento, handler);
    }
}

ligarBloqueioScrollExternoListaFornecedor();
ligarStickyInfoFornecedor();
ligarFiltrosMarcacaoFornecedor();
document.addEventListener("keydown", capturarTabQuantidadeFornecedor, true);
document.addEventListener("wheel", bloquearAlteracaoNumeroPorRodaFornecedor, { capture: true, passive: false });
window.addEventListener("scroll", verificarCarregamentoProgressivoFornecedor, { passive: true });
ligarEventoFornecedor('fornecedor-pesquisa', 'input', agendarRenderizacaoResultadosFornecedor);
ligarEventoFornecedor('fornecedor-filtro-tema', 'change', () => {
    if (typeof reiniciarLimiteResultadosFornecedor === 'function') reiniciarLimiteResultadosFornecedor();
    agendarRenderizacaoResultadosFornecedor();
});
ligarEventoFornecedor('fornecedor-nome', 'change', agendarRenderizacaoResultadosFornecedor);
ligarEventoFornecedor('fornecedor-ordenacao-stock', 'change', agendarRenderizacaoResultadosFornecedor);
ligarEventoFornecedor('fornecedor-filtro-marcacao-fornecedor', 'change', agendarRenderizacaoResultadosFornecedor);
ligarEventoFornecedor('fornecedor-filtro-marcacao', 'change', agendarRenderizacaoResultadosFornecedor);
ligarEventoFornecedor('btn-adicionar-filtro-marcacao', 'click', adicionarLinhaFiltroMarcacaoFornecedor);
ligarEventoFornecedor('fornecedor-filtro-top', 'change', agendarRenderizacaoResultadosFornecedor);
ligarEventoFornecedor('fornecedor-filtro-arquivado', 'change', agendarRenderizacaoResultadosFornecedor);
ligarEventoFornecedor('btn-limpar-fornecedor', 'click', limparSelecaoFornecedor);
ligarEventoFornecedor('btn-sugerir-fornecedor', 'click', abrirModalSugerirFornecedor);
ligarEventoFornecedor('btn-juntar-selecao-fornecedor', 'click', juntarSelecaoAEncomendaExistenteFornecedor);
ligarEventoFornecedor('btn-criar-fornecedor', 'click', criarPedidoFornecedor);
ligarEventoFornecedor('fornecedor-filtro-estado', 'change', renderizarPedidosFornecedores);
ligarEventoFornecedor('fornecedor-filtro-fornecedor-lista', 'change', renderizarPedidosFornecedores);
ligarEventoFornecedor('btn-editar-fornecedor-selecionado', 'click', editarFornecedorSelecionado);
ligarEventoFornecedor('fornecedor-ficha-modal-fechar', 'click', fecharModalFichaFornecedor);
ligarFechoModalPorFundo(document.getElementById('fornecedor-ficha-modal'), fecharModalFichaFornecedor);
ligarEventoFornecedor('fornecedor-ficha-lista', 'change', () => {
    preencherFormularioFichaFornecedor(obterFichaFornecedorPorId(document.getElementById('fornecedor-ficha-lista')?.value));
});
ligarEventoFornecedor('fornecedor-ficha-novo', 'click', novaFichaFornecedor);
ligarEventoFornecedor('fornecedor-ficha-apagar', 'click', apagarFichaFornecedor);
ligarEventoFornecedor('fornecedor-ficha-form', 'submit', guardarFichaFornecedor);

const botaoFecharImagemFornecedor = document.getElementById('admin-imagem-modal-fechar');
botaoFecharImagemFornecedor?.addEventListener('click', fecharImagemFornecedorModal);
ligarFechoModalPorFundo(document.getElementById('admin-imagem-modal'), fecharImagemFornecedorModal);
document.addEventListener('keydown', (evento) => {
    const modal = document.getElementById('admin-imagem-modal');
    if (evento.key === 'Escape' && modal && !modal.hidden) {
        fecharImagemFornecedorModal();
    }
    const modalProduto = document.getElementById('mapas-produto-modal');
    if (evento.key === 'Escape' && modalProduto && !modalProduto.hidden) {
        fecharEdicaoProdutoMapa();
    }
    const modalFornecedor = document.getElementById('fornecedor-edicao-modal');
    if (evento.key === 'Escape' && modalFornecedor && !modalFornecedor.hidden) {
        fecharEdicaoPedidoFornecedor();
    }
    const modalFicha = document.getElementById('fornecedor-ficha-modal');
    if (evento.key === 'Escape' && modalFicha && !modalFicha.hidden) {
        fecharModalFichaFornecedor();
    }
    const modalPedidoFornecedor = document.getElementById('fornecedor-pedido-modal');
    if (evento.key === 'Escape' && modalPedidoFornecedor && !modalPedidoFornecedor.hidden) {
        fecharModalPedidoFornecedor();
    }
});

ligarEventoFornecedor('btn-atualizar-catalogo-fornecedor', 'click', async () => {
    try {
        definirStatusFornecedor('A atualizar catalogo...', false, { temporario: false });
        await carregarCatalogoFornecedores();
        renderizarResultadosFornecedor();
        renderizarSelecionadosFornecedor();
        renderizarPedidosFornecedores();
        definirStatusFornecedor('Catalogo atualizado.');
    } catch (error) {
        console.error(error);
        definirStatusFornecedor('Erro ao atualizar catalogo: ' + (error.message || 'erro desconhecido'), true);
    }
});
window.addEventListener('load', iniciarFornecedoresAdmin);
