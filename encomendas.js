
const ENCOMENDAS_ANEXOS_BUCKET = 'anexos-encomendas';
const ENCOMENDAS_ANEXO_MAX_BYTES = 10 * 1024 * 1024;
const ENCOMENDAS_ANEXO_TIPOS_PERMITIDOS = new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp'
]);
const ENCOMENDAS_ESTADO_INICIAL = 'A aguardar pagamento';
const ESTADOS_ENCOMENDA = [
    'A aguardar pagamento',
    'Pago',
    'Em preparação',
    'Enviado',
    'Concluído',
    'Devolvido',
    'Cancelado'
];
const ENCOMENDAS_CONCLUIDAS_POR_PAGINA = 60;
const ENCOMENDAS_ANEXOS_RETENCAO_MESES = 2;
const ENCOMENDAS_LIMPEZA_ANEXOS_INTERVALO_MS = 12 * 60 * 60 * 1000;
const ENCOMENDAS_LIMPEZA_ANEXOS_ULTIMA_KEY = 'figuresplanet-limpeza-anexos-encomendas-ultima';
const ENCOMENDAS_LIMPEZA_ANEXOS_IDS_KEY = 'figuresplanet-limpeza-anexos-encomendas-ids';

let encomendasClient = null;
let encomendasAdmin = [];
let carregamentoComplementarEncomendasId = 0;
let carregamentoImagensModalId = 0;
let totalConcluidasServidor = null;
let carregandoMaisConcluidas = false;
let todasConcluidasCarregadas = false;
let encomendasSelecionadasLote = new Set();
let promessaFichaClienteEncomendas = null;
let fichaClienteEncomendasConfigurada = false;
let promessaProdutoModalEncomendas = null;
let promessaProdutosMapaEncomendas = null;

var mapasClient = null;
var mapasProdutos = [];
var mapasEncomendasFornecedorCache = null;
var mapasEncomendasFornecedorPromessa = null;
var mapasVendasClienteCache = null;
var mapasVendasClientePromessa = null;
var MAPAS_FORNECEDORES_STORAGE_KEY = 'figures-planet-fornecedores-pedidos';

const ENCOMENDAS_SEM_IMAGEM = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="100%" height="100%" fill="#222"/><text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" fill="#888" font-family="Arial" font-size="13">Sem foto</text></svg>'
);

function normalizarEncomenda(valor) {
    return AdminEncomendaVista.normalizar(valor);
}

function obterClassePlataformaEncomenda(origem) {
    const normalizada = normalizarEncomenda(origem).replace(/\s+/g, '-');
    return normalizada ? ` plataforma-${normalizada}` : '';
}

function formatarEuroEncomenda(valor) {
    return AdminEncomendaVista.formatarEuro(valor);
}

function formatarDataEncomenda(valor) {
    return AdminEncomendaVista.formatarData(valor);
}

function estadoNormalizadoEncomenda(estado) {
    return AdminEncomendaVista.estadoNormalizado(estado);
}

function obterNomeTituloEncomendaAdmin(encomenda) {
    return AdminEncomendaVista.obterNomeTituloEncomenda(encomenda);
}

