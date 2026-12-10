
const WALLAPOP_STORAGE_KEY = "figures-planet-wallapop-itens";
const PLATAFORMA_NOTAS_ANUNCIO_STORAGE_KEY = "figures-planet-plataforma-notas-anuncio";
const PLATAFORMA_RASCUNHO_CLIENTE_STORAGE_KEY = "figures-planet-plataforma-rascunho-cliente";
const PESO_PADRAO_PLATAFORMA = 10;

const WALLAPOP_SEM_IMAGEM = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500"><rect width="100%" height="100%" fill="#f1f1f1"/><text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" fill="#777" font-family="Arial" font-size="34">Sem foto</text></svg>'
);

let wallapopClient = null;
let wallapopProdutos = [];
let wallapopItens = carregarItensWallapop();
let wallapopRegistoConcluido = false;
let registoPlataformaEmCurso = false;
let encomendaPlataformaEmEdicao = null;
let encomendaPlataformaParaFicheiros = null;
let perfilExternoDetetado = null;
let fichaClientePlataformaAtual = null;
let stockNegativoConfirmado = new Set();
let plataformaFigurasRepetidasUltimaAnalise = [];
let plataformaFigurasRepetidasEncomenda = [];
let plataformaNotasAnuncioAtual = carregarNotasAnuncioPlataforma();
let plataformaARestaurarRascunhoCliente = false;
let plataformaPortesManualAlterado = false;
let plataformaTotalManualAlterado = false;
const PLATAFORMA_LISTA_MAX_CARACTERES = 30000;
const PLATAFORMA_LISTA_MAX_LINHAS = 500;

function obterTextoOpcaoSelecionada(selectId) {
    const select = document.getElementById(selectId);
    return select?.selectedOptions?.[0]?.textContent?.trim() || select?.value || '';
}