function definirStatusEncomendas(texto, estado = false) {
    const status = document.getElementById('status-encomendas-admin');
    const erro = estado === true || estado === 'erro';
    const processando = estado === 'processando';
    status.textContent = texto || '';
    status.classList.toggle('msg-erro', erro);
    status.classList.toggle('msg-processando', Boolean(texto) && processando);
    status.classList.toggle('msg-sucesso', Boolean(texto) && !erro && !processando);
    if (texto) {
        status.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function obterDataLimiteAnexosEncomendas() {
    const data = new Date();
    data.setMonth(data.getMonth() - ENCOMENDAS_ANEXOS_RETENCAO_MESES);
    return data;
}

function lerIdsAnexosLimposEncomendas() {
    try {
        const ids = JSON.parse(localStorage.getItem(ENCOMENDAS_LIMPEZA_ANEXOS_IDS_KEY) || '[]');
        return new Set(Array.isArray(ids) ? ids.map(id => String(id)) : []);
    } catch (_) {
        return new Set();
    }
}

function guardarIdsAnexosLimposEncomendas(ids) {
    try {
        const lista = [...ids].slice(-3000);
        localStorage.setItem(ENCOMENDAS_LIMPEZA_ANEXOS_IDS_KEY, JSON.stringify(lista));
    } catch (_) {
        /* Se o armazenamento local falhar, a limpeza continua a ser segura. */
    }
}

function deveExecutarLimpezaAnexosEncomendas() {
    try {
        const ultima = Number(localStorage.getItem(ENCOMENDAS_LIMPEZA_ANEXOS_ULTIMA_KEY) || 0);
        return !Number.isFinite(ultima) || Date.now() - ultima > ENCOMENDAS_LIMPEZA_ANEXOS_INTERVALO_MS;
    } catch (_) {
        return true;
    }
}

function marcarLimpezaAnexosEncomendasExecutada() {
    try {
        localStorage.setItem(ENCOMENDAS_LIMPEZA_ANEXOS_ULTIMA_KEY, String(Date.now()));
    } catch (_) {
        /* Sem efeito visual; a limpeza pode voltar a tentar noutra sessão. */
    }
}

async function listarAnexosEncomendaAntiga(encomendaId) {
    const { data, error } = await encomendasClient.storage
        .from(ENCOMENDAS_ANEXOS_BUCKET)
        .list(String(encomendaId), {
            limit: 1000,
            sortBy: { column: 'created_at', order: 'desc' }
        });
    if (error) throw error;
    return (data || []).filter(item => item.name && item.name !== '.emptyFolderPlaceholder');
}

async function apagarAnexosEncomendaAntiga(encomendaId, anexos) {
    if (!anexos.length) return 0;
    const caminhos = anexos.map(anexo => `${encomendaId}/${anexo.name}`);
    const { error } = await encomendasClient.storage
        .from(ENCOMENDAS_ANEXOS_BUCKET)
        .remove(caminhos);
    if (error) throw error;
    return caminhos.length;
}

async function procurarEncomendasConcluidasParaLimparAnexos(inicio, limiteIso) {
    const { data, error } = await encomendasClient
        .from('encomendas')
        .select('id, codigo_encomenda, created_at')
        .eq('estado', 'Concluído')
        .lt('created_at', limiteIso)
        .order('created_at', { ascending: true })
        .range(inicio, inicio + 199);
    if (error) throw error;
    return data || [];
}

async function limparAnexosAntigosEncomendas() {
    if (!encomendasClient || !deveExecutarLimpezaAnexosEncomendas()) return;

    const limiteIso = obterDataLimiteAnexosEncomendas().toISOString();
    const idsLimpos = lerIdsAnexosLimposEncomendas();
    const idsAfetados = new Set();
    let apagados = 0;
    let inicio = 0;

    try {
        for (let pagina = 0; pagina < 5; pagina += 1) {
            const encomendas = await procurarEncomendasConcluidasParaLimparAnexos(inicio, limiteIso);
            if (!encomendas.length) break;

            for (const encomenda of encomendas) {
                const id = String(encomenda.id || '');
                if (!id || idsLimpos.has(id)) continue;
                const anexos = await listarAnexosEncomendaAntiga(id);
                apagados += await apagarAnexosEncomendaAntiga(id, anexos);
                idsLimpos.add(id);
                idsAfetados.add(id);
            }

            if (encomendas.length < 200) break;
            inicio += 200;
        }

        guardarIdsAnexosLimposEncomendas(idsLimpos);
        marcarLimpezaAnexosEncomendasExecutada();

        if (apagados > 0) {
            encomendasAdmin = encomendasAdmin.map(encomenda => (
                idsAfetados.has(String(encomenda.id))
                    ? { ...encomenda, num_anexos: 0 }
                    : encomenda
            ));
            renderizarEncomendasAdmin();
            definirStatusEncomendas(`${apagados} anexo(s) antigo(s) eliminado(s) automaticamente.`);
        }
    } catch (error) {
        console.warn('Limpeza automática de anexos indisponível.', error);
    }
}

function criarElementoEncomenda(tag, classe, texto) {
    const elemento = document.createElement(tag);
    if (classe) elemento.className = classe;
    if (texto !== undefined) elemento.textContent = texto;
    return elemento;
}

function abrirImagemProdutoEncomenda(url, nome) {
    AdminEncomendaVista.abrirImagemProduto(url, nome);
}

function fecharImagemProdutoEncomenda() {
    AdminEncomendaVista.fecharImagemProduto();
}

function configurarVistaEncomendasAdmin() {
    AdminEncomendaVista.configurar({
        client: encomendasClient,
        hooks: {
            definirStatus: definirStatusEncomendas,
            renderizarLista: renderizarEncomendasAdmin,
            renderizarModal: () => {},
            atualizarResumo: atualizarResumoEncomendas,
            obterLista: () => encomendasAdmin,
            definirLista: lista => { encomendasAdmin = lista; },
            onEncomendaApagada: fecharModalEncomendaAdmin,
            abrirProduto: abrirProdutoEncomendaAdmin
        }
    });
}

function carregarScriptEncomendasAdmin(src) {
    return new Promise((resolve, reject) => {
        const existente = document.querySelector(`script[data-encomendas-chunk="${src}"]`);
        if (existente) {
            if (existente.dataset.loaded === '1') return resolve();
            existente.addEventListener('load', () => resolve());
            existente.addEventListener('error', () => reject(new Error('Falha ao carregar ' + src)));
            return;
        }
        const script = document.createElement('script');
        script.src = src;
        script.defer = true;
        script.dataset.encomendasChunk = src;
        script.onload = () => {
            script.dataset.loaded = '1';
            resolve();
        };
        script.onerror = () => reject(new Error('Falha ao carregar ' + src));
        document.body.appendChild(script);
    });
}

function configurarFichaClienteEncomendas() {
    if (!window.AdminFichaCliente) return;
    window.AvisosStockAdmin?.configurar({ client: encomendasClient, status: definirStatusEncomendas });
    window.AdminFichaCliente.configurar({
        client: encomendasClient,
        formatarEuro: valor => Number(valor || 0).toFixed(2).replace('.', ','),
        formatarData: formatarDataEncomenda
    });
    window.AdminFichaCliente.initEventos();
    fichaClienteEncomendasConfigurada = true;
}

function garantirFichaClienteEncomendas() {
    if (window.AdminFichaCliente) {
        if (!fichaClienteEncomendasConfigurada) configurarFichaClienteEncomendas();
        return Promise.resolve();
    }
    if (!promessaFichaClienteEncomendas) {
        promessaFichaClienteEncomendas = carregarScriptEncomendasAdmin('admin-ficha-cliente.js?v=20261116-ficha-nome-pais-perfil')
            .then(() => configurarFichaClienteEncomendas());
    }
    return promessaFichaClienteEncomendas;
}

function prepararContextoProdutoEncomendas() {
    mapasClient = encomendasClient;
}

function normalizarTextoProdutoEncomenda(valor) {
    return String(valor || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase();
}

function normalizarSkuProdutoEncomenda(valor) {
    return String(valor || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
}

function normalizarReferenciaProdutoEncomenda(valor) {
    return String(valor || '').trim().toUpperCase();
}

function normalizarImagensProdutoEncomenda(imagens) {
    let lista = imagens;
    if (typeof lista === 'string') {
        try {
            lista = JSON.parse(lista);
        } catch (_) {
            lista = lista.split(/[\n,;]+/);
        }
    }
    if (!Array.isArray(lista)) return [];
    return lista.map(item => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object') return String(item.url || item.secure_url || item.src || '').trim();
        return String(item || '').trim();
    }).filter(Boolean);
}

function normalizarImagensMapa(imagens) {
    return normalizarImagensProdutoEncomenda(imagens);
}

function valorBooleanoProdutoEncomenda(valor) {
    if (typeof valor === 'boolean') return valor;
    const texto = normalizarTextoProdutoEncomenda(valor);
    return ['sim', 'true', '1', 'yes', 'ativo'].includes(texto);
}

function normalizarProdutoParaFichaMapaEncomenda(produto = {}) {
    const normalizado = {
        id: produto.id,
        referencia: produto.referencia || produto.ref || '',
        lego: produto.lego || '',
        sku: produto.sku || '',
        nome: produto.nome || '',
        preco: Number(produto.preco || produto.preco_unitario || 0),
        preco_compra: Number(produto.preco_compra || produto.preco_custo || 0),
        top: produto.top || '',
        arquivado: valorBooleanoProdutoEncomenda(produto.arquivado),
        descontinuado: valorBooleanoProdutoEncomenda(produto.descontinuado),
        novidade: valorBooleanoProdutoEncomenda(produto.novidade),
        personalizada: valorBooleanoProdutoEncomenda(produto.personalizada),
        peso: Number(produto.peso || 10),
        tema: produto.tema || '',
        subtema: produto.subtema || '',
        stock: Number.isFinite(Number(produto.stock)) ? Math.floor(Number(produto.stock)) : 0,
        unidades_por_embalagem: Math.max(1, Number.isFinite(Number(produto.unidades_por_embalagem)) ? Math.floor(Number(produto.unidades_por_embalagem)) : 1),
        ativo: produto.ativo !== false,
        imagens: normalizarImagensProdutoEncomenda(produto.imagens),
        observacoes: produto.observacoes || '',
        notas_gestao: produto.notas_gestao || '',
        // Preço manual do Todocoleccion (null = usar a regra), quando a lista o traz. Sem isto a ficha mostrava a regra e a edição abria vazia,
        // e gravar de novo apagava o preço.
        ...(produto.preco_todocoleccion !== undefined ? { preco_todocoleccion: produto.preco_todocoleccion } : {}),
        fornecedores: produto.fornecedores || {}
    };
    normalizado.pesquisa = normalizarTextoProdutoEncomenda([
        normalizado.nome,
        normalizado.referencia,
        normalizado.sku,
        normalizado.tema,
        normalizado.subtema
    ].join(' '));
    return normalizado;
}

function normalizarProdutoMapa(produto) {
    return normalizarProdutoParaFichaMapaEncomenda(produto);
}

function sincronizarEstadoImportacaoMapa() {
    window.dbClient = mapasClient;
    window.todosOsProdutos = mapasProdutos;
}

function atualizarResultadosMapa() {
    // A página Encomendas só reutiliza a ficha do produto; não tem tabela de Mapas para redesenhar.
}

function definirStatusMapa(texto, erro = false) {
    const status = document.getElementById('mapas-produto-status');
    if (status) {
        status.textContent = texto || '';
        status.classList.remove('status-erro', 'status-sucesso', 'status-aviso', 'status-neutro');
        if (texto) status.classList.add(erro ? 'status-erro' : 'status-sucesso');
        return;
    }
    definirStatusEncomendas(texto, erro);
}

function obterIdProdutoItemEncomenda(item) {
    return String(item?.id_produto || item?.produto_id || item?.produtoId || item?.id || '').trim();
}

function produtoCorrespondeItemEncomenda(produto, item) {
    if (!produto || !item) return false;
    const produtoId = String(produto.id || '').trim();
    const itemId = obterIdProdutoItemEncomenda(item);
    if (produtoId && itemId && produtoId === itemId) return true;

    const produtoSku = normalizarSkuProdutoEncomenda(produto.sku);
    const itemSku = normalizarSkuProdutoEncomenda(item.sku);
    if (produtoSku && itemSku && produtoSku === itemSku) return true;

    const produtoRef = normalizarReferenciaProdutoEncomenda(produto.referencia);
    const itemRef = normalizarReferenciaProdutoEncomenda(item.referencia || item.ref);
    if (produtoRef && itemRef && produtoRef === itemRef && !['PERSONALIZADO', 'PERSONALIZADA', 'CUSTOM'].includes(produtoRef)) return true;

    const produtoNome = normalizarTextoProdutoEncomenda(produto.nome);
    const itemNome = normalizarTextoProdutoEncomenda(item.nome);
    return Boolean(produtoNome && itemNome && produtoNome === itemNome);
}

async function carregarProdutosMapaEncomendas() {
    prepararContextoProdutoEncomendas();
    if (mapasProdutos.length) return mapasProdutos;
    if (promessaProdutosMapaEncomendas) return promessaProdutosMapaEncomendas;

    promessaProdutosMapaEncomendas = (async () => {
        const tamanhoPagina = 500;
        let produtos = [];
        let inicio = 0;
        let usarFallback = false;

        while (true) {
            const resposta = await encomendasClient.rpc('listar_produtos_mapas_admin', { p_limite: tamanhoPagina, p_offset: inicio });
            if (resposta.error) {
                usarFallback = true;
                break;
            }
            const pagina = Array.isArray(resposta.data) ? resposta.data : [];
            if (inicio === 0 && pagina.length && !Object.prototype.hasOwnProperty.call(pagina[0], 'imagens')) {
                usarFallback = true;
                break;
            }
            produtos.push(...pagina);
            if (pagina.length < tamanhoPagina) break;
            inicio += tamanhoPagina;
        }

        if (usarFallback) {
            produtos = [];
            inicio = 0;
            while (true) {
                const resposta = await encomendasClient.rpc('listar_produtos_admin', { p_limite: tamanhoPagina, p_offset: inicio });
                if (resposta.error) throw resposta.error;
                const pagina = Array.isArray(resposta.data) ? resposta.data : [];
                produtos.push(...pagina);
                if (pagina.length < tamanhoPagina) break;
                inicio += tamanhoPagina;
            }
        }

        mapasProdutos = produtos.map(normalizarProdutoParaFichaMapaEncomenda);
        sincronizarEstadoImportacaoMapa();
        return mapasProdutos;
    })().finally(() => {
        promessaProdutosMapaEncomendas = null;
    });

    return promessaProdutosMapaEncomendas;
}

function criarProdutoFallbackEncomenda(item) {
    const id = obterIdProdutoItemEncomenda(item);
    if (!id) return null;
    return normalizarProdutoParaFichaMapaEncomenda({
        id,
        nome: item.nome || 'Produto',
        sku: item.sku || '',
        referencia: item.referencia || item.ref || '',
        tema: item.tema || '',
        subtema: item.subtema || '',
        preco: item.preco_unitario ?? item.preco ?? 0,
        imagens: item.imagens || []
    });
}

// Procura por prioridade em toda a lista: id -> SKU -> referência -> nome (só se o nome for único).
// Assim um produto com o mesmo nome mas outra referência nunca passa à frente do produto certo.
function encontrarProdutoMapaItemEncomenda(produtos, item) {
    if (!Array.isArray(produtos) || !item) return null;
    const itemId = obterIdProdutoItemEncomenda(item);
    if (itemId) {
        const porId = produtos.find(produto => String(produto?.id || '').trim() === itemId);
        if (porId) return porId;
    }
    const itemSku = normalizarSkuProdutoEncomenda(item.sku);
    if (itemSku) {
        const porSku = produtos.find(produto => normalizarSkuProdutoEncomenda(produto?.sku) === itemSku);
        if (porSku) return porSku;
    }
    const itemRef = normalizarReferenciaProdutoEncomenda(item.referencia || item.ref);
    if (itemRef && !['PERSONALIZADO', 'PERSONALIZADA', 'CUSTOM'].includes(itemRef)) {
        const porRef = produtos.filter(produto => normalizarReferenciaProdutoEncomenda(produto?.referencia) === itemRef);
        if (porRef.length) return porRef.find(produto => produto?.ativo !== false) || porRef[0];
    }
    const itemNome = normalizarTextoProdutoEncomenda(item.nome);
    if (!itemNome) return null;
    const porNome = produtos.filter(produto => normalizarTextoProdutoEncomenda(produto?.nome) === itemNome);
    return porNome.length === 1 ? porNome[0] : null;
}

async function obterProdutoMapaParaItemEncomenda(item) {
    const produtos = await carregarProdutosMapaEncomendas();
    let produto = encontrarProdutoMapaItemEncomenda(produtos, item);
    if (!produto) produto = criarProdutoFallbackEncomenda(item);
    if (produto && !mapasProdutos.some(candidato => String(candidato.id) === String(produto.id))) {
        mapasProdutos = [produto, ...mapasProdutos];
    }
    return produto;
}

function garantirProdutoModalEncomendas() {
    prepararContextoProdutoEncomendas();
    if (window.MapasProdutoModal) return Promise.resolve();
    if (!promessaProdutoModalEncomendas) {
        promessaProdutoModalEncomendas = carregarScriptEncomendasAdmin('mapas-produto-modal.js?v=20261202-ex-caracteristica')
            .then(() => {
                prepararContextoProdutoEncomendas();
            });
    }
    return promessaProdutoModalEncomendas;
}

async function abrirProdutoEncomendaAdmin(item) {
    try {
        prepararContextoProdutoEncomendas();
        await garantirProdutoModalEncomendas();
        const produto = await obterProdutoMapaParaItemEncomenda(item);
        if (!produto?.id) {
            definirStatusEncomendas('Não foi possível encontrar a ficha deste produto.', true);
            return;
        }
        prepararContextoProdutoEncomendas();
        await window.MapasProdutoModal.abrirFicha(produto.id);
    } catch (error) {
        console.warn('Nao foi possivel abrir ficha do produto.', error);
        definirStatusEncomendas('Erro ao abrir ficha do produto: ' + (error?.message || 'sem detalhe'), true);
    }
}

async function abrirFichaClienteAdmin(encomenda) {
    try {
        await garantirFichaClienteEncomendas();
        const abriu = await window.AdminFichaCliente?.abrirPorEncomenda(String(encomenda.id));
        if (!abriu) definirStatusEncomendas('Não foi possível abrir a ficha do cliente.', true);
    } catch (error) {
        definirStatusEncomendas('Erro ao abrir ficha: ' + (error?.message || 'sem detalhe'), true);
    }
}

async function recarregarEncomendaAdminPorId(encomendaId) {
    const id = String(encomendaId || '').trim();
    if (!id) return null;
    const { data } = await consultarEncomendasAdmin(
        query => query.eq('id', id),
        { inicio: 0, fim: 0 }
    );
    const atualizada = Array.isArray(data) ? data[0] : null;
    if (!atualizada) return null;
    await atualizarFichaClienteNaEncomendaAdmin(atualizada);

    const indice = encomendasAdmin.findIndex(item => String(item.id) === id);
    if (indice >= 0) {
        encomendasAdmin[indice] = atualizada;
    } else {
        encomendasAdmin = [atualizada, ...encomendasAdmin];
    }
    return atualizada;
}

function criarCardEncomenda(encomenda) {
    const card = AdminEncomendaVista.criarCardEncomenda(encomenda, {
        abrirCliente: abrirFichaClienteAdmin,
        abrirEncomenda: abrirModalEncomendaAdmin,
        voltarAoEditar: 'encomendas'
    });
    acrescentarSelecaoLoteEncomenda(card, encomenda);
    return card;
}

function podeSelecionarEncomendaLote(encomenda) {
    return estadoNormalizadoEncomenda(encomenda?.estado) === 'Enviado'
        && document.getElementById('filtro-estado-encomendas-admin')?.value === 'Enviado'
        && !obterTermoPesquisaFiguraAdmin();
}

function acrescentarSelecaoLoteEncomenda(card, encomenda) {
    if (!podeSelecionarEncomendaLote(encomenda)) return;
    const linha = card.querySelector('.admin-encomenda-linha');
    if (!linha) return;

    const id = String(encomenda.id);
    const controlo = criarElementoEncomenda('label', 'admin-encomenda-selecao-lote');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = encomendasSelecionadasLote.has(id);
    input.setAttribute('aria-label', `Selecionar encomenda ${encomenda.codigo_encomenda || id}`);
    input.addEventListener('click', evento => evento.stopPropagation());
    input.addEventListener('keydown', evento => evento.stopPropagation());
    input.addEventListener('change', evento => {
        evento.stopPropagation();
        if (input.checked) encomendasSelecionadasLote.add(id);
        else encomendasSelecionadasLote.delete(id);
        atualizarAcoesLoteEncomendas();
    });
    controlo.addEventListener('click', evento => evento.stopPropagation());
    controlo.appendChild(input);
    linha.classList.add('admin-encomenda-linha-com-selecao');
    linha.prepend(controlo);
}

function fecharModalEncomendaAdmin() {
    const modal = document.getElementById('admin-encomenda-modal');
    const conteudo = document.getElementById('admin-encomenda-modal-conteudo');
    const acoesTopo = document.getElementById('admin-encomenda-modal-acoes');
    const botaoFechar = document.getElementById('admin-encomenda-modal-fechar');
    const topo = modal?.querySelector('.admin-encomenda-modal-topo');
    if (!modal || !conteudo) return;
    const idFechada = String(modal.dataset.encomendaId || '');
    carregamentoImagensModalId += 1;
    conteudo.querySelector('.admin-encomenda-card')?._limparAlturaNotas?.();
    modal.hidden = true;
    modal.dataset.encomendaId = '';
    if (botaoFechar && topo && botaoFechar.parentElement !== topo) {
        topo.appendChild(botaoFechar);
    }
    conteudo.replaceChildren();
    acoesTopo?.replaceChildren();
    document.body.classList.remove('admin-encomenda-modal-aberto');
    atualizarCardListaEncomendaAdmin(idFechada);
}

// Ao fechar a encomenda, a linha dela na lista é desenhada de novo: o que foi alterado lá dentro
// sem mudar o estado (ex.: "Stock verificado", Penúltimo/Último) passa a aparecer logo na lista.
function atualizarCardListaEncomendaAdmin(id) {
    if (!id) return;
    const lista = document.getElementById('lista-encomendas-admin');
    const cardAtual = lista?.querySelector(`.admin-encomenda-card[data-encomenda-id="${CSS.escape(id)}"]`);
    if (!cardAtual) return;
    const encomenda = encomendasAdmin.find(item => String(item.id) === id);
    if (!encomenda) return;
    if (!encomendasFiltradasAdmin().some(item => String(item.id) === id)) {
        renderizarEncomendasAdmin();
        return;
    }
    cardAtual.replaceWith(criarCardEncomenda(encomenda));
}

function obterResumoVisualModalEncomenda(encomenda = {}) {
    const cliente = encomenda.clientes_gestao || encomenda.cliente_gestao || {};
    const produtos = Array.isArray(encomenda.produtos) ? encomenda.produtos : [];
    return JSON.stringify({
        id: String(encomenda.id || ''),
        codigo: String(encomenda.codigo_encomenda || ''),
        origem: String(encomenda.origem || ''),
        estado: String(encomenda.estado || ''),
        total: Number(encomenda.total || 0),
        num_anexos: Number(encomenda.num_anexos || 0),
        titulo_cliente: String(obterNomeTituloEncomendaAdmin(encomenda) || ''),
        nome_utilizador_cliente: String(cliente.nome_utilizador || encomenda.nome_utilizador_cliente || ''),
        nome_cliente: String(cliente.nome || encomenda.nome_cliente || ''),
        email_cliente: String(cliente.email || encomenda.email_cliente || ''),
        telefone_cliente: String(cliente.telefone || encomenda.telefone_cliente || ''),
        morada_cliente: String(cliente.morada || encomenda.morada_cliente || ''),
        cp_cliente: String(cliente.cp || encomenda.cp_cliente || ''),
        cidade_cliente: String(cliente.cidade || encomenda.cidade_cliente || ''),
        pais_cliente: String(cliente.pais || encomenda.pais_cliente || ''),
        metodo_envio: String(encomenda.metodo_envio_nome || encomenda.metodo_envio || ''),
        codigo_seguimento: String(encomenda.codigo_seguimento || ''),
        metodo_pagamento: String(encomenda.metodo_pagamento || ''),
        referencia_externa: String(encomenda.referencia_externa || ''),
        notas_internas: String(encomenda.notas_internas || ''),
        produtos: produtos.map((item, indice) => ({
            id: String(item.id_produto || item.id || ''),
            quantidade: Number(item.quantidade || item.qtd || 1),
            preco: Number(item.preco_unitario ?? item.preco ?? 0),
            ordem: indice,
            penultimo: Boolean(item.penultimo),
            ultimo: Boolean(item.ultimo)
        }))
    });
}

function encomendaModalVisualIgual(a, b) {
    return obterResumoVisualModalEncomenda(a) === obterResumoVisualModalEncomenda(b);
}

async function atualizarFichaClienteNaEncomendaAdmin(encomenda) {
    if (!encomenda?.id || !encomendasClient) return encomenda;
    try {
        const { data, error } = await encomendasClient.rpc('obter_ficha_cliente_admin', {
            p_encomenda_id: String(encomenda.id)
        });
        if (!error && data?.sucesso) {
            AdminEncomendaVista.aplicarFichaClienteEncomenda(encomenda, data);
        }
    } catch (error) {
        console.warn('Nao foi possivel atualizar ficha do cliente na encomenda.', error);
    }
    return encomenda;
}

function marcarBotaoTopoModalEncomenda(botao) {
    if (!botao) return;
    botao.classList.add('admin-encomenda-modal-botao', 'admin-encomenda-topo-compacto');
}

function preencherTituloModalEncomendaAdmin(titulo, encomenda = {}) {
    if (!titulo) return;
    const codigo = String(encomenda.codigo_encomenda || encomenda.id || '').trim();
    const data = formatarDataEncomenda(encomenda.data_pagamento || encomenda.created_at);
    const origem = String(encomenda.origem || 'Site').trim() || 'Site';
    const cliente = obterNomeTituloEncomendaAdmin(encomenda) || 'Cliente sem nome';
    const origemClasse = `admin-encomenda-modal-titulo-origem${obterClassePlataformaEncomenda(origem)}`;
    const clienteBotao = criarElementoEncomenda('button', 'admin-encomenda-modal-titulo-cliente', cliente);
    clienteBotao.type = 'button';
    clienteBotao.title = 'Abrir ficha do cliente';
    clienteBotao.setAttribute('aria-label', `Abrir ficha do cliente ${cliente}`);
    clienteBotao.addEventListener('click', () => abrirFichaClienteAdmin(encomenda));
    titulo.classList.add('admin-encomenda-modal-titulo-resumo');
    const partes = [
        codigo ? criarElementoEncomenda('span', 'admin-encomenda-modal-titulo-codigo', codigo) : null,
        criarElementoEncomenda('span', 'admin-encomenda-modal-titulo-data', data),
        criarElementoEncomenda('span', origemClasse, origem),
        clienteBotao
    ].filter(Boolean);
    titulo.replaceChildren(...partes);
    titulo.title = [codigo, data, origem, cliente].filter(Boolean).join(' · ');
}

function moverAcoesParaTopoModalEncomenda(card) {
    const acoesTopo = document.getElementById('admin-encomenda-modal-acoes');
    const botoes = card?.querySelector('.admin-encomenda-dados-botoes');
    if (!acoesTopo || !botoes) return;

    const colunaAcoes = botoes.closest('.admin-encomenda-dados-acoes');
    const estado = card?.querySelector('.admin-encomenda-gestao-estado');
    const statusGravacao = card?.querySelector('.admin-encomenda-gravar-status-modal');
    const botaoFechar = document.getElementById('admin-encomenda-modal-fechar');
    botoes.classList.add('admin-encomenda-modal-botoes');
    estado?.classList.add('admin-encomenda-modal-estado');
    const botaoAnexos = botoes.querySelector('.admin-encomenda-anexos-escolher-acao');
    const ordemPreferida = [
        botoes.querySelector('.admin-encomenda-apagar'),
        botoes.querySelector('.admin-encomenda-editar'),
        botoes.querySelector('.admin-encomenda-exportar'),
        botoes.querySelector('.admin-encomenda-gravar')
    ].filter(Boolean);
    const restantes = Array.from(botoes.children).filter(botao => !ordemPreferida.includes(botao) && botao !== botaoAnexos);
    botoes.replaceChildren(...ordemPreferida, ...restantes);
    botoes.querySelectorAll('a, button, label').forEach(marcarBotaoTopoModalEncomenda);
    marcarBotaoTopoModalEncomenda(botaoFechar);
    if (botaoFechar) botoes.appendChild(botaoFechar);
    statusGravacao?.classList.add('admin-encomenda-modal-status');
    acoesTopo.replaceChildren(...[estado, botoes, statusGravacao].filter(Boolean));
    colunaAcoes?.remove();
}

function abrirModalEncomendaAdmin(encomenda, opcoes = {}) {
    const carregamentoId = ++carregamentoImagensModalId;
    const modal = document.getElementById('admin-encomenda-modal');
    const conteudo = document.getElementById('admin-encomenda-modal-conteudo');
    const titulo = document.getElementById('admin-encomenda-modal-titulo');
    if (!modal || !conteudo) return;
    modal.dataset.encomendaId = String(encomenda.id || '');

    const renderizarModal = () => {
        const card = AdminEncomendaVista.criarCardEncomenda(encomenda, {
            modoModal: true,
            abrirCliente: abrirFichaClienteAdmin,
            fecharAoAlterarEstado: fecharModalEncomendaAdmin,
            fecharAoConcluir: fecharModalEncomendaAdmin,
            fecharAoPagar: fecharModalEncomendaAdmin,
            voltarAoEditar: 'encomendas'
        });
        moverAcoesParaTopoModalEncomenda(card);
        conteudo.replaceChildren(card);
    };

    renderizarModal();
    preencherTituloModalEncomendaAdmin(titulo, encomenda);
    modal.hidden = false;
    document.body.classList.add('admin-encomenda-modal-aberto');
    document.getElementById('admin-encomenda-modal-fechar')?.focus();
    AdminEncomendaVista.carregarImagensParaEncomendas([encomenda])
        .then(() => {
            if (carregamentoId !== carregamentoImagensModalId || modal.hidden) return;
            AdminEncomendaVista.atualizarMiniaturasProdutos(conteudo);
        })
        .catch(error => console.warn('Imagens da encomenda indisponiveis.', error));

    if (opcoes.semRecarregar === true) return;
    recarregarEncomendaAdminPorId(encomenda.id)
        .then(atualizada => {
            if (!atualizada || modal.hidden || carregamentoId !== carregamentoImagensModalId) return;
            if (String(modal.dataset.encomendaId || '') !== String(atualizada.id || '')) return;
            if (!encomendaModalVisualIgual(encomenda, atualizada)) {
                abrirModalEncomendaAdmin(atualizada, { semRecarregar: true });
            }
            renderizarEncomendasAdmin();
        })
        .catch(error => console.warn('Nao foi possivel atualizar a encomenda ao abrir.', error));
}

async function atualizarEncomendaAbertaAposCliente(evento) {
    const modal = document.getElementById('admin-encomenda-modal');
    const encomendaId = String(evento?.detail?.encomendaId || modal?.dataset?.encomendaId || '').trim();
    if (!modal || modal.hidden || !encomendaId || String(modal.dataset.encomendaId || '') !== encomendaId) return;
    try {
        const atualizada = await recarregarEncomendaAdminPorId(encomendaId);
        if (!atualizada || modal.hidden || String(modal.dataset.encomendaId || '') !== encomendaId) return;
        abrirModalEncomendaAdmin(atualizada, { semRecarregar: true });
        renderizarEncomendasAdmin();
        definirStatusEncomendas('Dados do cliente atualizados na encomenda.');
    } catch (error) {
        console.warn('Nao foi possivel atualizar a encomenda apos editar cliente.', error);
    }
}

function obterUrlPerfilEncomenda(encomenda) {
    return String(encomenda.perfil_externo_url || encomenda.link_perfil || '').trim();
}

function precisaNomeUtilizadorFicha(encomenda) {
    return Boolean(
        obterUrlPerfilEncomenda(encomenda)
        && !encomenda?.clientes_gestao?.nome_utilizador
        && !encomenda?.cliente_gestao?.nome_utilizador
    );
}

async function preencherNomeUtilizadorPorPerfil(encomenda) {
    const urlPerfil = obterUrlPerfilEncomenda(encomenda);
    if (!urlPerfil) return;
    try {
        const { data, error } = await encomendasClient.rpc('obter_ficha_cliente_por_perfil_admin', {
            p_url_perfil: urlPerfil
        });
        const cliente = data?.cliente;
        if (error || data?.sucesso === false || !cliente?.nome_utilizador) return;
        encomenda.clientes_gestao = {
            ...(encomenda.clientes_gestao || {}),
            nome_utilizador: cliente.nome_utilizador,
            nome: cliente.nome || encomenda.clientes_gestao?.nome || null,
            email: cliente.email || encomenda.clientes_gestao?.email || null,
            telefone: cliente.telefone || encomenda.clientes_gestao?.telefone || null,
            morada: cliente.morada || encomenda.clientes_gestao?.morada || null,
            cp: cliente.cp || encomenda.clientes_gestao?.cp || null,
            cidade: cliente.cidade || encomenda.clientes_gestao?.cidade || null,
            pais: cliente.pais || encomenda.clientes_gestao?.pais || null
        };
        encomenda.cliente_gestao_id = encomenda.cliente_gestao_id || cliente.id || null;
    } catch (_) {}
}

async function preencherNomesUtilizadorPorPerfil() {
    const pendentes = encomendasAdmin.filter(precisaNomeUtilizadorFicha);
    for (let indice = 0; indice < pendentes.length; indice += 8) {
        await Promise.all(pendentes.slice(indice, indice + 8).map(preencherNomeUtilizadorPorPerfil));
    }
}

function obterProdutosEncomenda(encomenda) {
    let produtos = encomenda?.produtos || encomenda?.artigos || [];
    if (typeof produtos === 'string') {
        try { produtos = JSON.parse(produtos); }
        catch (_) { produtos = []; }
    }
    return Array.isArray(produtos) ? produtos : [];
}

function obterQuantidadeItemEncomenda(item) {
    return Math.max(1, Number(item?.quantidade ?? item?.qtd ?? 1) || 1);
}

function obterPrecoItemEncomenda(item) {
    return Number(item?.preco_unitario ?? item?.preco ?? item?.valor_unitario ?? 0) || 0;
}

function obterNomeItemEncomenda(item) {
    return String(item?.nome || item?.titulo || item?.sku || item?.referencia || 'Produto').trim();
}

// Figuras do catálogo cujo nome/SKU/ref. atual corresponde à pesquisa: apanha também as encomendas
// antigas em que a figura tinha outro nome (ex.: "Qui-Gon Jinn" antes de passar a "Qui-Gon Jinn v2").
let cacheProdutosPesquisaFigura = { termo: null, total: -1, ids: new Set(), skus: new Set() };
function obterProdutosCatalogoPesquisaFigura(termoNormalizado) {
    const catalogo = Array.isArray(mapasProdutos) ? mapasProdutos : [];
    if (cacheProdutosPesquisaFigura.termo === termoNormalizado && cacheProdutosPesquisaFigura.total === catalogo.length) {
        return cacheProdutosPesquisaFigura;
    }
    const ids = new Set();
    const skus = new Set();
    catalogo.forEach(produto => {
        const texto = normalizarEncomenda([produto.nome, produto.sku, produto.referencia].join(' '));
        if (!texto.includes(termoNormalizado)) return;
        if (produto.id) ids.add(String(produto.id).trim());
        if (produto.sku) skus.add(String(produto.sku).trim().toUpperCase());
    });
    cacheProdutosPesquisaFigura = { termo: termoNormalizado, total: catalogo.length, ids, skus };
    return cacheProdutosPesquisaFigura;
}

function itemCorrespondePesquisaFigura(item, termoNormalizado) {
    if (!termoNormalizado) return false;
    const texto = normalizarEncomenda([
        item?.nome,
        item?.titulo,
        item?.sku,
        item?.referencia
    ].join(' '));
    if (texto.includes(termoNormalizado)) return true;
    const { ids, skus } = obterProdutosCatalogoPesquisaFigura(termoNormalizado);
    const id = obterIdProdutoItemEncomenda(item);
    if (id && ids.has(id)) return true;
    const sku = String(item?.sku || '').trim().toUpperCase();
    return Boolean(sku && skus.has(sku));
}

function obterTermoPesquisaFiguraAdmin() {
    return String(document.getElementById('pesquisa-figura-encomendas-admin')?.value || '').trim();
}

function obterEncomendasFiltradasBaseAdmin() {
    const pesquisa = normalizarEncomenda(document.getElementById('pesquisa-encomendas-admin').value);
    const estado = document.getElementById('filtro-estado-encomendas-admin').value;
    return encomendasAdmin.filter(encomenda => {
        const correspondeEstado = estado === 'todos' || estadoNormalizadoEncomenda(encomenda.estado) === estado;
        const texto = normalizarEncomenda([
            encomenda.codigo_encomenda,
            obterNomeTituloEncomendaAdmin(encomenda),
            encomenda.nome_cliente,
            encomenda.email_cliente,
            encomenda.origem,
            encomenda.referencia_externa
        ].join(' '));
        return correspondeEstado && (!pesquisa || texto.includes(pesquisa));
    });
}

function obterVendasFiguraAdmin() {
    const termoNormalizado = normalizarEncomenda(obterTermoPesquisaFiguraAdmin());
    if (!termoNormalizado) return [];

    const vendas = [];
    obterEncomendasFiltradasBaseAdmin().forEach(encomenda => {
        const itens = obterProdutosEncomenda(encomenda)
            .filter(item => itemCorrespondePesquisaFigura(item, termoNormalizado));
        if (!itens.length) return;

        const quantidade = itens.reduce((total, item) => total + obterQuantidadeItemEncomenda(item), 0);
        const subtotal = itens.reduce((total, item) => (
            total + (obterQuantidadeItemEncomenda(item) * obterPrecoItemEncomenda(item))
        ), 0);
        const nomes = [...new Set(itens.map(obterNomeItemEncomenda).filter(Boolean))];

        vendas.push({
            encomenda,
            itens,
            quantidade,
            subtotal,
            nomes
        });
    });

    vendas.sort((a, b) => {
        const dataA = new Date(a.encomenda.created_at).getTime();
        const dataB = new Date(b.encomenda.created_at).getTime();
        return (Number.isNaN(dataB) ? 0 : dataB) - (Number.isNaN(dataA) ? 0 : dataA);
    });

    return vendas;
}

function criarHistoricoModalVendasFigura(vendas) {
    return vendas.map(venda => ({
        id: venda.encomenda.id,
        codigo: venda.encomenda.codigo_encomenda,
        data: venda.encomenda.created_at,
        origem: venda.encomenda.origem,
        estado: venda.encomenda.estado,
        total: venda.encomenda.total
    }));
}

function abrirEncomendaVendaFigura(indice, vendas) {
    if (!Array.isArray(vendas) || !vendas[indice]) return;
    if (typeof abrirModalEncomendaClienteLazy !== 'function' && typeof abrirModalEncomendaCliente !== 'function') return;
    const abrir = typeof abrirModalEncomendaClienteLazy === 'function'
        ? abrirModalEncomendaClienteLazy
        : abrirModalEncomendaCliente;
    abrir(criarHistoricoModalVendasFigura(vendas), indice)?.catch?.(console.error);
}

function atualizarModoPesquisaFiguraAdmin(ativo) {
    document.getElementById('encomendas-aplicacao')?.classList.toggle('pesquisa-figura-ativa', ativo);
}

function renderizarVendasFiguraAdmin() {
    const painel = document.getElementById('lista-vendas-figura-admin');
    const resumo = document.getElementById('resumo-vendas-figura-admin');
    const lista = document.getElementById('lista-encomendas-admin');
    const termo = obterTermoPesquisaFiguraAdmin();
    const vendas = obterVendasFiguraAdmin();

    if (!painel || !lista) return;

    if (!termo) {
        atualizarModoPesquisaFiguraAdmin(false);
        painel.hidden = true;
        painel.replaceChildren();
        if (resumo) resumo.hidden = true;
        lista.hidden = false;
        return;
    }

    atualizarModoPesquisaFiguraAdmin(true);
    lista.hidden = true;
    lista.replaceChildren();
    painel.hidden = false;
    painel.replaceChildren();

    if (resumo) {
        resumo.hidden = true;
        resumo.textContent = '';
    }

    if (!vendas.length) {
        painel.appendChild(criarElementoEncomenda('p', 'admin-encomendas-vendas-figura-vazio', `Nenhuma encomenda contém a figura "${termo}".`));
        return;
    }

    const cabecalho = criarElementoEncomenda('div', 'admin-encomendas-vendas-figura-cabecalho');
    cabecalho.append(
        criarElementoEncomenda('span', '', 'Data'),
        criarElementoEncomenda('span', '', 'Código'),
        criarElementoEncomenda('span', '', 'Cliente'),
        criarElementoEncomenda('span', '', 'Plataforma'),
        criarElementoEncomenda('span', '', 'Estado'),
        criarElementoEncomenda('span', '', 'Qtd'),
        criarElementoEncomenda('span', '', 'Preço'),
        criarElementoEncomenda('span', '', 'Total')
    );
    painel.appendChild(cabecalho);

    vendas.forEach((venda, indice) => {
        const { encomenda, quantidade, subtotal, nomes } = venda;
        const precoMedio = quantidade > 0 ? subtotal / quantidade : 0;
        const linha = criarElementoEncomenda('div', 'admin-encomendas-vendas-figura-linha');
        linha.tabIndex = 0;
        linha.setAttribute('role', 'button');
        linha.setAttribute('aria-label', `Abrir encomenda ${encomenda.codigo_encomenda || encomenda.id}`);

        const codigo = document.createElement('button');
        codigo.type = 'button';
        codigo.className = 'admin-encomendas-vendas-figura-codigo';
        codigo.textContent = encomenda.codigo_encomenda || `#${encomenda.id}`;
        codigo.title = 'Abrir encomenda';

        const abrir = evento => {
            evento.stopPropagation();
            abrirEncomendaVendaFigura(indice, vendas);
        };
        codigo.addEventListener('click', abrir);
        linha.addEventListener('click', () => abrirEncomendaVendaFigura(indice, vendas));
        linha.addEventListener('keydown', evento => {
            if (evento.key === 'Enter' || evento.key === ' ') {
                evento.preventDefault();
                abrirEncomendaVendaFigura(indice, vendas);
            }
        });

        linha.append(
            criarElementoEncomenda('span', '', formatarDataEncomenda(encomenda.created_at)),
            codigo,
            criarElementoEncomenda('span', 'admin-encomendas-vendas-figura-nome', obterNomeTituloEncomendaAdmin(encomenda) || '\u2014'),
            criarElementoEncomenda('span', '', encomenda.origem || 'Site'),
            criarElementoEncomenda('span', '', estadoNormalizadoEncomenda(encomenda.estado)),
            criarElementoEncomenda('span', '', String(quantidade)),
            criarElementoEncomenda('span', '', formatarEuroEncomenda(precoMedio)),
            criarElementoEncomenda('span', 'admin-encomendas-vendas-figura-total', formatarEuroEncomenda(subtotal))
        );
        linha.title = nomes.join(' · ');
        painel.appendChild(linha);
    });
}

function encomendasFiltradasAdmin() {
    const filtradas = obterEncomendasFiltradasBaseAdmin();
    const estado = document.getElementById('filtro-estado-encomendas-admin').value;

    if (estado === 'Pago' || estado === 'Enviado') {
        filtradas.sort((a, b) => {
            const prioridadeA = a.prioritaria ? 1 : 0;
            const prioridadeB = b.prioritaria ? 1 : 0;
            if (prioridadeA !== prioridadeB) return prioridadeB - prioridadeA;
            const dataA = new Date(a.data_pagamento || a.created_at).getTime();
            const dataB = new Date(b.data_pagamento || b.created_at).getTime();
            return (Number.isNaN(dataA) ? Number.MAX_SAFE_INTEGER : dataA)
                - (Number.isNaN(dataB) ? Number.MAX_SAFE_INTEGER : dataB);
        });
    }

    return filtradas;
}

function loteEncomendasAtivo() {
    return !obterTermoPesquisaFiguraAdmin();
}

function obterEncomendasLoteVisiveis() {
    if (!loteEncomendasAtivo()) return [];
    return encomendasFiltradasAdmin();
}

function filtroEstadoPermiteTotalEncomendas() {
    const estado = document.getElementById('filtro-estado-encomendas-admin')?.value || ENCOMENDAS_ESTADO_INICIAL;
    return estado !== 'todos' && estado !== 'Concluído';
}

function obterTotalEncomendaLote(encomenda) {
    return Number(encomenda?.total ?? encomenda?.valor_total ?? 0) || 0;
}

function pedirConclusaoLoteEncomendas(quantidade, total) {
    return new Promise(resolve => {
        const existente = document.getElementById('admin-fatura-confirmacao');
        if (existente) existente.remove();

        const fundo = criarElementoEncomenda('div', 'admin-fatura-confirmacao');
        fundo.id = 'admin-fatura-confirmacao';
        fundo.setAttribute('role', 'dialog');
        fundo.setAttribute('aria-modal', 'true');

        const caixa = criarElementoEncomenda('div', 'admin-fatura-confirmacao-caixa');
        caixa.append(
            criarElementoEncomenda('h3', 'admin-fatura-confirmacao-titulo', `Concluir ${quantidade} encomenda(s)?`),
            criarElementoEncomenda('p', 'admin-fatura-confirmacao-texto', 'Os anexos destas encomendas serão mantidos e eliminados automaticamente após 2 meses.'),
            criarElementoEncomenda('p', 'admin-fatura-confirmacao-texto', 'As notas internas serão mantidas.'),
            criarElementoEncomenda('p', 'admin-fatura-confirmacao-texto', `Total selecionado: ${formatarEuroEncomenda(total)}.`),
            criarElementoEncomenda('p', 'admin-fatura-confirmacao-texto', 'Pode emitir os recibos no Moloni agora ou deixar para mais tarde.'),
            criarElementoEncomenda('p', 'admin-fatura-confirmacao-texto', 'Se emitir agora, a data de emissão é a de hoje e o pagamento fica com a data real.')
        );

        const acoes = criarElementoEncomenda('div', 'admin-fatura-confirmacao-acoes');
        const botoes = [
            { texto: 'Fechar', valor: null, classe: 'wallapop-botao admin-fatura-confirmacao-cancelar', foco: true },
            { texto: 'Recibos mais tarde', valor: 'mais_tarde', classe: 'wallapop-botao' },
            { texto: 'Concluir e emitir recibos', valor: 'emitir', classe: 'wallapop-botao admin-encomenda-recibo-moloni' }
        ];

        const fechar = valor => {
            document.removeEventListener('keydown', aoTecla);
            fundo.remove();
            resolve(valor);
        };
        const aoTecla = evento => {
            if (evento.key === 'Escape') {
                evento.preventDefault();
                fechar(null);
            }
        };

        botoes.forEach(definicao => {
            const botao = criarElementoEncomenda('button', definicao.classe, definicao.texto);
            botao.type = 'button';
            botao.addEventListener('click', () => fechar(definicao.valor));
            acoes.appendChild(botao);
            if (definicao.foco) window.setTimeout(() => botao.focus(), 0);
        });
        fundo.addEventListener('click', evento => {
            if (evento.target === fundo) fechar(null);
        });
        document.addEventListener('keydown', aoTecla);

        caixa.appendChild(acoes);
        fundo.appendChild(caixa);
        document.body.appendChild(fundo);
    });
}

function atualizarAcoesLoteEncomendas() {
    const barra = document.getElementById('acoes-lote-encomendas');
    const total = document.getElementById('total-encomendas-selecionadas');
    const botaoConcluir = document.getElementById('btn-concluir-encomendas-selecionadas');
    if (!barra || !total) return;

    const visiveis = obterEncomendasLoteVisiveis();
    const estado = document.getElementById('filtro-estado-encomendas-admin')?.value || ENCOMENDAS_ESTADO_INICIAL;
    const idsVisiveis = new Set(visiveis.map(encomenda => String(encomenda.id)));
    encomendasSelecionadasLote = new Set([...encomendasSelecionadasLote].filter(id => idsVisiveis.has(id)));
    const selecionaveis = estado === 'Enviado';
    const selecionadas = selecionaveis
        ? visiveis.filter(encomenda => encomendasSelecionadasLote.has(String(encomenda.id)))
        : [];
    const baseTotal = selecionaveis ? selecionadas : visiveis;
    const totalVisivel = baseTotal.reduce((soma, encomenda) => soma + obterTotalEncomendaLote(encomenda), 0);
    barra.hidden = !loteEncomendasAtivo() || !visiveis.length || !filtroEstadoPermiteTotalEncomendas();
    total.textContent = formatarEuroEncomenda(totalVisivel);
    const botaoSelecionarTodas = document.getElementById('btn-selecionar-todas-encomendas');
    if (botaoSelecionarTodas) {
        botaoSelecionarTodas.hidden = !selecionaveis || !visiveis.some(encomendaEntraSelecionarTodas);
    }
    if (botaoConcluir) {
        botaoConcluir.hidden = !selecionaveis || !selecionadas.length;
        botaoConcluir.textContent = selecionadas.length === 1 ? 'Concluir selecionada' : 'Concluir selecionadas';
    }
}

// "Selecionar todas" (Enviadas): marca as encomendas à vista, exceto as do OLX e do WhatsApp.
const ORIGENS_FORA_SELECIONAR_TODAS = new Set(['olx', 'whatsapp']);

function encomendaEntraSelecionarTodas(encomenda) {
    const origem = String(encomenda?.origem || 'site').trim().toLowerCase();
    return estadoNormalizadoEncomenda(encomenda?.estado) === 'Enviado' && !ORIGENS_FORA_SELECIONAR_TODAS.has(origem);
}

function selecionarTodasEncomendasLote() {
    const lista = document.getElementById('lista-encomendas-admin');
    obterEncomendasLoteVisiveis()
        .filter(encomendaEntraSelecionarTodas)
        .forEach(encomenda => {
            const id = String(encomenda.id);
            encomendasSelecionadasLote.add(id);
            const caixa = lista?.querySelector(`.admin-encomenda-card[data-encomenda-id="${CSS.escape(id)}"] .admin-encomenda-selecao-lote input`);
            if (caixa) caixa.checked = true;
        });
    atualizarAcoesLoteEncomendas();
}

async function concluirEncomendasSelecionadas() {
    const selecionadas = encomendasFiltradasAdmin()
        .filter(encomenda => encomendasSelecionadasLote.has(String(encomenda.id)))
        .filter(encomenda => estadoNormalizadoEncomenda(encomenda.estado) === 'Enviado');
    if (!selecionadas.length) return;

    const total = selecionadas.reduce((soma, encomenda) => soma + obterTotalEncomendaLote(encomenda), 0);
    const escolhaConclusao = await pedirConclusaoLoteEncomendas(selecionadas.length, total);
    if (!escolhaConclusao) return;

    const botao = document.getElementById('btn-concluir-encomendas-selecionadas');
    if (botao) botao.disabled = true;
    definirStatusEncomendas(`A concluir ${selecionadas.length} encomenda(s) selecionada(s)...`, 'processando');

    const recibosAntes = new Set(
        selecionadas
            .filter(encomenda => encomenda.moloni_document_id)
            .map(encomenda => String(encomenda.id))
    );
    let concluidas = 0;
    for (const encomenda of selecionadas) {
        const selectTemporario = document.createElement('select');
        selectTemporario.value = estadoNormalizadoEncomenda(encomenda.estado);
        selectTemporario.dataset.estadoAtual = selectTemporario.value;
        const ok = await AdminEncomendaVista.atualizarEstado(encomenda, 'Concluído', selectTemporario, {
            semConfirmacaoConclusao: true,
            emitirFaturaMoloni: escolhaConclusao === 'emitir',
            forcarEmissaoFatura: escolhaConclusao === 'emitir',
            naoPerguntarFaturaMoloni: true,
            aguardarFaturaMoloni: true
        });
        if (ok) {
            concluidas += 1;
            encomendasSelecionadasLote.delete(String(encomenda.id));
        }
    }

    if (botao) botao.disabled = false;
    renderizarEncomendasAdmin();
    const recibosCriados = selecionadas.filter(encomenda => (
        encomenda.moloni_document_id
        && !recibosAntes.has(String(encomenda.id))
    )).length;
    const detalheMoloni = escolhaConclusao === 'emitir'
        ? ` ${recibosCriados} recibo(s) Moloni emitido(s).`
        : ' Recibos Moloni deixados para mais tarde.';
    definirStatusEncomendas(`${concluidas} encomenda(s) concluída(s).${detalheMoloni}`);
}

function renderizarEncomendasAdmin() {
    const lista = document.getElementById('lista-encomendas-admin');
    const pesquisaFigura = Boolean(obterTermoPesquisaFiguraAdmin());

    if (pesquisaFigura) {
        if (lista) {
            lista.hidden = true;
            lista.replaceChildren();
        }
        atualizarAcoesLoteEncomendas();
        renderizarVendasFiguraAdmin();
        return;
    }

    renderizarVendasFiguraAdmin();
    if (lista) lista.hidden = false;
    const filtradas = encomendasFiltradasAdmin();
    lista.replaceChildren();
    if (!filtradas.length) {
        atualizarAcoesLoteEncomendas();
        lista.appendChild(criarElementoEncomenda('p', 'admin-encomendas-vazio', 'Nenhuma encomenda encontrada.'));
        return;
    }
    filtradas.forEach(encomenda => lista.appendChild(criarCardEncomenda(encomenda)));
    atualizarAcoesLoteEncomendas();
    AdminEncomendaVista.carregarContagensAnexosLista(filtradas).catch(console.warn);
    verificarCarregamentoConcluidasScroll();
}

function obterCodigoEncomendaUrlAdmin() {
    return String(new URLSearchParams(window.location.search).get('encomenda') || '').trim();
}

async function carregarEncomendaAdminPorCodigo(codigo) {
    const alvo = String(codigo || '').trim();
    if (!alvo) return null;
    const existente = encomendasAdmin.find(item => String(item.codigo_encomenda || '').trim().toUpperCase() === alvo.toUpperCase());
    if (existente) return existente;

    try {
        const { data } = await consultarEncomendasAdmin(
            query => query.eq('codigo_encomenda', alvo),
            { inicio: 0, fim: 0 }
        );
        const encomenda = Array.isArray(data) ? data[0] : null;
        if (encomenda && !encomendasAdmin.some(item => String(item.id) === String(encomenda.id))) {
            encomendasAdmin = [encomenda, ...encomendasAdmin].sort(ordenarEncomendasRecentes);
        }
        return encomenda || null;
    } catch (error) {
        console.warn('Nao foi possivel carregar a encomenda por codigo.', error);
        return null;
    }
}

async function abrirEncomendaAdminPorCodigo(codigo) {
    const alvo = String(codigo || '').trim();
    if (!alvo) return false;

    await carregarEncomendaAdminPorCodigo(alvo);
    const pesquisa = document.getElementById('pesquisa-encomendas-admin');
    const filtro = document.getElementById('filtro-estado-encomendas-admin');
    if (pesquisa) pesquisa.value = alvo;
    if (filtro) filtro.value = 'todos';
    renderizarEncomendasAdmin();

    const card = [...document.querySelectorAll('.admin-encomenda-codigo')]
        .find(elemento => String(elemento.textContent || '').trim().toUpperCase() === alvo.toUpperCase())
        ?.closest('.admin-encomenda-card');
    if (!card) return false;

    const encomenda = encomendasAdmin.find(item => String(item.codigo_encomenda || '').trim().toUpperCase() === alvo.toUpperCase());
    if (encomenda) abrirModalEncomendaAdmin(encomenda);
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
}

function atualizarResumoEncomendas() {
    const contar = estado => encomendasAdmin.filter(item => estadoNormalizadoEncomenda(item.estado) === estado).length;
    const concluidas = Number.isFinite(totalConcluidasServidor) ? totalConcluidasServidor : contar('Concluído');
    const totalSemConcluidas = encomendasAdmin.filter(item => estadoNormalizadoEncomenda(item.estado) !== 'Concluído').length;
    document.getElementById('encomendas-total').textContent = totalSemConcluidas + concluidas;
    document.getElementById('encomendas-pendentes').textContent = contar('A aguardar pagamento');
    document.getElementById('encomendas-pagas').textContent = contar('Pago');
    document.getElementById('encomendas-preparacao').textContent = contar('Em preparação');
    document.getElementById('encomendas-enviadas').textContent = contar('Enviado');
    document.getElementById('encomendas-concluidas').textContent = concluidas;
}

function erroPermiteFallbackEncomendasAdmin(error) {
    return /nome_utilizador|clientes_gestao|relationship|schema cache/i.test(String(error?.message || error?.details || ''));
}

async function consultarEncomendasAdmin(aplicarFiltros, opcoes = {}) {
    const seletores = [
        '*, clientes_gestao(nome_utilizador, nome, email, telefone, morada, cp, cidade, pais, tem_aviso)',
        '*, clientes_gestao(nome, email, telefone, morada, cp, cidade, pais, tem_aviso)',
        '*'
    ];
    let ultimoErro = null;

    for (const seletor of seletores) {
        let query = encomendasClient
            .from('encomendas')
            .select(seletor, opcoes.comContagem ? { count: 'exact' } : undefined);
        query = aplicarFiltros(query).order('created_at', { ascending: false });
        if (Number.isInteger(opcoes.inicio) && Number.isInteger(opcoes.fim)) {
            query = query.range(opcoes.inicio, opcoes.fim);
        }
        const resposta = await query;
        if (!resposta.error) return resposta;
        ultimoErro = resposta.error;
        if (!erroPermiteFallbackEncomendasAdmin(resposta.error)) break;
    }

    throw ultimoErro;
}

function ordenarEncomendasRecentes(a, b) {
    const dataA = new Date(a?.created_at).getTime();
    const dataB = new Date(b?.created_at).getTime();
    return (Number.isNaN(dataB) ? 0 : dataB) - (Number.isNaN(dataA) ? 0 : dataA);
}

function sincronizarEstadoPaginacaoConcluidas() {
    // Conta só as que vieram da consulta estado = 'Concluído' (escrito assim): variantes antigas
    // (ex.: "Concluido") vêm com as ativas e não podem dar a lista de concluídas como completa.
    const carregadas = encomendasAdmin.filter(item => String(item.estado || '') === 'Concluído').length;
    todasConcluidasCarregadas = Number.isFinite(totalConcluidasServidor)
        ? carregadas >= totalConcluidasServidor
        : false;
}

async function carregarPaginaConcluidasAdmin(inicio = 0) {
    const fim = inicio + ENCOMENDAS_CONCLUIDAS_POR_PAGINA - 1;
    const resposta = await consultarEncomendasAdmin(
        query => query.eq('estado', 'Concluído'),
        { inicio, fim, comContagem: inicio === 0 }
    );
    if (inicio === 0 && Number.isFinite(resposta.count)) {
        totalConcluidasServidor = resposta.count;
    }
    return resposta.data || [];
}

async function carregarEncomendasAdmin() {
    definirStatusEncomendas('A carregar encomendas...');
    const carregamentoId = ++carregamentoComplementarEncomendasId;
    const [{ data: ativas }, concluidas] = await Promise.all([
        consultarEncomendasAdmin(query => query.neq('estado', 'Concluído')),
        carregarPaginaConcluidasAdmin(0)
    ]);
    encomendasAdmin = [...(ativas || []), ...concluidas].sort(ordenarEncomendasRecentes);
    sincronizarEstadoPaginacaoConcluidas();
    atualizarResumoEncomendas();
    renderizarEncomendasAdmin();
    definirStatusEncomendas('');
    carregarDadosComplementaresEncomendasAdmin(carregamentoId);
    garantirTodasConcluidasParaPesquisaAdmin();
}

async function carregarMaisEncomendasConcluidasAdmin() {
    if (carregandoMaisConcluidas || todasConcluidasCarregadas) return;
    if ((document.getElementById('filtro-estado-encomendas-admin')?.value || '') !== 'Concluído') return;
    carregandoMaisConcluidas = true;
    try {
        const carregadas = encomendasAdmin.filter(item => estadoNormalizadoEncomenda(item.estado) === 'Concluído').length;
        const mais = await carregarPaginaConcluidasAdmin(carregadas);
        if (mais.length) {
            const idsExistentes = new Set(encomendasAdmin.map(item => String(item.id)));
            encomendasAdmin = [...encomendasAdmin, ...mais.filter(item => !idsExistentes.has(String(item.id)))]
                .sort(ordenarEncomendasRecentes);
        }
        sincronizarEstadoPaginacaoConcluidas();
        renderizarEncomendasAdmin();
    } catch (error) {
        console.warn('Nao foi possivel carregar mais encomendas concluidas.', error);
    } finally {
        carregandoMaisConcluidas = false;
    }
}

function verificarCarregamentoConcluidasScroll() {
    if ((document.getElementById('filtro-estado-encomendas-admin')?.value || '') !== 'Concluído') return;
    if (todasConcluidasCarregadas || carregandoMaisConcluidas) return;
    const distanciaFundo = document.documentElement.scrollHeight - (window.innerHeight + window.scrollY);
    if (distanciaFundo < 650) carregarMaisEncomendasConcluidasAdmin();
}

async function carregarDadosComplementaresEncomendasAdmin(carregamentoId) {
    try {
        await preencherNomesUtilizadorPorPerfil();
        if (carregamentoId !== carregamentoComplementarEncomendasId) return;
        renderizarEncomendasAdmin();
        await carregarImagensProdutosEncomendas();
        if (carregamentoId !== carregamentoComplementarEncomendasId) return;
        renderizarEncomendasAdmin();
    } catch (error) {
        console.warn('Dados complementares das encomendas indisponiveis.', error);
    }
}

async function carregarImagensProdutosEncomendas() {
    AdminEncomendaVista.limparCacheImagens();
    await AdminEncomendaVista.carregarImagensParaEncomendas(encomendasAdmin);
}

async function iniciarPainelEncomendas() {
    const bloqueio = document.getElementById('encomendas-bloqueio');
    try {
        await window.carregarScriptSupabase();
        if (typeof supabase === 'undefined') throw new Error('A biblioteca Supabase não carregou.');
        encomendasClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
        configurarVistaEncomendasAdmin();
        const user = await validarAdminRapido(encomendasClient, bloqueio);
        if (!user) return;
        if (typeof window.mostrarNavegacaoAdminValidada === 'function') window.mostrarNavegacaoAdminValidada(); else document.addEventListener('DOMContentLoaded', () => window.mostrarNavegacaoAdminValidada?.(), { once: true });
        bloqueio.hidden = true;
        document.getElementById('encomendas-aplicacao').hidden = false;
        const filtroEstado = document.getElementById('filtro-estado-encomendas-admin');
        if (filtroEstado) filtroEstado.value = ENCOMENDAS_ESTADO_INICIAL;
        await carregarEncomendasAdmin();
        limparAnexosAntigosEncomendas();
        const codigoUrl = obterCodigoEncomendaUrlAdmin();
        if (codigoUrl) await abrirEncomendaAdminPorCodigo(codigoUrl);
    } catch (error) {
        console.error(error);
        bloqueio.hidden = false;
        bloqueio.textContent = 'Erro ao abrir o painel: ' + (error.message || 'sem detalhe disponível');
    }
}

// Ao pesquisar, as encomendas concluídas mais antigas (que só carregam ao fazer scroll) também entram:
// carrega-as todas uma vez em segundo plano e volta a mostrar os resultados.
let promessaTodasConcluidasAdmin = null;
function garantirTodasConcluidasParaPesquisaAdmin() {
    const temPesquisa = Boolean(String(document.getElementById('pesquisa-encomendas-admin')?.value || '').trim()
        || String(document.getElementById('pesquisa-figura-encomendas-admin')?.value || '').trim());
    if (!temPesquisa || todasConcluidasCarregadas || promessaTodasConcluidasAdmin || !encomendasClient) return;
    promessaTodasConcluidasAdmin = (async () => {
        definirStatusEncomendas('A procurar em todas as encomendas concluídas...');
        try {
            let inicio = 0;
            const todas = [];
            for (let pagina = 0; pagina < 50; pagina += 1) {
                const resposta = await consultarEncomendasAdmin(
                    query => query.eq('estado', 'Concluído'),
                    { inicio, fim: inicio + 499, comContagem: inicio === 0 }
                );
                if (inicio === 0 && Number.isFinite(resposta.count)) totalConcluidasServidor = resposta.count;
                const lote = resposta.data || [];
                todas.push(...lote);
                if (lote.length < 500) break;
                inicio += 500;
            }
            const idsExistentes = new Set(encomendasAdmin.map(item => String(item.id)));
            encomendasAdmin = [...encomendasAdmin, ...todas.filter(item => !idsExistentes.has(String(item.id)))]
                .sort(ordenarEncomendasRecentes);
            todasConcluidasCarregadas = true;
            renderizarEncomendasAdmin();
            definirStatusEncomendas('');
            AdminEncomendaVista.carregarImagensParaEncomendas(encomendasAdmin)
                .then(() => renderizarEncomendasAdmin())
                .catch(() => {});
        } catch (error) {
            console.warn('Nao foi possivel carregar todas as encomendas concluidas para a pesquisa.', error);
            definirStatusEncomendas('Não foi possível procurar nas encomendas concluídas mais antigas.');
        } finally {
            promessaTodasConcluidasAdmin = null;
        }
    })();
}

// Pesquisa também diretamente no Supabase (código, cliente, email, referência), para encontrar
// qualquer encomenda mesmo que ainda não esteja carregada na página.
let temporizadorPesquisaServidorEncomendas = null;
let ultimaPesquisaServidorEncomendas = '';
function pesquisarEncomendasNoServidorAdmin() {
    window.clearTimeout(temporizadorPesquisaServidorEncomendas);
    const termo = String(document.getElementById('pesquisa-encomendas-admin')?.value || '')
        .trim().replace(/[%,()*\\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (termo.length < 3 || !encomendasClient || termo === ultimaPesquisaServidorEncomendas) return;
    temporizadorPesquisaServidorEncomendas = window.setTimeout(async () => {
        ultimaPesquisaServidorEncomendas = termo;
        try {
            const padrao = `%${termo}%`;
            const { data } = await consultarEncomendasAdmin(
                query => query.or([
                    `codigo_encomenda.ilike.${padrao}`,
                    `nome_cliente.ilike.${padrao}`,
                    `email_cliente.ilike.${padrao}`,
                    `referencia_externa.ilike.${padrao}`
                ].join(',')),
                { inicio: 0, fim: 199 }
            );
            const novas = (data || []).filter(item => !encomendasAdmin.some(atual => String(atual.id) === String(item.id)));
            if (!novas.length) return;
            encomendasAdmin = [...encomendasAdmin, ...novas].sort(ordenarEncomendasRecentes);
            renderizarEncomendasAdmin();
            AdminEncomendaVista.carregarImagensParaEncomendas(novas)
                .then(() => renderizarEncomendasAdmin())
                .catch(() => {});
        } catch (error) {
            console.warn('Pesquisa de encomendas no servidor indisponivel.', error);
            ultimaPesquisaServidorEncomendas = '';
        }
    }, 300);
}

function aoPesquisarEncomendasAdmin() {
    renderizarEncomendasAdmin();
    garantirTodasConcluidasParaPesquisaAdmin();
    pesquisarEncomendasNoServidorAdmin();
    // Pesquisa por figura: precisa do catálogo para reconhecer a figura pelo id/SKU (nomes antigos).
    if (String(document.getElementById('pesquisa-figura-encomendas-admin')?.value || '').trim()
        && !(Array.isArray(mapasProdutos) && mapasProdutos.length)) {
        carregarProdutosMapaEncomendas().then(() => renderizarEncomendasAdmin()).catch(() => {});
    }
}

document.getElementById('pesquisa-encomendas-admin').addEventListener('input', aoPesquisarEncomendasAdmin);
document.getElementById('pesquisa-figura-encomendas-admin').addEventListener('input', aoPesquisarEncomendasAdmin);
document.getElementById('filtro-estado-encomendas-admin').addEventListener('change', renderizarEncomendasAdmin);
document.getElementById('btn-concluir-encomendas-selecionadas')?.addEventListener('click', concluirEncomendasSelecionadas);
document.getElementById('btn-selecionar-todas-encomendas')?.addEventListener('click', selecionarTodasEncomendasLote);
window.addEventListener('admin-cliente-atualizado', atualizarEncomendaAbertaAposCliente);
window.addEventListener('scroll', verificarCarregamentoConcluidasScroll, { passive: true });
document.getElementById('admin-imagem-modal-fechar').addEventListener('click', fecharImagemProdutoEncomenda);
document.getElementById('admin-encomenda-modal-fechar')?.addEventListener('click', fecharModalEncomendaAdmin);
ligarFechoModalPorFundo(document.getElementById('admin-imagem-modal'), fecharImagemProdutoEncomenda);
document.addEventListener('keydown', evento => {
    const galeriaProduto = document.getElementById('mapas-produto-galeria-modal');
    const modalProduto = document.getElementById('mapas-produto-modal');
    if (evento.key === 'Escape' && !document.getElementById('admin-imagem-modal').hidden) {
        fecharImagemProdutoEncomenda();
    } else if (evento.key === 'Escape' && galeriaProduto && !galeriaProduto.hidden) {
        return;
    } else if (evento.key === 'Escape' && modalProduto && !modalProduto.hidden) {
        window.MapasProdutoModal?.fechar?.();
    } else if (evento.key === 'Escape' && !document.getElementById('admin-encomenda-modal')?.hidden) {
        fecharModalEncomendaAdmin();
    }
});