function analisarLinkPerfilPlataforma(valor) {
    const texto = String(valor || '').trim();
    if (!texto) return null;

    const telefoneWhatsapp = analisarTelefoneWhatsappPlataforma(texto);
    if (telefoneWhatsapp) {
        return {
            plataforma: 'WhatsApp',
            utilizador: telefoneWhatsapp,
            telefone: telefoneWhatsapp,
            url: ''
        };
    }

    let url;
    try { url = new URL(texto); }
    catch (_) { return { erro: 'O link do perfil n\u00e3o \u00e9 v\u00e1lido.' }; }

    if (!['http:', 'https:'].includes(url.protocol)) {
        return { erro: 'O link do perfil deve come\u00e7ar por http:// ou https://.' };
    }
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const dominioValido = dominio => host === dominio || host.endsWith(`.${dominio}`);
    const caminho = decodeURIComponent(url.pathname).replace(/\/+$/, '');
    const regras = [
        { plataforma: 'Wallapop', valido: dominioValido('wallapop.com'), expressao: /\/user\/([^/?#]+)$/i },
        {
            plataforma: 'Vinted',
            valido: /^vinted\.[a-z.]+$/i.test(host),
            expressao: /\/member\/([^/?#]+)$/i
        },
        { plataforma: 'OLX', valido: dominioValido('olx.pt'), expressao: /\/ads\/user\/([^/?#]+)$/i },
        { plataforma: 'Todocoleccion', valido: dominioValido('todocoleccion.net'), expressao: /\/usuario\/([^/?#]+)$/i }
    ];
    const regra = regras.find(item => item.valido && item.expressao.test(caminho));
    if (!regra) return { erro: 'Link n\u00e3o reconhecido. Use um perfil Wallapop, Vinted, OLX, Todocoleccion ou um número WhatsApp.' };
    const correspondencia = caminho.match(regra.expressao);
    return {
        plataforma: regra.plataforma,
        utilizador: correspondencia?.[1] || '',
        url: url.href
    };
}

function analisarTelefoneWhatsappPlataforma(valor) {
    const texto = String(valor || '').trim();
    if (!texto || /^https?:\/\//i.test(texto)) return '';
    const compacto = texto.replace(/[()\s.-]/g, '');
    if (!/^\+?\d{9,15}$/.test(compacto)) return '';
    const digitos = compacto.replace(/\D/g, '');
    if (digitos.length < 9 || digitos.length > 15) return '';
    return compacto.startsWith('+') ? `+${digitos}` : digitos;
}

function ehPlataformaEstiloAnuncio(plataforma) {
    return plataforma === 'Wallapop' || plataforma === 'Vinted';
}

function plataformaGeraImagensFicheiro(plataforma) {
    return ehPlataformaEstiloAnuncio(plataforma);
}

// OLX e WhatsApp: TXT para enviar ao cliente (produtos, opções de envio e dados) e sem ficheiro do preço. A imagem só vai sem total no OLX.
function plataformaFicheiroClienteOlx(plataforma) {
    return plataforma === 'OLX' || plataforma === 'WhatsApp';
}

function atualizarBarraPerfilPlataforma(opcoes = {}) {
    const aviso = document.getElementById('plataforma-perfil-detetado');
    if (!aviso) return;

    const erro = Boolean(opcoes.erro);
    const fichaCarregada = Boolean(opcoes.fichaCarregada);
    const textoPersonalizado = String(opcoes.texto || '').trim();
    const perfil = perfilExternoDetetado;

    if (!textoPersonalizado && !perfil) {
        aviso.hidden = true;
        aviso.textContent = '';
        aviso.classList.remove('erro');
        return;
    }

    aviso.hidden = false;
    aviso.classList.toggle('erro', erro);

    if (textoPersonalizado) {
        aviso.textContent = textoPersonalizado;
        return;
    }

    if (!perfil) {
        aviso.hidden = true;
        aviso.textContent = '';
        return;
    }

    aviso.textContent = fichaCarregada
        ? `\u2713 Ficha carregada \u00b7 ${perfil.plataforma}: ${perfil.utilizador}`
        : `${perfil.plataforma}: ${perfil.utilizador}`;
}

function atualizarPerfilExternoPlataforma() {
    const input = document.getElementById('plataforma-link-perfil');
    const resultado = analisarLinkPerfilPlataforma(input?.value);
    perfilExternoDetetado = resultado && !resultado.erro ? resultado : null;

    if (resultado?.erro) {
        atualizarBarraPerfilPlataforma({ erro: true, texto: resultado.erro });
    } else if (resultado) {
        atualizarBarraPerfilPlataforma({ fichaCarregada: false });
    } else {
        atualizarBarraPerfilPlataforma({});
    }

    if (!perfilExternoDetetado) return;
    fichaClientePlataformaAtual = null;

    const seletor = document.getElementById('plataforma-tipo');
    if (!seletor.disabled && !encomendaPlataformaEmEdicao) {
        seletor.value = perfilExternoDetetado.plataforma;
        atualizarModoPlataforma();
    }
    document.getElementById('wallapop-nome-cliente').value = perfilExternoDetetado.utilizador;
    if (perfilExternoDetetado.plataforma === 'WhatsApp') {
        const campoNome = document.getElementById('wallapop-nome-encomenda');
        const campoTelefone = document.getElementById('plataforma-telefone-cliente');
        const telefone = perfilExternoDetetado.telefone || perfilExternoDetetado.utilizador;
        if (!encomendaPlataformaEmEdicao && !campoNome.value.trim()) {
            campoNome.value = perfilExternoDetetado.utilizador;
        }
        if (!campoTelefone.value.trim()) campoTelefone.value = telefone;
        if (!fichaClientePlataformaAtual) renderizarFichaClientePlataforma(null);
    }
    if (!seletor?.disabled) {
        aplicarPaisEnvioPredefinidoPlataforma();
    }
}

function normalizarTextoPlataforma(valor) {
    return String(valor || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase();
}

const ALIAS_PAIS_ENVIO_PLATAFORMA = {
    pt: 'portugal',
    portugal: 'portugal',
    es: 'espanha',
    espanha: 'espanha',
    espana: 'espanha',
    spain: 'espanha',
    de: 'alemanha',
    alemanha: 'alemanha',
    germany: 'alemanha',
    deutschland: 'alemanha',
    at: 'austria',
    austria: 'austria',
    be: 'belgica',
    belgica: 'belgica',
    belgium: 'belgica',
    bg: 'bulgaria',
    bulgaria: 'bulgaria',
    cz: 'chequia',
    chequia: 'chequia',
    czechia: 'chequia',
    'czech republic': 'chequia',
    cy: 'chipre',
    chipre: 'chipre',
    cyprus: 'chipre',
    hr: 'croacia',
    croacia: 'croacia',
    croatia: 'croacia',
    dk: 'dinamarca',
    dinamarca: 'dinamarca',
    denmark: 'dinamarca',
    sk: 'eslovaquia',
    eslovaquia: 'eslovaquia',
    slovakia: 'eslovaquia',
    si: 'eslovenia',
    eslovenia: 'eslovenia',
    slovenia: 'eslovenia',
    ee: 'estonia',
    estonia: 'estonia',
    fi: 'finlandia',
    finlandia: 'finlandia',
    finland: 'finlandia',
    fr: 'franca',
    franca: 'franca',
    france: 'franca',
    gr: 'grecia',
    grecia: 'grecia',
    greece: 'grecia',
    hu: 'hungria',
    hungria: 'hungria',
    hungary: 'hungria',
    ie: 'irlanda',
    irlanda: 'irlanda',
    ireland: 'irlanda',
    it: 'italia',
    italia: 'italia',
    italy: 'italia',
    lv: 'letonia',
    letonia: 'letonia',
    latvia: 'letonia',
    lt: 'lituania',
    lituania: 'lituania',
    lithuania: 'lituania',
    lu: 'luxemburgo',
    luxemburgo: 'luxemburgo',
    luxembourg: 'luxemburgo',
    mt: 'malta',
    malta: 'malta',
    nl: 'paises_baixos',
    'paises baixos': 'paises_baixos',
    paises_baixos: 'paises_baixos',
    netherlands: 'paises_baixos',
    holland: 'paises_baixos',
    pl: 'polonia',
    polonia: 'polonia',
    poland: 'polonia',
    ro: 'romenia',
    romenia: 'romenia',
    romania: 'romenia',
    se: 'suecia',
    suecia: 'suecia',
    sweden: 'suecia'
};

const ORIGENS_REGIAO_NAO_PAIS_PLATAFORMA = new Set([
    'wallapop',
    'vinted',
    'olx',
    'todocoleccion'
]);

function chaveAliasPaisEnvioPlataforma(texto) {
    return normalizarTextoPlataforma(texto).replace(/\s+/g, ' ');
}

function mapearTextoParaValorPaisEnvioPlataforma(texto, select) {
    const alvo = chaveAliasPaisEnvioPlataforma(texto);
    if (!alvo) return null;
    if (ORIGENS_REGIAO_NAO_PAIS_PLATAFORMA.has(alvo.replace(/\s+/g, ''))) return null;

    const alias = ALIAS_PAIS_ENVIO_PLATAFORMA[alvo]
        || ALIAS_PAIS_ENVIO_PLATAFORMA[alvo.replace(/\s+/g, '_')];
    if (alias && [...select.options].some((opcao) => opcao.value === alias)) {
        return alias;
    }

    const option = [...select.options].find((item) => (
        chaveAliasPaisEnvioPlataforma(item.textContent) === alvo
        || chaveAliasPaisEnvioPlataforma(item.value) === alvo
        || chaveAliasPaisEnvioPlataforma(item.value.replace(/_/g, ' ')) === alvo
    ));
    return option?.value || null;
}

function resolverValorPaisEnvioMoloniPlataforma(paisCliente, regiaoEnvio) {
    const select = document.getElementById('plataforma-pais-envio');
    if (!select) return 'portugal';

    const candidatos = [paisCliente, regiaoEnvio]
        .map((valor) => String(valor || '').trim())
        .filter(Boolean);

    for (const candidato of candidatos) {
        const valor = mapearTextoParaValorPaisEnvioPlataforma(candidato, select);
        if (valor) return valor;
    }
    return 'portugal';
}

// Aviso junto ao país quando o perfil (ex.: Wallapop sem localização) não indica o país: fica o pré-definido, a confirmar.
function mostrarAvisoPaisPerfilPlataforma(mostrar) {
    const bloco = document.getElementById('plataforma-pais-envio-bloco');
    if (!bloco) return;
    let aviso = document.getElementById('plataforma-aviso-pais-perfil');
    if (!mostrar) {
        aviso?.remove();
        return;
    }
    if (!aviso) {
        aviso = document.createElement('div');
        aviso.id = 'plataforma-aviso-pais-perfil';
        aviso.className = 'plataforma-aviso-pais-perfil';
        bloco.appendChild(aviso);
    }
    aviso.textContent = '\u26a0 O perfil não indica o país: confirma com o comprador.';
}

function selecionarPaisEnvioPlataforma(valor) {
    mostrarAvisoPaisPerfilPlataforma(false);
    const select = document.getElementById('plataforma-pais-envio');
    if (!select) return;
    const destino = [...select.options].some((opcao) => opcao.value === valor)
        ? valor
        : 'portugal';
    if (select.value !== destino) {
        select.value = destino;
    }
    atualizarOpcoesEnvioPlataforma();
}

function selecionarPaisEnvioPorTextoPlataforma(pais) {
    selecionarPaisEnvioMoloniPlataforma(pais, null);
}

function selecionarPaisEnvioMoloniPlataforma(paisCliente, regiaoEnvio) {
    selecionarPaisEnvioPlataforma(resolverValorPaisEnvioMoloniPlataforma(paisCliente, regiaoEnvio));
}

const PAIS_ENVIO_PREDEFINIDO_POR_PLATAFORMA = {
    Wallapop: 'espanha',
    OLX: 'portugal',
    Vinted: 'franca',
    Todocoleccion: 'espanha',
    WhatsApp: 'portugal'
};

function obterPaisEnvioPredefinidoPorPlataforma(plataforma) {
    return PAIS_ENVIO_PREDEFINIDO_POR_PLATAFORMA[plataforma] || 'portugal';
}

function aplicarPaisEnvioPredefinidoPlataforma() {
    const plataforma = perfilExternoDetetado?.plataforma || obterPlataformaAtual();
    selecionarPaisEnvioPlataforma(obterPaisEnvioPredefinidoPorPlataforma(plataforma));
}

// País do cliente a partir do link do perfil (Wallapop/Vinted/OLX), pela função "wallapop" do site.
const cachePaisPerfilPlataforma = new Map();
async function obterPaisDoPerfilPlataforma(link) {
    const chave = String(link || '').trim();
    if (!chave || !wallapopClient?.functions) return '';
    if (cachePaisPerfilPlataforma.has(chave)) return cachePaisPerfilPlataforma.get(chave);
    try {
        const { data, error } = await Promise.race([
            wallapopClient.functions.invoke('wallapop', { body: { pais_perfil: chave } }),
            new Promise(resolve => setTimeout(() => resolve({ error: new Error('tempo') }), 8000))
        ]);
        if (error || !data?.ok) return '';
        const texto = data.pais || data.codigo || '';
        const pais = window.PaisesCliente?.normalizarPaisParaOpcao?.(texto) || texto;
        cachePaisPerfilPlataforma.set(chave, pais);
        return pais;
    } catch (_) {
        return '';
    }
}

// Ficha sem país: escolhe o país do perfil (se o link não mudou entretanto). Na edição de uma encomenda não mexe.
async function aplicarPaisDoPerfilPlataforma() {
    if (encomendaPlataformaEmEdicao) return '';
    const link = document.getElementById('plataforma-link-perfil')?.value.trim() || '';
    if (!link || perfilExternoDetetado?.plataforma === 'WhatsApp') return '';
    const pais = await obterPaisDoPerfilPlataforma(link);
    const linkAtual = document.getElementById('plataforma-link-perfil')?.value.trim() || '';
    if (linkAtual !== link || encomendaPlataformaEmEdicao) return '';
    if (fichaClientePlataformaAtual?.cliente?.pais) return '';
    if (!pais) {
        // Sem país no perfil: fica o país pré-definido da plataforma, com aviso para confirmar.
        mostrarAvisoPaisPerfilPlataforma(true);
        return '';
    }
    selecionarPaisEnvioPorTextoPlataforma(pais);
    definirStatusWallapop(`País do cliente preenchido a partir do perfil: ${pais}.`);
    guardarRascunhoClientePlataforma();
    return pais;
}

function preencherClientePlataformaComFicha(dados) {
    fichaClientePlataformaAtual = dados?.sucesso ? dados : null;
    const cliente = fichaClientePlataformaAtual?.cliente || {};
    document.getElementById('wallapop-nome-encomenda').value = cliente.nome || cliente.nome_utilizador || '';
    document.getElementById('plataforma-telefone-cliente').value = cliente.telefone || '';
    document.getElementById('plataforma-morada-cliente').value = cliente.morada || '';
    document.getElementById('plataforma-cp-cliente').value = cliente.cp || '';
    document.getElementById('plataforma-cidade-cliente').value = cliente.cidade || '';
    if (!encomendaPlataformaEmEdicao) {
        // País da ficha; sem país na ficha, o da plataforma e depois o do perfil.
        if (cliente.pais) {
            selecionarPaisEnvioPorTextoPlataforma(cliente.pais);
        } else {
            aplicarPaisEnvioPredefinidoPlataforma();
            aplicarPaisDoPerfilPlataforma().catch(() => {});
        }
    }
    renderizarFichaClientePlataforma(dados);
    guardarRascunhoClientePlataforma();
}

function obterPlataformaAtual() {
    return document.getElementById('plataforma-tipo')?.value || 'Wallapop';
}

function obterNomeClientePlataforma() {
    return fichaClientePlataformaAtual?.cliente?.nome
        || document.getElementById('wallapop-nome-encomenda')?.value.trim()
        || '';
}

function obterNomeUtilizadorPlataforma() {
    return document.getElementById('wallapop-nome-cliente')?.value.trim() || '';
}

function obterPaisEnvioSelecionadoPlataforma() {
    return obterTextoOpcaoSelecionada('plataforma-pais-envio') || 'Portugal';
}

function obterDadosClientePlataforma() {
    const plataforma = obterPlataformaAtual();
    const paisSeletor = obterPaisEnvioSelecionadoPlataforma();
    if (plataforma !== 'OLX' && plataforma !== 'Todocoleccion' && plataforma !== 'WhatsApp') {
        return { telefone: '', morada: '', cp: '', cidade: '', pais: paisSeletor };
    }
    const cliente = fichaClientePlataformaAtual?.cliente || {};
    return {
        telefone: cliente.telefone || document.getElementById('plataforma-telefone-cliente')?.value.trim() || '',
        morada: cliente.morada || document.getElementById('plataforma-morada-cliente')?.value.trim() || '',
        cp: cliente.cp || document.getElementById('plataforma-cp-cliente')?.value.trim() || '',
        cidade: cliente.cidade || document.getElementById('plataforma-cidade-cliente')?.value.trim() || '',
        pais: paisSeletor
    };
}

function obterTelefoneWhatsappAtualPlataforma() {
    return fichaClientePlataformaAtual?.cliente?.telefone
        || document.getElementById('plataforma-telefone-cliente')?.value.trim()
        || encomendaPlataformaEmEdicao?.telefone_cliente
        || encomendaPlataformaEmEdicao?.referencia_externa
        || '';
}

function limparDadosClientePlataforma() {
    ['plataforma-telefone-cliente', 'plataforma-morada-cliente', 'plataforma-cp-cliente', 'plataforma-cidade-cliente'].forEach(id => {
        const campo = document.getElementById(id);
        if (campo) campo.value = '';
    });
}

function obterEncomendaGravadaFicheirosPlataforma() {
    if (!encomendaPlataformaParaFicheiros || encomendaPlataformaEmEdicao) return null;
    return Array.isArray(wallapopItens) && wallapopItens.length ? null : encomendaPlataformaParaFicheiros;
}

function obterCodigoEncomendaAtual() {
    return String(
        encomendaPlataformaEmEdicao?.codigo_encomenda
        || obterEncomendaGravadaFicheirosPlataforma()?.codigo_encomenda
        || ''
    ).trim();
}

function obterItensParaFicheirosPlataforma() {
    if (encomendaPlataformaEmEdicao) return wallapopItens;
    return obterEncomendaGravadaFicheirosPlataforma()?.itens || wallapopItens;
}

function obterPlataformaParaFicheiros() {
    return obterEncomendaGravadaFicheirosPlataforma()?.plataforma || obterPlataformaAtual();
}

function obterEnvioParaFicheirosPlataforma() {
    return obterEncomendaGravadaFicheirosPlataforma()?.envio || obterEnvioPlataforma();
}

function obterTotalParaFicheirosPlataforma(subtotal, portes) {
    const totalGravado = Number(obterEncomendaGravadaFicheirosPlataforma()?.envio?.total);
    if (!encomendaPlataformaEmEdicao && Number.isFinite(totalGravado) && totalGravado > 0) {
        return Math.round(totalGravado * 100) / 100;
    }
    return obterTotalManualPlataforma(subtotal, portes);
}

function obterDestinoVoltarEdicaoPlataforma() {
    const destino = new URLSearchParams(window.location.search).get('voltar');
    return normalizarTextoPlataforma(destino);
}

function edicaoVeioDaPaginaEncomendasPlataforma() {
    const params = new URLSearchParams(window.location.search);
    return Boolean(params.get('editar')) && normalizarTextoPlataforma(params.get('voltar')) === 'encomendas';
}

function obterNomeParaFicheirosPlataforma() {
    if (obterEncomendaGravadaFicheirosPlataforma()?.nome_encomenda) {
        return obterEncomendaGravadaFicheirosPlataforma().nome_encomenda;
    }

    const campoNome = document.getElementById('wallapop-nome-encomenda')?.value.trim() || '';
    const codigo = obterCodigoEncomendaAtual();
    const plataforma = obterPlataformaParaFicheiros();
    if (!codigo) return campoNome;

    const nomeNormalizado = normalizarTextoPlataforma(campoNome);
    const codigoNormalizado = normalizarTextoPlataforma(codigo);
    const plataformaNormalizada = normalizarTextoPlataforma(plataforma);
    if (
        nomeNormalizado.includes(codigoNormalizado)
        && nomeNormalizado.includes(plataformaNormalizada)
    ) {
        return campoNome;
    }

    return comporNomeEncomendaPlataforma(codigo, obterNomeClientePlataforma(), plataforma);
}

function comporNomeEncomendaPlataforma(codigo, cliente, plataforma) {
    return [String(cliente || '').trim(), String(plataforma || '').trim(), String(codigo || '').trim()]
        .filter(Boolean)
        .join(' ');
}

function atualizarBotaoRegistoPlataforma() {
    const botao = document.getElementById('btn-registar-wallapop');
    if (!botao) return;
    botao.textContent = encomendaPlataformaEmEdicao
        ? 'Gravar'
        : 'Registar';
    botao.disabled = wallapopRegistoConcluido;
    const apagar = document.getElementById('btn-apagar-encomenda-plataforma');
    if (apagar) apagar.hidden = !encomendaPlataformaEmEdicao;
}

function estadoPermiteApagarEncomendaPlataforma(estado) {
    return ['cancelado', 'cancelada', 'devolvido', 'devolvida'].includes(normalizarTextoPlataforma(estado));
}

async function apagarEncomendaPlataformaEmEdicao() {
    const encomenda = encomendaPlataformaEmEdicao;
    const botao = document.getElementById('btn-apagar-encomenda-plataforma');
    if (!encomenda?.id) {
        definirStatusWallapop('Abra uma encomenda para apagar.', true);
        return;
    }

    const codigo = encomenda.codigo_encomenda || `#${encomenda.id}`;
    if (!estadoPermiteApagarEncomendaPlataforma(encomenda.estado)) {
        definirStatusWallapop(`Para apagar a encomenda ${codigo}, cancele/devolva primeiro para repor o stock.`, true);
        return;
    }
    if (!encomenda.stock_reposto) {
        definirStatusWallapop(`Não é possível apagar a encomenda ${codigo}: o stock ainda não está marcado como reposto.`, true);
        return;
    }
    if (!(await mostrarConfirmacaoSite(`Apagar definitivamente a encomenda ${codigo}? Esta ação não pode ser desfeita.`, {
        titulo: 'Apagar encomenda',
        textoConfirmar: 'Apagar',
        textoCancelar: 'Fechar'
    }))) return;

    if (botao) botao.disabled = true;
    definirStatusWallapop('A apagar encomenda...');
    try {
        const { data, error } = await wallapopClient.rpc('apagar_encomenda_admin', {
            p_encomenda_id: String(encomenda.id)
        });
        if (error || data?.sucesso === false) {
            throw error || new Error(data?.erro || 'Erro ao apagar encomenda');
        }
        definirStatusWallapop(`Encomenda ${codigo} apagada.`);
        window.location.assign('encomendas.html');
    } catch (error) {
        if (botao) botao.disabled = false;
        definirStatusWallapop('Erro ao apagar encomenda: ' + (error.message || 'erro desconhecido'), true);
    }
}

function formatarEncomendasAnterioresPlataforma(numero) {
    const valor = Math.max(0, Number(numero) || 0);
    if (valor === 0) return 'Primeira encomenda';
    if (valor === 1) return '1 encomenda anterior';
    return `${valor} encomendas anteriores`;
}

function obterEncomendasAnterioresClientePlataforma(dados) {
    const historico = Array.isArray(dados?.historico) ? dados.historico : [];
    const total = Number(
        dados?.resumo?.encomendas
        ?? dados?.numero_encomenda_cliente
        ?? historico.length
        ?? 0
    );
    if (encomendaPlataformaEmEdicao?.id) {
        const incluiAtual = historico.some(item => String(item.id) === String(encomendaPlataformaEmEdicao.id));
        return Math.max(0, incluiAtual ? total - 1 : total);
    }
    return Math.max(0, total);
}

function formatarOrdinalEncomendaPlataforma(numero) {
    const valor = Math.max(0, Number(numero) || 0);
    if (valor <= 0) return '';
    return `${valor}.\u00aa encomenda`;
}

function formatarDataPlataforma(valor) {
    if (!valor) return '\u2014';
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return '\u2014';
    return new Intl.DateTimeFormat('pt-PT', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    }).format(data);
}

function criarBotaoAbrirFichaClientePlataforma() {
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'plataforma-cliente-ficha-abrir';
    botao.title = 'Abrir ficha do cliente';
    botao.setAttribute('aria-label', 'Abrir ficha do cliente');

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('plataforma-cliente-ficha-icone');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');

    [
        'M9 3h6a2 2 0 0 1 2 2h1a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h1a2 2 0 0 1 2-2Z',
        'M9 5h6v2H9V5Z',
        'M8 11h8',
        'M8 15h8'
    ].forEach(d => {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', d);
        svg.appendChild(path);
    });

    botao.appendChild(svg);
    return botao;
}

function carregarScriptAdmin(src) {
    return new Promise(function (resolve, reject) {
        const existente = document.querySelector('script[data-admin-chunk="' + src + '"]');
        if (existente) {
            if (existente.dataset.loaded === '1') return resolve();
            existente.addEventListener('load', function () { resolve(); });
            existente.addEventListener('error', function () { reject(new Error('Falha ao carregar ' + src)); });
            return;
        }
        const script = document.createElement('script');
        script.src = src;
        script.dataset.adminChunk = src;
        script.onload = function () {
            script.dataset.loaded = '1';
            resolve();
        };
        script.onerror = function () { reject(new Error('Falha ao carregar ' + src)); };
        document.body.appendChild(script);
    });
}

var __plataformaFichaPromessa = null;
function garantirFichaClientePlataforma() {
    if (window.AdminFichaCliente) return Promise.resolve();
    if (!__plataformaFichaPromessa) {
        __plataformaFichaPromessa = carregarScriptAdmin('morada-formato.js?v=20260721-split')
            .then(function () {
                return carregarScriptAdmin('paises-cliente.js?v=20261204-pais-real');
            })
            .then(function () {
                return carregarScriptAdmin('admin-ficha-cliente.js?v=20261205-encomenda-na-ficha');
            })
            .then(function () {
                window.AdminFichaCliente?.configurar({
                    client: wallapopClient,
                    formatarEuro: formatarEuroWallapop,
                    formatarData: formatarDataPlataforma
                });
                window.AdminFichaCliente?.initEventos();
            });
    }
    return __plataformaFichaPromessa;
}

function abrirFichaClientePlataformaModal() {
    const clienteId = fichaClientePlataformaAtual?.cliente?.id;
    if (!clienteId) {
        definirStatusWallapop('Sem ficha de cliente para abrir.', true);
        return;
    }
    garantirFichaClientePlataforma().then(function () {
        window.AdminFichaCliente?.abrirPorId(clienteId);
    }).catch(console.error);
}

function renderizarAvisoClientePerfilPlataforma(cliente = {}) {
    const caixa = document.getElementById('plataforma-cliente-aviso-perfil');
    if (!caixa) return;
    caixa.replaceChildren();
    if (!cliente.tem_aviso) {
        // Sem aviso marcado: as notas aparecem na mesma, de forma discreta (nunca se perde uma nota).
        const notas = String(cliente.notas || '').trim();
        if (!notas) {
            caixa.hidden = true;
            return;
        }
        const nota = document.createElement('button');
        nota.type = 'button';
        nota.className = 'plataforma-cliente-notas-discretas';
        nota.title = cliente.id ? 'Abrir ficha do cliente' : 'Notas do cliente';
        if (cliente.id) nota.addEventListener('click', abrirFichaClientePlataformaModal);
        else nota.disabled = true;
        const rotulo = document.createElement('strong');
        rotulo.textContent = 'Notas do cliente';
        const texto = document.createElement('span');
        texto.textContent = notas;
        nota.append(rotulo, texto);
        caixa.appendChild(nota);
        caixa.hidden = false;
        return;
    }

    const aviso = document.createElement('button');
    aviso.type = 'button';
    aviso.className = 'plataforma-cliente-aviso-preparacao';
    aviso.title = cliente.id ? 'Abrir ficha do cliente' : 'Aviso do cliente';
    if (cliente.id) {
        aviso.addEventListener('click', abrirFichaClientePlataformaModal);
    } else {
        aviso.disabled = true;
    }

    const titulo = document.createElement('strong');
    titulo.textContent = 'Ler aviso antes de preparar';
    aviso.appendChild(titulo);

    const textoAviso = String(cliente.notas || '').trim();
    const texto = document.createElement('span');
    texto.textContent = textoAviso || 'Este cliente tem um aviso ativo na ficha.';
    aviso.appendChild(texto);

    caixa.appendChild(aviso);
    caixa.hidden = false;
}

function renderizarFichaClientePlataforma(dados) {
    const caixa = document.getElementById('plataforma-cliente-ficha');
    if (!caixa) return;
    caixa.replaceChildren();
    if (!dados?.sucesso) {
        fichaClientePlataformaAtual = null;
        caixa.hidden = true;
        renderizarAvisoClientePerfilPlataforma();
        atualizarBarraPerfilPlataforma({ fichaCarregada: false });
        return;
    }
    fichaClientePlataformaAtual = dados;

    const cliente = dados.cliente || {};
    const linha = document.createElement('button');
    linha.type = 'button';
    linha.className = 'plataforma-cliente-ficha-linha';
    if (cliente.id) {
        linha.title = 'Abrir ficha do cliente';
        linha.addEventListener('click', abrirFichaClientePlataformaModal);
    } else {
        linha.disabled = true;
    }

    const nome = document.createElement('span');
    nome.className = 'plataforma-cliente-ficha-nome';
    nome.textContent = cliente.nome_utilizador || cliente.nome || dados.utilizador || 'Cliente externo';
    linha.appendChild(nome);

    const direita = document.createElement('div');
    direita.className = 'plataforma-cliente-ficha-direita';

    const encomendas = document.createElement('span');
    encomendas.className = 'plataforma-cliente-ficha-encomendas';
    encomendas.textContent = formatarEncomendasAnterioresPlataforma(
        obterEncomendasAnterioresClientePlataforma(dados)
    );
    direita.appendChild(encomendas);

    if (cliente.id) {
        const botaoFicha = criarBotaoAbrirFichaClientePlataforma();
        botaoFicha.addEventListener('click', (evento) => {
            evento.stopPropagation();
            abrirFichaClientePlataformaModal();
        });
        if (cliente.tem_aviso) botaoFicha.classList.add('plataforma-cliente-ficha-abrir-aviso');
        direita.appendChild(botaoFicha);
    }

    linha.appendChild(direita);

    caixa.appendChild(linha);
    caixa.hidden = false;
    renderizarAvisoClientePerfilPlataforma(cliente);
    atualizarBarraPerfilPlataforma({ fichaCarregada: true });
}

async function carregarFichaClientePlataforma(encomendaId) {
    if (!encomendaId) return null;
    const { data, error } = await wallapopClient.rpc('obter_ficha_cliente_admin', {
        p_encomenda_id: String(encomendaId)
    });
    if (error || data?.sucesso === false) throw error || new Error(data?.erro || 'Nao foi possivel carregar a ficha do cliente.');
    renderizarFichaClientePlataforma(data);
    return data;
}

async function carregarFichaClientePorPerfilPlataforma(opcoes = {}) {
    const abrirCriacao = opcoes.abrirCriacao !== false;
    const linkPerfil = document.getElementById('plataforma-link-perfil')?.value.trim() || '';
    if (!linkPerfil || !perfilExternoDetetado) {
        fichaClientePlataformaAtual = null;
        renderizarFichaClientePlataforma(null);
        limparDadosClientePlataforma();
        return null;
    }
    if (perfilExternoDetetado.plataforma === 'WhatsApp') {
        // Número de WhatsApp: procura a ficha do cliente com este telemóvel (+351, espaços, etc. são ignorados).
        const telefone = perfilExternoDetetado.telefone || perfilExternoDetetado.utilizador;
        const resposta = await wallapopClient.rpc('obter_ficha_cliente_por_telefone_admin', { p_telefone: telefone });
        if (!resposta.error && resposta.data?.sucesso) {
            preencherClientePlataformaComFicha(resposta.data);
            if (!document.getElementById('plataforma-telefone-cliente').value.trim()) {
                document.getElementById('plataforma-telefone-cliente').value = telefone;
            }
            const outros = Number(resposta.data.clientes_com_telefone || 1) - 1;
            if (outros > 0) {
                atualizarBarraPerfilPlataforma({
                    erro: true,
                    texto: `Atenção: há ${outros + 1} fichas com este telemóvel. Foi carregada a mais recente.`
                });
            }
            return resposta.data;
        }
        if (resposta.error) console.error('Erro ao procurar ficha pelo telemóvel.', resposta.error);
        fichaClientePlataformaAtual = null;
        document.getElementById('plataforma-telefone-cliente').value = telefone;
        renderizarFichaClientePlataforma(null);
        atualizarBarraPerfilPlataforma({ texto: `WhatsApp ${telefone}: sem ficha de cliente com este telemóvel.` });
        return { sucesso: false, whatsapp: true };
    }
    definirStatusWallapop('');
    const { data, error } = await wallapopClient.rpc('obter_ficha_cliente_por_perfil_admin', {
        p_url_perfil: linkPerfil
    });
    if (error || data?.sucesso === false) {
        fichaClientePlataformaAtual = null;
        renderizarFichaClientePlataforma(null);
        limparDadosClientePlataforma();
        atualizarBarraPerfilPlataforma({
            erro: true,
            texto: `Perfil reconhecido (${perfilExternoDetetado.plataforma}: ${perfilExternoDetetado.utilizador}), sem ficha de cliente.`
        });
        definirStatusWallapop('');
        const modalCliente = document.getElementById('admin-cliente-modal');
        // Sem ficha: o país do perfil escolhe o país de envio e vem preenchido na ficha nova.
        const paisPerfil = await aplicarPaisDoPerfilPlataforma().catch(() => '');
        if (abrirCriacao && (!modalCliente || modalCliente.hidden)) {
            garantirFichaClientePlataforma().then(function () {
                window.AdminFichaCliente?.abrirCriacao({
                    url: linkPerfil || perfilExternoDetetado.url || '',
                    utilizador: perfilExternoDetetado.utilizador || '',
                    pais: paisPerfil || '',
                    onCriado: async () => {
                        await carregarFichaClientePorPerfilPlataforma();
                    }
                });
            }).catch(console.error);
        }
        return null;
    }
    preencherClientePlataformaComFicha(data);
    definirStatusWallapop('');
    return data;
}

function formatarEuroWallapop(valor) {
    return Number(valor || 0).toFixed(2).replace('.', ',');
}

function obterPrecoItemWallapop(item) {
    return Number(item?.preco_unitario ?? item?.preco ?? item?.valor_unitario ?? 0) || 0;
}

function calcularSubtotalPlataforma() {
    return wallapopItens.reduce((total, item) => (
        total + Math.max(1, Number(item.quantidade) || 1) * obterPrecoItemWallapop(item)
    ), 0);
}

function arredondarDinheiroPlataforma(valor) {
    return Math.round(Number(valor || 0) * 100) / 100;
}

function calcularPesoPlataforma() {
    return wallapopItens.reduce((total, item) => (
        total + Math.max(1, Number(item.quantidade) || 1) * Number(item.peso || PESO_PADRAO_PLATAFORMA)
    ), 0);
}

const ENTREGA_MAO_PLATAFORMA = {
    id: 'entrega_tomar',
    nome: 'Entrega em mão em Tomar',
    valor: 0
};

function metodoEnvioEntregaMaoPlataforma(id) {
    return String(id || '').trim().toLowerCase().replace(/\s+/g, '_') === 'entrega_tomar';
}

function obterOpcaoEnvioPadraoPlataforma(plataforma) {
    if (plataforma === 'Wallapop') return { id: 'wallapop', nome: 'Wallapop', valor: 0 };
    if (plataforma === 'Vinted') return { id: 'vinted', nome: 'Vinted', valor: 0 };
    return null;
}

function obterOpcaoInPostTodocoleccionFallback(peso) {
    const tabela = (typeof TABELA_PORTES_POR_PESO !== 'undefined' && TABELA_PORTES_POR_PESO)
        ? TABELA_PORTES_POR_PESO
        : {};
    const zonaEspanha = tabela.espanha || [];
    const opcoesEspanha = (zonaEspanha.find(linha => peso <= linha.ate) || zonaEspanha[zonaEspanha.length - 1])?.opcoes || [];
    return opcoesEspanha.find(opcao => opcao.id === 'inpost_registado')
        || { id: 'inpost_registado', nome: 'InPost com seguimento', valor: 4.95 };
}

function juntarOpcoesEnvioPlataforma(...grupos) {
    const vistos = new Set();
    const opcoes = [];
    grupos.flat().forEach(opcao => {
        const id = String(opcao?.id || '').trim();
        if (!id || vistos.has(id)) return;
        vistos.add(id);
        opcoes.push({ ...opcao });
    });
    return opcoes;
}

function obterOpcoesEnvioTabelaPlataforma(regiao, peso) {
    if (peso <= 0) return [];
    const zonaEnvio = typeof obterZonaPortesPorPais === 'function'
        ? obterZonaPortesPorPais(regiao)
        : (regiao === 'espanha' ? 'espanha' : (regiao === 'portugal' ? 'portugal' : 'europa'));
    const tabela = (typeof TABELA_PORTES_POR_PESO !== 'undefined' && TABELA_PORTES_POR_PESO)
        ? TABELA_PORTES_POR_PESO
        : {};
    const zona = tabela[zonaEnvio] || tabela.portugal || [];
    if (!zona.length) return [];
    return (zona.find(linha => peso <= linha.ate) || zona[zona.length - 1]).opcoes || [];
}

function obterOpcoesEnvioPlataforma(regiao, peso, plataforma = obterPlataformaAtual()) {
    const padrao = obterOpcaoEnvioPadraoPlataforma(plataforma);
    let opcoesTabela = obterOpcoesEnvioTabelaPlataforma(regiao, peso);
    if (plataforma === 'Todocoleccion' && !opcoesTabela.some(opcao => opcao.id === 'inpost_registado')) {
        opcoesTabela = [...opcoesTabela, obterOpcaoInPostTodocoleccionFallback(peso)];
    }
    return juntarOpcoesEnvioPlataforma(
        padrao ? [padrao] : [],
        opcoesTabela,
        [{ ...ENTREGA_MAO_PLATAFORMA }]
    );
}

function calcularPortesPlataforma(valorBase) {
    return Math.round(Number(valorBase || 0) * 100) / 100;
}

function parseEuroManualPlataforma(texto) {
    const limpo = String(texto || '')
        .trim()
        .replace(/\s/g, '')
        .replace(/€/g, '')
        .replace(',', '.');
    if (!limpo) return 0;
    const valor = Number(limpo);
    if (!Number.isFinite(valor) || valor < 0) return null;
    return Math.round(valor * 100) / 100;
}

function podeEditarPortesManuaisPlataforma() {
    const plataforma = obterPlataformaAtual();
    const metodo = document.getElementById('plataforma-metodo-envio')?.value || '';
    return (Boolean(encomendaPlataformaEmEdicao) || plataforma === 'Todocoleccion')
        && !metodoEnvioEntregaMaoPlataforma(metodo);
}

function podeUsarTotalManualPlataforma() {
    return Boolean(encomendaPlataformaEmEdicao) || podeEditarPortesManuaisPlataforma();
}

function atualizarVisibilidadePortesManualPlataforma() {
    const bloco = document.getElementById('plataforma-portes-manual-bloco');
    if (!bloco) return;
    // O total manual também se usa em Entrega em mão (sem portes): só o campo dos portes fica escondido.
    const portesVisiveis = podeEditarPortesManuaisPlataforma();
    const visivel = portesVisiveis || podeUsarTotalManualPlataforma();
    bloco.hidden = !visivel;
    const campoPortesBloco = document.getElementById('plataforma-portes-manual-campo');
    if (campoPortesBloco) campoPortesBloco.hidden = !portesVisiveis;
    bloco.classList.toggle('so-total', visivel && !portesVisiveis);
    if (!visivel && !encomendaPlataformaEmEdicao) {
        const campoPortes = document.getElementById('plataforma-portes-manual');
        const campoTotal = document.getElementById('plataforma-total-manual');
        if (campoPortes) campoPortes.value = '';
        if (campoTotal) campoTotal.value = '';
    }
}

function obterPortesManuaisPlataforma() {
    if (!podeEditarPortesManuaisPlataforma()) return 0;
    const campo = document.getElementById('plataforma-portes-manual');
    const valor = parseEuroManualPlataforma(campo?.value);
    return valor === null ? 0 : valor;
}

function obterPortesCalculadosPlataforma() {
    const regiao = document.getElementById('plataforma-pais-envio')?.value || 'portugal';
    const peso = calcularPesoPlataforma();
    const opcoes = obterOpcoesEnvioPlataforma(regiao, peso);
    const metodo = document.getElementById('plataforma-metodo-envio')?.value || '';
    const opcao = opcoes.find(item => item.id === metodo) || opcoes[0] || { valor: 0 };
    return calcularPortesPlataforma(opcao.valor);
}

function sincronizarValoresManuaisAutomaticosPlataforma() {
    if (!encomendaPlataformaEmEdicao) return;

    const portesCalculados = obterPortesCalculadosPlataforma();
    const campoPortes = document.getElementById('plataforma-portes-manual');
    if (campoPortes && podeEditarPortesManuaisPlataforma() && !plataformaPortesManualAlterado) {
        campoPortes.value = formatarEuroWallapop(portesCalculados);
    }

    const campoTotal = document.getElementById('plataforma-total-manual');
    if (campoTotal && podeUsarTotalManualPlataforma() && !plataformaTotalManualAlterado) {
        campoTotal.value = formatarEuroWallapop(totalCalculadoPlataforma(calcularSubtotalPlataforma(), portesCalculados));
    }
}

function campoPortesManualPreenchidoPlataforma() {
    return Boolean(String(document.getElementById('plataforma-portes-manual')?.value || '').trim());
}

function campoTotalManualPreenchidoPlataforma() {
    return Boolean(String(document.getElementById('plataforma-total-manual')?.value || '').trim());
}

function totalCalculadoPlataforma(subtotal, portes) {
    return arredondarDinheiroPlataforma(Number(subtotal || 0) + Number(portes || 0));
}

function valorIgualDinheiroPlataforma(a, b) {
    return Math.abs(arredondarDinheiroPlataforma(a) - arredondarDinheiroPlataforma(b)) < 0.005;
}

function totalManualAtivoPlataforma(subtotal, portes) {
    if (!podeUsarTotalManualPlataforma() || !campoTotalManualPreenchidoPlataforma()) return false;
    if (!encomendaPlataformaEmEdicao) return true;
    if (plataformaTotalManualAlterado) return true;
    const calculadoAtual = totalCalculadoPlataforma(subtotal, portes);
    const calculadoOriginal = totalCalculadoPlataforma(
        encomendaPlataformaEmEdicao.subtotal_original,
        encomendaPlataformaEmEdicao.portes_original
    );
    return valorIgualDinheiroPlataforma(calculadoAtual, calculadoOriginal);
}

function obterTotalManualPlataforma(subtotal, portes) {
    const calculado = totalCalculadoPlataforma(subtotal, portes);
    if (!totalManualAtivoPlataforma(subtotal, portes)) {
        return calculado;
    }
    const valor = parseEuroManualPlataforma(document.getElementById('plataforma-total-manual')?.value);
    return valor === null ? calculado : valor;
}

function obterEnvioPlataforma() {
    const regiao = document.getElementById('plataforma-pais-envio')?.value || 'portugal';
    const peso = calcularPesoPlataforma();
    const opcoes = obterOpcoesEnvioPlataforma(regiao, peso);
    const metodo = document.getElementById('plataforma-metodo-envio')?.value || '';
    const opcao = opcoes.find(item => item.id === metodo) || opcoes[0] || { id: '', nome: '', valor: 0 };
    const portes = podeEditarPortesManuaisPlataforma() && campoPortesManualPreenchidoPlataforma()
        ? obterPortesManuaisPlataforma()
        : calcularPortesPlataforma(opcao.valor);
    return { regiao, peso, ...opcao, portes };
}

function atualizarVisibilidadeSeguimentoPlataforma() {
    const blocoSeguimento = document.getElementById('plataforma-seguimento-bloco');
    if (!blocoSeguimento) return;
    const metodo = document.getElementById('plataforma-metodo-envio')?.value || '';
    blocoSeguimento.hidden = metodoEnvioEntregaMaoPlataforma(metodo);
}

function atualizarOpcoesEnvioPlataforma() {
    const select = document.getElementById('plataforma-metodo-envio');
    if (!select) return;
    const anterior = select.value;
    const plataforma = obterPlataformaAtual();
    const regiao = document.getElementById('plataforma-pais-envio')?.value || 'portugal';
    const opcoes = obterOpcoesEnvioPlataforma(regiao, calcularPesoPlataforma());
    select.replaceChildren();
    opcoes.forEach(opcao => {
        const option = document.createElement('option');
        option.value = opcao.id;
        option.textContent = `${opcao.nome} - ${formatarEuroWallapop(calcularPortesPlataforma(opcao.valor))} \u20ac`;
        select.appendChild(option);
    });
    let preferido = '';
    if (plataforma === 'OLX' || plataforma === 'Todocoleccion' || plataforma === 'WhatsApp') {
        preferido = opcoes.find(opcao => opcao.id === 'ctt_registado')?.id || '';
    } else {
        preferido = obterOpcaoEnvioPadraoPlataforma(plataforma)?.id || '';
    }
    select.value = opcoes.some(opcao => opcao.id === anterior) ? anterior : (preferido || opcoes[0]?.id || '');
    atualizarVisibilidadeSeguimentoPlataforma();
    atualizarVisibilidadePortesManualPlataforma();
    atualizarResumoPlataforma();
}

function formatarContagemFigurasPlataforma(total) {
    const valor = Math.max(0, Number(total) || 0);
    return `${valor} ${valor === 1 ? 'produto' : 'produtos'}`;
}

function atualizarContagemFigurasPlataforma() {
    const total = calcularTotalFigurasLoteWallapop(wallapopItens);
    const texto = formatarContagemFigurasPlataforma(total);
    const resumo = document.getElementById('plataforma-resumo-figuras');
    const totalOlx = document.getElementById('plataforma-total-figuras');
    if (resumo) resumo.textContent = texto;
    if (totalOlx) totalOlx.textContent = String(total);

    const aviso = document.getElementById('plataforma-edicao');
    if (aviso && !aviso.hidden && encomendaPlataformaEmEdicao) {
        aviso.textContent = `A editar encomenda ${encomendaPlataformaEmEdicao.codigo_encomenda} - ${encomendaPlataformaEmEdicao.origem} \u2022 ${texto}`;
    }
}

function atualizarResumoPlataforma() {
    sincronizarValoresManuaisAutomaticosPlataforma();
    const subtotal = calcularSubtotalPlataforma();
    const envio = obterEnvioPlataforma();
    const portes = envio.portes;
    const total = obterTotalManualPlataforma(subtotal, portes);
    const peso = document.getElementById('plataforma-peso');
    if (peso) peso.textContent = `Peso estimado: ${envio.peso}g`;
    document.getElementById('plataforma-subtotal').textContent = `${formatarEuroWallapop(subtotal)} \u20ac`;
    document.getElementById('plataforma-portes').textContent = `${formatarEuroWallapop(portes)} \u20ac`;
    document.getElementById('plataforma-total').textContent = `${formatarEuroWallapop(total)} \u20ac`;
    atualizarContagemFigurasPlataforma();
}

function atualizarModoPlataforma() {
    const plataforma = obterPlataformaAtual();
    const anuncio = ehPlataformaEstiloAnuncio(plataforma);
    const geraImagens = plataformaGeraImagensFicheiro(plataforma);
    const olx = plataformaFicheiroClienteOlx(plataforma);
    const todocoleccion = plataforma === 'Todocoleccion';
    document.getElementById('label-cliente-plataforma').textContent = 'Nome de utilizador';
    document.getElementById('wallapop-nome-cliente').placeholder = `Nome ou utilizador no ${plataforma}`;
    document.getElementById('plataforma-envio').hidden = false;
    document.getElementById('plataforma-resumo').hidden = true;
    const linhaEnvio = document.getElementById('plataforma-envio-linha');
    const blocoPais = document.getElementById('plataforma-pais-envio-bloco');
    if (linhaEnvio) linhaEnvio.classList.remove('sem-pais');
    if (blocoPais) blocoPais.hidden = false;
    document.getElementById('plataforma-resumo-titulo').textContent = olx
        ? `Ficheiros ${plataforma}`
        : (anuncio ? `An\u00fancio ${plataforma}` : `Ficheiro ${plataforma}`);
    document.getElementById('plataforma-resumo-texto').textContent = olx
        ? 'Ser\u00e3o criados dois TXT e o PNG com as figuras.'
        : (geraImagens
            ? 'Ser\u00e3o criados o PNG com as figuras e o TXT da encomenda.'
            : `Ser\u00e1 criado um TXT interno ${todocoleccion ? 'com quantidade, nome e SKU separados por tabula\u00e7\u00f5es.' : 'da encomenda.'}`);
    document.getElementById('btn-descarregar-wallapop').textContent = 'Exportar';
    atualizarBotaoRegistoPlataforma();
    document.getElementById('plataforma-ajuda-ficheiros').textContent = olx
        ? `Ao gravar, ser\u00e3o criados os dois TXT ${plataforma} e o PNG com as figuras dentro da pasta da encomenda.`
        : (geraImagens
            ? 'Ao gravar, ser\u00e3o criados o PNG com as figuras e o TXT dentro da pasta da encomenda.'
            : 'Ao gravar, escolhe a pasta de destino. Dentro dela ser\u00e1 criada uma pasta com o nome da encomenda.');
    marcarWallapopPorRegistar();
    atualizarOpcoesEnvioPlataforma();
}

function normalizarTextoWallapop(valor) {
    return String(valor || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .replace(/\s+/g, ' ');
}

function distanciaLevenshteinPlataforma(a, b) {
    const primeiro = String(a || '');
    const segundo = String(b || '');
    const linha = Array.from({ length: segundo.length + 1 }, (_, indice) => indice);
    for (let i = 1; i <= primeiro.length; i += 1) {
        let anterior = linha[0];
        linha[0] = i;
        for (let j = 1; j <= segundo.length; j += 1) {
            const guardado = linha[j];
            linha[j] = Math.min(
                linha[j] + 1,
                linha[j - 1] + 1,
                anterior + (primeiro[i - 1] === segundo[j - 1] ? 0 : 1)
            );
            anterior = guardado;
        }
    }
    return linha[segundo.length];
}

const PLATAFORMA_PALAVRAS_ENCHIMENTO = new Set([
    'el', 'la', 'los', 'las', 'lo', 'de', 'del', 'do', 'da', 'dos', 'das', 'o', 'a', 'os', 'as',
    'the', 'of', 'y', 'e', 'and', 'un', 'una', 'unos', 'unas', 'um', 'uma', 'con', 'com', 'para',
    'por', 'en', 'em', 'que', 'es', 'clasico', 'clasica', 'classico', 'classica', 'classic',
    'version', 'versao', 'figura', 'figuras', 'minifigura', 'minifiguras', 'minifigure',
    'minifigures', 'muneco', 'muñeco', 'boneco', 'lego', 'compatible', 'compativel', 'nuevo',
    'nueva', 'novo', 'nova', 'personaje', 'personagem'
]);

function palavrasSignificativasPlataforma(texto) {
    return normalizarTextoWallapop(texto)
        .split(' ')
        .filter(palavra => palavra && !PLATAFORMA_PALAVRAS_ENCHIMENTO.has(palavra));
}

function palavraCorrespondePlataforma(palavra, lista) {
    return lista.some(outra => {
        if (outra === palavra) return true;
        if (palavra.length >= 5 && outra.length >= 5) {
            return distanciaLevenshteinPlataforma(palavra, outra) <= 1;
        }
        return false;
    });
}

function pontuarPalavrasPlataforma(termo, produto) {
    const palavrasTermo = [...new Set(palavrasSignificativasPlataforma(termo))];
    const palavrasNome = [...new Set(palavrasSignificativasPlataforma(produto.nome))];
    if (!palavrasTermo.length || !palavrasNome.length) return 0;
    const extras = [...new Set(palavrasSignificativasPlataforma(
        [produto.tema, produto.serie, produto.categoria, produto.colecao].filter(Boolean).join(' ')
    ))];

    const nomeEncontradas = palavrasNome.filter(palavra => palavraCorrespondePlataforma(palavra, palavrasTermo)).length;
    const coberturaNome = nomeEncontradas / palavrasNome.length;
    const termoNoNome = palavrasTermo.filter(palavra => palavraCorrespondePlataforma(palavra, palavrasNome)).length;
    const termoNosExtras = palavrasTermo.filter(palavra =>
        !palavraCorrespondePlataforma(palavra, palavrasNome) && palavraCorrespondePlataforma(palavra, extras)
    ).length;
    const coberturaTermo = (termoNoNome + termoNosExtras * 0.5) / palavrasTermo.length;

    if (coberturaNome === 1) {
        const nomeMuitoCurto = palavrasNome.length === 1 && palavrasNome[0].length < 4;
        return Math.min(0.97, (nomeMuitoCurto ? 0.6 : 0.8) + coberturaTermo * 0.15);
    }
    const temPalavraForte = palavrasNome.some(palavra =>
        palavra.length >= 4 && palavraCorrespondePlataforma(palavra, palavrasTermo)
    );
    if (!temPalavraForte) return 0;
    return 0.3 + coberturaNome * 0.3 + coberturaTermo * 0.1;
}

function pontuarCorrespondenciaPlataforma(termo, produto) {
    const nome = normalizarTextoWallapop(produto.nome);
    const sku = normalizarTextoWallapop(produto.sku);
    const referencia = normalizarTextoWallapop(produto.referencia);
    if (!termo) return 0;
    if (termo === nome || termo === sku || termo === referencia) return 1;
    const pontuacaoPalavras = pontuarPalavrasPlataforma(termo, produto);

    const distancia = distanciaLevenshteinPlataforma(termo, nome);
    const similaridade = 1 - (distancia / Math.max(termo.length, nome.length, 1));
    const palavrasTermo = new Set(termo.split(' ').filter(Boolean));
    const palavrasNome = new Set(nome.split(' ').filter(Boolean));
    const comuns = [...palavrasTermo].filter(palavra => palavrasNome.has(palavra)).length;
    const cobertura = comuns / Math.max(palavrasTermo.size, palavrasNome.size, 1);
    const contem = nome.includes(termo) || termo.includes(nome) ? 0.9 : 0;
    return Math.max(similaridade, similaridade * 0.72 + cobertura * 0.28, contem, pontuacaoPalavras);
}

const PLATAFORMA_PRECO_LISTA_PADRAO = String.raw`\b\d{1,4}[,.]\d{2}\b(?:\s*(?:€|eur(?:os?)?))?`;

function contarPrecosListaPlataforma(texto) {
    const unico = String(texto || '').replace(/\r?\n/g, ' ');
    const correspondencias = unico.match(new RegExp(PLATAFORMA_PRECO_LISTA_PADRAO, 'gi')) || [];
    return correspondencias.length;
}

function linhaParecePrecoListaPlataforma(texto) {
    const linha = String(texto || '').trim();
    return /^(?:€\s*)?\d{1,4}(?:[,.]\d{1,2})?\s*€?$/i.test(linha)
        || /^\d{1,4}(?:[,.]\d{1,2})?\s*(?:€|eur|euros?)$/i.test(linha)
        || /^\d{1,4}[,.]\d{2}$/.test(linha);
}

function removerPrecoFinalLinhaListaPlataforma(texto) {
    return String(texto || '')
        .trim()
        .replace(new RegExp(String.raw`\s+${PLATAFORMA_PRECO_LISTA_PADRAO}\s*$`, 'i'), '')
        .trim();
}

function dividirLinhaListaProdutosPorSeparadoresPlataforma(texto) {
    const linha = String(texto || '').trim();
    if (!linha) return [];
    const partes = linha
        .split(/\s*(?:[,;|\t]|\u2022)\s*/g)
        .map(parte => parte.trim())
        .filter(Boolean);
    if (partes.length <= 1) return [linha];
    if (partes.every(parte => /[\p{L}\p{N}]/u.test(parte) && !linhaParecePrecoListaPlataforma(parte))) {
        return partes;
    }
    return [linha];
}

function removerTemasParentesesListaPlataforma(texto) {
    return String(texto || '')
        .replace(/\s*\([^)]*\)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

// Opções da Plataformas (sugestões, pesquisas): sem figuras arquivadas que já não têm stock (não se voltam a comprar).
// Arquivadas com stock continuam (ainda há para vender); as não arquivadas aparecem sempre, mesmo com stock 0.
// A lista base (wallapopProdutos) fica completa para as encomendas antigas continuarem a mostrar os produtos.
function produtoDisponivelOpcoesPlataforma(produto) {
    const arquivado = produto?.arquivado === true || String(produto?.arquivado).toLowerCase() === 'true';
    if (!arquivado) return true;
    if (produto?.stock === null || produto?.stock === undefined || produto?.stock === '') return true;
    return Number(produto.stock) > 0;
}

function obterProdutosOpcoesPlataforma() {
    return wallapopProdutos.filter(produtoDisponivelOpcoesPlataforma);
}

function obterOcorrenciasNomesProdutosListaPlataforma(texto) {
    const normalizado = normalizarTextoWallapop(removerTemasParentesesListaPlataforma(texto) || texto);
    if (!normalizado || !wallapopProdutos.length) return [];

    const nomes = new Map();
    obterProdutosOpcoesPlataforma().forEach(produto => {
        const nome = String(produto.nome || '').trim();
        const chave = normalizarTextoWallapop(nome);
        if (chave.length < 3 || !/[a-z0-9]/.test(chave) || nomes.has(chave)) return;
        nomes.set(chave, nome);
    });

    const ocorrencias = [];
    nomes.forEach((nome, chave) => {
        let inicio = normalizado.indexOf(chave);
        while (inicio !== -1) {
            const fim = inicio + chave.length;
            const limiteInicio = inicio === 0 || normalizado[inicio - 1] === ' ';
            const limiteFim = fim === normalizado.length || normalizado[fim] === ' ';
            if (limiteInicio && limiteFim) {
                ocorrencias.push({ inicio, fim, nome, tamanho: chave.length });
            }
            inicio = normalizado.indexOf(chave, inicio + 1);
        }
    });

    return ocorrencias
        .sort((a, b) => b.tamanho - a.tamanho || a.inicio - b.inicio)
        .reduce((selecionadas, ocorrencia) => {
            const sobreposta = selecionadas.some(item => ocorrencia.inicio < item.fim && ocorrencia.fim > item.inicio);
            if (!sobreposta) selecionadas.push(ocorrencia);
            return selecionadas;
        }, [])
        .sort((a, b) => a.inicio - b.inicio);
}

function extrairNomesProdutosConhecidosListaPlataforma(texto) {
    const ocorrencias = obterOcorrenciasNomesProdutosListaPlataforma(texto);
    if (ocorrencias.length < 2) return [];
    return ocorrencias.map(item => item.nome);
}

function limparTextoProdutoListaPlataforma(texto) {
    let limpo = String(texto || '').trim();
    if (!limpo) return '';

    limpo = limpo
        .replace(new RegExp(PLATAFORMA_PRECO_LISTA_PADRAO, 'gi'), ' ')
        .replace(/^(?:\([^)]+\)\s*)+/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    return limpo;
}

function normalizarNomeClienteListaPlataforma(texto) {
    let nome = String(texto || '').trim();
    if (!nome) return '';

    nome = nome
        .replace(/^(?:product|produto)\s+/i, '')
        .replace(/^(?:y\s+)?(?:el|la|los|las|un|una|unos|unas)\s+/i, '')
        .replace(/\brd[\s-]*d2\b/gi, 'r2-d2')
        .replace(/\br2\s*d2\b/gi, 'r2-d2')
        .replace(/\bc[\s-]*3[\s-]*po\b/gi, 'c-3po')
        .replace(/\s+/g, ' ')
        .trim();

    return nome;
}

function obterChaveTextoListaPlataforma(texto) {
    const limpo = limparTextoProdutoListaPlataforma(texto);
    if (!limpo) return '';

    const semParenteses = removerTemasParentesesListaPlataforma(limpo);

    return normalizarTextoWallapop(semParenteses || limpo);
}

function preprocessarLinhasListaProdutosPlataforma(linhas) {
    const resultado = [];

    linhas.forEach(bruta => {
        let linha = String(bruta || '').trim();
        if (!linha) return;
        if (linhaParecePrecoListaPlataforma(linha)) return;

        linha = removerPrecoFinalLinhaListaPlataforma(linha);
        if (!linha || linhaParecePrecoListaPlataforma(linha)) return;

        dividirLinhaListaProdutosPorSeparadoresPlataforma(linha).forEach(segmento => {
            const nomesConhecidos = extrairNomesProdutosConhecidosListaPlataforma(segmento);
            const candidatos = nomesConhecidos.length ? nomesConhecidos : [segmento];
            candidatos.forEach(candidato => {
                const limpo = removerPrecoFinalLinhaListaPlataforma(candidato);
                if (limpo && !linhaParecePrecoListaPlataforma(limpo)) resultado.push(limpo);
            });
        });
    });

    return resultado;
}

function listaPareceCompactaPlataforma(texto) {
    const linhas = String(texto || '').split(/\r?\n/).map(linha => linha.trim()).filter(Boolean);
    const unico = linhas.join(' ');
    const precos = contarPrecosListaPlataforma(unico);
    if (precos >= 2 && linhas.length === 1) return true;
    if (!precos) return linhas.length <= 1 && unico.length > 120;
    if (linhas.length <= 1) return precos >= 1;
    if (precos >= 2 && linhas.length < precos) return true;
    return (unico.length / Math.max(precos, 1)) > 35 && precos >= 2;
}

function dividirTextoPorPrecosListaPlataforma(texto) {
    const normalizado = String(texto || '').replace(/\s+/g, ' ').trim();
    if (!normalizado) return [];

    const regex = new RegExp(PLATAFORMA_PRECO_LISTA_PADRAO, 'gi');
    const blocos = [];
    let ultimoIndice = 0;
    let correspondencia = regex.exec(normalizado);

    while (correspondencia) {
        const bloco = normalizado.slice(ultimoIndice, correspondencia.index).trim();
        if (bloco) blocos.push(bloco);
        ultimoIndice = correspondencia.index + correspondencia[0].length;
        correspondencia = regex.exec(normalizado);
    }

    const resto = normalizado.slice(ultimoIndice).trim();
    if (resto) blocos.push(resto);
    return blocos;
}

function extrairNomeBlocoListaPlataforma(bloco) {
    let texto = String(bloco || '').replace(/\s+/g, ' ').trim();
    if (!texto) return '';

    const repetido = texto.match(/^(.*?)(?:\s+([A-Z]{1,6}\d{2,}))?\s+\1(?:\s+\2)?\s*$/i);
    if (repetido) texto = repetido[1].trim();

    texto = texto.replace(/\s+[A-Z]{1,6}\d{2,}\s*$/i, '').trim();
    texto = normalizarNomeClienteListaPlataforma(limparTextoProdutoListaPlataforma(texto));
    return texto;
}

function expandirTextoParaLinhasListaPlataforma(texto) {
    const bruto = String(texto || '').replace(/-+\s*$/g, '').trim();
    if (!bruto) return [];

    if (!listaPareceCompactaPlataforma(bruto)) {
        return bruto.split(/\r?\n/).map(linha => linha.trim()).filter(Boolean);
    }

    const unico = bruto.split(/\r?\n/).map(linha => linha.trim()).filter(Boolean).join(' ');
    return dividirTextoPorPrecosListaPlataforma(unico)
        .map(extrairNomeBlocoListaPlataforma)
        .filter(Boolean);
}

function obterTermosPesquisaLinhaPlataforma(texto) {
    const original = normalizarNomeClienteListaPlataforma(String(texto || '').trim());
    if (!original) return [];

    const termos = new Set();
    termos.add(normalizarTextoWallapop(original));

    const semParenteses = original
        ? removerTemasParentesesListaPlataforma(original)
        : '';
    if (semParenteses) termos.add(normalizarTextoWallapop(semParenteses));

    const codigoFinal = original.match(/\b([A-Za-z]{1,6}\d{2,})\s*$/);
    if (codigoFinal) termos.add(normalizarTextoWallapop(codigoFinal[1]));

    return [...termos].filter(Boolean);
}

function obterCandidatosLinhaListaPlataforma(textoOriginal) {
    const termos = obterTermosPesquisaLinhaPlataforma(textoOriginal);
    const mapa = new Map();

    const fracos = new Map();
    const produtosOpcoes = obterProdutosOpcoesPlataforma();
    termos.forEach(termo => {
        produtosOpcoes.forEach(produto => {
            const pontuacao = pontuarCorrespondenciaPlataforma(termo, produto);
            const id = String(produto.id);
            if (pontuacao < 0.48) {
                if (pontuacao <= 0.2) return;
                const fraco = fracos.get(id);
                if (!fraco || pontuacao > fraco.pontuacao) fracos.set(id, { produto, pontuacao, fraca: true });
                return;
            }
            const existente = mapa.get(id);
            if (!existente || pontuacao > existente.pontuacao) {
                mapa.set(id, { produto, pontuacao });
            }
        });
    });

    if (!mapa.size) {
        return [...fracos.values()]
            .sort(compararCandidatosListaPlataforma)
            .slice(0, 5);
    }

    return [...mapa.values()]
        .sort(compararCandidatosListaPlataforma)
        .slice(0, 8);
}

function textoVazioCandidatosListaPlataforma(candidatos) {
    if (!candidatos?.length) return 'Nenhuma correspond\u00eancia encontrada';
    if (candidatos.every(candidato => candidato.fraca)) return 'Sugest\u00f5es fracas \u2014 escolhe o produto';
    return 'Ignorar / escolher produto';
}

function compararCandidatosListaPlataforma(a, b) {
    const diferencaPontuacao = b.pontuacao - a.pontuacao;
    if (Math.abs(diferencaPontuacao) > 0.0001) return diferencaPontuacao;

    const nomeA = normalizarTextoWallapop(a?.produto?.nome);
    const nomeB = normalizarTextoWallapop(b?.produto?.nome);
    if (nomeA && nomeA === nomeB) {
        const stockA = Number(a?.produto?.stock || 0);
        const stockB = Number(b?.produto?.stock || 0);
        const stockPositivoA = stockA > 0 ? 1 : 0;
        const stockPositivoB = stockB > 0 ? 1 : 0;
        if (stockPositivoA !== stockPositivoB) return stockPositivoB - stockPositivoA;
        if (stockA !== stockB) return stockB - stockA;
    }

    return String(a?.produto?.nome || '').localeCompare(String(b?.produto?.nome || ''), 'pt');
}

function resumirAnaliseListaPlataforma(linhas) {
    const figuras = (linhas || []).reduce((total, linha) => total + Math.max(1, Number(linha.quantidade) || 1), 0);
    const exatas = linhas.filter(linha => linha.estado === 'exata').length;
    const sugeridas = linhas.filter(linha => linha.estado === 'sugerida').length;
    const rever = linhas.filter(linha => linha.estado === 'rever').length;
    return { figuras, exatas, sugeridas, rever, produtos: linhas.length };
}

function obterChaveLinhaListaPlataforma(linha) {
    const chaveTexto = obterChaveTextoListaPlataforma(linha.original);
    return linha.produtoId
        ? `id:${linha.produtoId}`
        : (chaveTexto ? `txt:${chaveTexto}` : `linha:${linha.indice}`);
}

function obterNomeLinhaListaPlataforma(linha) {
    if (linha.produtoId) {
        const produto = wallapopProdutos.find(item => String(item.id) === String(linha.produtoId));
        if (produto?.nome) return String(produto.nome).trim();
        const candidato = linha.candidatos?.find(item => String(item.produto?.id) === String(linha.produtoId));
        if (candidato?.produto?.nome) return String(candidato.produto.nome).trim();
    }
    return String(linha.original || '').trim();
}

function coletarFigurasRepetidasListaPlataforma(linhas) {
    const contagens = new Map();
    (linhas || []).forEach(linha => {
        const chave = obterChaveLinhaListaPlataforma(linha);
        const atual = contagens.get(chave) || { nome: '', vezes: 0 };
        atual.vezes += 1;
        const nome = obterNomeLinhaListaPlataforma(linha);
        if (nome) atual.nome = nome;
        contagens.set(chave, atual);
    });
    return [...contagens.values()]
        .filter(item => item.vezes > 1 && item.nome)
        .map(item => item.nome);
}

function acumularFigurasRepetidasListaPlataforma(nomes) {
    (nomes || []).forEach(nome => {
        const limpo = String(nome || '').trim();
        if (!limpo) return;
        if (!plataformaFigurasRepetidasEncomenda.some(item => normalizarTextoWallapop(item) === normalizarTextoWallapop(limpo))) {
            plataformaFigurasRepetidasEncomenda.push(limpo);
        }
    });
}

function limparFigurasRepetidasListaPlataforma() {
    plataformaFigurasRepetidasUltimaAnalise = [];
    plataformaFigurasRepetidasEncomenda = [];
}

function obterFigurasRepetidasParaFicheirosPlataforma() {
    const guardadas = obterEncomendaGravadaFicheirosPlataforma()?.figuras_repetidas;
    if (Array.isArray(guardadas) && guardadas.length) {
        return guardadas.map(nome => String(nome || '').trim()).filter(Boolean);
    }
    return [...plataformaFigurasRepetidasEncomenda];
}

function formatarLinhaFigurasRepetidasTxtPlataforma() {
    const nomes = obterFigurasRepetidasParaFicheirosPlataforma();
    if (!nomes.length) return '';
    return `Figuras repetidas (contabilizadas 1 unidade): ${nomes.join('; ')}`;
}

function anexarFigurasRepetidasAoTextoPlataforma(linhas) {
    const nota = formatarLinhaFigurasRepetidasTxtPlataforma();
    if (!nota) return linhas;
    const resultado = [...linhas];
    if (resultado.length && String(resultado[resultado.length - 1] || '').trim()) {
        resultado.push('');
    }
    resultado.push(nota);
    return resultado;
}

function deduplicarLinhasListaPlataforma(linhas) {
    const mapa = new Map();
    const ordem = [];

    linhas.forEach(linha => {
        const chave = obterChaveLinhaListaPlataforma(linha);
        if (mapa.has(chave)) return;
        mapa.set(chave, linha);
        ordem.push(chave);
    });

    return ordem.map(chave => mapa.get(chave));
}

function obterRotuloEstadoLinhaListaPlataforma(linha) {
    if (linha.estado === 'exata') return 'Correspond\u00eancia exata';
    if (linha.estado === 'sugerida') return 'Corre\u00e7\u00e3o sugerida';
    return 'Escolha necess\u00e1ria';
}

function formatarPreviaListaPlataforma(resumo) {
    return [
        `${resumo.produtos} produtos`,
        `${resumo.figuras} figuras`,
        `${resumo.exatas + resumo.sugeridas} reconhecidos`,
        `${resumo.rever} a rever`
    ].join(' | ');
}

function linhaProdutosTemQuantidadeExplicitaPlataforma(texto) {
    const linha = String(texto || '').trim().replace(/^[\s\-*\u2022]+/, '');
    return /^\d+\s*(?:x|un(?:id(?:ades?)?)?\.?)\s+.+$/i.test(linha)
        || /^.+?\s+[xX]\s*\d+$/.test(linha);
}

function obterNumeroListaProdutosPlataforma(texto) {
    const linha = String(texto || '').trim().replace(/^[\s\-*\u2022]+/, '');
    if (linhaProdutosTemQuantidadeExplicitaPlataforma(linha)) return null;
    const correspondencia = linha.match(/^(\d+)(?:[.)-]|\s+)\s*(.+)$/);
    if (!correspondencia || !correspondencia[2]?.trim()) return null;
    return Number(correspondencia[1]);
}

function listaProdutosPareceNumeradaPlataforma(linhas) {
    const numeros = linhas
        .map(obterNumeroListaProdutosPlataforma)
        .filter(numero => Number.isInteger(numero));
    if (numeros.length < 2) return false;
    return numeros.every((numero, indice) => numero === indice + 1);
}

function interpretarLinhaProdutosPlataforma(linha, indice, opcoes = {}) {
    let texto = String(linha || '').trim().replace(/^[\s\-*\u2022]+/, '');
    if (!texto) return null;
    let quantidade = 1;
    const inicio = texto.match(/^(\d+)\s*(?:x|un(?:id(?:ades?)?)?\.?|-)??\s+(.+)$/i);
    const fim = texto.match(/^(.+?)\s+[xX]\s*(\d+)$/);
    if (opcoes.ignorarNumeracao && !linhaProdutosTemQuantidadeExplicitaPlataforma(texto)) {
        const numerada = texto.match(/^(\d+)(?:[.)-]|\s+)\s*(.+)$/);
        if (numerada) texto = numerada[2].trim();
    } else if (inicio) {
        quantidade = Math.max(1, Number(inicio[1]) || 1);
        texto = inicio[2].trim();
    } else if (fim) {
        texto = fim[1].trim();
        quantidade = Math.max(1, Number(fim[2]) || 1);
    }
    // Títulos encurtados (ex. "British Imperial Soldier...") são tratados como início do nome.
    const truncado = /(?:\.{3}|\u2026)\s*$/.test(texto);
    if (truncado) texto = texto.replace(/\s*(?:\.{3}|\u2026)\s*$/, '');
    texto = limparTextoProdutoListaPlataforma(texto);
    texto = normalizarNomeClienteListaPlataforma(texto);
    if (!texto) return null;
    return truncado ? { indice, original: texto, quantidade, truncado: true } : { indice, original: texto, quantidade };
}

// Nome cortado com "...": procura produtos cujo nome começa pelo texto recebido.
// Um só produto -> fica escolhido e passa a mostrar o nome completo. Vários -> ficam no topo para escolher.
function analisarLinhaTruncadaListaPlataforma(linha) {
    const prefixo = normalizarTextoWallapop(linha.original);
    if (!prefixo) return null;
    const comecam = obterProdutosOpcoesPlataforma().filter(produto => {
        const nome = normalizarTextoWallapop(produto.nome);
        return nome.startsWith(prefixo) && nome !== prefixo;
    });
    const outros = obterCandidatosLinhaListaPlataforma(linha.original)
        .filter(candidato => !comecam.some(produto => String(produto.id) === String(candidato.produto.id)));
    if (!comecam.length) {
        return {
            ...linha,
            original: `${linha.original}...`,
            candidatos: outros,
            produtoId: '',
            estado: 'rever'
        };
    }
    const candidatos = [
        ...comecam.map(produto => ({ produto, pontuacao: 0.99 })).sort(compararCandidatosListaPlataforma),
        ...outros
    ].slice(0, 8);
    if (comecam.length === 1) {
        return {
            ...linha,
            original: String(comecam[0].nome || linha.original),
            candidatos,
            produtoId: String(comecam[0].id),
            estado: 'sugerida'
        };
    }
    return {
        ...linha,
        original: `${linha.original}...`,
        candidatos,
        produtoId: '',
        estado: 'rever'
    };
}

function analisarListaProdutosPlataforma(texto) {
    const linhasOriginais = preprocessarLinhasListaProdutosPlataforma(
        expandirTextoParaLinhasListaPlataforma(texto)
    );
    const ignorarNumeracao = listaProdutosPareceNumeradaPlataforma(linhasOriginais);
    const linhasInterpretadas = linhasOriginais
        .map((linha, indice) => interpretarLinhaProdutosPlataforma(linha, indice, { ignorarNumeracao }))
        .filter(Boolean);

    const linhasAnalisadas = linhasInterpretadas.map(linha => {
        if (linha.truncado) {
            const resultado = analisarLinhaTruncadaListaPlataforma(linha);
            if (resultado) return resultado;
        }
        const candidatos = obterCandidatosLinhaListaPlataforma(linha.original);
        const melhor = candidatos[0];
        const segundo = candidatos[1];
        const exata = !melhor?.fraca && melhor?.pontuacao === 1;
        const segura = Boolean(melhor && !melhor.fraca && melhor.pontuacao >= 0.78
            && (!segundo || melhor.pontuacao - segundo.pontuacao >= 0.045));
        return {
            ...linha,
            candidatos,
            produtoId: exata || segura ? String(melhor.produto.id) : '',
            estado: exata ? 'exata' : (segura ? 'sugerida' : 'rever')
        };
    });

    plataformaFigurasRepetidasUltimaAnalise = coletarFigurasRepetidasListaPlataforma(linhasAnalisadas);
    return deduplicarLinhasListaPlataforma(linhasAnalisadas);
}

function textoOpcaoProdutoPlataforma(produto) {
    const stock = Number.isFinite(Number(produto.stock)) ? Number(produto.stock) : 0;
    return `${produto.nome} (Ref. ${produto.referencia || '-'} | Stock: ${stock})`;
}

function buscarProdutosCatalogoPlataforma(termo, limite = 30) {
    const pesquisa = normalizarTextoWallapop(termo);
    if (!pesquisa) return [];
    return obterProdutosOpcoesPlataforma()
        .map(produto => {
            const nome = normalizarTextoWallapop(produto.nome);
            const sku = normalizarTextoWallapop(produto.sku);
            const referencia = normalizarTextoWallapop(produto.referencia);
            const tema = normalizarTextoWallapop(produto.tema);
            const subtema = normalizarTextoWallapop(produto.subtema);
            const textoCompleto = [nome, sku, referencia, tema, subtema].filter(Boolean).join(' ');
            let prioridade = 0;
            if (sku === pesquisa || referencia === pesquisa) prioridade = 1;
            else if (nome === pesquisa) prioridade = 0.98;
            else if (nome.includes(pesquisa) || pesquisa.includes(nome)) prioridade = 0.92;
            else if (textoCompleto.includes(pesquisa)) prioridade = 0.84;
            else prioridade = pontuarCorrespondenciaPlataforma(pesquisa, produto) * 0.72;
            return { produto, prioridade };
        })
        .filter(item => item.prioridade >= 0.35)
        .sort((a, b) => b.prioridade - a.prioridade || String(a.produto.nome).localeCompare(String(b.produto.nome), 'pt'))
        .slice(0, limite)
        .map(item => item.produto);
}

function preencherSelectProdutosPlataforma(select, produtos, textoVazio, produtoIdSelecionado = '') {
    select.replaceChildren();
    const vazio = document.createElement('option');
    vazio.value = '';
    vazio.textContent = textoVazio;
    select.appendChild(vazio);

    produtos.forEach(produto => {
        const option = document.createElement('option');
        option.value = String(produto.id);
        option.textContent = textoOpcaoProdutoPlataforma(produto);
        select.appendChild(option);
    });
    select.value = produtoIdSelecionado;
}

function fecharRevisaoListaProdutosPlataforma() {
    document.getElementById('plataforma-revisao-lista')?.remove();
    document.body.classList.remove('plataforma-modal-aberto');
    plataformaNotasRevisaoRascunho = plataformaNotasAnuncioAtual;
}

async function aplicarSelecoesListaProdutosPlataforma(selecoes) {
    if (!selecoes.length) return 0;

    const agrupadas = new Map();
    selecoes.forEach(item => agrupadas.set(item.produtoId, (agrupadas.get(item.produtoId) || 0) + item.quantidade));

    let adicionados = 0;
    for (const [produtoId, quantidade] of agrupadas.entries()) {
        const produto = wallapopProdutos.find(item => String(item.id) === String(produtoId));
        if (!produto) continue;
        const existente = wallapopItens.find(item => String(item.id) === String(produtoId));
        const quantidadeTotal = (existente ? Number(existente.quantidade || 0) : 0) + quantidade;
        if (!(await confirmarStockNegativoPlataforma(produto, quantidadeTotal))) continue;
        if (existente) existente.quantidade = quantidadeTotal;
        else wallapopItens.push({ ...produto, quantidade });
        adicionados += quantidade;
    }

    if (!adicionados) return 0;
    acumularFigurasRepetidasListaPlataforma(plataformaFigurasRepetidasUltimaAnalise);
    guardarItensWallapop();
    marcarWallapopPorRegistar();
    renderizarSelecionadosWallapop();
    renderizarFolhaWallapop();
    document.getElementById('plataforma-lista-produtos').value = '';
    fecharRevisaoListaProdutosPlataforma();
    atualizarPreviaListaProdutosPlataforma();
    return adicionados;
}

async function adicionarListaRevistaPlataforma(linhas, modal) {
    const selecoes = [...modal.querySelectorAll('[data-linha-lista]')].map((linha, indice) => ({
        produtoId: linha.querySelector('select').value,
        quantidade: linhas[indice].quantidade
    })).filter(item => item.produtoId);
    const notas = (modal.querySelector('#plataforma-lista-notas')?.value || plataformaNotasRevisaoRascunho || '').trim();

    if (!selecoes.length) {
        modal.querySelector('.plataforma-lista-aviso').textContent = 'Seleciona pelo menos um produto.';
        return;
    }

    atualizarNotasAnuncioPlataforma(notas);
    fecharRevisaoListaProdutosPlataforma();
    const adicionados = await aplicarSelecoesListaProdutosPlataforma(selecoes);
    if (!adicionados) return;
    definirStatusWallapop(`${adicionados} figura(s) adicionada(s) a partir da lista.`);
}

function sincronizarCamposNotasAnuncioPlataforma() {
    const valor = plataformaNotasAnuncioAtual || '';
    const campos = [
        document.getElementById('plataforma-notas-anuncio'),
        document.getElementById('plataforma-lista-notas')
    ].filter(Boolean);
    campos.forEach(campo => {
        if (campo.value !== valor) campo.value = valor;
    });
}

function atualizarNotasAnuncioPlataforma(valor) {
    plataformaNotasAnuncioAtual = String(valor || '');
    plataformaNotasRevisaoRascunho = plataformaNotasAnuncioAtual;
    guardarNotasAnuncioPlataforma();
    sincronizarCamposNotasAnuncioPlataforma();
}

function limparNotasAnuncioPlataforma() {
    atualizarNotasAnuncioPlataforma('');
}

function obterNotasAnuncioParaFicheirosPlataforma() {
    return (plataformaNotasAnuncioAtual || obterEncomendaGravadaFicheirosPlataforma()?.notas_anuncio || '').trim();
}

function criarTextoNotasAnuncioPlataforma() {
    const notas = obterNotasAnuncioParaFicheirosPlataforma();
    if (!notas) return '';
    const nomeCliente = obterNomeClienteParaCabecalhoTxt() || obterNomeClientePlataforma() || 'Cliente';
    return '\ufeff' + [nomeCliente, '', notas].join('\r\n');
}

async function adicionarListaAnalisadaPlataforma(linhas) {
    const selecoes = linhas
        .filter(linha => linha.produtoId)
        .map(linha => ({ produtoId: linha.produtoId, quantidade: linha.quantidade }));
    return aplicarSelecoesListaProdutosPlataforma(selecoes);
}

function atualizarBotaoAnalisarListaPlataforma() {
    const textarea = document.getElementById('plataforma-lista-produtos');
    const botao = document.getElementById('btn-analisar-lista-produtos');
    if (botao) botao.disabled = !String(textarea?.value || '').trim();
}

function atualizarPreviaListaProdutosPlataforma() {
    const textarea = document.getElementById('plataforma-lista-produtos');
    const previa = document.getElementById('plataforma-lista-previa');
    atualizarBotaoAnalisarListaPlataforma();
    if (!textarea || !previa) return;

    const texto = textarea.value;
    if (!texto.trim()) {
        previa.hidden = true;
        previa.textContent = '';
        return;
    }

    const linhas = analisarListaProdutosPlataforma(texto);
    if (!linhas.length) {
        previa.hidden = false;
        previa.textContent = 'Nenhum produto detetado. Verifica se a lista tem nomes ou refer\u00eancias v\u00e1lidas.';
        return;
    }

    const resumo = resumirAnaliseListaPlataforma(linhas);
    previa.hidden = false;
    previa.textContent = formatarPreviaListaPlataforma(resumo);
}

let plataformaNotasRevisaoRascunho = plataformaNotasAnuncioAtual;

function abrirRevisaoListaProdutosPlataforma() {
    const texto = document.getElementById('plataforma-lista-produtos').value;
    if (texto.length > PLATAFORMA_LISTA_MAX_CARACTERES) {
        definirStatusWallapop(`A lista é demasiado grande. Limite: ${PLATAFORMA_LISTA_MAX_CARACTERES.toLocaleString('pt-PT')} caracteres.`, true);
        return;
    }
    const totalLinhas = texto.split(/\r?\n/).filter(linha => linha.trim()).length;
    if (totalLinhas > PLATAFORMA_LISTA_MAX_LINHAS) {
        definirStatusWallapop(`A lista tem demasiadas linhas. Limite: ${PLATAFORMA_LISTA_MAX_LINHAS} figuras por colagem.`, true);
        return;
    }
    const linhas = analisarListaProdutosPlataforma(texto);
    if (!linhas.length) {
        definirStatusWallapop('Cola primeiro uma lista com uma figura por linha.', true);
        return;
    }

    const resumo = resumirAnaliseListaPlataforma(linhas);

    fecharRevisaoListaProdutosPlataforma();
    const modal = document.createElement('div');
    modal.id = 'plataforma-revisao-lista';
    modal.className = 'plataforma-lista-modal';
    const dialogo = document.createElement('div');
    dialogo.className = 'plataforma-lista-dialogo';
    const topo = document.createElement('div');
    topo.className = 'plataforma-lista-topo';
    const titulo = document.createElement('h2');
    titulo.textContent = 'Rever produtos da lista';
    const fechar = document.createElement('button');
    fechar.type = 'button';
    fechar.className = 'wallapop-botao plataforma-lista-fechar';
    fechar.textContent = 'Fechar';
    fechar.title = 'Fechar';
    fechar.onclick = fecharRevisaoListaProdutosPlataforma;
    topo.append(titulo, fechar);

    const explicacao = document.createElement('p');
    explicacao.textContent = 'Confirma sempre as correspond\u00eancias antes de adicionar. Nada entra na encomenda at\u00e9 confirmares.';
    const resumoEl = document.createElement('p');
    resumoEl.className = 'plataforma-lista-resumo';
    resumoEl.textContent = formatarPreviaListaPlataforma(resumo);

    const notasBloco = document.createElement('div');
    notasBloco.className = 'plataforma-lista-notas-bloco';
    const notasLabel = document.createElement('label');
    notasLabel.setAttribute('for', 'plataforma-lista-notas');
    notasLabel.textContent = 'Notas da encomenda';
    const notasArea = document.createElement('textarea');
    notasArea.id = 'plataforma-lista-notas';
    notasArea.rows = 2;
    notasArea.placeholder = 'Apontamentos enquanto revês esta lista (não entra na encomenda)...';
    notasArea.value = plataformaNotasAnuncioAtual || plataformaNotasRevisaoRascunho;
    notasArea.addEventListener('input', () => {
        atualizarNotasAnuncioPlataforma(notasArea.value);
    });
    notasBloco.append(notasLabel, notasArea);

    const lista = document.createElement('div');
    lista.className = 'plataforma-lista-revisao';

    linhas.forEach(linha => {
        const item = document.createElement('div');
        item.className = `plataforma-lista-linha estado-${linha.estado}`;
        item.dataset.linhaLista = String(linha.indice);
        const original = document.createElement('div');
        original.className = 'plataforma-lista-original';
        const quantidade = document.createElement('strong');
        quantidade.textContent = `${linha.quantidade}x`;
        const nome = document.createElement('span');
        nome.textContent = linha.original;
        const estado = document.createElement('small');
        estado.textContent = obterRotuloEstadoLinhaListaPlataforma(linha);
        original.append(quantidade, nome, estado);

        const select = document.createElement('select');
        select.setAttribute('aria-label', `Produto correspondente a ${linha.original}`);
        const vazio = document.createElement('option');
        vazio.value = '';
        vazio.textContent = textoVazioCandidatosListaPlataforma(linha.candidatos);
        select.appendChild(vazio);
        linha.candidatos.forEach(candidato => {
            const option = document.createElement('option');
            option.value = String(candidato.produto.id);
            option.textContent = textoOpcaoProdutoPlataforma(candidato.produto);
            select.appendChild(option);
        });
        select.value = linha.produtoId;
        // Miniatura do produto escolhido, para confirmar a figura de relance.
        const miniatura = document.createElement('img');
        miniatura.className = 'plataforma-lista-miniatura';
        miniatura.alt = '';
        miniatura.loading = 'lazy';
        miniatura.onerror = () => {
            if (miniatura.src !== WALLAPOP_SEM_IMAGEM) miniatura.src = WALLAPOP_SEM_IMAGEM;
        };
        const atualizarMiniaturaLinha = (produtoSelecionado) => {
            miniatura.classList.toggle('vazia', !produtoSelecionado);
            if (!produtoSelecionado) {
                miniatura.removeAttribute('src');
                miniatura.alt = '';
                miniatura.title = '';
                return;
            }
            const origem = otimizarImagemWallapop(obterImagemWallapop(produtoSelecionado), 120) || WALLAPOP_SEM_IMAGEM;
            if (miniatura.getAttribute('src') !== origem) miniatura.src = origem;
            miniatura.alt = produtoSelecionado.nome || '';
            miniatura.title = produtoSelecionado.nome || '';
        };
        const atualizarAvisoStockLinha = () => {
            item.querySelector('.plataforma-aviso-stock-linha')?.remove();
            const produtoSelecionado = wallapopProdutos.find(produto => String(produto.id) === String(select.value));
            atualizarMiniaturaLinha(produtoSelecionado);
            const disponivel = obterStockDisponivelPlataforma(produtoSelecionado);
            const pedidas = Math.max(1, Number(linha.quantidade) || 1);
            if (!produtoSelecionado || disponivel === null || disponivel >= pedidas) return;
            const avisoStock = document.createElement('div');
            avisoStock.className = 'plataforma-aviso-stock-linha';
            const texto = document.createElement('span');
            texto.textContent = disponivel > 0
                ? `Stock insuficiente: pedidas ${pedidas}, há ${disponivel}`
                : 'Sem stock para este cliente';
            const botoesStock = document.createElement('div');
            botoesStock.className = 'plataforma-aviso-stock-botoes';
            botoesStock.append(
                criarBotaoAvisoStockPlataforma(produtoSelecionado, `Pedido na análise da lista: ${linha.original}`),
                criarBotaoFaltaNasNotasPlataforma(produtoSelecionado, notasArea)
            );
            const caminho = document.createElement('div');
            caminho.className = 'plataforma-aviso-stock-caminho';
            caminho.textContent = 'A ver encomendas a fornecedores...';
            avisoStock.append(texto, botoesStock, caminho);
            item.appendChild(avisoStock);
            preencherEncomendasACaminhoPlataforma(caminho, produtoSelecionado);
        };
        select.onchange = () => {
            item.classList.toggle('estado-rever', !select.value);
            atualizarAvisoStockLinha();
        };

        const seletorArea = document.createElement('div');
        seletorArea.className = 'plataforma-lista-seletor';
        const pesquisaManual = document.createElement('input');
        pesquisaManual.type = 'search';
        pesquisaManual.className = 'plataforma-lista-pesquisa';
        pesquisaManual.placeholder = 'Procurar no catalogo completo';
        pesquisaManual.setAttribute('aria-label', `Procurar produto para ${linha.original}`);
        let pesquisaTimer = null;
        pesquisaManual.addEventListener('input', () => {
            clearTimeout(pesquisaTimer);
            pesquisaTimer = setTimeout(() => {
                const termo = pesquisaManual.value.trim();
                if (!termo) {
                    preencherSelectProdutosPlataforma(
                        select,
                        linha.candidatos.map(candidato => candidato.produto),
                        textoVazioCandidatosListaPlataforma(linha.candidatos),
                        select.value
                    );
                    item.classList.toggle('estado-rever', !select.value);
                    atualizarAvisoStockLinha();
                    return;
                }
                const resultados = buscarProdutosCatalogoPlataforma(termo);
                preencherSelectProdutosPlataforma(
                    select,
                    resultados,
                    resultados.length ? 'Ignorar / escolher produto' : 'Nenhum produto encontrado no catalogo',
                    resultados.some(produto => String(produto.id) === String(select.value)) ? select.value : ''
                );
                item.classList.toggle('estado-rever', !select.value);
                atualizarAvisoStockLinha();
            }, 120);
        });
        seletorArea.append(miniatura, select, pesquisaManual);
        item.append(original, seletorArea);
        atualizarAvisoStockLinha();
        lista.appendChild(item);
    });

    const aviso = document.createElement('p');
    aviso.className = 'plataforma-lista-aviso';
    const acoes = document.createElement('div');
    acoes.className = 'plataforma-lista-acoes';
    const cancelar = document.createElement('button');
    cancelar.type = 'button';
    cancelar.className = 'wallapop-botao';
    cancelar.textContent = 'Fechar';
    cancelar.onclick = fecharRevisaoListaProdutosPlataforma;
    const adicionar = document.createElement('button');
    adicionar.type = 'button';
    adicionar.className = 'wallapop-botao wallapop-botao-destaque';
    adicionar.textContent = 'Adicionar produtos selecionados';
    adicionar.onclick = () => adicionarListaRevistaPlataforma(linhas, modal);
    acoes.append(cancelar, adicionar);
    dialogo.append(topo, explicacao, resumoEl, notasBloco, lista, aviso, acoes);
    modal.appendChild(dialogo);
    ligarFechoModalPorFundo(modal, fecharRevisaoListaProdutosPlataforma);
    document.body.appendChild(modal);
    document.body.classList.add('plataforma-modal-aberto');
}

function obterImagemWallapop(produto = {}) {
    let imagens = produto.imagens;
    if (typeof imagens === 'string') {
        try {
            imagens = JSON.parse(imagens);
        } catch (_) {
            imagens = imagens.split(',').map(item => item.trim());
        }
    }
    const url = Array.isArray(imagens) ? imagens.find(Boolean) : '';
    return url || WALLAPOP_SEM_IMAGEM;
}

function otimizarImagemWallapop(url, largura = 500) {
    const original = String(url || '');
    if (!original.includes('res.cloudinary.com/') || !original.includes('/image/upload/')) return original;
    return original.replace('/image/upload/', `/image/upload/f_auto,q_auto,w_${largura},c_limit/`);
}

function carregarItensWallapop() {
    try {
        const guardados = JSON.parse(localStorage.getItem(WALLAPOP_STORAGE_KEY) || '[]');
        return Array.isArray(guardados) ? guardados : [];
    } catch (_) {
        return [];
    }
}

function carregarNotasAnuncioPlataforma() {
    try {
        return localStorage.getItem(PLATAFORMA_NOTAS_ANUNCIO_STORAGE_KEY) || '';
    } catch (_) {
        return '';
    }
}

function guardarItensWallapop() {
    localStorage.setItem(WALLAPOP_STORAGE_KEY, JSON.stringify(wallapopItens));
}

function guardarNotasAnuncioPlataforma() {
    try {
        if (plataformaNotasAnuncioAtual) {
            localStorage.setItem(PLATAFORMA_NOTAS_ANUNCIO_STORAGE_KEY, plataformaNotasAnuncioAtual);
        } else {
            localStorage.removeItem(PLATAFORMA_NOTAS_ANUNCIO_STORAGE_KEY);
        }
    } catch (_) {
        /* localStorage pode estar indisponivel em modo privado */
    }
}

function obterRascunhoClientePlataforma() {
    return {
        plataforma: obterPlataformaAtual(),
        link_perfil: document.getElementById('plataforma-link-perfil')?.value.trim() || '',
        nome_encomenda: document.getElementById('wallapop-nome-encomenda')?.value.trim() || '',
        nome_utilizador: document.getElementById('wallapop-nome-cliente')?.value.trim() || '',
        telefone: document.getElementById('plataforma-telefone-cliente')?.value.trim() || '',
        morada: document.getElementById('plataforma-morada-cliente')?.value.trim() || '',
        cp: document.getElementById('plataforma-cp-cliente')?.value.trim() || '',
        cidade: document.getElementById('plataforma-cidade-cliente')?.value.trim() || '',
        pais: document.getElementById('plataforma-pais-envio')?.value || '',
        metodo_envio: document.getElementById('plataforma-metodo-envio')?.value || '',
        codigo_seguimento: document.getElementById('plataforma-codigo-seguimento')?.value.trim() || '',
        portes_manual: document.getElementById('plataforma-portes-manual')?.value.trim() || '',
        total_manual: document.getElementById('plataforma-total-manual')?.value.trim() || '',
        perfil: perfilExternoDetetado ? { ...perfilExternoDetetado } : null
    };
}

function rascunhoClientePlataformaTemDados(rascunho) {
    return Boolean(rascunho && Object.entries(rascunho).some(([chave, valor]) => {
        if (chave === 'plataforma') return valor && valor !== 'Wallapop';
        if (chave === 'perfil') return Boolean(valor);
        return Boolean(String(valor || '').trim());
    }));
}

function guardarRascunhoClientePlataforma() {
    if (plataformaARestaurarRascunhoCliente || encomendaPlataformaEmEdicao) return;
    try {
        const rascunho = obterRascunhoClientePlataforma();
        if (rascunhoClientePlataformaTemDados(rascunho)) {
            localStorage.setItem(PLATAFORMA_RASCUNHO_CLIENTE_STORAGE_KEY, JSON.stringify(rascunho));
        } else {
            localStorage.removeItem(PLATAFORMA_RASCUNHO_CLIENTE_STORAGE_KEY);
        }
    } catch (_) {
        /* localStorage pode estar indisponivel em modo privado */
    }
}

function limparRascunhoClientePlataforma() {
    try {
        localStorage.removeItem(PLATAFORMA_RASCUNHO_CLIENTE_STORAGE_KEY);
    } catch (_) {
        /* localStorage pode estar indisponivel em modo privado */
    }
}

async function restaurarRascunhoClientePlataforma() {
    let rascunho = null;
    try {
        rascunho = JSON.parse(localStorage.getItem(PLATAFORMA_RASCUNHO_CLIENTE_STORAGE_KEY) || 'null');
    } catch (_) {
        rascunho = null;
    }
    if (!rascunho || typeof rascunho !== 'object') return;

    plataformaARestaurarRascunhoCliente = true;
    try {
        const seletor = document.getElementById('plataforma-tipo');
        if (seletor && rascunho.plataforma && rascunho.plataforma !== 'Site' && [...seletor.options].some(opcao => opcao.value === rascunho.plataforma)) {
            seletor.value = rascunho.plataforma;
        }
        atualizarModoPlataforma();

        const campoPerfil = document.getElementById('plataforma-link-perfil');
        if (campoPerfil) campoPerfil.value = rascunho.link_perfil || '';
        perfilExternoDetetado = rascunho.perfil || analisarLinkPerfilPlataforma(rascunho.link_perfil || '');
        if (perfilExternoDetetado?.erro) perfilExternoDetetado = null;

        document.getElementById('wallapop-nome-encomenda').value = rascunho.nome_encomenda || '';
        document.getElementById('wallapop-nome-cliente').value = rascunho.nome_utilizador || perfilExternoDetetado?.utilizador || '';
        document.getElementById('plataforma-telefone-cliente').value = rascunho.telefone || perfilExternoDetetado?.telefone || '';
        document.getElementById('plataforma-morada-cliente').value = rascunho.morada || '';
        document.getElementById('plataforma-cp-cliente').value = rascunho.cp || '';
        document.getElementById('plataforma-cidade-cliente').value = rascunho.cidade || '';

        if (rascunho.pais) selecionarPaisEnvioPlataforma(rascunho.pais);
        atualizarOpcoesEnvioPlataforma();
        const metodo = document.getElementById('plataforma-metodo-envio');
        if (metodo && rascunho.metodo_envio && [...metodo.options].some(opcao => opcao.value === rascunho.metodo_envio)) {
            metodo.value = rascunho.metodo_envio;
        }
        const campoSeguimento = document.getElementById('plataforma-codigo-seguimento');
        if (campoSeguimento) campoSeguimento.value = rascunho.codigo_seguimento || '';
        const campoPortes = document.getElementById('plataforma-portes-manual');
        if (campoPortes) campoPortes.value = rascunho.portes_manual || '';
        const campoTotal = document.getElementById('plataforma-total-manual');
        if (campoTotal) campoTotal.value = rascunho.total_manual || '';

        atualizarBarraPerfilPlataforma({});
        atualizarVisibilidadeSeguimentoPlataforma();
        atualizarVisibilidadePortesManualPlataforma();
        atualizarResumoPlataforma();
    } finally {
        plataformaARestaurarRascunhoCliente = false;
    }

    if (perfilExternoDetetado) {
        await carregarFichaClientePorPerfilPlataforma({ abrirCriacao: false }).catch(() => {});
    }
    guardarRascunhoClientePlataforma();
}

function marcarWallapopPorRegistar() {
    wallapopRegistoConcluido = false;
    atualizarBotaoRegistoPlataforma();
}

function definirStatusWallapop(texto, erro = false) {
    const elemento = document.getElementById('wallapop-status');
    elemento.textContent = texto || '';
    elemento.classList.remove('status-erro', 'status-sucesso', 'status-aviso', 'status-neutro', 'status-discreto');
    elemento.classList.add(erro ? 'status-erro' : 'status-discreto');
}

async function carregarCatalogoWallapop() {
    const respostaAdmin = await wallapopClient.rpc('listar_produtos_plataforma_admin');
    let produtos = Array.isArray(respostaAdmin.data) ? respostaAdmin.data : [];

    if (respostaAdmin.error) {
        console.warn('Catalogo administrativo indisponivel; a usar catalogo publico.', respostaAdmin.error);
        produtos = [];
        let inicio = 0;
        const tamanho = 500;
        while (true) {
            const { data, error } = await wallapopClient
                .from('produtos_loja')
                .select('id, sku, nome, preco, peso, imagens, ativo')
                .order('nome', { ascending: true })
                .range(inicio, inicio + tamanho - 1);
            if (error) throw error;
            if (!data?.length) break;
            produtos.push(...data.filter(produto => produto.ativo !== false).map(produto => ({
                ...produto,
                stock: null
            })));
            if (data.length < tamanho) break;
            inicio += tamanho;
        }
    }

    wallapopProdutos = produtos;
    wallapopItens = wallapopItens
        .map(item => {
            const produto = produtos.find(atual => String(atual.id) === String(item.id));
            if (produto) return {
                ...produto,
                preco: obterPrecoItemWallapop(item) || Number(produto.preco || 0),
                preco_unitario: obterPrecoItemWallapop(item) || Number(produto.preco || 0),
                quantidade: Math.max(1, Number(item.quantidade) || 1)
            };
            return encomendaPlataformaEmEdicao ? item : null;
        })
        .filter(Boolean);
    guardarItensWallapop();
}

function criarImagemWallapop(src, alt, classe) {
    const imagem = document.createElement('img');
    imagem.className = classe;
    imagem.alt = alt;
    imagem.crossOrigin = 'anonymous';
    imagem.src = otimizarImagemWallapop(src);
    imagem.onerror = () => {
        imagem.onerror = null;
        imagem.removeAttribute('crossorigin');
        imagem.src = WALLAPOP_SEM_IMAGEM;
    };
    return imagem;
}

function obterQuantidadeOriginalPlataforma(id) {
    return Number(encomendaPlataformaEmEdicao?.quantidades_originais?.[String(id)] || 0);
}

function obterStockDisponivelPlataforma(produto) {
    if (produto?.stock === null || produto?.stock === undefined) return null;
    const stock = Number(produto?.stock);
    if (!Number.isFinite(stock)) return null;
    return Math.max(stock, 0) + obterQuantidadeOriginalPlataforma(produto.id);
}

function obterDadosAvisoStockPlataforma(produto, nota = "") {
    const cliente = fichaClientePlataformaAtual?.cliente || {};
    return {
        cliente_id: cliente.id || "",
        cliente_nome: cliente.nome_utilizador || cliente.nome || obterNomeClientePlataforma(),
        produto_id: produto?.id || "",
        produto_nome: produto?.nome || "",
        produto_sku: produto?.sku || "",
        produto_referencia: produto?.referencia || "",
        plataforma: obterPlataformaAtual(),
        nota,
        origem: "plataformas"
    };
}

async function guardarAvisoStockPlataforma(produto, botao = null, nota = "") {
    if (!window.AvisosStockAdmin) {
        definirStatusWallapop("Avisos de stock indisponíveis.", true);
        return false;
    }
    if (!fichaClientePlataformaAtual?.cliente?.id) {
        definirStatusWallapop("Carrega ou cria primeiro a ficha do cliente para gravar o aviso de stock.", true);
        return false;
    }
    const textoAnterior = botao?.textContent || "";
    try {
        if (botao) {
            botao.disabled = true;
            botao.textContent = "A gravar";
        }
        await window.AvisosStockAdmin.criarAviso(obterDadosAvisoStockPlataforma(produto, nota));
        if (botao) botao.textContent = "Gravado";
        return true;
    } catch (error) {
        console.error(error);
        if (botao) botao.textContent = textoAnterior || "Avisar stock";
        definirStatusWallapop("Erro ao gravar aviso de stock: " + (error.message || "sem detalhe"), true);
        return false;
    } finally {
        if (botao && botao.textContent !== "Gravado") botao.disabled = false;
    }
}

function criarBotaoAvisoStockPlataforma(produto, nota = "") {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "wallapop-botao plataforma-aviso-stock-botao";
    botao.textContent = "Avisar stock";
    botao.title = "Gravar aviso para contactar este cliente quando a figura chegar";
    botao.addEventListener("click", (evento) => {
        evento.stopPropagation();
        guardarAvisoStockPlataforma(produto, botao, nota);
    });
    return botao;
}

// Encomendas a fornecedores (carregadas uma vez por página) para dizer se a figura sem stock vem a caminho.
let encomendasFornecedorPlataformaPromessa = null;
function carregarEncomendasFornecedorPlataforma() {
    if (!encomendasFornecedorPlataformaPromessa) {
        encomendasFornecedorPlataformaPromessa = wallapopClient.rpc('listar_encomendas_fornecedores_admin')
            .then(({ data, error }) => {
                if (error) throw error;
                return Array.isArray(data) ? data : [];
            })
            .catch(erro => {
                encomendasFornecedorPlataformaPromessa = null;
                throw erro;
            });
    }
    return encomendasFornecedorPlataformaPromessa;
}

function obterItensEncomendaFornecedorPlataforma(pedido) {
    let itens = pedido?.itens || [];
    if (typeof itens === 'string') {
        try { itens = JSON.parse(itens); } catch (_) { itens = []; }
    }
    return Array.isArray(itens) ? itens : [];
}

// Linhas ainda por receber desta figura: encomendas a preparar, encomendadas ou com o caixote por dar entrada.
function obterEncomendasACaminhoPlataforma(produto, pedidos) {
    const id = String(produto?.id || '');
    const sku = String(produto?.sku || '').trim().toUpperCase();
    const linhas = [];
    (pedidos || []).forEach(pedido => {
        const estado = String(pedido?.estado || '').trim().toLowerCase();
        if (estado === 'recebida' || estado === 'cancelada') return;
        obterItensEncomendaFornecedorPlataforma(pedido).forEach(item => {
            const mesmo = (id && String(item?.id ?? '') === id)
                || (sku && String(item?.sku || '').trim().toUpperCase() === sku);
            if (!mesmo) return;
            const quantidade = Math.max(0, Math.floor(Number(item?.quantidade || 0)));
            const recebido = Math.max(0, Math.floor(Number(item?.recebido || 0)));
            const falta = quantidade - recebido;
            if (falta <= 0) return;
            linhas.push({ pedido, falta, data: pedido.data_encomendada || pedido.criado_em || '' });
        });
    });
    return linhas.sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0));
}

async function preencherEncomendasACaminhoPlataforma(caixa, produto) {
    try {
        const linhas = obterEncomendasACaminhoPlataforma(produto, await carregarEncomendasFornecedorPlataforma());
        caixa.replaceChildren();
        if (!linhas.length) {
            caixa.textContent = 'Nenhuma encomenda a fornecedor a caminho.';
            return;
        }
        caixa.classList.add('tem-encomendas');
        linhas.forEach(({ pedido, falta, data }) => {
            const linha = document.createElement('div');
            const dataTexto = data ? new Date(data).toLocaleDateString('pt-PT') : '';
            const estado = String(pedido.estado || '').trim();
            const estadoTexto = estado.toLowerCase() === 'caixote recebido' ? 'Caixote recebido (por dar entrada)' : estado;
            linha.textContent = `A caminho: ${falta} un. · ${pedido.fornecedor || '—'} · ${pedido.codigo || pedido.referencia || '—'} · ${estadoTexto}${dataTexto ? ` desde ${dataTexto}` : ''}`;
            caixa.appendChild(linha);
        });
    } catch (erro) {
        console.warn('Nao foi possivel ler as encomendas a fornecedores.', erro);
        caixa.textContent = 'Não foi possível ver as encomendas a fornecedores.';
    }
}

// Acrescenta o nome da figura em falta às "Notas da encomenda" da revisão da lista (sem repetir).
function criarBotaoFaltaNasNotasPlataforma(produto, notasArea) {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "wallapop-botao plataforma-aviso-stock-botao";
    botao.textContent = "Pôr nas notas";
    botao.title = "Acrescentar o nome desta figura às notas da encomenda";
    const nome = String(produto?.nome || "").trim();
    const jaNasNotas = () => String(notasArea?.value || "").split(/\r?\n/).some(linha => linha.trim() === nome);
    if (nome && jaNasNotas()) {
        botao.textContent = "Nas notas";
        botao.disabled = true;
    }
    botao.addEventListener("click", (evento) => {
        evento.stopPropagation();
        if (!notasArea || !nome) return;
        if (!jaNasNotas()) {
            const atual = notasArea.value.replace(/\s+$/, "");
            notasArea.value = atual ? `${atual}\n${nome}` : nome;
            notasArea.dispatchEvent(new Event("input", { bubbles: true }));
        }
        botao.textContent = "Nas notas";
        botao.disabled = true;
    });
    return botao;
}

async function confirmarStockNegativoPlataforma(produto, quantidadePretendida) {
    const disponivel = obterStockDisponivelPlataforma(produto);
    const produtoId = produto?.id ? String(produto.id) : '';
    if (disponivel === null || quantidadePretendida <= disponivel || stockNegativoConfirmado.has(produtoId)) {
        return true;
    }
    const nome = produto?.nome || 'esta figura';
    const mensagem = disponivel > 0
        ? `${nome} tem stock ${disponivel} e estás a tentar vender ${quantidadePretendida}. Queres avançar e deixar stock negativo?`
        : `${nome} não tem stock disponível. Queres avançar e deixar stock negativo?`;
    if (!(await mostrarConfirmacaoSite(mensagem, {
        titulo: "Stock insuficiente",
        textoConfirmar: "Avançar",
        textoCancelar: "Fechar"
    }))) return false;
    if (produtoId) stockNegativoConfirmado.add(produtoId);
    return true;
}

async function confirmarFaltasStockPlataforma() {
    for (const item of wallapopItens) {
        if (!(await confirmarStockNegativoPlataforma(item, Math.max(1, Number(item.quantidade) || 1)))) {
            return false;
        }
    }
    return true;
}

async function adicionarProdutoWallapop(id) {
    const existente = wallapopItens.find(item => String(item.id) === String(id));
    if (existente) {
        if (!(await confirmarStockNegativoPlataforma(existente, existente.quantidade + 1))) return;
        existente.quantidade += 1;
    } else {
        const produto = wallapopProdutos.find(item => String(item.id) === String(id));
        if (!produto) return;
        if (!(await confirmarStockNegativoPlataforma(produto, 1))) return;
        wallapopItens.push({ ...produto, quantidade: 1 });
    }
    guardarItensWallapop();
    marcarWallapopPorRegistar();
    renderizarSelecionadosWallapop();
    renderizarFolhaWallapop();
}

async function alterarQuantidadeWallapop(id, diferenca) {
    const item = wallapopItens.find(produto => String(produto.id) === String(id));
    if (!item) return;
    const novaQuantidade = Math.max(1, item.quantidade + diferenca);
    if (diferenca > 0 && !(await confirmarStockNegativoPlataforma(item, novaQuantidade))) return;
    item.quantidade = novaQuantidade;
    guardarItensWallapop();
    marcarWallapopPorRegistar();
    renderizarSelecionadosWallapop();
    renderizarFolhaWallapop();
}

function removerProdutoWallapop(id) {
    wallapopItens = wallapopItens.filter(item => String(item.id) !== String(id));
    guardarItensWallapop();
    marcarWallapopPorRegistar();
    renderizarSelecionadosWallapop();
    renderizarFolhaWallapop();
}

function moverProdutoWallapop(id, diferenca) {
    const indice = wallapopItens.findIndex(item => String(item.id) === String(id));
    const destino = indice + diferenca;
    if (indice < 0 || destino < 0 || destino >= wallapopItens.length) return;
    [wallapopItens[indice], wallapopItens[destino]] = [wallapopItens[destino], wallapopItens[indice]];
    guardarItensWallapop();
    marcarWallapopPorRegistar();
    renderizarSelecionadosWallapop();
    renderizarFolhaWallapop();
}

function renderizarResultadosWallapop() {
    const campoPesquisa = document.getElementById('wallapop-pesquisa');
    const contentor = document.getElementById('wallapop-resultados');
    if (!campoPesquisa || !contentor) return;
    const termo = normalizarTextoWallapop(campoPesquisa.value);
    contentor.replaceChildren();

    if (!termo) {
        return;
    }

    const resultados = obterProdutosOpcoesPlataforma().filter(produto =>
        normalizarTextoWallapop(produto.nome).includes(termo) ||
        normalizarTextoWallapop(produto.referencia).includes(termo) ||
        normalizarTextoWallapop(produto.sku).includes(termo)
    ).slice(0, 30);

    resultados.forEach(produto => {
        const linha = document.createElement('div');
        linha.className = 'wallapop-resultado';
        linha.appendChild(criarImagemWallapop(obterImagemWallapop(produto), produto.nome, 'wallapop-miniatura'));

        const info = document.createElement('div');
        info.className = 'wallapop-resultado-info';
        const nome = document.createElement('strong');
        nome.textContent = produto.nome;
        const preco = document.createElement('span');
        preco.className = 'plataforma-produto-preco';
        preco.textContent = `${formatarEuroWallapop(produto.preco)} €`;
        const identificadores = document.createElement('span');
        identificadores.className = 'plataforma-produto-identificadores';
        identificadores.textContent = `Ref. ${produto.referencia || '—'} | SKU ${produto.sku || '—'}`;
        info.append(nome, identificadores);
        if (produto.stock !== null && produto.stock !== undefined && Number.isFinite(Number(produto.stock))) {
            const stock = Number(produto.stock);
            const stockInfo = document.createElement('span');
            stockInfo.className = stock <= 0 ? 'plataforma-sem-stock' : 'plataforma-produto-stock';
            stockInfo.textContent = stock <= 0 ? `Stock: ${stock} | Sem stock` : `Stock: ${stock}`;
            info.appendChild(stockInfo);
        }
        info.appendChild(preco);

        const acoes = document.createElement('div');
        acoes.className = 'plataforma-resultado-acoes';
        const adicionar = document.createElement('button');
        adicionar.className = 'wallapop-botao wallapop-botao-destaque';
        adicionar.type = 'button';
        adicionar.textContent = 'Adicionar';
        adicionar.onclick = () => adicionarProdutoWallapop(produto.id);
        acoes.appendChild(adicionar);
        if (obterStockDisponivelPlataforma(produto) !== null && obterStockDisponivelPlataforma(produto) <= 0) {
            acoes.appendChild(criarBotaoAvisoStockPlataforma(produto, "Pedido criado a partir da pesquisa em Plataformas."));
        }
        linha.append(info, acoes);
        contentor.appendChild(linha);
    });

    if (!resultados.length) {
        const vazio = document.createElement('p');
        vazio.className = 'wallapop-status';
        vazio.textContent = 'Nenhum produto encontrado.';
        contentor.appendChild(vazio);
    }
}

function renderizarSelecionadosWallapop() {
    const contentor = document.getElementById('wallapop-selecionados');
    contentor.replaceChildren();

    wallapopItens.forEach(item => {
        const linha = document.createElement('div');
        linha.className = 'wallapop-selecionado';
        linha.appendChild(criarImagemWallapop(obterImagemWallapop(item), item.nome, 'wallapop-miniatura'));

        const info = document.createElement('div');
        info.className = 'wallapop-selecionado-info';
        const nome = document.createElement('strong');
        nome.textContent = item.nome;
        const preco = document.createElement('span');
        preco.className = 'plataforma-produto-preco';
        preco.textContent = `${formatarEuroWallapop(obterPrecoItemWallapop(item))} €`;
        info.append(nome, preco);
        const disponivel = obterStockDisponivelPlataforma(item);
        let avisoStockSelecionado = null;
        if (disponivel !== null && Number(item.quantidade || 1) > disponivel) {
            const aviso = document.createElement('div');
            aviso.className = 'plataforma-selecionado-aviso-stock';
            const texto = document.createElement('span');
            texto.textContent = 'Sem stock suficiente';
            aviso.append(texto, criarBotaoAvisoStockPlataforma(item, "Pedido criado a partir dos produtos selecionados."));
            avisoStockSelecionado = aviso;
        }

        const controlos = document.createElement('div');
        controlos.className = 'wallapop-quantidade';
        const subir = document.createElement('button');
        subir.type = 'button';
        subir.textContent = '↑';
        subir.title = 'Mover para cima';
        subir.onclick = () => moverProdutoWallapop(item.id, -1);
        const descer = document.createElement('button');
        descer.type = 'button';
        descer.textContent = '↓';
        descer.title = 'Mover para baixo';
        descer.onclick = () => moverProdutoWallapop(item.id, 1);
        const menos = document.createElement('button');
        menos.type = 'button';
        menos.textContent = '−';
        menos.title = 'Diminuir quantidade';
        menos.onclick = () => alterarQuantidadeWallapop(item.id, -1);
        const quantidade = document.createElement('strong');
        quantidade.textContent = item.quantidade;
        const mais = document.createElement('button');
        mais.type = 'button';
        mais.textContent = '+';
        mais.title = 'Aumentar quantidade';
        mais.onclick = () => alterarQuantidadeWallapop(item.id, 1);
        const remover = document.createElement('button');
        remover.type = 'button';
        remover.className = 'wallapop-remover';
        remover.textContent = '×';
        remover.title = 'Remover produto';
        remover.onclick = () => removerProdutoWallapop(item.id);
        controlos.append(subir, descer, menos, quantidade, mais, remover);
        linha.append(info, controlos);
        if (avisoStockSelecionado) linha.appendChild(avisoStockSelecionado);
        contentor.appendChild(linha);
    });

    const limpar = document.getElementById('btn-limpar-wallapop');
    if (limpar) limpar.hidden = !wallapopItens.length;

    atualizarOpcoesEnvioPlataforma();
    atualizarContagemFigurasPlataforma();
}

let folhaDinamicaWallapop = null;

function definirCssDinamicoWallapop(cssTexto) {
    try {
        if (!('adoptedStyleSheets' in document) || typeof CSSStyleSheet === 'undefined') return;
        if (!folhaDinamicaWallapop) {
            folhaDinamicaWallapop = new CSSStyleSheet();
            document.adoptedStyleSheets = Array.from(document.adoptedStyleSheets || []).concat(folhaDinamicaWallapop);
        }
        if (typeof folhaDinamicaWallapop.replaceSync === 'function') {
            folhaDinamicaWallapop.replaceSync(cssTexto || '');
        }
    } catch (error) {
        console.warn('CSS dinâmico ignorado:', error);
    }
}

const WALLAPOP_ITENS_POR_FOLHA = 10;
const WALLAPOP_LARGURA_FOLHA = 794;
const WALLAPOP_ALTURA_FOLHA = 1123;
const WALLAPOP_ALTURA_FOLHA_MINIMA = Math.ceil(WALLAPOP_ALTURA_FOLHA / 2);
const WALLAPOP_MARGEM_FOLHA = 42;
const WALLAPOP_ALTURA_LINHA = 96;
const WALLAPOP_COLUNA_FOTO_LARGURA = 90;
const WALLAPOP_COLUNA_QUANTIDADE_LARGURA = 40;
const WALLAPOP_COLUNA_PRECO_LARGURA = 78;
const WALLAPOP_COLUNA_ESPACO = 16;
const WALLAPOP_ALTURA_TITULO = 24;
const WALLAPOP_ESPACO_TITULO_LINHA = 8;
const WALLAPOP_ALTURA_LINHA_SEPARADOR = 1;
const WALLAPOP_ESPACO_LINHA_ITENS = 9;
const WALLAPOP_ALTURA_CABECALHO = WALLAPOP_ALTURA_TITULO + WALLAPOP_ESPACO_TITULO_LINHA + WALLAPOP_ALTURA_LINHA_SEPARADOR + WALLAPOP_ESPACO_LINHA_ITENS;
const WALLAPOP_ESPACO_ANTES_LINHA_TOTAL = 8;
const WALLAPOP_ESPACO_LINHA_TOTAL = 10;
const WALLAPOP_ALTURA_TOTAL_TEXTO = 30;
const WALLAPOP_ALTURA_BLOCO_TOTAL = WALLAPOP_ESPACO_ANTES_LINHA_TOTAL + WALLAPOP_ALTURA_LINHA_SEPARADOR + WALLAPOP_ESPACO_LINHA_TOTAL + WALLAPOP_ALTURA_TOTAL_TEXTO;
const WALLAPOP_ESPACO_RODAPE = 14;
const WALLAPOP_ESPACO_TOTAL_RODAPE = 9;
const WALLAPOP_ESPACO_LINHA_RODAPE = 10;
const WALLAPOP_ALTURA_TEXTO_RODAPE = 14;
const WALLAPOP_ALTURA_BLOCO_RODAPE = WALLAPOP_ALTURA_LINHA_SEPARADOR + WALLAPOP_ESPACO_LINHA_RODAPE + WALLAPOP_ALTURA_TEXTO_RODAPE;
const WALLAPOP_MARGEM_FINAL = 24;
const WALLAPOP_TITULO_LOTE = 'Lista de figuras';
const WALLAPOP_COR_LINHA_SEPARADOR = '#d0d0d0';

function calcularTotalFigurasLoteWallapop(itens) {
    return (itens || []).reduce((total, item) => (
        total + Math.max(1, Number(item.quantidade) || 1)
    ), 0);
}

function calcularTotalPrecoLoteWallapop(itens) {
    return (itens || []).reduce((total, item) => (
        total + Math.max(1, Number(item.quantidade) || 1) * obterPrecoItemWallapop(item)
    ), 0);
}

function calcularTotalFicheirosPlataforma(itens, envio = obterEnvioParaFicheirosPlataforma()) {
    const subtotal = calcularTotalPrecoLoteWallapop(itens);
    return obterTotalParaFicheirosPlataforma(subtotal, Number(envio?.portes) || 0);
}

function formatarRodapeFolhaWallapop(numeroPagina, totalPaginas, totalFiguras) {
    const rotuloFiguras = totalFiguras === 1 ? 'figura' : 'figuras';
    return `${totalFiguras} ${rotuloFiguras} \u2022 P\u00e1gina ${numeroPagina} de ${totalPaginas}`;
}

function formatarTotalLoteWallapop(total) {
    return `Total: ${formatarEuroWallapop(total)} \u20ac`;
}

function obterColunasFolhaWallapop() {
    const xConteudo = WALLAPOP_MARGEM_FOLHA;
    const xQuantidade = xConteudo + WALLAPOP_COLUNA_FOTO_LARGURA + WALLAPOP_COLUNA_ESPACO;
    const xPreco = xQuantidade + WALLAPOP_COLUNA_QUANTIDADE_LARGURA + WALLAPOP_COLUNA_ESPACO;
    const xNome = xPreco + WALLAPOP_COLUNA_PRECO_LARGURA + WALLAPOP_COLUNA_ESPACO;
    const larguraConteudo = WALLAPOP_LARGURA_FOLHA - (WALLAPOP_MARGEM_FOLHA * 2);

    return {
        xConteudo,
        xQuantidade,
        xPreco,
        xNome,
        xLinhaFim: WALLAPOP_LARGURA_FOLHA - WALLAPOP_MARGEM_FOLHA,
        larguraNome: larguraConteudo - (xNome - xConteudo)
    };
}

function obterLayoutFolhaWallapop(totalItens, incluirTotalLote = false) {
    const colunas = obterColunasFolhaWallapop();
    const itens = Math.max(1, Math.min(WALLAPOP_ITENS_POR_FOLHA, Number(totalItens) || 0));
    const yItens = WALLAPOP_MARGEM_FOLHA + WALLAPOP_ALTURA_CABECALHO;
    const alturaLista = itens * WALLAPOP_ALTURA_LINHA;
    const yAposLista = yItens + alturaLista + WALLAPOP_ESPACO_RODAPE;
    let yLinhaTotal = null;
    let yTotalLote = null;

    if (incluirTotalLote) {
        yLinhaTotal = yAposLista + WALLAPOP_ESPACO_ANTES_LINHA_TOTAL;
        yTotalLote = yLinhaTotal
            + WALLAPOP_ALTURA_LINHA_SEPARADOR
            + WALLAPOP_ESPACO_LINHA_TOTAL
            + (WALLAPOP_ALTURA_TOTAL_TEXTO / 2);
    }

    const yCabecalho = WALLAPOP_MARGEM_FOLHA + (WALLAPOP_ALTURA_TITULO / 2);
    const yLinhaTitulo = WALLAPOP_MARGEM_FOLHA + WALLAPOP_ALTURA_TITULO + WALLAPOP_ESPACO_TITULO_LINHA;
    const yInicioRodape = incluirTotalLote
        ? yAposLista + WALLAPOP_ALTURA_BLOCO_TOTAL + WALLAPOP_ESPACO_TOTAL_RODAPE
        : yAposLista;
    const yLinhaRodape = yInicioRodape;
    const yRodape = yLinhaRodape
        + WALLAPOP_ALTURA_LINHA_SEPARADOR
        + WALLAPOP_ESPACO_LINHA_RODAPE
        + (WALLAPOP_ALTURA_TEXTO_RODAPE / 2);
    const altura = yRodape + (WALLAPOP_ALTURA_TEXTO_RODAPE / 2) + WALLAPOP_MARGEM_FINAL;

    return {
        itens,
        altura: Math.max(WALLAPOP_ALTURA_FOLHA_MINIMA, altura),
        colunas,
        yCabecalho,
        yLinhaTitulo,
        yItens,
        yLinhaTotal,
        yTotalLote,
        yLinhaRodape,
        yRodape
    };
}

function criarCabecalhoFolhaWallapop() {
    const cabecalho = document.createElement('header');
    cabecalho.className = 'wallapop-pagina-cabecalho';
    cabecalho.textContent = WALLAPOP_TITULO_LOTE;
    return cabecalho;
}

function criarRodapeFolhaWallapop(numeroPagina, totalPaginas, totalFiguras) {
    const rodape = document.createElement('footer');
    rodape.className = 'wallapop-pagina-rodape';
    rodape.textContent = formatarRodapeFolhaWallapop(numeroPagina, totalPaginas, totalFiguras);
    return rodape;
}

function criarTotalLoteFolhaWallapop(total) {
    const totalLote = document.createElement('p');
    totalLote.className = 'wallapop-pagina-total';
    totalLote.textContent = formatarTotalLoteWallapop(total);
    return totalLote;
}

function desenharLinhaHorizontalWallapop(ctx, xInicio, xFim, y, cor = WALLAPOP_COR_LINHA_SEPARADOR) {
    ctx.save();
    ctx.strokeStyle = cor;
    ctx.lineWidth = WALLAPOP_ALTURA_LINHA_SEPARADOR;
    ctx.beginPath();
    ctx.moveTo(xInicio, y + 0.5);
    ctx.lineTo(xFim, y + 0.5);
    ctx.stroke();
    ctx.restore();
}

function desenharCabecalhoFolhaWallapop(ctx, layout) {
    const { colunas, yCabecalho, yLinhaTitulo } = layout;

    ctx.font = '700 18px Arial, Helvetica, sans-serif';
    ctx.fillStyle = '#111111';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(WALLAPOP_TITULO_LOTE, WALLAPOP_LARGURA_FOLHA / 2, yCabecalho);
    desenharLinhaHorizontalWallapop(ctx, colunas.xConteudo, colunas.xLinhaFim, yLinhaTitulo);
}

function desenharRodapeFolhaWallapop(ctx, layout, texto) {
    const { colunas, yLinhaRodape, yRodape } = layout;

    desenharLinhaHorizontalWallapop(ctx, colunas.xConteudo, colunas.xLinhaFim, yLinhaRodape);
    ctx.font = '700 14px Arial, Helvetica, sans-serif';
    ctx.fillStyle = '#333333';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(texto, WALLAPOP_LARGURA_FOLHA / 2, yRodape);
    ctx.fillStyle = '#111111';
}

function desenharTotalLoteFolhaWallapop(ctx, layout, total) {
    const { colunas, yLinhaTotal, yTotalLote } = layout;

    if (yLinhaTotal != null) {
        desenharLinhaHorizontalWallapop(ctx, colunas.xConteudo, colunas.xLinhaFim, yLinhaTotal);
    }

    ctx.font = '700 22px Arial, Helvetica, sans-serif';
    ctx.fillStyle = '#111111';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatarTotalLoteWallapop(total), WALLAPOP_LARGURA_FOLHA / 2, yTotalLote);
}

function dividirItensWallapop(itens, tamanho = WALLAPOP_ITENS_POR_FOLHA) {
    const paginas = [];
    for (let indice = 0; indice < itens.length; indice += tamanho) {
        paginas.push(itens.slice(indice, indice + tamanho));
    }
    return paginas;
}

function calcularAlturaFolhaWallapop(totalItens, incluirTotalLote = false) {
    return obterLayoutFolhaWallapop(totalItens, incluirTotalLote).altura;
}

function obterEscalaPrevisualizacaoWallapop() {
    const escala = document.getElementById('wallapop-folha-escala');
    if (!escala) return;
    const estilos = getComputedStyle(escala);
    const alturaPagina = parseFloat(estilos.getPropertyValue('--wallapop-preview-page-height')) || 674;
    return alturaPagina / WALLAPOP_ALTURA_FOLHA;
}

function atualizarAlturaPrevisualizacaoWallapop() {
    const escala = document.getElementById('wallapop-folha-escala');
    const folha = document.getElementById('wallapop-folha');
    if (!escala || !folha) return;

    const aplicarAltura = () => {
        const fatorEscala = obterEscalaPrevisualizacaoWallapop() || 0.6;
        const alturaTotal = Math.max(120, Math.ceil(folha.offsetHeight * fatorEscala));
        definirCssDinamicoWallapop(`#wallapop-folha-escala { height: ${alturaTotal}px; }`);
    };

    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(aplicarAltura);
    else aplicarAltura();
}

function formatarPrecoLinhaAnuncioPlataforma(item) {
    return `${formatarEuroWallapop(obterPrecoItemWallapop(item))} \u20ac`;
}

function criarLinhaFolhaWallapop(item) {
    const linha = document.createElement('article');
    linha.className = 'wallapop-linha';

    const foto = document.createElement('div');
    foto.className = 'wallapop-linha-foto';
    foto.appendChild(criarImagemWallapop(obterImagemWallapop(item), item.nome, ''));

    const quantidade = document.createElement('div');
    quantidade.className = 'wallapop-linha-quantidade';
    quantidade.textContent = `${item.quantidade || 1}x`;

    const preco = document.createElement('div');
    preco.className = 'wallapop-linha-preco';
    preco.textContent = formatarPrecoLinhaAnuncioPlataforma(item);

    const nome = document.createElement('h3');
    nome.className = 'wallapop-linha-nome';
    nome.textContent = item.nome;

    linha.append(foto, quantidade, preco, nome);
    return linha;
}
function carregarImagemCanvasWallapop(src) {
    return new Promise(resolve => {
        const imagem = new Image();
        const url = otimizarImagemWallapop(src, 320) || WALLAPOP_SEM_IMAGEM;
        if (!url.startsWith('data:')) imagem.crossOrigin = 'anonymous';
        imagem.onload = () => resolve(imagem);
        imagem.onerror = () => {
            const fallback = new Image();
            fallback.onload = () => resolve(fallback);
            fallback.src = WALLAPOP_SEM_IMAGEM;
        };
        imagem.src = url;
    });
}

function desenharImagemContidaWallapop(ctx, imagem, x, y, largura, altura) {
    const origemLargura = imagem.naturalWidth || imagem.width || largura;
    const origemAltura = imagem.naturalHeight || imagem.height || altura;
    const escala = Math.min(largura / origemLargura, altura / origemAltura);
    const destinoLargura = origemLargura * escala;
    const destinoAltura = origemAltura * escala;
    const destinoX = x + (largura - destinoLargura) / 2;
    const destinoY = y + (altura - destinoAltura) / 2;
    ctx.drawImage(imagem, destinoX, destinoY, destinoLargura, destinoAltura);
}

function quebrarTextoCanvasWallapop(ctx, texto, larguraMaxima, maximoLinhas = 2) {
    const palavras = String(texto || '').split(/\s+/).filter(Boolean);
    const linhas = [];
    let linha = '';

    palavras.forEach(palavra => {
        const tentativa = linha ? `${linha} ${palavra}` : palavra;
        if (ctx.measureText(tentativa).width <= larguraMaxima) {
            linha = tentativa;
            return;
        }
        if (linha) linhas.push(linha);
        linha = palavra;
    });
    if (linha) linhas.push(linha);

    if (linhas.length > maximoLinhas) {
        const cortadas = linhas.slice(0, maximoLinhas);
        let ultima = cortadas[maximoLinhas - 1];
        while (ultima.length > 1 && ctx.measureText(`${ultima}...`).width > larguraMaxima) {
            ultima = ultima.slice(0, -1).trimEnd();
        }
        cortadas[maximoLinhas - 1] = `${ultima}...`;
        return cortadas;
    }
    return linhas;
}

async function gerarCanvasFolhaWallapop(itensPagina, numeroPagina, totalPaginas, totalFiguras, totalPrecoLote = null) {
    const largura = WALLAPOP_LARGURA_FOLHA;
    const incluirTotalLote = numeroPagina === totalPaginas && totalPrecoLote != null;
    const layout = obterLayoutFolhaWallapop(itensPagina.length, incluirTotalLote);
    const altura = layout.altura;
    const escala = 2;
    const alturaLinha = WALLAPOP_ALTURA_LINHA;
    const { colunas } = layout;
    const canvas = document.createElement('canvas');
    canvas.width = largura * escala;
    canvas.height = altura * escala;
    const ctx = canvas.getContext('2d');
    ctx.scale(escala, escala);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, largura, altura);
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#111111';

    desenharCabecalhoFolhaWallapop(ctx, layout);

    for (let indice = 0; indice < itensPagina.length; indice += 1) {
        const item = itensPagina[indice];
        const y = layout.yItens + (indice * alturaLinha);
        const centroY = y + (alturaLinha / 2);
        const imagem = await carregarImagemCanvasWallapop(obterImagemWallapop(item));
        desenharImagemContidaWallapop(ctx, imagem, colunas.xConteudo, y + 3, WALLAPOP_COLUNA_FOTO_LARGURA, WALLAPOP_COLUNA_FOTO_LARGURA);

        ctx.font = '700 17px Arial, Helvetica, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(`${item.quantidade || 1}x`, colunas.xQuantidade, centroY);

        ctx.font = '700 16px Arial, Helvetica, sans-serif';
        ctx.fillText(formatarPrecoLinhaAnuncioPlataforma(item), colunas.xPreco, centroY);

        const linhasNome = quebrarTextoCanvasWallapop(ctx, item.nome, colunas.larguraNome, 2);
        const linhaAltura = 19;
        const inicioNomeY = centroY - ((linhasNome.length - 1) * linhaAltura / 2);
        linhasNome.forEach((linha, linhaIndice) => {
            ctx.fillText(linha, colunas.xNome, inicioNomeY + (linhaIndice * linhaAltura));
        });
    }

    if (incluirTotalLote) {
        desenharTotalLoteFolhaWallapop(ctx, layout, totalPrecoLote);
    }

    desenharRodapeFolhaWallapop(
        ctx,
        layout,
        formatarRodapeFolhaWallapop(numeroPagina, totalPaginas, totalFiguras)
    );

    return canvas;
}
function renderizarFolhaWallapop(itens = wallapopItens) {
    const folha = document.getElementById('wallapop-folha');
    // A pre-visualizacao foi removida da pagina; as imagens sao geradas no Exportar.
    if (!folha) return;
    folha.replaceChildren();
    const paginas = dividirItensWallapop(itens);
    const totalPaginas = paginas.length;
    const totalFiguras = calcularTotalFigurasLoteWallapop(itens);
    const totalPrecoLote = calcularTotalFicheirosPlataforma(itens);

    if (!itens.length) {
        const pagina = document.createElement('section');
        pagina.className = 'wallapop-pagina';
        const vazio = document.createElement('div');
        vazio.className = 'wallapop-vazio';
        vazio.textContent = 'Adicione produtos para criar a imagem.';
        pagina.appendChild(vazio);
        folha.appendChild(pagina);
        atualizarAlturaPrevisualizacaoWallapop();
        return;
    }

    paginas.forEach((itensPagina, indice) => {
        const pagina = document.createElement('section');
        pagina.className = 'wallapop-pagina';
        pagina.setAttribute('aria-label', `Folha A4 ${indice + 1}`);
        const lista = document.createElement('div');
        lista.className = 'wallapop-lista';
        itensPagina.forEach(item => lista.appendChild(criarLinhaFolhaWallapop(item)));
        pagina.appendChild(criarCabecalhoFolhaWallapop());
        pagina.appendChild(lista);
        if (indice === totalPaginas - 1) {
            pagina.appendChild(criarTotalLoteFolhaWallapop(totalPrecoLote));
        }
        pagina.appendChild(criarRodapeFolhaWallapop(indice + 1, totalPaginas, totalFiguras));
        folha.appendChild(pagina);
    });

    atualizarAlturaPrevisualizacaoWallapop();
}

async function esperarImagensWallapop() {
    const imagens = [...document.querySelectorAll('#wallapop-folha img')];
    await Promise.all(imagens.map(imagem => {
        if (imagem.complete) return Promise.resolve();
        return new Promise(resolve => {
            imagem.addEventListener('load', resolve, { once: true });
            imagem.addEventListener('error', resolve, { once: true });
        });
    }));
}

async function obterPastaBaseWallapop() {
    if (!window.showDirectoryPicker) throw new Error('Esta função requer Chrome ou Edge atualizado.');
    return window.showDirectoryPicker({
        id: 'figures-planet-anuncio-destino',
        mode: 'readwrite'
    });
}

function limparNomePastaWallapop(nome) {
    const limpo = String(nome || '')
        .trim()
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
        .replace(/[. ]+$/g, '')
        .slice(0, 100);
    if (!limpo || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(limpo)) return '';
    return limpo;
}

function erroFicheiroEstadoDesatualizado(error) {
    const nome = String(error?.name || '');
    const mensagem = String(error?.message || '');
    return nome === 'InvalidStateError'
        || /state cached|state had changed|interface object/i.test(mensagem);
}

function mensagemErroGravarFicheirosPlataforma(error) {
    if (error?.name === 'AbortError') return 'Seleção da pasta cancelada.';
    if (erroFicheiroEstadoDesatualizado(error)) {
        return 'A pasta ficou desatualizada (OneDrive/antivirus ou ficheiro aberto). Fecha o explorador nessa pasta e tenta outra vez.';
    }
    if (error?.name === 'NotAllowedError') {
        return 'Sem permissão para escrever na pasta escolhida.';
    }
    if (/user gesture|showDirectoryPicker/i.test(String(error?.message || ''))) {
        return 'O Chrome bloqueou a escolha da pasta. Clica outra vez em Exportar.';
    }
    return 'Não foi possível gravar a encomenda: ' + (error?.message || 'erro desconhecido');
}

async function escreverFicheiroWallapop(pasta, nome, conteudo) {
    let ultimoErro = null;
    for (let tentativa = 0; tentativa < 3; tentativa += 1) {
        let escrita = null;
        try {
            if (tentativa > 0) {
                try { await pasta.removeEntry(nome); } catch (_) { /* ficheiro pode nao existir */ }
            }
            const ficheiro = await pasta.getFileHandle(nome, { create: true });
            escrita = await ficheiro.createWritable({ keepExistingData: false });
            await escrita.write(conteudo);
            await escrita.close();
            return;
        } catch (error) {
            ultimoErro = error;
            if (escrita) {
                try { await escrita.abort(); } catch (_) { /* ignore */ }
            }
            if (!erroFicheiroEstadoDesatualizado(error) || tentativa === 2) throw error;
            await new Promise(resolver => setTimeout(resolver, 80 * (tentativa + 1)));
        }
    }
    throw ultimoErro;
}

function criarTextoEncomendaWallapop() {
    const itens = obterItensParaFicheirosPlataforma();
    const linhas = criarCabecalhoCodigoEncomenda().concat(itens.map(item => [
        Math.max(1, Number(item.quantidade) || 1),
        String(item.nome || '').trim(),
        `${formatarEuroWallapop(obterPrecoItemWallapop(item))} €`
    ].join('\t')));
    const envio = obterEnvioParaFicheirosPlataforma() || {};
    const portes = Number(envio.portes) || 0;
    const total = calcularTotalFicheirosPlataforma(itens, envio);
    linhas.push('');
    // Com portes (ex.: WhatsApp): mostra subtotal e portes antes do total, como nas encomendas do site.
    if (portes > 0) {
        const nomeEnvio = String(envio.nome || '').trim();
        linhas.push(`Subtotal:\t${formatarEuroWallapop(calcularTotalPrecoLoteWallapop(itens))} €`);
        linhas.push(`Portes de envio${nomeEnvio ? ` (${nomeEnvio})` : ''}:\t${formatarEuroWallapop(portes)} €`);
    }
    linhas.push(`Total:\t${formatarEuroWallapop(total)} €`);
    return '\ufeff' + anexarFigurasRepetidasAoTextoPlataforma(linhas).join('\r\n');
}

function criarLinhasDadosClienteOlx() {
    const dadosCliente = obterEncomendaGravadaFicheirosPlataforma()?.cliente || obterDadosClientePlataforma();
    const moradaCliente = [
        dadosCliente.morada,
        dadosCliente.cp,
        dadosCliente.cidade,
        dadosCliente.pais
    ].filter(Boolean).join(', ');
    return [
        `Nome:\t${obterEncomendaGravadaFicheirosPlataforma()?.nome_cliente || obterNomeClientePlataforma()}`,
        `Morada:\t${moradaCliente}`,
        `Telefone:\t${dadosCliente.telefone}`
    ];
}

// Encomendas do site: preço em vez do SKU e, no fim, subtotal, portes (ou entrega em mão) e total.
function criarTextoSitePlataforma() {
    const itens = obterItensParaFicheirosPlataforma();
    const envio = obterEnvioParaFicheirosPlataforma() || {};
    const portes = Number(envio.portes) || 0;
    const subtotal = calcularTotalPrecoLoteWallapop(itens);
    const total = obterTotalParaFicheirosPlataforma(subtotal, portes);
    const linhas = criarCabecalhoCodigoEncomenda().concat(itens.map(item => [
        Math.max(1, Number(item.quantidade) || 1),
        String(item.nome || '').trim(),
        `${formatarEuroWallapop(obterPrecoItemWallapop(item))} \u20ac`
    ].join('\t')));
    const nomeEnvio = String(envio.nome || '').trim();
    const entregaMao = metodoEnvioEntregaMaoPlataforma(envio.id || '')
        || normalizarTextoPlataforma(nomeEnvio).includes('entrega em mao');
    linhas.push('', `Subtotal:\t${formatarEuroWallapop(subtotal)} \u20ac`);
    if (entregaMao) {
        linhas.push(`${nomeEnvio || 'Entrega em m\u00e3o em Tomar'}:\t${formatarEuroWallapop(portes)} \u20ac`);
    } else {
        linhas.push(`Portes de envio${nomeEnvio ? ` (${nomeEnvio})` : ''}:\t${formatarEuroWallapop(portes)} \u20ac`);
    }
    linhas.push(`Total:\t${formatarEuroWallapop(total)} \u20ac`);
    return '\ufeff' + anexarFigurasRepetidasAoTextoPlataforma(linhas).join('\r\n');
}

function criarTextoInternoPlataforma() {
    if (obterPlataformaParaFicheiros() === 'Site') return criarTextoSitePlataforma();
    const linhas = criarCabecalhoCodigoEncomenda().concat(obterItensParaFicheirosPlataforma().map(item => [
        Math.max(1, Number(item.quantidade) || 1),
        String(item.nome || '').trim(),
        String(item.sku || '').trim()
    ].join('\t')));
    if (plataformaFicheiroClienteOlx(obterPlataformaParaFicheiros())) {
        const envio = obterEnvioParaFicheirosPlataforma();
        linhas.push(
            '',
            `Envio:\t${envio.nome} - ${formatarEuroWallapop(envio.portes)} \u20ac`,
            '',
            ...criarLinhasDadosClienteOlx()
        );
    }
    return '\ufeff' + anexarFigurasRepetidasAoTextoPlataforma(linhas).join('\r\n');
}

function formatarLinhaTxtProdutoPlataforma(item) {
    const quantidade = Math.max(1, Number(item.quantidade) || 1);
    const nome = String(item.nome || '').trim();
    const totalLinha = quantidade * obterPrecoItemWallapop(item);
    return `${quantidade}x ${nome} ${formatarEuroWallapop(totalLinha)} \u20ac`;
}

function normalizarMetodoEnvioTxtPlataforma(valor) {
    return normalizarTextoPlataforma(valor)
        .replace(/[^\p{L}\p{N}]+/gu, '_')
        .replace(/^_+|_+$/g, '');
}

function envioInPostTxtPlataforma(opcao) {
    const id = normalizarMetodoEnvioTxtPlataforma(opcao?.id || opcao?.metodo_envio);
    const nome = normalizarTextoPlataforma(opcao?.nome || opcao?.nome_exibicao || opcao?.metodo_envio_nome);
    return id.includes('inpost') || nome.includes('inpost');
}

function criarNotaInPostTxtPlataforma() {
    return 'Nota: com a InPost, a encomenda não é entregue em casa, mas sim num ponto de recolha à sua escolha. Se preferir este envio, indique-me o seu e-mail: vai receber uma mensagem da InPost onde pode escolher o ponto mais conveniente e completar os dados de envio.';
}

// Uma opção de envio no TXT do OLX: nome numa linha, portes e total bem separados na seguinte.
function linhasOpcaoEnvioTxtPlataforma(nome, portes, total) {
    return [
        `- ${nome}`,
        `    Custo: ${Number(portes || 0) > 0 ? `${formatarEuroWallapop(portes)} \u20ac` : 'sem custo'}   |   Total: ${formatarEuroWallapop(total)} \u20ac`,
        ''
    ];
}

function criarLinhasOutrosEnviosOlxPlataforma(envio, baseFiguras = null, opcaoAtual = null) {
    const regiao = envio?.regiao || document.getElementById('plataforma-pais-envio')?.value || 'portugal';
    const peso = Number(envio?.peso || calcularPesoPlataforma());
    const opcoes = obterOpcoesEnvioPlataforma(regiao, peso, obterPlataformaParaFicheiros());
    const metodoAtual = normalizarMetodoEnvioTxtPlataforma(envio?.id || envio?.metodo_envio);
    const nomeAtual = normalizarTextoPlataforma(envio?.nome);
    const alternativas = opcoes.filter(opcao => {
        const id = normalizarMetodoEnvioTxtPlataforma(opcao?.id);
        const nome = normalizarTextoPlataforma(opcao?.nome || opcao?.nome_exibicao);
        if (metodoAtual && id === metodoAtual) return false;
        if (nomeAtual && nome === nomeAtual) return false;
        return true;
    });
    const incluirNotaInPost = envioInPostTxtPlataforma(envio) || alternativas.some(envioInPostTxtPlataforma);

    if (!alternativas.length && !opcaoAtual) {
        return [
            'Pode ainda optar por outros tipos de envio disponíveis de acordo com as opções configuradas no site.',
            ...(incluirNotaInPost ? ['', criarNotaInPostTxtPlataforma()] : [])
        ];
    }

    const linhasOpcoes = [];
    // Todas as opções disponíveis (incluindo a escolhida, que nesta fase não tem destaque).
    const listaOpcoes = alternativas.map(opcao => ({
        nome: String(opcao?.nome || opcao?.nome_exibicao || opcao?.id || 'Envio').trim(),
        portes: Number(calcularPortesPlataforma(opcao?.valor) || 0)
    }));
    if (opcaoAtual && baseFiguras !== null) listaOpcoes.push({ nome: opcaoAtual.nome, portes: Number(opcaoAtual.portes || 0) });
    // Ordem: Entrega em mão, InPost e depois CTT (dentro de cada grupo, do mais barato para o mais caro).
    const grupoEnvioTxt = nome => {
        const n = String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        if (n.includes('entrega em mao')) return 0;
        if (n.includes('inpost')) return 1;
        if (n.includes('ctt')) return 2;
        return 3;
    };
    listaOpcoes.sort((a, b) => (grupoEnvioTxt(a.nome) - grupoEnvioTxt(b.nome)) || (a.portes - b.portes));
    // Só no TXT do OLX: a InPost aparece também "com seguro".
    listaOpcoes.forEach(({ nome: nomeOriginal, portes }) => {
        let nome = nomeOriginal;
        if (/inpost/i.test(nome) && !/seguro/i.test(nome)) nome = /com seguimento/i.test(nome) ? `${nome} e seguro` : `${nome} com seguro`;
        if (baseFiguras === null) {
            linhasOpcoes.push(`- ${nome}: ${formatarEuroWallapop(portes)} \u20ac`);
            return;
        }
        // Total com estes portes (o valor das figuras, com um eventual total manual, mantém-se).
        linhasOpcoes.push(...linhasOpcaoEnvioTxtPlataforma(nome, portes, arredondarDinheiroPlataforma(baseFiguras + portes)));
    });
    while (linhasOpcoes.length && linhasOpcoes[linhasOpcoes.length - 1] === '') linhasOpcoes.pop();
    return [
        'Ao valor das figuras acresce o custo da forma de entrega que escolher:',
        '',
        ...linhasOpcoes,
        ...(incluirNotaInPost ? ['', criarNotaInPostTxtPlataforma()] : []),
        // No fim, pergunta ao cliente qual das opções quer.
        '',
        'Qual destas formas de entrega prefere?'
    ];
}

function criarTextoClienteOlx() {
    const itens = obterItensParaFicheirosPlataforma();
    const envio = obterEnvioParaFicheirosPlataforma();
    const subtotal = itens.reduce((total, item) => (
        total + Math.max(1, Number(item.quantidade) || 1) * obterPrecoItemWallapop(item)
    ), 0);
    const totalGeral = obterTotalParaFicheirosPlataforma(subtotal, envio.portes);
    const numeroFiguras = itens.reduce((total, item) => total + Math.max(1, Number(item.quantidade) || 1), 0);
    // Valor das figuras para os outros envios: total geral sem os portes escolhidos (inclui um total manual).
    const baseFiguras = arredondarDinheiroPlataforma(totalGeral - Number(envio.portes || 0));
    // OLX: o texto vai para o cliente, por isso não leva a linha "Nome - Lote personalizado – CÓDIGO".
    const linhas = ['Produtos:'];
    itens.forEach(item => {
        linhas.push(formatarLinhaTxtProdutoPlataforma(item));
    });
    // Portes a 0 num envio que não é Entrega em mão = portes oferecidos: mostra só esse envio e o total a pagar.
    const portesOferecidos = Number(envio.portes || 0) === 0 && Boolean(envio.id || envio.nome)
        && !metodoEnvioEntregaMaoPlataforma(envio.id)
        && !/entrega em m[aã]o/i.test(String(envio.nome || ''));
    if (portesOferecidos) {
        linhas.push(
            '',
            `Figuras:\t${numeroFiguras}`,
            `Total das figuras:\t${formatarEuroWallapop(baseFiguras)} \u20ac`,
            '',
            `Envio: ${String(envio.nome || 'Envio').trim()} \u2013 portes oferecidos`,
            `Total a pagar:\t${formatarEuroWallapop(totalGeral)} \u20ac`,
            ...(envioInPostTxtPlataforma(envio) ? ['', criarNotaInPostTxtPlataforma()] : [])
        );
    } else {
    // Um só valor das figuras; os portes vêm na lista de envios (o escolhido em primeiro), cada um com o total.
    linhas.push(
        '',
        `Figuras:\t${numeroFiguras}`,
        `Total das figuras:\t${formatarEuroWallapop(baseFiguras)} \u20ac`,
        '',
        ...criarLinhasOutrosEnviosOlxPlataforma(envio, baseFiguras, { nome: envio.nome || 'Envio', portes: Number(envio.portes || 0) })
    );
    }
    linhas.push('', ...criarLinhasDadosClienteOlx());
    return '\ufeff' + linhas.join('\r\n');
}

function obterNomeClienteParaCabecalhoTxt() {
    return obterEncomendaGravadaFicheirosPlataforma()?.nome_cliente || obterNomeClientePlataforma();
}

function criarCabecalhoCodigoEncomenda() {
    const codigo = obterCodigoEncomendaAtual();
    if (!codigo) return [];
    const nomeCliente = obterNomeClienteParaCabecalhoTxt();
    return [`${nomeCliente} - Lote personalizado \u2013 ${codigo}`, ''];
}

// Nome do ficheiro TXT = primeira linha do texto ("Nome - Lote personalizado – CÓDIGO"); a pasta mantém o nome da encomenda.
function nomeFicheiroTxtPlataforma(nomeEncomenda) {
    const primeiraLinha = criarCabecalhoCodigoEncomenda()[0] || '';
    return `${limparNomePastaWallapop(primeiraLinha) || nomeEncomenda}.txt`;
}

function validarEncomendaRegistadaParaFicheiros() {
    if (obterCodigoEncomendaAtual()) return true;
    definirStatusWallapop('Registe primeiro a encomenda para incluir o c\u00f3digo nos ficheiros.', true);
    document.getElementById('btn-registar-wallapop')?.focus();
    return false;
}

function canvasParaBlobWallapop(canvas) {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Não foi possível gerar o PNG.')), 'image/png');
    });
}

async function criarFicheirosImagemPlataforma(itensFicheiros) {
    await garantirHtml2CanvasPlataforma();
    const paginasItens = dividirItensWallapop(itensFicheiros);
    if (!paginasItens.length) throw new Error('Nao existem folhas para exportar.');
    const totalPaginas = paginasItens.length;
    const totalFiguras = calcularTotalFigurasLoteWallapop(itensFicheiros);
    // OLX: a imagem vai sempre sem total (o preço vai no anúncio). WhatsApp e as outras levam o total.
    const totalPrecoLote = obterPlataformaParaFicheiros() === 'OLX' ? null : calcularTotalFicheirosPlataforma(itensFicheiros);
    const ficheiros = [];

    for (let indice = 0; indice < paginasItens.length; indice += 1) {
        const canvas = await gerarCanvasFolhaWallapop(
            paginasItens[indice],
            indice + 1,
            totalPaginas,
            totalFiguras,
            totalPrecoLote
        );
        const imagem = await canvasParaBlobWallapop(canvas);
        const nomeImagem = paginasItens.length === 1 ? 'foto anuncio.png' : `foto anuncio ${indice + 1}.png`;
        ficheiros.push({ nome: nomeImagem, conteudo: imagem });
    }

    return ficheiros;
}

let html2canvasPromessaPlataforma = null;

function garantirHtml2CanvasPlataforma() {
    if (typeof html2canvas === 'function') return Promise.resolve();
    if (html2canvasPromessaPlataforma) return html2canvasPromessaPlataforma;

    html2canvasPromessaPlataforma = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';
        script.async = true;
        script.onload = () => typeof html2canvas === 'function'
            ? resolve()
            : reject(new Error('A ferramenta de imagem nao ficou disponivel.'));
        script.onerror = () => reject(new Error('Nao foi possivel carregar a ferramenta de imagem.'));
        document.head.appendChild(script);
    });

    return html2canvasPromessaPlataforma;
}

// Ao exportar outra vez com outro total, apaga o ficheiro do preço anterior (ex.: "50,00.txt").
async function apagarFicheirosPrecoAntigosPlataforma(pasta, nomeAtual) {
    try {
        const antigos = [];
        for await (const [nome, entrada] of pasta.entries()) {
            if (entrada.kind === 'file' && nome !== nomeAtual && /^\d+,\d{2}\.txt$/.test(nome)) antigos.push(nome);
        }
        for (const nome of antigos) await pasta.removeEntry(nome);
    } catch (erro) {
        console.warn('Não foi possível apagar o ficheiro do preço anterior.', erro);
    }
}

async function descarregarImagemWallapop(opcoes = {}) {
    if (!validarEncomendaRegistadaParaFicheiros()) return false;
    const campoNome = document.getElementById('wallapop-nome-encomenda');
    const nomeEncomenda = limparNomePastaWallapop(obterNomeParaFicheirosPlataforma());
    if (!nomeEncomenda) {
        definirStatusWallapop('Indique um nome válido para a encomenda.', true);
        campoNome.focus();
        return false;
    }
    const itensFicheiros = obterItensParaFicheirosPlataforma();
    if (!itensFicheiros.length) {
        definirStatusWallapop('Adicione pelo menos um produto.', true);
        return false;
    }
    definirStatusWallapop('Escolhe a pasta de destino...');
    try {
        // O picker tem de abrir ainda no clique do utilizador.
        const pastaBase = opcoes.pastaBase || await obterPastaBaseWallapop();

        definirStatusWallapop('A gerar as imagens...');
        // Ficheiro com o preço no nome (ex.: "53,40.txt"): F2 + Ctrl+C para colar o preço no anúncio.
        const precoAnuncio = formatarEuroWallapop(calcularTotalFicheirosPlataforma(itensFicheiros));
        const ficheiros = [
            { nome: nomeFicheiroTxtPlataforma(nomeEncomenda), conteudo: criarTextoEncomendaWallapop() },
            { nome: `${precoAnuncio}.txt`, conteudo: precoAnuncio }
        ];
        const textoNotas = criarTextoNotasAnuncioPlataforma();
        if (textoNotas) {
            ficheiros.push({ nome: 'notas encomenda.txt', conteudo: textoNotas });
        }
        const ficheirosImagem = await criarFicheirosImagemPlataforma(itensFicheiros);
        ficheiros.push(...ficheirosImagem);

        definirStatusWallapop('A gravar os ficheiros...');
        // Voltar a obter a subpasta imediatamente antes de escrever (evita handle stale).
        const pastaEncomenda = await pastaBase.getDirectoryHandle(nomeEncomenda, { create: true });
        await apagarFicheirosPrecoAntigosPlataforma(pastaEncomenda, `${precoAnuncio}.txt`);
        for (const ficheiro of ficheiros) {
            await escreverFicheiroWallapop(pastaEncomenda, ficheiro.nome, ficheiro.conteudo);
        }
        definirStatusWallapop(`Pasta "${nomeEncomenda}" gravada com ${ficheirosImagem.length} imagem(ns).`);
        return true;
    } catch (error) {
        console.error(error);
        if (error?.name === 'AbortError') {
            definirStatusWallapop('Seleção da pasta cancelada.', true);
            return false;
        }
        definirStatusWallapop(mensagemErroGravarFicheirosPlataforma(error), true);
        return false;
    } finally {
        renderizarFolhaWallapop();
    }
}

async function guardarFicheirosPlataforma(opcoes = {}) {
    const plataforma = obterPlataformaParaFicheiros();
    if (plataformaGeraImagensFicheiro(plataforma)) {
        return descarregarImagemWallapop(opcoes);
    }
    if (!validarEncomendaRegistadaParaFicheiros()) return false;

    const campoNome = document.getElementById('wallapop-nome-encomenda');
    const nomeEncomenda = limparNomePastaWallapop(obterNomeParaFicheirosPlataforma());
    if (!nomeEncomenda) {
        definirStatusWallapop('Indique um nome v\u00e1lido para a encomenda.', true);
        campoNome.focus();
        return false;
    }
    if (!obterItensParaFicheirosPlataforma().length) {
        definirStatusWallapop('Adicione pelo menos um produto.', true);
        return false;
    }

    definirStatusWallapop('A preparar a pasta e os ficheiros...');
    try {
        const pastaBase = opcoes.pastaBase || await obterPastaBaseWallapop();
        const pastaEncomenda = await pastaBase.getDirectoryHandle(nomeEncomenda, { create: true });
        const textoNotas = criarTextoNotasAnuncioPlataforma();
        // Ficheiro com o preço no nome (ex.: "53,40.txt"), como nas plataformas com imagens.
        const precoAnuncio = formatarEuroWallapop(calcularTotalFicheirosPlataforma(obterItensParaFicheirosPlataforma()));
        // No OLX não é preciso o ficheiro do preço (apaga o de uma exportação anterior, se existir).
        const ficheiroCliente = plataformaFicheiroClienteOlx(plataforma);
        await apagarFicheirosPrecoAntigosPlataforma(pastaEncomenda, ficheiroCliente ? null : `${precoAnuncio}.txt`);
        if (!ficheiroCliente) await escreverFicheiroWallapop(pastaEncomenda, `${precoAnuncio}.txt`, precoAnuncio);
        if (ficheiroCliente) {
            definirStatusWallapop(`A gerar a imagem ${plataforma}...`);
            const ficheirosImagem = await criarFicheirosImagemPlataforma(obterItensParaFicheirosPlataforma());
            await escreverFicheiroWallapop(pastaEncomenda, nomeFicheiroTxtPlataforma(nomeEncomenda), criarTextoClienteOlx());
            if (textoNotas) await escreverFicheiroWallapop(pastaEncomenda, 'notas encomenda.txt', textoNotas);
            for (const ficheiro of ficheirosImagem) {
                await escreverFicheiroWallapop(pastaEncomenda, ficheiro.nome, ficheiro.conteudo);
            }
            definirStatusWallapop(`Pasta "${nomeEncomenda}" gravada com o ficheiro ${plataforma} e ${ficheirosImagem.length} imagem(ns).`);
        } else {
            await escreverFicheiroWallapop(pastaEncomenda, nomeFicheiroTxtPlataforma(nomeEncomenda), criarTextoInternoPlataforma());
            if (textoNotas) await escreverFicheiroWallapop(pastaEncomenda, 'notas encomenda.txt', textoNotas);
            definirStatusWallapop(`Ficheiro ${plataforma} gravado na pasta "${nomeEncomenda}".`);
        }
        return true;
    } catch (error) {
        console.error(error);
        if (error?.name === 'AbortError') {
            definirStatusWallapop('Sele\u00e7\u00e3o da pasta cancelada.', true);
            return false;
        }
        definirStatusWallapop(mensagemErroGravarFicheirosPlataforma(error), true);
        return false;
    }
}

function obterItensEncomendaWallapop() {
    return wallapopItens.map((item, indice) => ({
        id_produto: String(item.id),
        quantidade: Math.max(1, Number(item.quantidade) || 1),
        preco_unitario: obterPrecoItemWallapop(item),
        ordem: indice,
        permitir_stock_negativo: true
    }));
}

function extrairCodigoEncomendaDoTxt(conteudo) {
    const correspondencia = String(conteudo || '').match(
        /(?:pedido|c[o\u00f3]digo\s+da\s+encomenda|encomenda)\s*:?\s*([a-z0-9]+)/i
    );
    return correspondencia ? correspondencia[1].toUpperCase() : '';
}

function mostrarEdicaoPlataforma(encomenda) {
    const aviso = document.getElementById('plataforma-edicao');
    if (!aviso) return;
    if (!encomenda) {
        aviso.hidden = true;
        aviso.textContent = '';
        atualizarContagemFigurasPlataforma();
        return;
    }
    aviso.hidden = false;
    atualizarContagemFigurasPlataforma();
}

function obterQuantidadesAtuaisPlataforma() {
    return Object.fromEntries(wallapopItens.map(item => [
        String(item.id),
        Math.max(1, Number(item.quantidade) || 1)
    ]));
}

function obterReducoesStockPlataforma() {
    const originais = encomendaPlataformaEmEdicao?.quantidades_originais || {};
    const atuais = obterQuantidadesAtuaisPlataforma();
    return Object.entries(originais).map(([id, quantidadeOriginal]) => {
        const quantidadeAtual = Number(atuais[id] || 0);
        const produto = wallapopProdutos.find(item => String(item.id) === String(id));
        return {
            id,
            nome: produto?.nome || `Produto ${id}`,
            quantidade: Math.max(0, Number(quantidadeOriginal) - quantidadeAtual)
        };
    }).filter(item => item.quantidade > 0);
}

function obterNomeProdutoResumoStockPlataforma(id) {
    const produtoSelecionado = wallapopItens.find(item => String(item.id) === String(id));
    const produtoCatalogo = wallapopProdutos.find(item => String(item.id) === String(id));
    return produtoSelecionado?.nome || produtoCatalogo?.nome || `Produto ${id}`;
}

function obterResumoAlteracoesStockPlataforma(naoReporStock = []) {
    const originais = encomendaPlataformaEmEdicao?.quantidades_originais || {};
    const atuais = obterQuantidadesAtuaisPlataforma();
    const ids = new Set([...Object.keys(originais), ...Object.keys(atuais)]);
    const naoRepor = new Set((naoReporStock || []).map(id => String(id)));
    const retirar = [];
    const acrescentar = [];

    ids.forEach(id => {
        const quantidadeOriginal = Math.max(0, Number(originais[id] || 0));
        const quantidadeAtual = Math.max(0, Number(atuais[id] || 0));
        const diferenca = quantidadeAtual - quantidadeOriginal;
        if (diferenca > 0) {
            retirar.push({
                id,
                nome: obterNomeProdutoResumoStockPlataforma(id),
                quantidade: diferenca
            });
        } else if (diferenca < 0 && !naoRepor.has(String(id))) {
            acrescentar.push({
                id,
                nome: obterNomeProdutoResumoStockPlataforma(id),
                quantidade: Math.abs(diferenca)
            });
        }
    });

    return { retirar, acrescentar };
}

function criarListaResumoStockPlataforma(itens, vazio) {
    const lista = document.createElement('ul');
    lista.className = 'plataforma-stock-resumo-lista';
    if (!itens.length) {
        const item = document.createElement('li');
        item.className = 'plataforma-stock-resumo-vazio';
        item.textContent = vazio;
        lista.appendChild(item);
        return lista;
    }
    itens.forEach(alteracao => {
        const item = document.createElement('li');
        item.textContent = `${alteracao.quantidade} x ${alteracao.nome}`;
        lista.appendChild(item);
    });
    return lista;
}

function confirmarResumoAlteracoesStockPlataforma(naoReporStock = []) {
    if (!encomendaPlataformaEmEdicao) return Promise.resolve(true);
    const resumo = obterResumoAlteracoesStockPlataforma(naoReporStock);
    return new Promise(resolve => {
        const fundo = document.createElement('div');
        fundo.className = 'plataforma-stock-modal';
        const caixa = document.createElement('div');
        caixa.className = 'plataforma-stock-dialogo plataforma-stock-dialogo-resumo';
        const titulo = document.createElement('h2');
        titulo.textContent = 'Resumo das altera\u00e7\u00f5es de stock';
        const texto = document.createElement('p');
        texto.textContent = `Antes de gravar a encomenda ${obterCodigoEncomendaAtual()}, confirma o ajuste que ser\u00e1 feito no stock.`;

        const blocoRetirar = document.createElement('div');
        blocoRetirar.className = 'plataforma-stock-resumo-bloco';
        const tituloRetirar = document.createElement('h3');
        tituloRetirar.textContent = 'Vai retirar do stock';
        blocoRetirar.append(tituloRetirar, criarListaResumoStockPlataforma(resumo.retirar, 'Nada a retirar.'));

        const blocoAcrescentar = document.createElement('div');
        blocoAcrescentar.className = 'plataforma-stock-resumo-bloco';
        const tituloAcrescentar = document.createElement('h3');
        tituloAcrescentar.textContent = 'Vai acrescentar ao stock';
        blocoAcrescentar.append(tituloAcrescentar, criarListaResumoStockPlataforma(resumo.acrescentar, 'Nada a acrescentar.'));

        const acoes = document.createElement('div');
        acoes.className = 'plataforma-stock-acoes';
        const terminar = resposta => {
            fundo.remove();
            document.body.classList.remove('plataforma-modal-aberto');
            resolve(resposta);
        };
        const confirmar = document.createElement('button');
        confirmar.type = 'button';
        confirmar.className = 'wallapop-botao wallapop-botao-destaque wallapop-botao-guardar';
        confirmar.textContent = 'Gravar';
        confirmar.addEventListener('click', () => terminar(true));
        const cancelar = document.createElement('button');
        cancelar.type = 'button';
        cancelar.className = 'wallapop-botao';
        cancelar.textContent = 'Fechar';
        cancelar.addEventListener('click', () => terminar(false));

        acoes.append(confirmar, cancelar);
        // Título e botões no topo, sempre visíveis mesmo com listas compridas.
        const topo = document.createElement('div');
        topo.className = 'plataforma-stock-resumo-topo';
        topo.append(titulo, acoes);
        caixa.append(topo, texto, blocoRetirar, blocoAcrescentar);
        fundo.appendChild(caixa);
        document.body.appendChild(fundo);
        document.body.classList.add('plataforma-modal-aberto');
        confirmar.focus();
    });
}

function perguntarReposicaoStockPlataforma(reducao) {
    return new Promise(resolve => {
        const fundo = document.createElement('div');
        fundo.className = 'plataforma-stock-modal';
        const caixa = document.createElement('div');
        caixa.className = 'plataforma-stock-dialogo';
        const titulo = document.createElement('h2');
        titulo.textContent = 'Ajustar stock';
        const texto = document.createElement('p');
        texto.textContent = `${reducao.quantidade} unidade(s) de "${reducao.nome}" foram retiradas da encomenda. O que aconteceu a estas unidades?`;
        const acoes = document.createElement('div');
        acoes.className = 'plataforma-stock-acoes';

        const terminar = resposta => {
            fundo.remove();
            document.body.classList.remove('plataforma-modal-aberto');
            resolve(resposta);
        };
        const repor = document.createElement('button');
        repor.type = 'button';
        repor.className = 'wallapop-botao wallapop-botao-destaque';
        repor.textContent = 'Repor no stock';
        repor.addEventListener('click', () => terminar(true));
        const naoRepor = document.createElement('button');
        naoRepor.type = 'button';
        naoRepor.className = 'wallapop-botao plataforma-stock-incorreto';
        naoRepor.textContent = 'N\u00e3o repor, stock incorreto';
        naoRepor.addEventListener('click', () => terminar(false));
        const cancelar = document.createElement('button');
        cancelar.type = 'button';
        cancelar.className = 'wallapop-botao';
        cancelar.textContent = 'Cancelar altera\u00e7\u00f5es';
        cancelar.addEventListener('click', () => terminar(null));

        acoes.append(repor, naoRepor, cancelar);
        caixa.append(titulo, texto, acoes);
        fundo.appendChild(caixa);
        document.body.appendChild(fundo);
        document.body.classList.add('plataforma-modal-aberto');
        repor.focus();
    });
}

async function escolherReposicaoStockPlataforma() {
    const naoRepor = [];
    for (const reducao of obterReducoesStockPlataforma()) {
        const resposta = await perguntarReposicaoStockPlataforma(reducao);
        if (resposta === null) return null;
        if (resposta === false) naoRepor.push(reducao.id);
    }
    return naoRepor;
}

async function carregarEncomendaPlataformaPorCodigo(codigo) {
    const codigoNormalizado = String(codigo || '').trim().toUpperCase();
    if (!codigoNormalizado) throw new Error('Indique o c\u00f3digo da encomenda.');

    const { data, error } = await wallapopClient.rpc('obter_encomenda_plataforma_admin', {
        p_codigo_encomenda: codigoNormalizado
    });
    if (error) throw error;
    if (!data?.sucesso || !data?.encomenda) throw new Error(data?.erro || 'Encomenda n\u00e3o encontrada.');

    const encomenda = data.encomenda;
    const catalogo = Array.isArray(data.catalogo_itens) ? data.catalogo_itens : [];
    const produtosEncomenda = Array.isArray(encomenda.produtos) ? encomenda.produtos : [];
    const subtotalOriginal = produtosEncomenda.reduce((total, item) => (
        total + Math.max(1, Number(item.quantidade) || 1) * obterPrecoItemWallapop(item)
    ), 0);
    stockNegativoConfirmado = new Set();
    plataformaPortesManualAlterado = false;
    plataformaTotalManualAlterado = false;
    wallapopItens = catalogo.map(produto => {
        const reservado = produtosEncomenda.find(item => (
            String(item.id_produto || item.id || '') === String(produto.id)
        ));
        const atual = wallapopProdutos.find(item => String(item.id) === String(produto.id));
        const precoGravado = obterPrecoItemWallapop(reservado);
        const precoProduto = Number(atual?.preco ?? produto.preco ?? 0) || 0;
        return {
            ...produto,
            ...atual,
            id: produto.id || atual?.id,
            preco: precoGravado || precoProduto,
            preco_unitario: precoGravado || precoProduto,
            stock: Number.isFinite(Number(atual?.stock))
                ? Number(atual.stock)
                : Number(produto.stock),
            quantidade: Math.max(1, Number(reservado?.quantidade) || 1)
        };
    });
    const origemSiteEdicao = !String(encomenda.origem || '').trim()
        || String(encomenda.origem).trim().toLowerCase() === 'site';
    const origemEdicao = origemSiteEdicao ? 'Site' : encomenda.origem;
    encomendaPlataformaEmEdicao = {
        id: encomenda.id,
        codigo_encomenda: encomenda.codigo_encomenda,
        origem: origemEdicao,
        estado: encomenda.estado,
        stock_reposto: Boolean(encomenda.stock_reposto),
        telefone_cliente: encomenda.telefone_cliente || '',
        referencia_externa: encomenda.referencia_externa || '',
        subtotal_original: subtotalOriginal,
        portes_original: Number(encomenda.portes || 0),
        total_original: Number(encomenda.total || 0),
        quantidades_originais: Object.fromEntries(produtosEncomenda.map(item => [
            String(item.id_produto || item.id || ''),
            Math.max(1, Number(item.quantidade) || 1)
        ]).filter(([id]) => id))
    };
    encomendaPlataformaParaFicheiros = null;
    limparFigurasRepetidasListaPlataforma();
    wallapopRegistoConcluido = true;

    const seletor = document.getElementById('plataforma-tipo');
    seletor.value = origemEdicao;
    seletor.disabled = origemSiteEdicao;
    atualizarModoPlataforma();
    document.getElementById('wallapop-nome-encomenda').value = encomenda.nome_cliente || '';
    document.getElementById('wallapop-nome-cliente').value = '';
    document.getElementById('plataforma-telefone-cliente').value = encomenda.telefone_cliente || encomenda.referencia_externa || '';
    document.getElementById('plataforma-link-perfil').value = encomenda.origem === 'WhatsApp'
        ? (encomenda.telefone_cliente || encomenda.referencia_externa || '')
        : (encomenda.perfil_externo_url || '');
    atualizarPerfilExternoPlataforma();
    document.getElementById('plataforma-morada-cliente').value = encomenda.morada_cliente || '';
    document.getElementById('plataforma-cp-cliente').value = encomenda.cp_cliente || '';
    document.getElementById('plataforma-cidade-cliente').value = encomenda.cidade_cliente || '';

    selecionarPaisEnvioMoloniPlataforma(encomenda.pais_cliente, encomenda.regiao_envio);
    const metodoGravado = encomenda.metodo_envio
        || (encomenda.origem === 'Wallapop' ? 'wallapop'
            : (encomenda.origem === 'Vinted' ? 'vinted' : ''));
    const selectMetodo = document.getElementById('plataforma-metodo-envio');
    if (selectMetodo && metodoGravado && [...selectMetodo.options].some(opcao => opcao.value === metodoGravado)) {
        selectMetodo.value = metodoGravado;
    } else if (selectMetodo && encomenda.origem === 'Todocoleccion') {
        const fallback = [...selectMetodo.options].find(opcao => opcao.value === 'ctt_registado');
        if (fallback) selectMetodo.value = fallback.value;
    }
    atualizarVisibilidadeSeguimentoPlataforma();
    atualizarVisibilidadePortesManualPlataforma();
    const portesCalculadosAbertura = obterPortesCalculadosPlataforma();
    const campoPortes = document.getElementById('plataforma-portes-manual');
    if (campoPortes) {
        const portesGravados = Number(encomenda.portes || 0);
        campoPortes.value = portesGravados > 0
            ? formatarEuroWallapop(portesGravados)
            : '';
        plataformaPortesManualAlterado = portesGravados > 0
            && !valorIgualDinheiroPlataforma(portesGravados, portesCalculadosAbertura);
    }
    const campoTotal = document.getElementById('plataforma-total-manual');
    if (campoTotal) {
        const totalGravado = Number(encomenda.total || 0);
        campoTotal.value = totalGravado > 0
            ? formatarEuroWallapop(totalGravado)
            : '';
        plataformaTotalManualAlterado = totalGravado > 0
            && !valorIgualDinheiroPlataforma(totalGravado, totalCalculadoPlataforma(subtotalOriginal, Number(encomenda.portes || 0)));
    }
    atualizarResumoPlataforma();
    const campoSeguimento = document.getElementById('plataforma-codigo-seguimento');
    if (campoSeguimento) campoSeguimento.value = encomenda.codigo_seguimento || '';

    guardarItensWallapop();
    mostrarEdicaoPlataforma(encomendaPlataformaEmEdicao);
    atualizarBotaoRegistoPlataforma();
    renderizarResultadosWallapop();
    renderizarSelecionadosWallapop();
    renderizarFolhaWallapop();
    try {
        await carregarFichaClientePlataforma(encomenda.id);
    } catch (error) {
        console.warn('Nao foi possivel carregar a ficha do cliente externo.', error);
        renderizarFichaClientePlataforma(null);
    }
    return encomenda;
}

async function abrirEncomendaPlataformaPeloTxt(evento) {
    const input = evento.currentTarget;
    const ficheiro = input.files?.[0];
    input.value = '';
    if (!ficheiro) return;

    definirStatusWallapop('A abrir a encomenda...');
    try {
        const codigo = extrairCodigoEncomendaDoTxt(await ficheiro.text());
        if (!codigo) throw new Error('O TXT n\u00e3o cont\u00e9m o c\u00f3digo da encomenda. Gere novamente os ficheiros desta encomenda.');

        await carregarEncomendaPlataformaPorCodigo(codigo);
        definirStatusWallapop(`Encomenda ${codigo} aberta. Pode alterar produtos, quantidades e dados.`);
    } catch (error) {
        console.error(error);
        definirStatusWallapop('Erro ao abrir: ' + (error.message || 'erro desconhecido'), true);
    }
}

async function novaEncomendaPlataforma() {
    const temDados = wallapopItens.length
        || String(document.getElementById('plataforma-link-perfil')?.value || '').trim()
        || String(document.getElementById('plataforma-notas-anuncio')?.value || '').trim()
        || encomendaPlataformaEmEdicao;
    if (temDados && !(await mostrarConfirmacaoSite('Come\u00e7ar uma nova encomenda e limpar a lista atual?', {
        titulo: "Nova encomenda",
        textoConfirmar: "Começar",
        textoCancelar: "Fechar"
    }))) return;
    encomendaPlataformaEmEdicao = null;
    stockNegativoConfirmado = new Set();
    wallapopRegistoConcluido = false;
    wallapopItens = [];
    limparFigurasRepetidasListaPlataforma();
    limparNotasAnuncioPlataforma();
    limparRascunhoClientePlataforma();
    guardarItensWallapop();
    const seletor = document.getElementById('plataforma-tipo');
    if (seletor.value === 'Site') seletor.value = 'Wallapop';
    seletor.disabled = false;
    document.getElementById('wallapop-nome-encomenda').value = '';
    document.getElementById('wallapop-nome-cliente').value = '';
    document.getElementById('plataforma-link-perfil').value = '';
    limparDadosClientePlataforma();
    selecionarPaisEnvioPlataforma('portugal');
    const campoSeguimento = document.getElementById('plataforma-codigo-seguimento');
    if (campoSeguimento) campoSeguimento.value = '';
    ['plataforma-portes-manual', 'plataforma-total-manual', 'plataforma-lista-produtos', 'plataforma-notas-anuncio'].forEach(id => {
        const campo = document.getElementById(id);
        if (campo) {
            campo.value = '';
            campo.dispatchEvent(new Event('input', { bubbles: true }));
        }
    });
    plataformaPortesManualAlterado = false;
    plataformaTotalManualAlterado = false;
    atualizarPreviaListaProdutosPlataforma();
    perfilExternoDetetado = null;
    fichaClientePlataformaAtual = null;
    atualizarPerfilExternoPlataforma();
    renderizarFichaClientePlataforma(null);
    mostrarEdicaoPlataforma(null);
    atualizarBotaoRegistoPlataforma();
    atualizarModoPlataforma();
    renderizarSelecionadosWallapop();
    renderizarFolhaWallapop();
    definirStatusWallapop('Nova encomenda pronta.');
}

async function registarEncomendaWallapop() {
    if (registoPlataformaEmCurso) return;

    let plataforma = obterPlataformaAtual();
    const eraEdicao = Boolean(encomendaPlataformaEmEdicao);
    const edicaoComVoltaEncomendas = eraEdicao && edicaoVeioDaPaginaEncomendasPlataforma();
    const plataformaOriginalEdicao = encomendaPlataformaEmEdicao?.origem || '';
    const botao = document.getElementById('btn-registar-wallapop');
    const campoPerfil = document.getElementById('plataforma-link-perfil');
    let linkPerfil = campoPerfil.value.trim();
    let perfil = null;

    if (!linkPerfil && eraEdicao && plataforma === 'WhatsApp') {
        const telefoneWhatsapp = obterTelefoneWhatsappAtualPlataforma();
        if (telefoneWhatsapp) {
            campoPerfil.value = telefoneWhatsapp;
            linkPerfil = telefoneWhatsapp;
            atualizarPerfilExternoPlataforma();
        }
    }

    if (!linkPerfil && !eraEdicao) {
        definirStatusWallapop('Cole primeiro o link do perfil ou o número WhatsApp do cliente.', true);
        campoPerfil.focus();
        return;
    }
    if (linkPerfil) {
        perfil = analisarLinkPerfilPlataforma(linkPerfil);
        if (!perfil || perfil.erro) {
            definirStatusWallapop(perfil?.erro || 'Link do perfil inv\u00e1lido.', true);
            document.getElementById('plataforma-link-perfil').focus();
            return;
        }
        perfilExternoDetetado = perfil;
    }

    if (perfil) {
        if (perfil.plataforma === 'WhatsApp') {
            if (!fichaClientePlataformaAtual) {
                await carregarFichaClientePorPerfilPlataforma({ abrirCriacao: false }).catch(() => null);
            }
            const campoNome = document.getElementById('wallapop-nome-encomenda');
            const campoUtilizador = document.getElementById('wallapop-nome-cliente');
            const campoTelefone = document.getElementById('plataforma-telefone-cliente');
            const telefone = perfil.telefone || perfil.utilizador;
            if (!eraEdicao && !campoNome.value.trim()) campoNome.value = perfil.utilizador;
            if (!campoUtilizador.value.trim()) campoUtilizador.value = perfil.utilizador;
            if (!campoTelefone.value.trim()) campoTelefone.value = telefone;
            if (!fichaClientePlataformaAtual) renderizarFichaClientePlataforma(null);
        } else if (!fichaClientePlataformaAtual) {
            const ficha = await carregarFichaClientePorPerfilPlataforma();
            if (!ficha) {
                document.getElementById('plataforma-link-perfil').focus();
                return;
            }
        }
    }
    const nomeCliente = obterNomeClientePlataforma();

    if (wallapopRegistoConcluido && !encomendaPlataformaEmEdicao) {
        definirStatusWallapop(`Esta encomenda ${plataforma} já foi registada.`, true);
        return;
    }
    if (!nomeCliente) {
        definirStatusWallapop(`Indique o nome ou utilizador do cliente ${plataforma}.`, true);
        document.getElementById('wallapop-nome-encomenda').focus();
        return;
    }
    if (!wallapopItens.length) {
        definirStatusWallapop('Adicione pelo menos um produto.', true);
        return;
    }
    if (!(await confirmarFaltasStockPlataforma())) {
        definirStatusWallapop('Encomenda n\u00e3o registada. Confirma primeiro os produtos sem stock.', true);
        return;
    }

    if (podeEditarPortesManuaisPlataforma()) {
        const portesValidos = parseEuroManualPlataforma(
            document.getElementById('plataforma-portes-manual')?.value
        );
        if (portesValidos === null) {
            definirStatusWallapop('Indique um valor de portes v\u00e1lido (ex.: 4,50).', true);
            document.getElementById('plataforma-portes-manual')?.focus();
            return;
        }
        if (campoTotalManualPreenchidoPlataforma()) {
            const totalValido = parseEuroManualPlataforma(
                document.getElementById('plataforma-total-manual')?.value
            );
            if (totalValido === null) {
                definirStatusWallapop('Indique um total de encomenda v\u00e1lido (ex.: 28,05).', true);
                document.getElementById('plataforma-total-manual')?.focus();
                return;
            }
        }
    }
    if (!podeEditarPortesManuaisPlataforma()
        && podeUsarTotalManualPlataforma()
        && campoTotalManualPreenchidoPlataforma()) {
        const totalValido = parseEuroManualPlataforma(
            document.getElementById('plataforma-total-manual')?.value
        );
        if (totalValido === null) {
            definirStatusWallapop('Indique um total de encomenda válido (ex.: 28,05).', true);
            return;
        }
    }

    const envio = obterEnvioPlataforma();
    const dadosCliente = obterDadosClientePlataforma();
    const subtotal = calcularSubtotalPlataforma();
    const total = obterTotalManualPlataforma(subtotal, envio.portes);
    const naoReporStock = encomendaPlataformaEmEdicao
        ? await escolherReposicaoStockPlataforma()
        : [];
    if (naoReporStock === null) {
        definirStatusWallapop('Altera\u00e7\u00f5es n\u00e3o gravadas.');
        return;
    }
    const confirmado = encomendaPlataformaEmEdicao
        ? await confirmarResumoAlteracoesStockPlataforma(naoReporStock)
        : await mostrarConfirmacaoSite(
            `Registar a encomenda ${plataforma} de ${nomeCliente} por ${formatarEuroWallapop(total)} € e descontar o stock?`,
            { titulo: "Registar encomenda", textoConfirmar: "Registar", textoCancelar: "Fechar" }
        );
    if (!confirmado) return;

    registoPlataformaEmCurso = true;
    botao.disabled = true;
    definirStatusWallapop(encomendaPlataformaEmEdicao
        ? 'A validar o stock e gravar as alterações...'
        : 'A validar o stock e registar a encomenda...');
    try {
        const parametros = {
            p_itens: obterItensEncomendaWallapop(),
            p_nome_cliente: nomeCliente,
            // Ao editar, mantém a referência existente (ex.: nº da encomenda Todocoleccion,
            // usado para marcar enviada e enviar mensagens ao comprador).
            p_referencia_externa: plataforma === 'WhatsApp'
                ? (dadosCliente.telefone || null)
                : (encomendaPlataformaEmEdicao?.referencia_externa || null),
            p_regiao_envio: envio.regiao || null,
            p_metodo_envio: envio.id || null,
            p_metodo_envio_nome: envio.nome || null,
            p_portes: envio.portes || 0,
            p_total: totalManualAtivoPlataforma(subtotal, envio.portes)
                ? total
                : null,
            p_telefone_cliente: dadosCliente.telefone || null,
            p_morada_cliente: dadosCliente.morada || null,
            p_cp_cliente: dadosCliente.cp || null,
            p_cidade_cliente: dadosCliente.cidade || null,
            p_pais_cliente: obterPaisEnvioSelecionadoPlataforma()
        };
        const nomeFuncao = encomendaPlataformaEmEdicao
            ? 'atualizar_encomenda_plataforma_admin'
            : 'criar_encomenda_plataforma_admin';
        if (encomendaPlataformaEmEdicao) {
            parametros.p_encomenda_id = String(encomendaPlataformaEmEdicao.id);
            parametros.p_nao_repor_ids = naoReporStock;
        } else {
            parametros.p_plataforma = plataforma;
        }
        const { data, error } = await wallapopClient.rpc(nomeFuncao, parametros);
        if (error) throw error;

        if (!data?.sucesso) {
            const indisponiveis = Array.isArray(data?.produtos_sem_stock)
                ? data.produtos_sem_stock.map(item => item.nome).filter(Boolean)
                : [];
            throw new Error(indisponiveis.length
                ? `Stock insuficiente: ${indisponiveis.join(', ')}.`
                : 'Não foi possível validar o stock.');
        }

        wallapopRegistoConcluido = true;
        const codigo = data.encomenda?.codigo_encomenda || obterCodigoEncomendaAtual();
        let avisoPerfil = '';

        const encomendaId = String(data.encomenda?.id || encomendaPlataformaEmEdicao?.id || '');
        if (encomendaId && eraEdicao && plataformaOriginalEdicao && plataformaOriginalEdicao !== 'Site'
            && plataforma !== 'Site' && plataformaOriginalEdicao !== plataforma) {
            const origemAtualizada = {
                origem: plataforma,
                metodo_pagamento: plataforma
            };
            const { error: erroOrigem } = await wallapopClient
                .from('encomendas')
                .update(origemAtualizada)
                .eq('id', encomendaId);
            if (erroOrigem) {
                console.error('Erro ao atualizar origem da encomenda:', erroOrigem);
                avisoPerfil += ` A encomenda foi gravada, mas continuou marcada como ${plataformaOriginalEdicao}.`;
            }
        }
        const metodoEnvio = obterEnvioPlataforma().id;
        const campoSeguimentoGravar = document.getElementById('plataforma-codigo-seguimento');
        // O campo saiu desta pagina: o codigo de envio e gerido na ficha da encomenda (Encomendas).
        if (campoSeguimentoGravar && encomendaId && !metodoEnvioEntregaMaoPlataforma(metodoEnvio)) {
            const codigoSeguimento = campoSeguimentoGravar.value.trim();
            const { error: erroSeguimento } = await wallapopClient
                .from('encomendas')
                .update({ codigo_seguimento: codigoSeguimento || null })
                .eq('id', encomendaId);
            if (erroSeguimento) {
                console.error('Erro ao gravar código de seguimento:', erroSeguimento);
                avisoPerfil += ' A encomenda foi gravada, mas o código de envio não ficou atualizado.';
            }
        }

        if (linkPerfil && plataforma !== 'WhatsApp') {
            const associacao = await wallapopClient.rpc('associar_perfil_encomenda_admin', {
                p_encomenda_id: String(data.encomenda?.id || encomendaPlataformaEmEdicao?.id),
                p_url_perfil: linkPerfil
            });
            if (associacao.error || associacao.data?.sucesso === false) {
                avisoPerfil = ' A encomenda foi gravada, mas o perfil do cliente n\u00e3o ficou associado.';
                console.error('Erro ao associar perfil externo:', associacao.error || associacao.data);
            } else {
                renderizarFichaClientePlataforma(associacao.data);
                const numeroCliente = Number(associacao.data?.resumo?.encomendas || associacao.data?.numero_encomenda_cliente || 0);
                if (numeroCliente > 1) avisoPerfil = ` ${formatarOrdinalEncomendaPlataforma(numeroCliente)} deste cliente.`;
            }
        } else if (plataforma === 'WhatsApp' && fichaClientePlataformaAtual?.cliente?.id) {
            const associacao = await wallapopClient.rpc('associar_cliente_encomenda_whatsapp_admin', {
                p_encomenda_id: String(data.encomenda?.id || encomendaPlataformaEmEdicao?.id),
                p_cliente_id: fichaClientePlataformaAtual.cliente.id
            });
            if (associacao.error || associacao.data?.sucesso === false) {
                avisoPerfil = ' A encomenda foi gravada, mas não ficou associada à ficha do cliente.';
                console.error('Erro ao associar cliente WhatsApp:', associacao.error || associacao.data);
            } else {
                renderizarFichaClientePlataforma(associacao.data);
                const numeroCliente = Number(associacao.data?.resumo?.encomendas || associacao.data?.numero_encomenda_cliente || 0);
                if (numeroCliente > 1) avisoPerfil = ` ${formatarOrdinalEncomendaPlataforma(numeroCliente)} deste cliente.`;
            }
        } else {
            renderizarFichaClientePlataforma(null);
        }
        const nomeEncomendaAutomatico = comporNomeEncomendaPlataforma(codigo, nomeCliente, plataforma);
        encomendaPlataformaParaFicheiros = {
            codigo_encomenda: codigo,
            plataforma,
            nome_cliente: nomeCliente,
            nome_encomenda: nomeEncomendaAutomatico,
            notas_anuncio: plataformaNotasAnuncioAtual,
            envio: { ...envio, total },
            cliente: { ...dadosCliente },
            figuras_repetidas: [...plataformaFigurasRepetidasEncomenda],
            itens: wallapopItens.map(item => ({
                ...item,
                imagens: Array.isArray(item.imagens) ? [...item.imagens] : item.imagens
            }))
        };
        encomendaPlataformaEmEdicao = null;
        wallapopRegistoConcluido = false;
        wallapopItens = [];
        limparFigurasRepetidasListaPlataforma();
        limparNotasAnuncioPlataforma();
        limparRascunhoClientePlataforma();
        stockNegativoConfirmado = new Set();
        guardarItensWallapop();
        const seletorTipoLimpar = document.getElementById('plataforma-tipo');
        if (seletorTipoLimpar.value === 'Site') seletorTipoLimpar.value = 'Wallapop';
        seletorTipoLimpar.disabled = false;
        document.getElementById('wallapop-nome-encomenda').value = '';
        document.getElementById('wallapop-nome-cliente').value = '';
        document.getElementById('plataforma-link-perfil').value = '';
        const campoSeguimentoLimpar = document.getElementById('plataforma-codigo-seguimento');
        if (campoSeguimentoLimpar) campoSeguimentoLimpar.value = '';
        const campoPortesLimpar = document.getElementById('plataforma-portes-manual');
        if (campoPortesLimpar) campoPortesLimpar.value = '';
        const campoTotalLimpar = document.getElementById('plataforma-total-manual');
        if (campoTotalLimpar) campoTotalLimpar.value = '';
        const listaProdutos = document.getElementById('plataforma-lista-produtos');
        if (listaProdutos) listaProdutos.value = '';
        atualizarBotaoAnalisarListaPlataforma();
        const previaLista = document.getElementById('plataforma-lista-previa');
        if (previaLista) {
            previaLista.hidden = true;
            previaLista.textContent = '';
        }
        limparDadosClientePlataforma();
        perfilExternoDetetado = null;
        fichaClientePlataformaAtual = null;
        atualizarPerfilExternoPlataforma();
        renderizarFichaClientePlataforma(null);
        mostrarEdicaoPlataforma(null);
        atualizarModoPlataforma();
        atualizarBotaoRegistoPlataforma();
        renderizarResultadosWallapop();
        renderizarSelecionadosWallapop();
        renderizarFolhaWallapop();
        definirStatusWallapop(
            eraEdicao
                ? `Encomenda ${codigo} gravada e lista limpa. Pode gravar os ficheiros ou iniciar outra encomenda.${avisoPerfil}`
                : `Encomenda ${codigo} gravada e lista limpa. Pode gravar os ficheiros da encomenda anterior ou iniciar a seguinte.${avisoPerfil}`
        );
        await carregarCatalogoWallapop();
        renderizarResultadosWallapop();
        renderizarSelecionadosWallapop();
        renderizarFolhaWallapop();
        if (window.history?.replaceState) {
            const url = new URL(window.location.href);
            if (url.searchParams.has('editar')) {
                url.searchParams.delete('editar');
                url.searchParams.delete('voltar');
                window.history.replaceState({}, '', url.pathname + url.search + url.hash);
            }
        }
        if (edicaoComVoltaEncomendas) {
            window.location.assign('encomendas.html');
            return;
        }
    } catch (error) {
        console.error(error);
        botao.disabled = false;
        definirStatusWallapop('Erro ao registar: ' + (error.message || 'erro desconhecido'), true);
    } finally {
        registoPlataformaEmCurso = false;
    }
}

async function limparListaWallapop() {
    if (!wallapopItens.length) return;
    if (!(await mostrarConfirmacaoSite('Limpar todos os produtos da lista?', {
        titulo: "Limpar lista",
        textoConfirmar: "Limpar",
        textoCancelar: "Fechar"
    }))) return;
    wallapopItens = [];
    limparFigurasRepetidasListaPlataforma();
    limparNotasAnuncioPlataforma();
    guardarItensWallapop();
    guardarRascunhoClientePlataforma();
    marcarWallapopPorRegistar();
    renderizarSelecionadosWallapop();
    renderizarFolhaWallapop();
    definirStatusWallapop('Lista limpa.');
}

async function iniciarWallapopAdmin() {
    const bloqueio = document.getElementById('wallapop-bloqueio');
    try {
        await window.carregarScriptSupabase();
        if (typeof supabase === 'undefined') throw new Error('A biblioteca Supabase não carregou.');
        wallapopClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
        window.AvisosStockAdmin?.configurar({ client: wallapopClient, status: definirStatusWallapop });
        const user = await validarAdminRapido(wallapopClient, bloqueio);
        if (!user) return;

        if (typeof window.mostrarNavegacaoAdminValidada === 'function') window.mostrarNavegacaoAdminValidada(); else document.addEventListener('DOMContentLoaded', () => window.mostrarNavegacaoAdminValidada?.(), { once: true });
        if (typeof garantirTabelaPortesCarregada === 'function') {
            await garantirTabelaPortesCarregada().catch(() => {});
        }
        // Ficha de cliente carrega sob pedido (abrir ficha / criar a partir do perfil).
        await carregarCatalogoWallapop();
        bloqueio.hidden = true;
        document.getElementById('wallapop-aplicacao').hidden = false;
        sincronizarCamposNotasAnuncioPlataforma();
        renderizarResultadosWallapop();
        renderizarSelecionadosWallapop();
        renderizarFolhaWallapop();
        atualizarModoPlataforma();
        atualizarOpcoesEnvioPlataforma();

        const codigoEditar = new URLSearchParams(window.location.search).get('editar');
        if (codigoEditar) {
            try {
                definirStatusWallapop('A abrir a encomenda...');
                const encomenda = await carregarEncomendaPlataformaPorCodigo(codigoEditar);
                const avisoFatura = encomenda?.moloni_document_id || encomenda?.moloni_fatura_numero
                    ? ' Aten\u00e7\u00e3o: esta encomenda j\u00e1 tem fatura no Moloni, que n\u00e3o muda com estas altera\u00e7\u00f5es.'
                    : '';
                definirStatusWallapop(`Encomenda ${encomenda.codigo_encomenda} aberta. Pode alterar produtos, quantidades e dados.${avisoFatura}`, Boolean(avisoFatura));
            } catch (error) {
                console.error(error);
                definirStatusWallapop('Erro ao abrir: ' + (error.message || 'erro desconhecido'), true);
            }
        } else {
            await restaurarRascunhoClientePlataforma();
        }
    } catch (error) {
        console.error(error);
        bloqueio.textContent = 'Erro ao abrir a ferramenta: ' + (error.message || 'sem detalhe disponível');
    }
}

document.getElementById('wallapop-pesquisa')?.addEventListener('input', renderizarResultadosWallapop);
document.getElementById('plataforma-notas-anuncio')?.addEventListener('input', evento => {
    atualizarNotasAnuncioPlataforma(evento.target.value);
});
document.getElementById('btn-analisar-lista-produtos').addEventListener('click', abrirRevisaoListaProdutosPlataforma);
document.getElementById('plataforma-lista-produtos')?.addEventListener('input', () => {
    atualizarBotaoAnalisarListaPlataforma();
    clearTimeout(window.__plataformaListaPreviaTimer);
    window.__plataformaListaPreviaTimer = setTimeout(atualizarPreviaListaProdutosPlataforma, 180);
});
document.getElementById('plataforma-lista-produtos')?.addEventListener('paste', () => {
    clearTimeout(window.__plataformaListaPreviaTimer);
    window.__plataformaListaPreviaTimer = setTimeout(atualizarPreviaListaProdutosPlataforma, 80);
});
document.getElementById('plataforma-lista-produtos')?.addEventListener('keydown', evento => {
    if (evento.key === 'Enter' && (evento.ctrlKey || evento.metaKey)) {
        evento.preventDefault();
        abrirRevisaoListaProdutosPlataforma();
    }
});
document.getElementById('btn-limpar-wallapop')?.addEventListener('click', limparListaWallapop);
document.getElementById('btn-descarregar-wallapop').addEventListener('click', guardarFicheirosPlataforma);
document.getElementById('btn-registar-wallapop').addEventListener('click', registarEncomendaWallapop);
document.getElementById('btn-apagar-encomenda-plataforma')?.addEventListener('click', apagarEncomendaPlataformaEmEdicao);
document.getElementById('btn-abrir-encomenda-txt')?.addEventListener('click', () => {
    document.getElementById('ficheiro-encomenda-txt')?.click();
});
document.getElementById('ficheiro-encomenda-txt')?.addEventListener('change', abrirEncomendaPlataformaPeloTxt);
document.getElementById('btn-nova-encomenda-plataforma')?.addEventListener('click', novaEncomendaPlataforma);
document.getElementById('wallapop-nome-encomenda').addEventListener('input', marcarWallapopPorRegistar);
document.getElementById('wallapop-nome-cliente').addEventListener('input', marcarWallapopPorRegistar);
document.getElementById('wallapop-nome-encomenda').addEventListener('input', guardarRascunhoClientePlataforma);
document.getElementById('wallapop-nome-cliente').addEventListener('input', guardarRascunhoClientePlataforma);
document.getElementById('plataforma-telefone-cliente')?.addEventListener('input', () => {
    marcarWallapopPorRegistar();
    guardarRascunhoClientePlataforma();
});
document.getElementById('plataforma-morada-cliente')?.addEventListener('input', () => {
    marcarWallapopPorRegistar();
    guardarRascunhoClientePlataforma();
});
document.getElementById('plataforma-cp-cliente')?.addEventListener('input', () => {
    marcarWallapopPorRegistar();
    guardarRascunhoClientePlataforma();
});
document.getElementById('plataforma-cidade-cliente')?.addEventListener('input', () => {
    marcarWallapopPorRegistar();
    guardarRascunhoClientePlataforma();
});
document.getElementById('plataforma-codigo-seguimento')?.addEventListener('input', () => {
    marcarWallapopPorRegistar();
    guardarRascunhoClientePlataforma();
});
document.getElementById('plataforma-tipo').addEventListener('change', () => {
    atualizarModoPlataforma();
    guardarRascunhoClientePlataforma();
});
document.getElementById('plataforma-link-perfil').addEventListener('input', () => {
    atualizarPerfilExternoPlataforma();
    marcarWallapopPorRegistar();
    guardarRascunhoClientePlataforma();
    clearTimeout(window.__plataformaPerfilTimer);
    window.__plataformaPerfilTimer = setTimeout(() => {
        carregarFichaClientePorPerfilPlataforma().catch(error => {
            console.error('Erro ao carregar ficha pelo perfil.', error);
            definirStatusWallapop('Erro ao carregar ficha do cliente: ' + (error.message || 'sem detalhe'), true);
        }).finally(() => {
            guardarRascunhoClientePlataforma();
        });
    }, 350);
});
document.getElementById('plataforma-pais-envio').addEventListener('change', () => {
    mostrarAvisoPaisPerfilPlataforma(false);
    marcarWallapopPorRegistar();
    atualizarOpcoesEnvioPlataforma();
    guardarRascunhoClientePlataforma();
});
document.getElementById('plataforma-metodo-envio').addEventListener('change', () => {
    marcarWallapopPorRegistar();
    atualizarVisibilidadeSeguimentoPlataforma();
    atualizarVisibilidadePortesManualPlataforma();
    atualizarResumoPlataforma();
    guardarRascunhoClientePlataforma();
});
document.getElementById('plataforma-portes-manual')?.addEventListener('input', () => {
    plataformaPortesManualAlterado = true;
    marcarWallapopPorRegistar();
    atualizarResumoPlataforma();
    guardarRascunhoClientePlataforma();
});
document.getElementById('plataforma-total-manual')?.addEventListener('input', () => {
    plataformaTotalManualAlterado = true;
    marcarWallapopPorRegistar();
    atualizarResumoPlataforma();
    guardarRascunhoClientePlataforma();
});
window.addEventListener('load', iniciarWallapopAdmin);

atualizarBotaoAnalisarListaPlataforma();
