(function () {
'use strict';

// A ficha também abre fora dos Mapas (ex.: Estatísticas). Não depender de funções dessas páginas.
function normalizarImagensMapa(imagens) {
    let lista = imagens;
    if (typeof lista === "string") {
        try {
            lista = JSON.parse(lista);
        } catch (_erro) {
            lista = String(lista).split(/[\n,]+/);
        }
    }
    if (!Array.isArray(lista)) return [];
    return lista
        .map((item) => {
            if (typeof item === "string") {
                const texto = item.trim();
                if (!texto) return "";
                if ((texto.startsWith('"') && texto.endsWith('"')) || (texto.startsWith("'") && texto.endsWith("'"))) {
                    try {
                        return String(JSON.parse(texto) || "").trim();
                    } catch (_erro) {
                        return texto.slice(1, -1).trim();
                    }
                }
                return texto;
            }
            if (item && typeof item === "object") {
                return String(item.url || item.secure_url || item.src || "").trim();
            }
            return String(item || "").trim();
        })
        .filter(Boolean);
}

function chamarFuncaoPaginaMapa(nome, ...args) {
    const fn = window[nome];
    return typeof fn === "function" ? fn(...args) : undefined;
}

function normalizarProdutoPaginaMapa(produto) {
    return chamarFuncaoPaginaMapa("normalizarProdutoMapa", produto)
        || { ...produto, imagens: normalizarImagensMapa(produto?.imagens) };
}

let mapasFornecedoresFichasCache = null;
let mapasFornecedoresFichasPromessa = null;
let galeriaProdutoMapaEstado = { imagens: [], indice: 0, nome: "" };

function normalizarTextoProdutoMapa(valor) {
    return String(valor || "")
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
}

function textoLegoProdutoModal(valor) {
    const texto = normalizarTextoProdutoMapa(valor);
    if (texto === "sim") return "sim";
    if (texto === "nao") return "não";
    return "";
}

function formatarTemaProdutoMapa(valor) {
    return typeof formatarTemaSite === "function" ? formatarTemaSite(valor) : String(valor || "").trim();
}

function formatarEuroProdutoModal(valor) {
    return Number(valor || 0).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Preço de venda recomendado = (custo + lucro) + IVA 23%, arredondado aos 0,05 € seguintes, mínimo 1,75 €.
// Lucro = o maior entre o lucro fixo do fornecedor e 70% do custo, + 0,10 € por cada 10 g acima de 10 g.
//  - Lote 50 (chega em ~12 dias): lucro fixo 0,82 € (figuras até 0,60 € ficam a 1,75 €).
//  - Restantes fornecedores (~28 dias, mais dinheiro parado): lucro fixo 0,90 €.
// Os portes são pagos pelo comprador; o extra por peso cobre embalagem e espaço das figuras grandes.
const IVA_PRECO_RECOMENDADO = 0.23;
const PRECO_RECOMENDADO_MINIMO = 1.75;
const LUCRO_FIXO_LOTE50 = 0.82;
const LUCRO_FIXO_OUTROS = 0.90;
const LUCRO_PERCENTAGEM_CUSTO = 0.70;
const EXTRA_POR_10G_ACIMA = 0.10;
const PESO_BASE_RECOMENDADO_G = 10;
const CUSTO_MAXIMO_LOTE50_SEM_FORNECEDOR = 0.60;

function converterNumeroPrecoModal(valor) {
    const numero = Number(String(valor ?? "").replace(/\s|€/g, "").replace(",", "."));
    return Number.isFinite(numero) ? numero : 0;
}

function eFornecedorLote50ProdutoModal(nome) {
    return String(nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "") === "lote50";
}

// Fornecedor de onde vem o preço de compra: o que tem esse preço registado; senão o mais barato comprado.
function obterFornecedorPrecoCompraProdutoModal(produto, custo) {
    const linhas = Object.entries(obterObjetoFornecedoresProdutoMapa(produto))
        .map(([nome, valor]) => ({
            nome: String(nome || "").trim(),
            preco: obterPrecoCompraMarcacaoFornecedorLeituraMapa(valor),
            estimado: Boolean(valor && typeof valor === "object" && valor.preco_estimado)
        }))
        .filter((linha) => linha.nome && linha.preco > 0 && !linha.estimado);
    if (!linhas.length) return "";
    const igual = linhas.find((linha) => Math.abs(linha.preco - custo) <= 0.011);
    if (igual) return igual.nome;
    return linhas.sort((a, b) => a.preco - b.preco)[0].nome;
}

function calcularPrecoRecomendadoProdutoModal(precoCompra, opcoes = {}) {
    const custo = converterNumeroPrecoModal(precoCompra);
    if (!(custo > 0)) return null;
    const fornecedor = opcoes.produto ? obterFornecedorPrecoCompraProdutoModal(opcoes.produto, custo) : "";
    const lote50 = fornecedor
        ? eFornecedorLote50ProdutoModal(fornecedor)
        : custo <= CUSTO_MAXIMO_LOTE50_SEM_FORNECEDOR + 0.0001;
    const lucroFixo = lote50 ? LUCRO_FIXO_LOTE50 : LUCRO_FIXO_OUTROS;
    const lucroPercentagem = custo * LUCRO_PERCENTAGEM_CUSTO;
    const peso = Math.max(0, converterNumeroPrecoModal(opcoes.peso ?? opcoes.produto?.peso ?? PESO_BASE_RECOMENDADO_G)) || PESO_BASE_RECOMENDADO_G;
    const blocosExtra = Math.max(0, Math.ceil((peso - PESO_BASE_RECOMENDADO_G) / 10 - 1e-9));
    const extraPeso = blocosExtra * EXTRA_POR_10G_ACIMA;
    const lucroBase = Math.max(lucroFixo, lucroPercentagem);
    const lucroAlvo = lucroBase + extraPeso;
    const comIvaCentimos = Math.round((custo + lucroAlvo) * (1 + IVA_PRECO_RECOMENDADO) * 100);
    const recomendado = Math.max(PRECO_RECOMENDADO_MINIMO, Math.ceil(comIvaCentimos / 5) * 5 / 100);
    const liquido = recomendado / (1 + IVA_PRECO_RECOMENDADO);
    return {
        recomendado: Math.round(recomendado * 100) / 100,
        lucro: Math.round((liquido - custo) * 100) / 100,
        custo,
        fornecedor,
        lote50,
        lucroFixo,
        usaPercentagem: lucroPercentagem > lucroFixo,
        lucroBase: Math.round(lucroBase * 100) / 100,
        peso,
        extraPeso: Math.round(extraPeso * 100) / 100
    };
}

function textoAjudaPrecoRecomendadoProdutoModal(calc) {
    if (!calc) return "Preencha o preço de compra para calcular.";
    const origem = calc.lote50 ? "Lote 50" : (calc.fornecedor || "outros fornecedores");
    const regraLucro = calc.usaPercentagem
        ? `70% do custo = ${formatarEuroProdutoModal(calc.lucroBase)} €`
        : `lucro fixo ${origem} = ${formatarEuroProdutoModal(calc.lucroFixo)} €`;
    const peso = calc.extraPeso > 0 ? ` + ${formatarEuroProdutoModal(calc.extraPeso)} € pelo peso (${calc.peso} g)` : "";
    return `Custo ${formatarEuroProdutoModal(calc.custo)} € + ${regraLucro}${peso} + IVA 23% (mín. 1,75 €).\n`
        + `Lucro líquido a ${formatarEuroProdutoModal(calc.recomendado)} €: ${formatarEuroProdutoModal(calc.lucro)} €.`;
}

function normalizarSkuProdutoModal(valor) {
    return String(valor || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
}

// Preço no Todocoleccion: preço venda x 1,10, arredondado para cima aos 5 cêntimos, mínimo 1,95 € (igual a tc_preco_regra na BD).
function precoTodocoleccionRegraMapa(precoVenda) {
    const preco = Number(String(precoVenda ?? "").replace(/\s|€/g, "").replace(",", ".")) || 0;
    const centimos = Math.ceil(Math.round(preco * 1.10 * 10000) / 10000 / 0.05 - 1e-9) * 5;
    return Math.max(1.95, centimos / 100);
}

function criarInputEdicaoMapa(form, id, rotulo, valor, tipo = "text", opcoes = {}) {
    const label = document.createElement("label");
    label.setAttribute("for", id);
    label.className = opcoes.largo ? "mapas-produto-campo mapas-produto-campo-largo" : "mapas-produto-campo";
    label.textContent = rotulo;
    const input = document.createElement("input");
    input.id = id;
    input.name = id;
    input.type = tipo;
    input.autocomplete = "off";
    input.value = valor ?? "";
    if (opcoes.required) input.required = true;
    if (opcoes.min !== undefined) input.min = String(opcoes.min);
    if (opcoes.step !== undefined) input.step = String(opcoes.step);
    if (opcoes.listaId) {
        input.setAttribute("list", opcoes.listaId);
    }
    label.appendChild(input);
    form.appendChild(label);
    if (opcoes.listaId) {
        const datalist = document.createElement("datalist");
        datalist.id = opcoes.listaId;
        (opcoes.listaOpcoes || []).forEach((texto) => {
            const option = document.createElement("option");
            option.value = texto;
            datalist.appendChild(option);
        });
        form.appendChild(datalist);
    }
    return input;
}

function preencherDatalistSugestoesProdutoMapa(datalist, opcoes) {
    if (!datalist) return;
    datalist.replaceChildren();
    (opcoes || []).forEach((texto) => {
        const option = document.createElement("option");
        option.value = texto;
        datalist.appendChild(option);
    });
}

function ligarAberturaSugestoesProdutoMapa(input) {
    if (!input) return;
    const abrir = () => {
        if (typeof input.showPicker !== "function") return;
        try {
            input.showPicker();
        } catch (erro) {
            // Alguns browsers só permitem abrir a lista em interação direta.
        }
    };
    input.addEventListener("focus", abrir);
    input.addEventListener("click", abrir);
}

/** Temas/subtemas distintos já usados no catálogo, para sugerir no formulário de produto. */
function obterTemasESubtemasExistentesMapa() {
    const temas = new Set();
    const subtemasPorTema = {};
    const todosSubtemas = new Set();
    (typeof mapasProdutos !== "undefined" ? mapasProdutos : []).forEach((produto) => {
        const tema = formatarTemaProdutoMapa(produto?.tema);
        const subtema = String(produto?.subtema || "").trim();
        const subtemaValido = subtema && subtema.toLowerCase() !== "semsubtema" ? subtema : "";
        if (tema) temas.add(tema);
        if (subtemaValido) {
            todosSubtemas.add(subtemaValido);
            if (tema) {
                if (!subtemasPorTema[tema]) subtemasPorTema[tema] = new Set();
                subtemasPorTema[tema].add(subtemaValido);
            }
        }
    });
    const ordenar = (conjunto) => Array.from(conjunto).sort((a, b) => a.localeCompare(b, "pt"));
    const subtemasPorTemaOrdenado = {};
    Object.keys(subtemasPorTema).forEach((tema) => {
        subtemasPorTemaOrdenado[tema] = ordenar(subtemasPorTema[tema]);
    });
    return {
        temas: ordenar(temas),
        subtemas: ordenar(todosSubtemas),
        subtemasPorTema: subtemasPorTemaOrdenado
    };
}

function criarTextareaEdicaoMapa(form, id, rotulo, valor, opcoes = {}) {
    const label = document.createElement("label");
    label.setAttribute("for", id);
    label.className = opcoes.largo ? "mapas-produto-campo mapas-produto-campo-largo" : "mapas-produto-campo";
    label.textContent = rotulo;
    const area = document.createElement("textarea");
    area.id = id;
    area.name = id;
    area.rows = opcoes.rows || 4;
    area.placeholder = opcoes.placeholder || "";
    area.value = valor ?? "";
    label.appendChild(area);
    form.appendChild(label);
    return area;
}

const MAPAS_UPLOAD_IMAGEM_MAX_BYTES = 8 * 1024 * 1024;
const MAPAS_UPLOAD_IMAGEM_TIPOS = new Set(["image/jpeg", "image/png", "image/webp"]);

function obterUrlsImagensEdicaoMapa() {
    const textarea = document.getElementById("mapas-editar-imagens");
    if (!textarea) return [];
    return textarea.value
        .split(/[\n,]+/)
        .map((url) => url.trim())
        .filter(Boolean);
}

function reordenarUrlsImagensMapa(origem, destino) {
    const textarea = document.getElementById("mapas-editar-imagens");
    if (!textarea || origem === destino || origem < 0 || destino < 0) return;
    const urls = obterUrlsImagensEdicaoMapa();
    if (origem >= urls.length || destino >= urls.length) return;
    const [movido] = urls.splice(origem, 1);
    urls.splice(destino, 0, movido);
    textarea.value = urls.join("\n");
    atualizarPreviewImagensEdicaoMapa();
}

function removerUrlImagemMapa(indice) {
    const textarea = document.getElementById("mapas-editar-imagens");
    if (!textarea || indice < 0) return;
    const urls = obterUrlsImagensEdicaoMapa();
    if (indice >= urls.length) return;
    urls.splice(indice, 1);
    textarea.value = urls.join("\n");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    atualizarPreviewImagensEdicaoMapa();
}

function atualizarPreviewImagensEdicaoMapa() {
    const preview = document.getElementById("mapas-editar-preview-imagens");
    if (!preview) return;
    const urls = obterUrlsImagensEdicaoMapa();
    preview.replaceChildren();
    const otimizar = typeof otimizarImagemCloudinary === "function"
        ? otimizarImagemCloudinary
        : (url) => url;

    urls.slice(0, 12).forEach((url, index) => {
        const item = document.createElement("div");
        item.className = "item-preview-imagem-admin";
        item.draggable = true;
        item.dataset.indiceImagem = String(index);
        item.title = "Arraste para alterar a ordem";

        const imagem = document.createElement("img");
        imagem.src = otimizar(url, 360);
        imagem.alt = `Imagem ${index + 1}`;
        imagem.loading = "lazy";
        imagem.onerror = () => item.classList.add("oculto");
        item.appendChild(imagem);

        const remover = document.createElement("button");
        remover.type = "button";
        remover.className = "botao-remover-imagem-admin";
        remover.textContent = "×";
        remover.setAttribute("aria-label", `Remover imagem ${index + 1}`);
        remover.title = "Remover imagem";
        remover.addEventListener("click", (evento) => {
            evento.preventDefault();
            evento.stopPropagation();
            removerUrlImagemMapa(index);
        });
        remover.addEventListener("dragstart", (evento) => {
            evento.preventDefault();
            evento.stopPropagation();
        });
        item.appendChild(remover);

        if (index === 0) {
            const etiqueta = document.createElement("span");
            etiqueta.className = "etiqueta-imagem-principal";
            etiqueta.textContent = "Principal";
            item.appendChild(etiqueta);
        }

        item.addEventListener("dragstart", (evento) => {
            item.classList.add("arrastando");
            evento.dataTransfer.effectAllowed = "move";
            evento.dataTransfer.setData("text/plain", String(index));
        });
        item.addEventListener("dragend", () => {
            preview.querySelectorAll(".item-preview-imagem-admin").forEach((elemento) => {
                elemento.classList.remove("arrastando", "destino-arrasto");
            });
        });
        item.addEventListener("dragover", (evento) => {
            evento.preventDefault();
            evento.dataTransfer.dropEffect = "move";
            preview.querySelectorAll(".destino-arrasto").forEach((elemento) => elemento.classList.remove("destino-arrasto"));
            item.classList.add("destino-arrasto");
        });
        item.addEventListener("drop", (evento) => {
            evento.preventDefault();
            const origem = Number(evento.dataTransfer.getData("text/plain"));
            reordenarUrlsImagensMapa(origem, index);
        });

        preview.appendChild(item);
    });
}

function adicionarUrlsImagensEdicaoMapa(urls) {
    const textarea = document.getElementById("mapas-editar-imagens");
    if (!textarea || !urls.length) return;
    const atuais = obterUrlsImagensEdicaoMapa();
    urls.forEach((url) => {
        if (!atuais.includes(url)) atuais.push(url);
    });
    textarea.value = atuais.join("\n");
    atualizarPreviewImagensEdicaoMapa();
}

async function obterAssinaturaCloudinaryMapa() {
    const { data: { session }, error: sessionError } = await mapasClient.auth.getSession();
    if (sessionError || !session?.access_token) {
        throw new Error("Sessão de administrador obrigatória para enviar fotos.");
    }
    const resposta = await fetch(`${SUPABASE_URL}/functions/v1/cloudinary-sign-upload`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
            apikey: SUPABASE_KEY
        },
        body: JSON.stringify({ origem: "mapas-produtos" })
    });
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok) throw new Error(dados?.error || "Não foi possível obter assinatura segura do Cloudinary.");
    if (!dados?.cloudName || !dados?.apiKey || !dados?.timestamp || !dados?.signature) {
        throw new Error("Assinatura Cloudinary incompleta.");
    }
    return dados;
}

async function enviarFicheiroCloudinaryMapa(ficheiro) {
    const assinatura = await obterAssinaturaCloudinaryMapa();
    const formData = new FormData();
    formData.append("file", ficheiro);
    formData.append("api_key", assinatura.apiKey);
    formData.append("timestamp", String(assinatura.timestamp));
    formData.append("signature", assinatura.signature);
    if (assinatura.folder) formData.append("folder", assinatura.folder);
    if (assinatura.eager) formData.append("eager", assinatura.eager);

    const resposta = await fetch(`https://api.cloudinary.com/v1_1/${assinatura.cloudName}/image/upload`, {
        method: "POST",
        body: formData
    });
    const resultado = await resposta.json().catch(() => ({}));
    if (!resposta.ok) throw new Error(resultado?.error?.message || "Falha no upload assinado para o Cloudinary.");
    if (!resultado?.secure_url) throw new Error("O Cloudinary não devolveu URL seguro da imagem.");
    return resultado.eager?.[0]?.secure_url || resultado.secure_url;
}

async function enviarFotosCloudinaryMapa(input) {
    const status = document.getElementById("mapas-editar-upload-status");
    const ficheiros = Array.from(input.files || []);
    if (!ficheiros.length) return;
    try {
        const { data: { user }, error: authError } = await mapasClient.auth.getUser();
        if (authError || !user || !ADMIN_EMAILS.includes(String(user.email || "").toLowerCase())) {
            throw new Error("Apenas o administrador pode enviar fotos.");
        }
        if (status) {
            status.textContent = `A enviar ${ficheiros.length} foto(s)...`;
            status.classList.remove("status-erro", "status-sucesso");
            status.classList.add("status-aviso");
        }
        const urls = [];
        for (const ficheiro of ficheiros) {
            if (!MAPAS_UPLOAD_IMAGEM_TIPOS.has(ficheiro.type)) {
                throw new Error("Só pode enviar imagens JPG, PNG ou WebP.");
            }
            if (ficheiro.size > MAPAS_UPLOAD_IMAGEM_MAX_BYTES) {
                throw new Error("Cada imagem pode ter no máximo 8 MB.");
            }
            urls.push(await enviarFicheiroCloudinaryMapa(ficheiro));
            if (status) status.textContent = `Enviadas ${urls.length}/${ficheiros.length} foto(s)...`;
        }
        adicionarUrlsImagensEdicaoMapa(urls);
        input.value = "";
        if (status) {
            status.textContent = `${urls.length} foto(s) adicionada(s). Guarde o produto para confirmar.`;
            status.classList.remove("status-aviso", "status-erro");
            status.classList.add("status-sucesso");
        }
    } catch (erro) {
        console.error(erro);
        if (status) {
            status.textContent = "Erro: " + (erro.message || "Não foi possível enviar as fotos.");
            status.classList.remove("status-aviso", "status-sucesso");
            status.classList.add("status-erro");
        }
    }
}

function montarSecaoMediaEdicaoMapa(campos, produto) {
    const secaoObs = criarSecaoEdicaoMapa("Notas de preparação", "mapas-produto-secao-media mapas-produto-secao-observacoes");
    criarTextareaEdicaoMapa(
        secaoObs,
        "mapas-editar-observacoes",
        "",
        produto.observacoes || "",
        { largo: true, rows: 3, placeholder: "Instruções para quem prepara a encomenda desta figura." }
    );
    campos.appendChild(secaoObs);

    const secaoGestao = criarSecaoEdicaoMapa("Notas de gestão", "mapas-produto-secao-media mapas-produto-secao-observacoes");
    criarTextareaEdicaoMapa(
        secaoGestao,
        "mapas-editar-notas-gestao",
        "",
        produto.notas_gestao || "",
        { largo: true, rows: 3, placeholder: "Notas internas só para gestão da ficha, compras ou catálogo." }
    );
    campos.appendChild(secaoGestao);

    const secaoFotos = criarSecaoEdicaoMapa("Fotos", "mapas-produto-secao-media mapas-produto-secao-fotos");

    const blocoUpload = document.createElement("div");
    blocoUpload.className = "mapas-produto-campo mapas-produto-campo-largo mapas-produto-upload-bloco";
    const ajuda = document.createElement("p");
    ajuda.className = "mapas-produto-ajuda-media";
    ajuda.textContent = "Envie JPG, PNG ou WebP. Arraste as miniaturas para definir a foto principal.";
    const inputUpload = document.createElement("input");
    inputUpload.className = "input-upload-admin";
    inputUpload.type = "file";
    inputUpload.id = "mapas-editar-upload-imagens";
    inputUpload.accept = "image/jpeg,image/png,image/webp";
    inputUpload.multiple = true;
    inputUpload.addEventListener("change", () => enviarFotosCloudinaryMapa(inputUpload));
    const statusUpload = document.createElement("p");
    statusUpload.id = "mapas-editar-upload-status";
    statusUpload.className = "mapas-produto-upload-status";
    statusUpload.setAttribute("role", "status");
    blocoUpload.append(ajuda, inputUpload, statusUpload);
    secaoFotos.appendChild(blocoUpload);

    criarTextareaEdicaoMapa(
        secaoFotos,
        "mapas-editar-imagens",
        "URLs das imagens",
        normalizarImagensMapa(produto.imagens).join("\n"),
        { largo: true, rows: 4, placeholder: "Um URL por linha" }
    );
    document.getElementById("mapas-editar-imagens")?.addEventListener("input", atualizarPreviewImagensEdicaoMapa);

    const preview = document.createElement("div");
    preview.id = "mapas-editar-preview-imagens";
    preview.className = "preview-imagens-admin mapas-produto-preview-imagens";
    secaoFotos.appendChild(preview);
    campos.appendChild(secaoFotos);

    atualizarPreviewImagensEdicaoMapa();
}

function obterExtensaoEditorProdutoMapa() {
    const extensao = window.FornecedoresProdutoEditorExt;
    return extensao && typeof extensao === "object" ? extensao : null;
}

function obterAcaoRemoverHistoricoFornecedorMapa() {
    const extensao = obterExtensaoEditorProdutoMapa();
    return extensao && typeof extensao.removerLinhaHistoricoEncomenda === "function"
        ? extensao.removerLinhaHistoricoEncomenda
        : null;
}

async function carregarFichasFornecedoresMapa(forcar = false) {
    if (!forcar && Array.isArray(mapasFornecedoresFichasCache)) {
        return mapasFornecedoresFichasCache;
    }
    if (!forcar && mapasFornecedoresFichasPromessa) {
        return mapasFornecedoresFichasPromessa;
    }

    mapasFornecedoresFichasPromessa = (async () => {
        try {
            if (!mapasClient) throw new Error("Supabase indisponível.");
            const { data, error } = await mapasClient
                .from("fornecedores_admin")
                .select("nome,ativo")
                .order("nome", { ascending: true });
            if (error) throw error;
            mapasFornecedoresFichasCache = Array.isArray(data)
                ? data.map((item) => ({
                    nome: String(item?.nome || "").trim(),
                    ativo: item?.ativo !== false
                })).filter((item) => item.nome)
                : [];
            return mapasFornecedoresFichasCache;
        } catch (erro) {
            console.warn("Não foi possível carregar fichas de fornecedores para o editor.", erro);
            mapasFornecedoresFichasCache = [];
            return mapasFornecedoresFichasCache;
        } finally {
            mapasFornecedoresFichasPromessa = null;
        }
    })();
    return mapasFornecedoresFichasPromessa;
}

function obterEstadoFornecedorEdicaoMapa(valor) {
    const texto = obterEstadoFornecedorEdicaoMapaBase(valor);
    const ex = valor && typeof valor === "object" && !Array.isArray(valor) ? valor.ex === true : false;
    if (!ex || String(texto).toUpperCase() === "EX") return texto;
    return texto ? `${texto}/EX` : "EX";
}

function obterEstadoFornecedorEdicaoMapaBase(valor) {
    if (valor && typeof valor === "object" && !Array.isArray(valor)) {
        if (valor.marcacao_atual_limpa === true) return "";
        const estado = String(valor.estado || valor.marcacao || valor.status || "").trim();
        if (estado) return estado;
        const historico = obterHistoricoFornecedorMapa(valor);
        if (historico.length) {
            const ultimo = historico[historico.length - 1];
            const tipo = normalizarTipoHistoricoFornecedorMapa(ultimo.tipo);
            if (tipo === "os" || tipo === "encomendada_os") return "OS";
            if (tipo === "ex") return "EX";
            if (tipo === "encomendada") return "Encomendada";
            if (tipo === "solicitada") return "Solicitada";
        }
        return "";
    }
    return String(valor ?? "").trim();
}

function obterNomesFornecedoresFallbackMapa(produto) {
    const nomes = [];
    const vistos = new Set();
    const adicionar = (nome) => {
        const texto = String(nome || "").trim();
        const chave = normalizarChaveFornecedorMapa(texto);
        if (!texto || !chave || vistos.has(chave)) return;
        vistos.add(chave);
        nomes.push(texto);
    };
    (mapasFornecedoresFichasCache || [])
        .filter((ficha) => ficha?.ativo !== false)
        .forEach((ficha) => adicionar(ficha.nome));
    (mapasEncomendasFornecedorCache || obterEncomendasFornecedorLocaisMapa()).forEach((pedido) => {
        if ((pedido.itens || []).some((item) => produtoCorrespondeItemRececaoMapa(produto, item))) {
            adicionar(pedido.fornecedor);
        }
    });
    Object.keys(obterObjetoFornecedoresProdutoMapa(produto)).forEach(adicionar);
    return nomes.sort((a, b) => a.localeCompare(b, "pt", { sensitivity: "base" }));
}

function criarBlocoFornecedorFallbackMapa(form, id, rotulo, valor, opcoes = {}) {
    let historicoAtual = obterHistoricoFornecedorMapa(valor).map((item) => ({
        tipo: item.tipo,
        data: item.data || null
    }));

    const bloco = document.createElement("div");
    bloco.className = "mapas-produto-campo mapas-produto-fornecedor-historico";

    const cabecalho = document.createElement("div");
    cabecalho.className = "mapas-produto-fornecedor-cabecalho";
    const titulo = document.createElement("strong");
    titulo.className = "mapas-produto-fornecedor-titulo";
    titulo.textContent = rotulo;
    cabecalho.appendChild(titulo);

    const precoFornecedor = obterPrecoCompraMarcacaoFornecedorLeituraMapa(valor);
    if (precoFornecedor > 0) {
        const precoCompra = document.createElement("span");
        precoCompra.className = "mapas-produto-fornecedor-preco-compra";
        precoCompra.textContent = `Compra: ${formatarEuroProdutoModal(precoFornecedor)} €`;
        const divisao = obterDivisaoPrecoCompraFornecedorMapa(valor);
        if (divisao) {
            const detalheDivisao = document.createElement("small");
            detalheDivisao.className = "mapas-produto-fornecedor-preco-divisao";
            detalheDivisao.textContent = divisao;
            precoCompra.appendChild(detalheDivisao);
        }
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
    input.value = obterEstadoFornecedorEdicaoMapa(valor);
    input.placeholder = "OS, EX, OS/EX, Solicitada, Encomendada ou vazio";
    input.dataset.historicoEditado = "0";
    input.dataset.historicoLimpo = "0";
    input.dataset.historicoJson = JSON.stringify(historicoAtual);
    label.appendChild(input);

    const sincronizarHistoricoInput = () => {
        input.dataset.historicoEditado = "1";
        input.dataset.historicoLimpo = historicoAtual.length ? "0" : "1";
        input.dataset.historicoJson = JSON.stringify(historicoAtual);
        botaoLimpar.disabled = !historicoAtual.length;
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
            data.textContent = formatarDataFornecedorLeituraMapa(item.data) || "sem data";
            const estado = document.createElement("span");
            estado.className = "fornecedor-historico-estado";
            estado.textContent = rotuloHistoricoFornecedorLeituraMapa(item.tipo);
            const apagar = document.createElement("button");
            apagar.type = "button";
            apagar.className = "fornecedor-historico-apagar";
            apagar.setAttribute("aria-label", `Apagar linha ${rotuloHistoricoFornecedorLeituraMapa(item.tipo)}`);
            apagar.title = "Apagar esta linha";
            apagar.textContent = "×";
            apagar.addEventListener("click", async () => {
                const rotuloLinha = `${formatarDataFornecedorLeituraMapa(item.data) || "sem data"} - ${rotuloHistoricoFornecedorLeituraMapa(item.tipo)}`;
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

    renderizarLista();
    bloco.append(lista, label);
    if (opcoes.produto) {
        montarHistoricoEncomendasFornecedorFallbackMapa(bloco, opcoes.produto, rotulo);
    }
    form.appendChild(bloco);
    return input;
}

function obterTextoEstadoLinhaHistoricoFornecedorMapa(linha) {
    const faltaOs = Math.max(0, Math.floor(Number(linha?.item?.falta_os || 0)));
    if (faltaOs > 0) return `OS: ${faltaOs}`;
    const estadoItem = String(linha?.item?.estado_fornecedor || "").trim();
    if (estadoItem) return estadoItem;
    return linha?.pedido?.estado || "—";
}

function montarHistoricoEncomendasFornecedorFallbackMapa(bloco, produto, fornecedorNome) {
    const fornecedorChave = normalizarChaveFornecedorMapa(fornecedorNome);
    const pedidos = mapasEncomendasFornecedorCache || obterEncomendasFornecedorLocaisMapa();
    const linhas = obterLinhasEncomendaFornecedorProdutoMapa(produto, pedidos)
        .filter((linha) => normalizarChaveFornecedorMapa(linha.pedido?.fornecedor) === fornecedorChave);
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
        data.textContent = formatarDataEncomendaFornecedorMapa(linha.dataRef) || "sem data";

        const resumo = document.createElement("span");
        resumo.className = "fornecedor-historico-estado";
        const codigo = linha.pedido?.codigo || linha.pedido?.referencia || "Sem código";
        resumo.textContent = `${codigo} · pedido ${linha.pedidoQtd} · recebido ${linha.recebido} · ${obterTextoEstadoLinhaHistoricoFornecedorMapa(linha)}`;

        const acao = document.createElement("span");
        acao.className = "fornecedor-historico-sem-acao";
        acao.textContent = "";

        li.append(data, resumo, acao);
        lista.appendChild(li);
    });

    bloco.appendChild(lista);
}

function montarSecaoFornecedoresFallbackMapa(campos, produto) {
    const nomes = obterNomesFornecedoresFallbackMapa(produto);
    if (!nomes.length) return;

    const fornecedores = obterObjetoFornecedoresProdutoMapa(produto);
    const secao = criarSecaoEdicaoMapa("Fornecedores", "mapas-produto-secao-media mapas-produto-fornecedores mapas-produto-fornecedores-fallback");
    nomes.forEach((nome) => {
        const chave = normalizarChaveFornecedorMapa(nome);
        // A chave gravada pode estar escrita de outra forma (ex.: "lote50" em vez de "Lote 50"): procura pela chave normalizada,
        // senão o campo aparece vazio e, ao gravar, a marcação (ex.: EX) seria limpa sem ninguém a ter retirado.
        const chaveGravada = Object.keys(fornecedores).find((k) => normalizarChaveFornecedorMapa(k) === chave);
        const valor = chaveGravada !== undefined ? fornecedores[chaveGravada] : fornecedores[nome];
        const input = criarBlocoFornecedorFallbackMapa(secao, `mapas-editar-fornecedor-fallback-${chave}`, nome, valor, { produto });
        input.dataset.fornecedorNome = nome;
        input.dataset.fornecedorChave = chave;
    });
    campos.appendChild(secao);
}

function montarSecoesExtraEdicaoMapa(campos, produto, modo) {
    const extensao = obterExtensaoEditorProdutoMapa();
    if (!extensao || typeof extensao.montarSecao !== "function") {
        montarSecaoFornecedoresFallbackMapa(campos, produto, modo);
        return;
    }
    extensao.montarSecao(campos, produto, modo, {
        criarSecaoEdicaoMapa,
        criarInputEdicaoMapa,
        criarTextareaEdicaoMapa,
        criarSelectEdicaoMapa,
        criarCheckboxEdicaoMapa
    });
}

function lerFornecedoresFallbackMapa(produtoAtual) {
    const fornecedores = { ...obterObjetoFornecedoresProdutoMapa(produtoAtual) };
    document.querySelectorAll(".mapas-produto-fornecedores-fallback input[data-fornecedor-chave]").forEach((input) => {
        const nome = String(input.dataset.fornecedorNome || "").trim();
        if (!nome) return;
        const chaveNormalizada = normalizarChaveFornecedorMapa(nome);
        const chaveExistente = Object.keys(fornecedores).find((chave) =>
            normalizarChaveFornecedorMapa(chave) === chaveNormalizada
        );
        const chave = chaveExistente || nome;
        const anterior = fornecedores[chave];
        const textoInput = String(input.value || "").trim();
        // "OS/EX": estado OS + característica EX (a figura é cara, independentemente do estado).
        const partes = textoInput.split(/[\s·+,/]+/).filter(Boolean);
        const ligarEx = partes.some((parte) => parte.toUpperCase() === "EX");
        const semEx = partes.filter((parte) => parte.toUpperCase() !== "EX").join(" ");
        const estado = ligarEx && !semEx ? "EX" : semEx;
        let historico = Array.isArray(anterior?.historico) ? anterior.historico : [];
        if (input.dataset.historicoEditado === "1") {
            try {
                historico = JSON.parse(input.dataset.historicoJson || "[]");
            } catch (_) {
                historico = [];
            }
        }
        if (anterior && typeof anterior === "object" && !Array.isArray(anterior)) {
            if (estado || historico.length) {
                fornecedores[chave] = {
                    ...anterior,
                    estado,
                    historico,
                    marcacao_atual_limpa: !estado && historico.length > 0
                };
                if (ligarEx) fornecedores[chave].ex = true;
                else delete fornecedores[chave].ex;
            } else {
                delete fornecedores[chave];
            }
        } else if (estado && ligarEx && estado.toUpperCase() !== "EX") {
            fornecedores[chave] = { estado, ex: true, historico: [], datas: [], desde: null };
        } else if (estado) {
            fornecedores[chave] = estado;
        } else {
            delete fornecedores[chave];
        }
    });
    return fornecedores;
}

function lerFornecedoresEditadosMapa(produtoAtual) {
    const extensao = obterExtensaoEditorProdutoMapa();
    if (!extensao || typeof extensao.lerFornecedores !== "function") {
        return lerFornecedoresFallbackMapa(produtoAtual);
    }
    return extensao.lerFornecedores(produtoAtual) || {};
}

async function enriquecerMediaProdutoMapa(produto) {
    const atual = {
        ...produto,
        imagens: normalizarImagensMapa(produto.imagens),
        observacoes: String(produto.observacoes || ""),
        notas_gestao: String(produto.notas_gestao || "")
    };
    if (atual.imagens.length) return atual;

    try {
        const { data, error } = await mapasClient.rpc("obter_imagens_produtos_encomendas_admin", {
            p_ids: [String(produto.id)]
        });
        if (error) return atual;
        const lista = Array.isArray(data) ? data : [];
        const entrada = lista.find((item) =>
            String(item.id) === String(produto.id)
            || String(item.sku || "").toUpperCase() === String(produto.sku || "").toUpperCase()
        ) || lista[0];
        if (entrada?.imagens) atual.imagens = normalizarImagensMapa(entrada.imagens);
    } catch (_erro) {
        // Mantém o que já temos se o RPC falhar
    }
    return atual;
}

function produtoCorrespondeItemRececaoMapa(produto, item) {
    if (!produto || !item) return false;
    const produtoId = String(produto.id || "").trim();
    const itemId = String(item.id_produto || item.produto_id || item.id || "").trim();
    if (produtoId && itemId && produtoId === itemId) return true;

    const produtoSku = String(produto.sku || "").trim().toUpperCase();
    const itemSku = String(item.sku || "").trim().toUpperCase();
    if (produtoSku && itemSku && produtoSku === itemSku) return true;

    const produtoRef = String(produto.referencia || "").trim().toUpperCase();
    const itemRef = String(item.referencia || "").trim().toUpperCase();
    if (["PERSONALIZADO", "PERSONALIZADA", "CUSTOM"].includes(produtoRef)) return false;
    return Boolean(produtoRef && itemRef && produtoRef === itemRef);
}

/** Vendas: só ID (preferência) ou SKU. Nunca referência (ex. "Personalizado" partilhada). */
function produtoCorrespondeItemVendaMapa(produto, item) {
    if (!produto || !item) return false;
    const produtoId = String(produto.id || "").trim();
    const itemId = String(item.id_produto || item.produto_id || item.id || "").trim();
    if (produtoId && itemId && produtoId === itemId) return true;

    const produtoSku = String(produto.sku || "").trim().toUpperCase();
    const itemSku = String(item.sku || "").trim().toUpperCase();
    return Boolean(produtoSku && itemSku && produtoSku === itemSku);
}

function normalizarPedidoRececaoMapa(pedido) {
    if (!pedido) return null;
    let itens = pedido.itens;
    if (typeof itens === "string") {
        try { itens = JSON.parse(itens); }
        catch (_) { itens = []; }
    }
    return {
        id: pedido.id || "",
        codigo: pedido.codigo || "",
        fornecedor: pedido.fornecedor || "",
        referencia: pedido.referencia || "",
        estado: pedido.estado || "",
        criado_em: pedido.criado_em || pedido.data || pedido.created_at || "",
        atualizado_em: pedido.atualizado_em || pedido.updated_at || "",
        data_encomendada: pedido.data_encomendada || "",
        data_caixote_recebido: pedido.data_caixote_recebido || "",
        // Totais da compra (envio USD, total USD, total pago €): para separar figura / portes / taxas.
        custos: pedido.custos && typeof pedido.custos === "object" ? pedido.custos : null,
        itens: Array.isArray(itens) ? itens : []
    };
}

function obterEncomendasFornecedorLocaisMapa() {
    try {
        const dados = JSON.parse(localStorage.getItem(MAPAS_FORNECEDORES_STORAGE_KEY) || "[]");
        return Array.isArray(dados) ? dados.map(normalizarPedidoRececaoMapa).filter(Boolean) : [];
    } catch (_) {
        return [];
    }
}

async function carregarEncomendasFornecedorMapa(forcar = false) {
    if (!forcar && Array.isArray(mapasEncomendasFornecedorCache)) {
        return mapasEncomendasFornecedorCache;
    }
    if (!forcar && mapasEncomendasFornecedorPromessa) {
        return mapasEncomendasFornecedorPromessa;
    }

    mapasEncomendasFornecedorPromessa = (async () => {
        try {
            if (!mapasClient) throw new Error("Supabase indisponível.");
            const rpc = await mapasClient.rpc("listar_encomendas_fornecedores_admin");
            if (!rpc.error && Array.isArray(rpc.data)) {
                mapasEncomendasFornecedorCache = rpc.data.map(normalizarPedidoRececaoMapa).filter(Boolean);
                return mapasEncomendasFornecedorCache;
            }
            const { data, error } = await mapasClient
                .from("encomendas_fornecedores")
                .select("id,codigo,fornecedor,referencia,estado,criado_em,atualizado_em,data_encomendada,custos,itens")
                .order("criado_em", { ascending: false })
                .limit(500);
            if (error) throw error;
            mapasEncomendasFornecedorCache = (data || []).map(normalizarPedidoRececaoMapa).filter(Boolean);
            return mapasEncomendasFornecedorCache;
        } catch (erro) {
            console.warn("Não foi possível carregar encomendas a fornecedor; a usar cópia local.", erro);
            mapasEncomendasFornecedorCache = obterEncomendasFornecedorLocaisMapa();
            return mapasEncomendasFornecedorCache;
        } finally {
            mapasEncomendasFornecedorPromessa = null;
        }
    })();

    return mapasEncomendasFornecedorPromessa;
}

function obterQuantidadePedidaItemFornecedorMapa(item) {
    return Math.max(0, Math.floor(Number(
        item?.quantidade_original ?? item?.quantidade ?? item?.qtd ?? 0
    )));
}

function normalizarChaveFornecedorMapa(texto) {
    return String(texto || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "");
}

function obterObjetoFornecedoresProdutoMapa(produto) {
    let fornecedores = produto?.fornecedores;
    if (typeof fornecedores === "string") {
        try { fornecedores = JSON.parse(fornecedores); }
        catch (_) { return {}; }
    }
    return fornecedores && typeof fornecedores === "object" && !Array.isArray(fornecedores)
        ? fornecedores
        : {};
}

function normalizarTipoHistoricoFornecedorMapa(tipo) {
    const texto = String(tipo || "").trim().toLowerCase();
    if (texto === "os" || texto === "sem_stock" || texto === "sem stock") return "os";
    if (texto === "ex" || texto === "esgotada" || texto === "esgotado") return "ex";
    if (texto === "solicitada" || texto === "solicitado") return "solicitada";
    if (texto === "encomendada" || texto === "encomendado") return "encomendada";
    if (texto === "encomendada_os" || texto === "encomendado_os") return "encomendada_os";
    return texto || "info";
}

function obterHistoricoFornecedorMapa(valor) {
    if (!valor || typeof valor !== "object" || Array.isArray(valor)) return [];
    const lista = Array.isArray(valor.historico) ? valor.historico : [];
    return lista
        .map((item) => ({
            tipo: normalizarTipoHistoricoFornecedorMapa(item?.tipo),
            data: String(item?.data || "").trim()
        }))
        .filter((item) => item.tipo || item.data);
}

function formatarDataFornecedorLeituraMapa(valor) {
    const texto = String(valor || "").trim();
    if (!texto) return "";
    const partesIso = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (partesIso) return `${partesIso[3]}/${partesIso[2]}/${partesIso[1]}`;
    return texto;
}

function formatarDataHoraAvisoStockMapa(valor) {
    if (!valor) return "";
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return formatarDataFornecedorLeituraMapa(valor);
    return new Intl.DateTimeFormat("pt-PT", {
        day: "2-digit", month: "2-digit", year: "numeric",
        hour: "2-digit", minute: "2-digit"
    }).format(data).replace(",", "");
}

function rotuloHistoricoFornecedorLeituraMapa(tipo) {
    const normalizado = normalizarTipoHistoricoFornecedorMapa(tipo);
    if (normalizado === "os") return "OS";
    if (normalizado === "ex") return "EX";
    if (normalizado === "solicitada") return "Solicitada";
    if (normalizado === "encomendada") return "Encomendada";
    if (normalizado === "encomendada_os") return "Encomendada / OS";
    return "Marcacao";
}

function normalizarMarcacaoFornecedorLeituraMapa(valor) {
    const historico = obterHistoricoFornecedorMapa(valor);
    let estado = valor && typeof valor === "object" && !Array.isArray(valor)
        ? String(valor.estado || valor.marcacao || valor.status || "").trim()
        : (historico.length ? "" : String(valor ?? "").trim());

    // Marcação limpa (ex.: OS ou EX retirada): o histórico fica só como histórico, não volta a ser a marcação atual.
    const marcacaoLimpa = Boolean(valor && typeof valor === "object" && !Array.isArray(valor) && valor.marcacao_atual_limpa === true);
    if (marcacaoLimpa) estado = "";
    if (!estado && historico.length && !marcacaoLimpa) {
        const ultimo = historico[historico.length - 1];
        const tipoUltimo = normalizarTipoHistoricoFornecedorMapa(ultimo?.tipo);
        if (tipoUltimo === "os" || tipoUltimo === "encomendada_os") estado = "OS";
        else if (tipoUltimo === "ex") estado = "EX";
        else if (tipoUltimo === "encomendada") estado = "Encomendada";
        else if (tipoUltimo === "solicitada") estado = "Solicitada";
    }

    const upper = estado.toUpperCase();
    let tipo = "disponivel";
    let texto = estado;
    if (upper === "OS" || upper.startsWith("OS")) {
        tipo = "os";
        texto = "OS";
    } else if (upper === "EX") {
        tipo = "ex";
        texto = "EX";
    } else if (upper === "SOLICITADA" || upper === "SOLICITADO") {
        tipo = "solicitada";
        texto = "Solicitada";
    } else if (upper === "ENCOMENDADA" || upper === "ENCOMENDADO" || /^-?\d+(?:[,.]\d+)?$/.test(estado)) {
        tipo = "encomendada";
        texto = estado || "Encomendada";
    } else if (estado) {
        tipo = "info";
        texto = estado;
    }

    const ultimoHistorico = historico[historico.length - 1] || null;
    const precoCompra = obterPrecoCompraMarcacaoFornecedorLeituraMapa(valor);
    const divisaoCompra = obterDivisaoPrecoCompraFornecedorMapa(valor);
    // EX é uma característica da figura, independente do estado atual (pode ser "OS/EX").
    const ex = tipo === "ex" || (valor && typeof valor === "object" && !Array.isArray(valor)
        ? valor.ex === true
        : String(valor ?? "").trim().toUpperCase() === "EX");
    if (ex && tipo !== "ex") {
        if (tipo === "disponivel" && !texto) {
            tipo = "ex";
            texto = "EX";
        } else {
            texto = `${texto || ""}/EX`.replace(/^\//, "");
        }
    }
    return {
        tipo,
        ex,
        texto,
        historico,
        precoCompra,
        divisaoCompra,
        detalhe: ultimoHistorico
            ? `${rotuloHistoricoFornecedorLeituraMapa(ultimoHistorico.tipo)} ${formatarDataFornecedorLeituraMapa(ultimoHistorico.data)}`.trim()
            : ""
    };
}

function obterDivisaoPrecoCompraFornecedorMapa(valor) {
    if (!valor || typeof valor !== "object" || Array.isArray(valor)) return "";
    const figura = Number(valor.preco_compra_figura);
    const portes = Number(valor.preco_compra_portes);
    if (!Number.isFinite(figura) || !Number.isFinite(portes) || figura < 0 || portes < 0 || (figura <= 0 && portes <= 0)) return "";
    return `figura ${formatarEuroProdutoModal(figura)} € + portes ${formatarEuroProdutoModal(portes)} €`;
}

function obterPrecoCompraMarcacaoFornecedorLeituraMapa(valor) {
    if (!valor || typeof valor !== "object" || Array.isArray(valor)) return 0;
    const preco = Number(valor.preco_compra ?? valor.ultimo_preco_compra ?? valor.preco_custo ?? 0);
    return Number.isFinite(preco) ? Math.max(0, preco) : 0;
}

function obterMarcacoesFornecedoresLeituraMapa(produto) {
    return Object.entries(obterObjetoFornecedoresProdutoMapa(produto))
        .map(([nome, valor]) => ({
            nome: String(nome || "").trim(),
            marcacao: normalizarMarcacaoFornecedorLeituraMapa(valor)
        }))
        .filter((item) =>
            item.nome
            && (item.marcacao.tipo !== "disponivel" || item.marcacao.precoCompra > 0)
            && (
                (item.marcacao.tipo !== "solicitada" && item.marcacao.tipo !== "encomendada")
                || temLinhaPendenteEncomendaFornecedorProdutoMapa(produto, item.nome)
                || item.marcacao.precoCompra > 0
            )
            && String(item.marcacao.texto || "").trim()
        )
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt", { sensitivity: "base" }));
}

function obterDataOsFornecedorLeituraMapa(marcacao) {
    const historico = Array.isArray(marcacao?.historico) ? marcacao.historico : [];
    for (let i = historico.length - 1; i >= 0; i -= 1) {
        const item = historico[i];
        const tipo = normalizarTipoHistoricoFornecedorMapa(item?.tipo);
        if ((tipo === "os" || tipo === "encomendada_os") && item?.data) {
            return formatarDataFornecedorLeituraMapa(item.data);
        }
    }
    return "";
}

function obterOsFornecedoresLeituraMapa(produto) {
    return Object.entries(obterObjetoFornecedoresProdutoMapa(produto))
        .map(([nome, valor]) => ({
            nome: String(nome || "").trim(),
            marcacao: normalizarMarcacaoFornecedorLeituraMapa(valor)
        }))
        .filter((item) => item.nome && (item.marcacao.tipo === "os" || item.marcacao.tipo === "encomendada_os"))
        .map((item) => ({
            nome: item.nome,
            data: obterDataOsFornecedorLeituraMapa(item.marcacao)
        }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt", { sensitivity: "base" }));
}

function obterDataMarcacaoAtualFornecedorMapa(marcacao) {
    const historico = Array.isArray(marcacao?.historico) ? marcacao.historico : [];
    const tipoAtual = normalizarTipoHistoricoFornecedorMapa(marcacao?.tipo);
    const tiposEquivalentes = tipoAtual === "os" || tipoAtual === "encomendada_os"
        ? new Set(["os", "encomendada_os"])
        : new Set([tipoAtual]);

    for (let i = historico.length - 1; i >= 0; i -= 1) {
        const item = historico[i];
        const tipo = normalizarTipoHistoricoFornecedorMapa(item?.tipo);
        if (tiposEquivalentes.has(tipo) && item?.data) {
            return formatarDataFornecedorLeituraMapa(item.data);
        }
    }

    const ultimoComData = [...historico].reverse().find((item) => item?.data);
    return ultimoComData ? formatarDataFornecedorLeituraMapa(ultimoComData.data) : "";
}

function obterResumoMarcacoesFornecedoresMapa(produto) {
    return Object.entries(obterObjetoFornecedoresProdutoMapa(produto))
        .map(([nome, valor]) => {
            const marcacao = normalizarMarcacaoFornecedorLeituraMapa(valor);
            return {
                nome: String(nome || "").trim(),
                marcacao,
                data: obterDataMarcacaoAtualFornecedorMapa(marcacao)
            };
        })
        .filter((item) => item.nome && (["os", "encomendada_os", "ex"].includes(item.marcacao.tipo) || item.marcacao.ex))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt", { sensitivity: "base" }));
}

function temLinhaEncomendaFornecedorProdutoMapa(produto, fornecedorNome) {
    const fornecedorChave = normalizarChaveFornecedorMapa(fornecedorNome);
    if (!fornecedorChave) return false;
    const pedidos = mapasEncomendasFornecedorCache || obterEncomendasFornecedorLocaisMapa();
    return obterLinhasEncomendaFornecedorProdutoMapa(produto, pedidos)
        .some((linha) => normalizarChaveFornecedorMapa(linha.pedido?.fornecedor) === fornecedorChave);
}

function temLinhaPendenteEncomendaFornecedorProdutoMapa(produto, fornecedorNome) {
    const fornecedorChave = normalizarChaveFornecedorMapa(fornecedorNome);
    if (!fornecedorChave) return false;
    const pedidos = mapasEncomendasFornecedorCache || obterEncomendasFornecedorLocaisMapa();
    return obterLinhasEncomendaFornecedorProdutoMapa(produto, pedidos)
        .some((linha) =>
            normalizarChaveFornecedorMapa(linha.pedido?.fornecedor) === fornecedorChave
            && Math.max(0, Number(linha.recebido || 0)) < Math.max(0, Number(linha.pedidoQtd || 0))
        );
}

/** Data da marcação Encomendada na ficha (a que o utilizador vê no mapa), se existir. */
function obterDataMarcacaoEncomendadaMapa(produto, fornecedorNome) {
    const chaveAlvo = normalizarChaveFornecedorMapa(fornecedorNome);
    if (!chaveAlvo) return "";
    const fornecedores = obterObjetoFornecedoresProdutoMapa(produto);
    const entrada = Object.entries(fornecedores).find(([chave]) =>
        normalizarChaveFornecedorMapa(chave) === chaveAlvo
    );
    if (!entrada) return "";
    const valor = entrada[1];
    const historico = Array.isArray(valor?.historico) ? valor.historico : [];
    for (let i = historico.length - 1; i >= 0; i -= 1) {
        const tipo = String(historico[i]?.tipo || "").trim().toLowerCase();
        if (tipo === "encomendada" || tipo === "encomendado" || tipo === "encomendada_os") {
            return String(historico[i].data || "").trim();
        }
    }
    return "";
}

// Mesma regra da lista das Compras: data em que passou a "Encomendada"; senão, data de criação.
function obterDataLinhaEncomendaFornecedorMapa(produto, pedido) {
    return pedido?.data_encomendada || pedido?.criado_em || pedido?.created_at || pedido?.data || "";
}

function obterDataHistoricoItemFornecedorMapa(produto, pedido, item, pedidoQtd, recebido) {
    return obterDataLinhaEncomendaFornecedorMapa(produto, pedido);
}

function obterLinhasEncomendaFornecedorProdutoMapa(produto, pedidos) {
    const linhas = [];
    const produtoId = String(produto?.id || "").trim();
    const idDoItem = (item) => String(item?.id_produto || item?.produto_id || item?.id || "").trim();
    (pedidos || []).forEach((pedido) => {
        // Se a encomenda tem uma linha com o id deste produto, só essa conta: as outras com a mesma
        // referência são outras figuras (ex.: conjunto TV8071 = Blurrg + Mandalorian) e não se repetem.
        const temLinhaComId = Boolean(produtoId) && (pedido.itens || []).some((item) => idDoItem(item) === produtoId);
        (pedido.itens || []).forEach((item) => {
            if (temLinhaComId && idDoItem(item) !== produtoId) return;
            if (!produtoCorrespondeItemRececaoMapa(produto, item)) return;
            const pedidoQtd = obterQuantidadePedidaItemFornecedorMapa(item);
            if (pedidoQtd <= 0) return;
            const recebido = Math.max(0, Math.floor(Number(item.recebido || 0)));
            const dataRef = obterDataHistoricoItemFornecedorMapa(produto, pedido, item, pedidoQtd, recebido);
            linhas.push({ pedido, item, pedidoQtd, recebido, dataRef });
        });
    });
    linhas.sort((a, b) => {
        const dataA = Date.parse(a.dataRef || a.pedido.criado_em || 0) || 0;
        const dataB = Date.parse(b.dataRef || b.pedido.criado_em || 0) || 0;
        return dataB - dataA;
    });
    return linhas;
}

function obterTimestampFornecedorMapa(valor) {
    const texto = String(valor || "").trim();
    if (!texto) return 0;
    const iso = Date.parse(texto);
    if (!Number.isNaN(iso)) return iso;
    const partes = texto.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
    if (!partes) return 0;
    const data = new Date(Number(partes[3]), Number(partes[2]) - 1, Number(partes[1]));
    return Number.isNaN(data.getTime()) ? 0 : data.getTime();
}

function obterLinhasHistoricoMarcacoesFornecedorMapa(produto) {
    const linhas = [];
    Object.entries(obterObjetoFornecedoresProdutoMapa(produto)).forEach(([fornecedorNome, valor]) => {
        const fornecedor = String(fornecedorNome || "").trim();
        if (!fornecedor) return;
        obterHistoricoFornecedorMapa(valor).forEach((item) => {
            const tipo = normalizarTipoHistoricoFornecedorMapa(item.tipo);
            if (!item.data && !tipo) return;
            linhas.push({
                origem: "marcacao",
                dataRef: item.data || "",
                fornecedor,
                tipo,
                estadoTexto: rotuloHistoricoFornecedorLeituraMapa(tipo)
            });
        });
    });
    return linhas;
}

function formatarDataEncomendaFornecedorMapa(valor) {
    if (!valor) return "—";
    const texto = String(valor).trim();
    const isoDia = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const diaMesAno = texto.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
    if (diaMesAno) return `${diaMesAno[1].padStart(2, "0")}/${diaMesAno[2].padStart(2, "0")}/${diaMesAno[3]}`;
    if (isoDia) return `${isoDia[3]}/${isoDia[2]}/${isoDia[1]}`;
    const data = new Date(texto);
    return Number.isNaN(data.getTime()) ? "—" : data.toLocaleDateString("pt-PT");
}

function obterTipoLinhaEncomendaFornecedorMapa(linha) {
    const faltaOs = Math.max(0, Math.floor(Number(linha?.item?.falta_os || 0)));
    if (faltaOs > 0) return "os";
    // EX com quantidade = comprada apesar do preço: conta como encomendada.
    const emEx = (Boolean(linha?.item?.marcado_ex) || String(linha?.item?.estado_fornecedor || "").trim().toUpperCase() === "EX")
        && Number(linha?.item?.quantidade || 0) <= 0;
    if (emEx) return "ex";
    const estado = String(linha?.pedido?.estado || "").trim().toLowerCase();
    if (estado.includes("solicit")) return "solicitada";
    return "encomendada";
}

function obterChaveHistoricoFornecedorMapa(dataRef, fornecedor, tipo) {
    const data = formatarDataEncomendaFornecedorMapa(dataRef);
    const fornecedorChave = normalizarChaveFornecedorMapa(fornecedor);
    const tipoChave = normalizarTipoHistoricoFornecedorMapa(tipo);
    return `${data}|${fornecedorChave}|${tipoChave}`;
}

// Dias de calendário desde a data da encomenda ao fornecedor (ex. "12 dias"), ao lado da data.
// Dias da encomenda (como nas Compras): desde "Encomendada" até o caixote ser recebido.
function acrescentarDiasEncomendaFornecedorMapa(td, pedido) {
    const estado = normalizarTextoProdutoMapa(pedido?.estado).replace(/\s+/g, "_");
    if (!pedido || estado === "a_preparar" || estado === "cancelada") return;
    const inicio = pedido.data_encomendada || pedido.criado_em || "";
    const chegou = ["caixote_recebido", "recebida_parcialmente", "recebida"].includes(estado);
    const fim = chegou ? (pedido.data_caixote_recebido || pedido.atualizado_em || "") : "";
    const tInicio = obterTimestampFornecedorMapa(inicio);
    const tFim = fim ? obterTimestampFornecedorMapa(fim) : Date.now();
    if (!tInicio || !tFim) return;
    const dia = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
    const dias = Math.max(0, Math.round((dia(tFim) - dia(tInicio)) / 86400000));
    const span = document.createElement("span");
    span.className = "mapas-produto-historico-dias";
    span.textContent = fim
        ? `demorou ${dias} ${dias === 1 ? "dia" : "dias"}`
        : (dias === 0 ? "hoje" : `${dias} ${dias === 1 ? "dia" : "dias"}`);
    td.append(" ", span);
}

function acrescentarDiasDesdeDataFornecedorMapa(td, dataRef) {
    const timestamp = obterTimestampFornecedorMapa(dataRef);
    if (!timestamp) return;
    const data = new Date(timestamp);
    const inicioDia = new Date(data.getFullYear(), data.getMonth(), data.getDate());
    const hoje = new Date();
    const inicioHoje = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    const dias = Math.round((inicioHoje - inicioDia) / 86400000);
    if (dias < 0) return;
    const span = document.createElement("span");
    span.className = "mapas-produto-historico-dias";
    span.textContent = dias === 0 ? "hoje" : `${dias} ${dias === 1 ? "dia" : "dias"}`;
    td.append(" ", span);
}

// Preço da figura nessa encomenda: € estimado (não comprada, com totais), $ (lista do fornecedor) ou €.
function textoPrecoItemHistoricoFornecedorMapa(item) {
    const estimado = Number(item?.preco_estimado_eur || 0);
    if (estimado > 0) return `${formatarEuroProdutoModal(estimado)} € (estimado)`;
    const preco = Number(item?.preco_custo ?? item?.preco ?? 0);
    const usd = item?.preco_custo_provisorio || String(item?.preco_custo_moeda || "").toUpperCase() === "USD";
    if (preco > 0) return usd ? `$${formatarEuroProdutoModal(preco)}` : `${formatarEuroProdutoModal(preco)} €`;
    const lista = Number(item?.preco_lista_usd || 0);
    return lista > 0 ? `$${formatarEuroProdutoModal(lista)}` : "—";
}

function renderizarHistoricoEncomendasFornecedorMapa(conteudo, produto, pedidos) {
    if (!conteudo) return;
    // Inclui as EX não compradas: ficam registadas com o preço do fornecedor e o estado EX.
    const linhasEncomendas = obterLinhasEncomendaFornecedorProdutoMapa(produto, pedidos);
    const linhas = [
        ...linhasEncomendas.map((linha) => ({ ...linha, origem: "encomenda" }))
    ].sort((a, b) => obterTimestampFornecedorMapa(b.dataRef) - obterTimestampFornecedorMapa(a.dataRef));
    conteudo.replaceChildren();

    if (!linhas.length) {
        const vazio = document.createElement("p");
        vazio.className = "mapas-produto-ajuda-media mapas-produto-vazio";
        vazio.textContent = "";
        conteudo.appendChild(vazio);
        return;
    }

    const tabela = document.createElement("table");
    tabela.className = "mapas-produto-historico-rececoes-tabela mapas-produto-historico-fornecedores-tabela";
    const thead = document.createElement("thead");
    const linhaCabecalho = document.createElement("tr");
    ["Data", "Encomenda", "Fornecedor", "Pedido", "Recebido", "Preço", "Estado"].forEach((rotulo) => {
        const th = document.createElement("th");
        th.textContent = rotulo;
        linhaCabecalho.appendChild(th);
    });
    thead.appendChild(linhaCabecalho);

    const tbody = document.createElement("tbody");
    linhas.forEach((linha) => {
        const tr = document.createElement("tr");
        if (linha.origem === "marcacao") {
            if (linha.tipo === "os" || linha.tipo === "encomendada_os") {
                tr.classList.add("mapas-produto-historico-os");
            } else if (linha.tipo === "ex") {
                tr.classList.add("mapas-produto-historico-ex");
            } else {
                tr.classList.add("mapas-produto-historico-pendente");
            }
            [
                formatarDataEncomendaFornecedorMapa(linha.dataRef),
                "—",
                linha.fornecedor || "—",
                "—",
                "—",
                "—",
                linha.estadoTexto || "—"
            ].forEach((valor, indiceColuna) => {
                const td = document.createElement("td");
                td.textContent = valor;
                td.dataset.coluna = String(indiceColuna + 1);
                if (indiceColuna === 0) acrescentarDiasDesdeDataFornecedorMapa(td, linha.dataRef);
                tr.appendChild(td);
            });
            tbody.appendChild(tr);
            return;
        }

        const { pedido, item, pedidoQtd, recebido, dataRef } = linha;
        const faltaOs = Math.max(0, Math.floor(Number(item?.falta_os || 0)));
        const naoCompradaItem = String(item?.estado_fornecedor || "").trim().toUpperCase() === "NAO_COMPRAR"
            || String(item?.origem_ajuste || "").trim() === "nao-comprar";
        const emFalta = faltaOs > 0 && !naoCompradaItem;
        const emEx = (Boolean(item?.marcado_ex) || String(item?.estado_fornecedor || "").trim().toUpperCase() === "EX")
            && Number(item?.quantidade || 0) <= 0;
        if (emFalta) {
            tr.classList.add("mapas-produto-historico-os");
        } else if (emEx) {
            tr.classList.add("mapas-produto-historico-ex");
        } else if (recebido < pedidoQtd) {
            tr.classList.add("mapas-produto-historico-pendente");
        }
        const naoComprada = String(item?.estado_fornecedor || "").trim().toUpperCase() === "NAO_COMPRAR"
            || String(item?.origem_ajuste || "").trim() === "nao-comprar";
        const precoTexto = textoPrecoItemHistoricoFornecedorMapa(item);
        if (naoComprada) tr.classList.add("mapas-produto-historico-nao-comprada");
        const estadoTexto = emFalta && !naoComprada
            ? "Sem stock no fornecedor"
            : emEx
                ? "Não comprada (EX)"
                : naoComprada
                    ? "Não comprada"
                    : (pedido.estado || "—");
        [
            formatarDataEncomendaFornecedorMapa(dataRef),
            pedido.codigo || pedido.referencia || "—",
            pedido.fornecedor || "—",
            String(pedidoQtd || "—"),
            String(recebido),
            precoTexto,
            estadoTexto
        ].forEach((valor, indiceColuna) => {
            const td = document.createElement("td");
            td.textContent = valor;
            td.dataset.coluna = String(indiceColuna + 1);
            // Sem dias quando a figura não veio nesta encomenda (OS total, EX ou não comprada).
            const naoVeio = Math.max(0, Number(item?.quantidade || 0)) <= 0 && (emFalta || emEx || naoComprada);
            if (indiceColuna === 0 && !naoVeio) acrescentarDiasEncomendaFornecedorMapa(td, pedido);
            // Preço em €: ao passar o rato mostra figura + portes + taxas dessa encomenda.
            const custoLinha = Math.max(0, Number(item?.preco_custo ?? item?.preco ?? 0) || 0);
            if (indiceColuna === 5 && custoLinha > 0 && / €$/.test(precoTexto) && itemCompradoPedidoFornecedorMapa(item)) {
                td.classList.add("mapas-produto-historico-preco-detalhe");
                td.title = "A calcular figura + portes + taxas...";
                textoDivisaoPrecoCompraFornecedorMapa(pedido, item, custoLinha, dataRef)
                    .then((texto) => { td.title = texto; })
                    .catch(() => { td.title = ""; });
            }
            tr.appendChild(td);
        });
        tbody.appendChild(tr);
    });

    tabela.append(thead, tbody);
    conteudo.appendChild(tabela);
}

// Último preço de cada fornecedor (comprado ou estimado de uma figura não comprada), com ★ no mais barato.
function montarSecaoPrecosFornecedoresMapa(campos, produto) {
    const linhas = Object.entries(obterObjetoFornecedoresProdutoMapa(produto))
        .map(([fornecedor, valor]) => ({
            fornecedor: String(fornecedor || "").trim(),
            preco: obterPrecoCompraMarcacaoFornecedorLeituraMapa(valor),
            data: valor && typeof valor === "object" ? (valor.data_preco_compra || "") : "",
            estimado: Boolean(valor && typeof valor === "object" && valor.preco_estimado)
        }))
        .filter((linha) => linha.fornecedor && linha.preco > 0)
        .sort((a, b) => a.preco - b.preco);
    if (!linhas.length) return;

    const secao = criarSecaoEdicaoMapa("Preços por fornecedor", "mapas-produto-secao-media mapas-produto-secao-historico");
    const tabela = document.createElement("table");
    tabela.className = "mapas-produto-historico-rececoes-tabela mapas-produto-precos-fornecedores-tabela";
    const thead = document.createElement("thead");
    const cabecalho = document.createElement("tr");
    ["Fornecedor", "Último preço", "Data", "Origem", ""].forEach((rotulo) => {
        const th = document.createElement("th");
        th.textContent = rotulo;
        cabecalho.appendChild(th);
    });
    thead.appendChild(cabecalho);
    const tbody = document.createElement("tbody");
    const maisBarato = linhas[0].preco;
    linhas.forEach((linha) => {
        const tr = document.createElement("tr");
        const melhor = linha.preco === maisBarato;
        if (melhor) tr.classList.add("mapas-produto-preco-mais-barato");
        const celulas = [
            linha.fornecedor,
            `${formatarEuroProdutoModal(linha.preco)} €${linha.estimado ? " (estimado)" : ""}`,
            formatarDataEncomendaFornecedorMapa(linha.data),
            linha.estimado ? "Não comprada" : "Comprada",
            melhor ? "★ mais barato" : ""
        ];
        celulas.forEach((texto, indice) => {
            const td = document.createElement("td");
            td.textContent = texto;
            td.dataset.coluna = String(indice + 1);
            if (indice === 2 && linha.data) acrescentarDiasDesdeDataFornecedorMapa(td, linha.data);
            tr.appendChild(td);
        });
        tbody.appendChild(tr);
    });
    tabela.append(thead, tbody);
    secao.appendChild(tabela);
    tornarSecaoRecolhivelMapa(
        secao,
        "Preços por fornecedor",
        `mais barato: ${linhas[0].fornecedor} · ${formatarEuroProdutoModal(linhas[0].preco)} €`
            + (linhas.length > 1 ? ` · ${linhas.length} fornecedores` : "")
    );
    campos.appendChild(secao);

    // A data mostrada é a da encomenda (como no Histórico a fornecedores): última encomenda desse
    // fornecedor com esta figura comprada (ou não comprada, se o preço for estimado).
    const produtoId = String(produto.id || "");
    secao.dataset.produtoId = produtoId;
    carregarEncomendasFornecedorMapa(true).then((pedidos) => {
        if (secao.dataset.produtoId !== produtoId || !secao.isConnected) return;
        const encomendas = obterLinhasEncomendaFornecedorProdutoMapa(produto, pedidos);
        Array.from(tbody.rows).forEach((tr, indice) => {
            const linha = linhas[indice];
            if (!linha) return;
            const chave = normalizarTextoProdutoMapa(linha.fornecedor);
            const encomenda = encomendas.find(({ pedido, item }) => {
                if (normalizarTextoProdutoMapa(pedido?.fornecedor) !== chave) return false;
                const naoComprada = String(item?.estado_fornecedor || "").toUpperCase() === "NAO_COMPRAR"
                    || ((String(item?.estado_fornecedor || "").toUpperCase() === "EX" || item?.marcado_ex === true)
                        && Number(item?.quantidade || 0) <= 0);
                return linha.estimado ? naoComprada : (!naoComprada && Number(item?.quantidade || 0) > 0);
            });
            // Último preço comprado: ao passar o rato mostra figura + portes + taxas dessa encomenda.
            const celulaPreco = tr.cells[1];
            if (encomenda && !linha.estimado && celulaPreco && itemCompradoPedidoFornecedorMapa(encomenda.item)) {
                const custoItem = Math.max(0, Number(encomenda.item?.preco_custo ?? encomenda.item?.preco ?? 0) || 0);
                celulaPreco.classList.add("mapas-produto-historico-preco-detalhe");
                celulaPreco.title = "A calcular figura + portes + taxas...";
                const origem = encomenda.pedido?.codigo || encomenda.pedido?.referencia || "";
                textoDivisaoPrecoCompraFornecedorMapa(encomenda.pedido, encomenda.item, custoItem || linha.preco, encomenda.dataRef, origem ? `\n(${origem})` : "")
                    .then((texto) => { celulaPreco.title = texto; })
                    .catch(() => { celulaPreco.title = ""; });
            }
            const celulaData = tr.cells[2];
            if (!encomenda?.dataRef || !celulaData) return;
            celulaData.textContent = formatarDataEncomendaFornecedorMapa(encomenda.dataRef);
            acrescentarDiasDesdeDataFornecedorMapa(celulaData, encomenda.dataRef);
        });
    });
}

function montarSecaoHistoricoRececoesMapa(campos, produto) {
    const secao = criarSecaoEdicaoMapa("Histórico a fornecedores", "mapas-produto-secao-media mapas-produto-secao-historico");
    const conteudo = document.createElement("div");
    conteudo.className = "mapas-produto-historico-rececoes";
    conteudo.id = "mapas-produto-historico-rececoes";
    conteudo.dataset.produtoId = String(produto.id || "");
    const loading = document.createElement("p");
    loading.className = "mapas-produto-ajuda-media";
    loading.textContent = "A carregar histórico...";
    conteudo.appendChild(loading);
    secao.append(conteudo);
    campos.appendChild(secao);

    const produtoId = String(produto.id || "");
    carregarEncomendasFornecedorMapa(true).then((pedidos) => {
        if (conteudo.dataset.produtoId !== produtoId) return;
        renderizarHistoricoEncomendasFornecedorMapa(conteudo, produto, pedidos);
    });
}

function obterProdutosEncomendaClienteMapa(encomenda) {
    let produtos = encomenda?.produtos || encomenda?.artigos || [];
    if (typeof produtos === "string") {
        try { produtos = JSON.parse(produtos); }
        catch (_) { produtos = []; }
    }
    return Array.isArray(produtos) ? produtos : [];
}

function obterQuantidadeItemVendaMapa(item) {
    return Math.max(1, Math.floor(Number(item?.quantidade ?? item?.qtd ?? 1) || 1));
}

function obterPrecoItemVendaMapa(item) {
    return Number(item?.preco_unitario ?? item?.preco ?? item?.valor_unitario ?? 0) || 0;
}

function obterPrimeiroTextoEncomendaMapa(encomenda, campos) {
    for (const campo of campos) {
        const valor = String(encomenda?.[campo] ?? "").trim();
        if (valor) return valor;
    }
    return "";
}

function obterCodigoEncomendaClienteMapa(encomenda) {
    return obterPrimeiroTextoEncomendaMapa(encomenda, [
        "codigo_encomenda",
        "codigo",
        "numero_encomenda",
        "numero",
        "referencia_encomenda",
        "referencia_externa",
        "referencia"
    ]);
}

function obterOrigemEncomendaClienteMapa(encomenda) {
    const origem = obterPrimeiroTextoEncomendaMapa(encomenda, ["origem"]);
    if (origem && normalizarTextoProdutoMapa(origem) !== "site") return origem;

    const plataforma = obterPrimeiroTextoEncomendaMapa(encomenda, [
        "plataforma",
        "canal",
        "canal_venda",
        "origem_venda",
        "marketplace"
    ]);
    if (plataforma) return plataforma;

    const plataformaPorMetodo = obterPrimeiroTextoEncomendaMapa(encomenda, [
        "metodo_pagamento",
        "metodo_envio_nome"
    ]);
    const metodoNormalizado = normalizarTextoProdutoMapa(plataformaPorMetodo);
    if (["wallapop", "vinted", "olx", "todocoleccion"].includes(metodoNormalizado)) {
        return plataformaPorMetodo;
    }

    return origem || "Site";
}

function normalizarEncomendaClienteMapa(encomenda) {
    if (!encomenda) return null;
    return {
        id: encomenda.id || "",
        codigo: obterCodigoEncomendaClienteMapa(encomenda),
        cliente: encomenda.nome_cliente || "",
        origem: obterOrigemEncomendaClienteMapa(encomenda),
        estado: encomenda.estado || "",
        criado_em: encomenda.created_at || encomenda.criado_em || "",
        produtos: obterProdutosEncomendaClienteMapa(encomenda)
    };
}

async function carregarVendasClienteMapa(forcar = false) {
    if (!forcar && Array.isArray(mapasVendasClienteCache)) {
        return mapasVendasClienteCache;
    }
    if (!forcar && mapasVendasClientePromessa) {
        return mapasVendasClientePromessa;
    }

    mapasVendasClientePromessa = (async () => {
        try {
            if (!mapasClient) throw new Error("Supabase indisponível.");
            // Só os campos usados no histórico (o "*" trazia tudo e demorava), e todas as encomendas em blocos de 1000.
            const campos = "id, codigo_encomenda, referencia_externa, nome_cliente, origem, metodo_pagamento, metodo_envio_nome, estado, created_at, produtos";
            const todas = [];
            for (let inicio = 0; inicio < 50000; inicio += 1000) {
                const { data, error } = await mapasClient
                    .from("encomendas")
                    .select(campos)
                    .order("created_at", { ascending: false })
                    .range(inicio, inicio + 999);
                if (error) throw error;
                todas.push(...(data || []));
                if (!data || data.length < 1000) break;
            }
            mapasVendasClienteCache = todas.map(normalizarEncomendaClienteMapa).filter(Boolean);
            return mapasVendasClienteCache;
        } catch (erro) {
            // Não guarda a falha: na próxima ficha volta a tentar.
            console.warn("Não foi possível carregar histórico de vendas.", erro);
            mapasVendasClienteCache = null;
            return null;
        } finally {
            mapasVendasClientePromessa = null;
        }
    })();

    return mapasVendasClientePromessa;
}

function obterLinhasVendaProdutoMapa(produto, encomendas) {
    const linhas = [];
    (encomendas || []).forEach((encomenda) => {
        const itens = (encomenda.produtos || []).filter((item) =>
            produtoCorrespondeItemVendaMapa(produto, item)
        );
        if (!itens.length) return;
        const quantidade = itens.reduce((total, item) => total + obterQuantidadeItemVendaMapa(item), 0);
        const subtotal = itens.reduce(
            (total, item) => total + (obterQuantidadeItemVendaMapa(item) * obterPrecoItemVendaMapa(item)),
            0
        );
        linhas.push({ encomenda, itens, quantidade, subtotal });
    });
    linhas.sort((a, b) => {
        const dataA = Date.parse(a.encomenda.criado_em || 0) || 0;
        const dataB = Date.parse(b.encomenda.criado_em || 0) || 0;
        return dataB - dataA;
    });
    return linhas;
}

function formatarDataVendaMapa(encomenda) {
    const bruto = encomenda?.criado_em || "";
    if (!bruto) return "—";
    const data = new Date(bruto);
    return Number.isNaN(data.getTime()) ? "—" : data.toLocaleDateString("pt-PT");
}

function vendaCanceladaMapa(encomenda) {
    const estado = normalizarTextoProdutoMapa(encomenda?.estado);
    return estado === "cancelado"
        || estado === "cancelada"
        || estado === "devolvido"
        || estado === "devolvida";
}

function renderizarHistoricoVendasMapa(conteudo, produto, encomendas) {
    if (!conteudo) return;
    const linhas = obterLinhasVendaProdutoMapa(produto, encomendas)
        .filter(linha => !vendaCanceladaMapa(linha.encomenda));
    conteudo.replaceChildren();

    if (!linhas.length) {
        const vazio = document.createElement("p");
        vazio.className = "mapas-produto-ajuda-media mapas-produto-vazio";
        vazio.textContent = "";
        conteudo.appendChild(vazio);
        return;
    }

    const tabela = document.createElement("table");
    tabela.className = "mapas-produto-historico-rececoes-tabela mapas-produto-historico-vendas-tabela";
    const thead = document.createElement("thead");
    const linhaCabecalho = document.createElement("tr");
    ["Data", "Encomenda", "Cliente", "Origem", "Qtd.", "Total", "Estado"].forEach((rotulo) => {
        const th = document.createElement("th");
        th.textContent = rotulo;
        linhaCabecalho.appendChild(th);
    });
    thead.appendChild(linhaCabecalho);

    const tbody = document.createElement("tbody");
    linhas.forEach(({ encomenda, quantidade, subtotal }) => {
        const tr = document.createElement("tr");
        [
            formatarDataVendaMapa(encomenda),
            encomenda.codigo || (encomenda.id ? `#${encomenda.id}` : "—"),
            encomenda.cliente || "—",
            encomenda.origem || "Site",
            String(quantidade),
            `${formatarEuroProdutoModal(subtotal)} €`,
            encomenda.estado || "—"
        ].forEach((valor, indiceColuna) => {
            const td = document.createElement("td");
            td.textContent = valor;
            td.dataset.coluna = String(indiceColuna + 1);
            tr.appendChild(td);
        });
        tbody.appendChild(tr);
    });

    tabela.append(thead, tbody);
    conteudo.appendChild(tabela);

    // Total de unidades vendidas a seguir ao título "Histórico de vendas".
    const totalUnidades = linhas.reduce((soma, linha) => soma + linha.quantidade, 0);
    const legenda = conteudo.closest("fieldset")?.querySelector("legend");
    if (legenda) {
        legenda.querySelector(".mapas-produto-legenda-resumo")?.remove();
        const resumo = document.createElement("span");
        resumo.className = "mapas-produto-legenda-resumo";
        resumo.textContent = `· ${totalUnidades} ${totalUnidades === 1 ? "unidade" : "unidades"}`;
        legenda.append(" ", resumo);
    }
}

function montarSecaoHistoricoVendasMapa(campos, produto) {
    const secao = criarSecaoEdicaoMapa("Histórico de vendas", "mapas-produto-secao-media mapas-produto-secao-historico");
    const conteudo = document.createElement("div");
    conteudo.className = "mapas-produto-historico-vendas";
    conteudo.id = "mapas-produto-historico-vendas";
    conteudo.dataset.produtoId = String(produto.id || "");
    const loading = document.createElement("p");
    loading.className = "mapas-produto-ajuda-media";
    loading.textContent = "A carregar histórico...";
    conteudo.appendChild(loading);
    secao.append(conteudo);
    campos.appendChild(secao);

    const produtoId = String(produto.id || "");
    carregarVendasClienteMapa().then((encomendas) => {
        if (conteudo.dataset.produtoId !== produtoId) return;
        if (!Array.isArray(encomendas)) {
            loading.textContent = "Não foi possível carregar o histórico de vendas. Feche e volte a abrir a ficha.";
            return;
        }
        renderizarHistoricoVendasMapa(conteudo, produto, encomendas);
    });
}

function criarLinhaAvisoStockProdutoMapa(aviso, produto) {
    const linha = document.createElement("div");
    linha.className = "mapas-produto-aviso-stock-linha";
    const principal = document.createElement("div");
    principal.className = "mapas-produto-aviso-stock-principal";
    const cliente = document.createElement("strong");
    cliente.textContent = aviso.cliente_nome || "Cliente";
    const meta = document.createElement("span");
    meta.textContent = [
        aviso.plataforma || "",
        formatarDataHoraAvisoStockMapa(aviso.created_at)
    ].filter(Boolean).join(" · ");
    principal.append(cliente, meta);
    const estadoAtual = aviso.estado || "Por avisar";
    const acoes = document.createElement("div");
    acoes.className = "mapas-produto-aviso-stock-meta";
    const estado = document.createElement("span");
    estado.className = `mapas-produto-aviso-stock-estado estado-${String(estadoAtual).toLowerCase().replace(/\s+/g, "-")}`;
    estado.textContent = estadoAtual;
    acoes.appendChild(estado);
    linha.append(principal, acoes);
    if (String(aviso.estado || "").toLowerCase() === "por avisar") {
        const avisado = document.createElement("button");
        avisado.type = "button";
        avisado.className = "wallapop-botao mapas-produto-aviso-stock-acao";
        avisado.textContent = "Avisado";
        avisado.addEventListener("click", async () => {
            avisado.disabled = true;
            await window.AvisosStockAdmin?.apagarAviso(aviso.id);
            abrirFichaProdutoMapa(produto.id);
        });
        acoes.appendChild(avisado);
    }
    return linha;
}

async function carregarSecaoAvisosStockProdutoMapa(produto, conteudo) {
    if (!window.AvisosStockAdmin) {
        conteudo.textContent = "Avisos de stock indisponíveis.";
        return;
    }
    try {
        const avisos = await window.AvisosStockAdmin.listarPorProduto(produto);
        conteudo.replaceChildren();
        const pendentes = avisos.filter(aviso => String(aviso.estado || "").toLowerCase() === "por avisar");
        if (!pendentes.length) {
            const vazio = document.createElement("p");
            vazio.className = "mapas-produto-ajuda-media mapas-produto-vazio";
            vazio.textContent = "";
            conteudo.appendChild(vazio);
            return;
        }
        pendentes.forEach(aviso => conteudo.appendChild(criarLinhaAvisoStockProdutoMapa(aviso, produto)));
    } catch (error) {
        console.error(error);
        conteudo.textContent = "Erro ao carregar avisos de stock.";
    }
}

function montarSecaoAvisosStockProdutoMapa(campos, produto) {
    const secao = criarSecaoEdicaoMapa("Clientes a avisar", "mapas-produto-secao-media mapas-produto-aviso-stock-secao");
    const conteudo = document.createElement("div");
    conteudo.className = "mapas-produto-aviso-stock-lista";
    conteudo.textContent = "A carregar avisos de stock...";
    secao.appendChild(conteudo);
    campos.appendChild(secao);
    carregarSecaoAvisosStockProdutoMapa(produto, conteudo);
}

function montarCampoPrecoRecomendadoEdicaoMapa(secao, produto = null) {
    const obterInput = (id) => secao.querySelector(`#${id}`) || document.getElementById(id);
    const bloco = document.createElement("div");
    bloco.className = "mapas-produto-campo mapas-produto-preco-recomendado-edicao";
    const rotulo = document.createElement("span");
    rotulo.textContent = "preço recomendado";
    const linha = document.createElement("div");
    linha.className = "mapas-produto-preco-recomendado-linha";
    const valor = document.createElement("strong");
    valor.className = "mapas-produto-leitura-valor preco-recomendado";
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "mapas-produto-preco-recomendado-usar";
    botao.textContent = "Usar";
    botao.title = "Passar este valor para o preço venda";
    linha.append(valor, botao);
    bloco.append(rotulo, linha);
    secao.appendChild(bloco);

    let calcAtual = null;
    const atualizar = () => {
        const inputCompra = obterInput("mapas-editar-preco-compra");
        const inputPeso = obterInput("mapas-editar-peso");
        calcAtual = calcularPrecoRecomendadoProdutoModal(inputCompra ? inputCompra.value : 0, {
            produto,
            peso: inputPeso ? inputPeso.value : produto?.peso
        });
        valor.textContent = calcAtual ? `${formatarEuroProdutoModal(calcAtual.recomendado)} €` : "—";
        bloco.title = textoAjudaPrecoRecomendadoProdutoModal(calcAtual);
        botao.disabled = !calcAtual;
        const inputVendaAtual = obterInput("mapas-editar-preco");
        if (inputVendaAtual) {
            const venda = Number(String(inputVendaAtual.value || "").replace(/\s|€/g, "").replace(",", ".")) || 0;
            const temValor = Boolean(calcAtual) && venda > 0;
            const atinge = temValor && venda >= calcAtual.recomendado - 0.0001;
            inputVendaAtual.classList.toggle("atinge-recomendado", atinge);
            inputVendaAtual.classList.toggle("abaixo-recomendado", temValor && !atinge);
        }
    };
    botao.addEventListener("click", () => {
        atualizar();
        const inputVenda = obterInput("mapas-editar-preco");
        if (!calcAtual || !inputVenda) return;
        const usaVirgula = String(inputVenda.value || "").includes(",") || inputVenda.type !== "number";
        const texto = calcAtual.recomendado.toFixed(2);
        inputVenda.value = usaVirgula ? texto.replace(".", ",") : texto;
        inputVenda.dispatchEvent(new Event("input", { bubbles: true }));
        inputVenda.dispatchEvent(new Event("change", { bubbles: true }));
    });
    secao.addEventListener("input", (evento) => {
        if (evento.target && ["mapas-editar-preco-compra", "mapas-editar-preco", "mapas-editar-peso"].includes(evento.target.id)) atualizar();
    });
    secao.addEventListener("change", (evento) => {
        if (evento.target && ["mapas-editar-preco-compra", "mapas-editar-preco", "mapas-editar-peso"].includes(evento.target.id)) atualizar();
    });
    atualizar();
    // Outros scripts podem formatar os valores depois de a ficha abrir
    setTimeout(atualizar, 0);
    setTimeout(atualizar, 300);
    return bloco;
}

function criarCampoLeituraMapa(secao, rotulo, valor, opcoes = {}) {
    const bloco = document.createElement("div");
    bloco.className = `mapas-produto-campo mapas-produto-leitura${opcoes.largo ? " mapas-produto-campo-largo" : ""}`;
    const etiqueta = document.createElement("span");
    etiqueta.className = "mapas-produto-leitura-rotulo";
    etiqueta.textContent = rotulo;
    const texto = document.createElement("strong");
    texto.className = "mapas-produto-leitura-valor";
    const conteudo = valor === null || valor === undefined || String(valor).trim() === "" ? "—" : String(valor);
    texto.textContent = conteudo;
    if (opcoes.classeValor) texto.classList.add(opcoes.classeValor);
    bloco.append(etiqueta, texto);
    secao.appendChild(bloco);
    return bloco;
}

// Rato em cima do "preço compra": divisão figura + portes + taxas da compra mais recente.
// Compras em USD: figura e portes ao câmbio oficial do BCE no dia da encomenda (Frankfurter);
// taxas = o resto (margem do câmbio do PayPal/banco + comissões). Compras em €: figura + portes.
const CACHE_CAMBIO_USD_EUR_MAPA = "fp-cambio-usd-eur-bce";
const promessasCambioUsdEurMapa = new Map();

function lerCacheCambioUsdEurMapa() {
    try { return JSON.parse(localStorage.getItem(CACHE_CAMBIO_USD_EUR_MAPA) || "{}") || {}; }
    catch (_) { return {}; }
}

function obterCambioOficialUsdEurMapa(dataIso) {
    const dia = String(dataIso || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return Promise.resolve(null);
    const cache = lerCacheCambioUsdEurMapa();
    if (Number(cache[dia]) > 0) return Promise.resolve(Number(cache[dia]));
    if (promessasCambioUsdEurMapa.has(dia)) return promessasCambioUsdEurMapa.get(dia);
    // Endereço principal e, se falhar, o antigo (mesmo serviço, câmbios do BCE).
    const pedirJson = (url) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const promessa = pedirJson(`https://api.frankfurter.dev/v1/${dia}?base=USD&symbols=EUR`)
        .then((dados) => (Number(dados?.rates?.EUR) > 0
            ? dados
            : pedirJson(`https://api.frankfurter.app/${dia}?from=USD&to=EUR`)))
        .then((dados) => {
            const taxa = Number(dados?.rates?.EUR);
            if (!(taxa > 0)) return null;
            const atual = lerCacheCambioUsdEurMapa();
            atual[dia] = taxa;
            try { localStorage.setItem(CACHE_CAMBIO_USD_EUR_MAPA, JSON.stringify(atual)); } catch (_) {}
            return taxa;
        })
        .catch(() => null)
        .finally(() => promessasCambioUsdEurMapa.delete(dia));
    promessasCambioUsdEurMapa.set(dia, promessa);
    return promessa;
}

function itemCompradoPedidoFornecedorMapa(item) {
    const estado = String(item?.estado_fornecedor || "").trim().toUpperCase();
    const exNaoComprada = (estado === "EX" || item?.marcado_ex === true) && Number(item?.quantidade || 0) <= 0;
    const naoComprada = estado === "NAO_COMPRAR" || exNaoComprada
        || String(item?.origem_ajuste || "").trim() === "nao-comprar";
    return !naoComprada && !item?.conjunto_extra && Number(item?.quantidade || 0) > 0;
}

// Portes em USD que cabem a uma unidade desta figura (mesmo rateio usado ao calcular o custo).
function portesUsdUnidadePedidoMapa(pedido, item) {
    const custos = pedido?.custos && typeof pedido.custos === "object" ? pedido.custos : {};
    const envioUsd = Math.max(0, Number(custos.envio_usd || 0) || 0);
    if (!(envioUsd > 0)) return 0;
    const comprados = (pedido?.itens || []).filter(itemCompradoPedidoFornecedorMapa);
    const unidades = comprados.reduce((t, it) => t + Math.max(0, Math.floor(Number(it.quantidade || 0))), 0);
    if (custos.rateio_envio === "valor") {
        const produtosUsd = comprados.reduce((t, it) => t + Math.max(0, Math.floor(Number(it.quantidade || 0))) * Math.max(0, Number(it.preco_lista_usd || 0)), 0);
        return produtosUsd > 0 ? envioUsd * (Math.max(0, Number(item?.preco_lista_usd || 0)) / produtosUsd) : 0;
    }
    return unidades > 0 ? envioUsd / unidades : 0;
}

// Texto "Figura + portes + taxas" (ou "Figura + portes") do custo de uma figura numa encomenda ao fornecedor.
// Usado no preço de compra da ficha e no preço de cada linha do Histórico a fornecedores.
async function textoDivisaoPrecoCompraFornecedorMapa(pedido, item, custo, dataRef = "", sufixo = "") {
    const eur = (v) => formatarEuroProdutoModal(v);
    // Compra em USD com total pago em €: figura + portes ao câmbio oficial, taxas = resto.
    let avisoCambio = "";
    const precoUsd = Math.max(0, Number(item?.preco_lista_usd || 0) || 0);
    const pagoEur = Math.max(0, Number(pedido?.custos?.total_pago_eur || 0) || 0);
    if (precoUsd > 0 && pagoEur > 0) {
        const dataCompra = pedido?.data_encomendada || pedido?.criado_em || dataRef || "";
        const cambio = await obterCambioOficialUsdEurMapa(dataCompra);
        if (!(cambio > 0)) avisoCambio = "\nTaxas não calculadas: câmbio oficial indisponível.";
        if (cambio > 0) {
            const figura = Math.round(precoUsd * cambio * 100) / 100;
            const portes = Math.round(portesUsdUnidadePedidoMapa(pedido, item) * cambio * 100) / 100;
            const taxas = Math.max(0, Math.round((custo - figura - portes) * 100) / 100);
            return `Figura ${eur(figura)} € + portes ${eur(portes)} € + taxas ${eur(taxas)} € = ${eur(figura + portes + taxas)} €`
                + `\nCâmbio oficial ${String(dataCompra).slice(0, 10)}: 1 USD = ${cambio.toFixed(4).replace(".", ",")} €`
                + sufixo;
        }
    }
    // Compra em € (ou sem câmbio disponível): figura + portes, como antes.
    const temDivisao = item?.preco_custo_figura != null && item?.preco_custo_portes != null
        && Number.isFinite(Number(item.preco_custo_figura)) && Number.isFinite(Number(item.preco_custo_portes));
    if (!temDivisao) {
        return `${eur(custo)} € por figura.\nPreço do fornecedor em USD não registado nesta compra: não é possível separar figura, portes e taxas.${avisoCambio}${sufixo}`;
    }
    const figura = Number(item.preco_custo_figura);
    const portes = Number(item.preco_custo_portes);
    return `Figura ${eur(figura)} € + portes ${eur(portes)} € = ${eur(figura + portes)} €${avisoCambio}${sufixo}`;
}

function explicarPortesPrecoCompraMapa(bloco, produto) {
    const preco = Number(produto?.preco_compra || 0);
    if (!bloco || !(preco > 0) || typeof carregarEncomendasFornecedorMapa !== "function") return;
    const produtoId = String(produto.id || "");
    bloco.dataset.produtoId = produtoId;
    bloco.classList.add("mapas-produto-preco-compra-detalhe");
    bloco.title = "A carregar figura + portes + taxas...";
    const eur = (v) => formatarEuroProdutoModal(v);
    carregarEncomendasFornecedorMapa(true).then(async (pedidos) => {
        if (!bloco.isConnected || bloco.dataset.produtoId !== produtoId) return;
        const compradas = obterLinhasEncomendaFornecedorProdutoMapa(produto, pedidos)
            .filter(({ item }) => itemCompradoPedidoFornecedorMapa(item));
        if (!compradas.length) {
            bloco.title = `${eur(preco)} € por figura (sem compras registadas).`;
            return;
        }
        const custoItem = ({ item }) => Math.max(0, Number(item?.preco_custo ?? item?.preco ?? 0) || 0);
        const escolhida = compradas.find((l) => Math.abs(custoItem(l) - preco) <= 0.011) || compradas[0];
        const { pedido, item } = escolhida;
        const custo = custoItem(escolhida) || preco;
        const origem = [pedido?.codigo || pedido?.referencia, pedido?.fornecedor].filter(Boolean).join(" · ");
        const sufixo = origem ? `\n(${origem})` : "";
        const texto = await textoDivisaoPrecoCompraFornecedorMapa(pedido, item, custo, escolhida.dataRef, sufixo);
        if (!bloco.isConnected || bloco.dataset.produtoId !== produtoId) return;
        bloco.title = texto;
    }).catch(() => { bloco.title = ""; });
}

async function copiarTextoFichaMapa(texto, alvo) {
    if (!texto) return;
    try {
        await navigator.clipboard.writeText(texto);
    } catch (_) {
        const area = document.createElement("textarea");
        area.value = texto;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        try { document.execCommand("copy"); } catch (_) {}
        area.remove();
    }
    if (!alvo) return;
    alvo.classList.add("copiado");
    window.setTimeout(() => alvo.classList.remove("copiado"), 900);
}

// Valor de um campo da ficha que copia um texto ao clicar.
function ligarCopiaCampoFichaMapa(bloco, texto) {
    const valor = bloco?.querySelector(".mapas-produto-leitura-valor");
    if (!valor || !texto) return;
    valor.classList.add("mapas-produto-titulo-copiar");
    valor.title = `Clicar para copiar: ${texto}`;
    valor.addEventListener("click", () => copiarTextoFichaMapa(texto, valor));
}

function criarBadgeLeituraMapa(secao, rotulo, ativo) {
    const badge = document.createElement("span");
    badge.className = `mapas-produto-leitura-badge${ativo ? " ativo" : ""}`;
    badge.textContent = rotulo;
    secao.appendChild(badge);
    return badge;
}

function montarSecaoFornecedoresLeituraMapa(campos, produto) {
    const marcacoes = obterMarcacoesFornecedoresLeituraMapa(produto);
    if (!marcacoes.length) return;

    const secao = criarSecaoEdicaoMapa("Fornecedores", "mapas-produto-secao-media mapas-produto-fornecedores-leitura");
    const lista = document.createElement("div");
    lista.className = "mapas-produto-fornecedores-leitura-lista";

    marcacoes.forEach(({ nome, marcacao }) => {
        const item = document.createElement("div");
        item.className = `mapas-produto-fornecedor-leitura tipo-${marcacao.tipo}`;

        const fornecedor = document.createElement("strong");
        fornecedor.className = "mapas-produto-fornecedor-leitura-nome";
        fornecedor.textContent = nome;

        const estado = document.createElement("span");
        estado.className = "mapas-produto-fornecedor-leitura-estado";
        estado.textContent = marcacao.texto;

        item.append(fornecedor, estado);
        if (marcacao.precoCompra > 0) {
            const preco = document.createElement("small");
            preco.className = "mapas-produto-fornecedor-leitura-preco";
            preco.textContent = `Compra: ${formatarEuroProdutoModal(marcacao.precoCompra)} €`;
            if (marcacao.divisaoCompra) {
                const detalheDivisao = document.createElement("small");
                detalheDivisao.className = "mapas-produto-fornecedor-preco-divisao";
                detalheDivisao.textContent = marcacao.divisaoCompra;
                preco.appendChild(detalheDivisao);
            }
            item.appendChild(preco);
        }
        if (marcacao.detalhe) {
            const detalhe = document.createElement("small");
            detalhe.className = "mapas-produto-fornecedor-leitura-detalhe";
            detalhe.textContent = marcacao.detalhe;
            item.appendChild(detalhe);
        }
        lista.appendChild(item);
    });

    secao.appendChild(lista);
    campos.appendChild(secao);
}

function montarSecaoOsFornecedoresLeituraMapa(produto) {
    const secao = criarSecaoEdicaoMapa("OS", "mapas-produto-secao-os-fornecedores");
    const marcacoesOs = obterOsFornecedoresLeituraMapa(produto);
    if (!marcacoesOs.length) {
        const vazio = document.createElement("p");
        vazio.className = "mapas-produto-os-vazio";
        vazio.textContent = "Sem OS";
        secao.appendChild(vazio);
        return secao;
    }

    const lista = document.createElement("div");
    lista.className = "mapas-produto-os-lista";
    marcacoesOs.forEach(({ nome, data }) => {
        const item = document.createElement("div");
        item.className = "mapas-produto-os-item";

        const fornecedor = document.createElement("strong");
        fornecedor.textContent = nome;

        const estado = document.createElement("span");
        estado.textContent = data ? `OS ${data}` : "OS";

        item.append(fornecedor, estado);
        lista.appendChild(item);
    });
    secao.appendChild(lista);
    return secao;
}

function montarSecaoResumoMarcacoesFornecedoresMapa(produto) {
    const secao = criarSecaoEdicaoMapa("Marcações atuais", "mapas-produto-secao-media mapas-produto-secao-marcacoes-resumo");
    const linhas = obterResumoMarcacoesFornecedoresMapa(produto);

    if (!linhas.length) {
        const vazio = document.createElement("p");
        vazio.className = "mapas-produto-marcacoes-resumo-vazio mapas-produto-vazio";
        vazio.textContent = "";
        secao.appendChild(vazio);
        return secao;
    }

    const tabela = document.createElement("div");
    tabela.className = "mapas-produto-marcacoes-resumo-tabela";
    ["Fornecedor", "Marcação", "Data"].forEach((rotulo) => {
        const cabecalho = document.createElement("strong");
        cabecalho.className = "mapas-produto-marcacoes-resumo-cabecalho";
        cabecalho.textContent = rotulo;
        tabela.appendChild(cabecalho);
    });

    linhas.forEach(({ nome, marcacao, data }) => {
        const fornecedor = document.createElement("span");
        fornecedor.className = "mapas-produto-marcacoes-resumo-fornecedor";
        fornecedor.textContent = nome;

        const estado = document.createElement("span");
        estado.className = `mapas-produto-marcacoes-resumo-estado tipo-${marcacao.tipo}`;
        estado.textContent = marcacao.tipo === "encomendada_os" ? "OS" : marcacao.texto;

        const dataElemento = document.createElement("span");
        dataElemento.className = "mapas-produto-marcacoes-resumo-data";
        dataElemento.textContent = data || "—";

        tabela.append(fornecedor, estado, dataElemento);
    });

    secao.appendChild(tabela);
    return secao;
}

function criarFotoPrincipalFichaMapa(produto) {
    const imagens = normalizarImagensMapa(produto.imagens);
    const figura = document.createElement("figure");
    figura.className = "mapas-produto-foto-principal";
    if (imagens.length) {
        figura.classList.add("com-galeria");
        const botao = document.createElement("button");
        botao.type = "button";
        botao.className = "mapas-produto-foto-botao";
        botao.setAttribute("aria-label", `Abrir fotos de ${produto.nome || "produto"}`);
        const img = document.createElement("img");
        img.src = imagens[0];
        img.alt = produto.nome || "Foto principal";
        botao.appendChild(img);
        botao.addEventListener("click", () => abrirGaleriaProdutoMapa(imagens, 0, produto.nome || "Produto"));
        figura.appendChild(botao);
        if (imagens.length > 1) {
            const contador = document.createElement("span");
            contador.className = "mapas-produto-foto-contador";
            contador.textContent = `${imagens.length} fotos`;
            figura.appendChild(contador);
        }
    } else {
        const vazio = document.createElement("span");
        vazio.className = "mapas-produto-foto-principal-vazia";
        vazio.textContent = "Sem foto";
        figura.appendChild(vazio);
    }
    return figura;
}

function garantirGaleriaProdutoMapa() {
    let modal = document.getElementById("mapas-produto-galeria-modal");
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = "mapas-produto-galeria-modal";
    modal.className = "mapas-produto-galeria-modal";
    modal.hidden = true;
    modal.innerHTML = `
        <div class="mapas-produto-galeria-dialog" role="dialog" aria-modal="true" aria-label="Fotos do produto">
            <button type="button" class="mapas-produto-galeria-fechar">Fechar</button>
            <button type="button" class="mapas-produto-galeria-nav mapas-produto-galeria-anterior" aria-label="Foto anterior">&lsaquo;</button>
            <figure class="mapas-produto-galeria-figura">
                <img class="mapas-produto-galeria-imagem" alt="">
                <figcaption class="mapas-produto-galeria-legenda"></figcaption>
            </figure>
            <button type="button" class="mapas-produto-galeria-nav mapas-produto-galeria-seguinte" aria-label="Foto seguinte">&rsaquo;</button>
            <div class="mapas-produto-galeria-miniaturas" aria-label="Todas as fotos"></div>
        </div>`;
    document.body.appendChild(modal);

    modal.addEventListener("click", (evento) => {
        if (evento.target === modal) fecharGaleriaProdutoMapa();
    });
    modal.querySelector(".mapas-produto-galeria-fechar")?.addEventListener("click", fecharGaleriaProdutoMapa);
    modal.querySelector(".mapas-produto-galeria-anterior")?.addEventListener("click", () => navegarGaleriaProdutoMapa(-1));
    modal.querySelector(".mapas-produto-galeria-seguinte")?.addEventListener("click", () => navegarGaleriaProdutoMapa(1));
    document.addEventListener("keydown", (evento) => {
        if (modal.hidden) return;
        if (evento.key === "ArrowLeft") navegarGaleriaProdutoMapa(-1);
        if (evento.key === "ArrowRight") navegarGaleriaProdutoMapa(1);
    });
    return modal;
}

function abrirGaleriaProdutoMapa(imagens, indice = 0, nome = "Produto") {
    const lista = normalizarImagensMapa(imagens);
    if (!lista.length) return;
    galeriaProdutoMapaEstado = {
        imagens: lista,
        indice: Math.min(Math.max(0, Number(indice) || 0), lista.length - 1),
        nome
    };
    const modal = garantirGaleriaProdutoMapa();
    modal.hidden = false;
    document.body.classList.add("mapas-produto-galeria-aberta");
    atualizarGaleriaProdutoMapa();
    modal.querySelector(".mapas-produto-galeria-fechar")?.focus();
}

function fecharGaleriaProdutoMapa() {
    const modal = document.getElementById("mapas-produto-galeria-modal");
    if (!modal) return;
    modal.hidden = true;
    const img = modal.querySelector(".mapas-produto-galeria-imagem");
    if (img) img.removeAttribute("src");
    document.body.classList.remove("mapas-produto-galeria-aberta");
}

function navegarGaleriaProdutoMapa(delta) {
    const total = galeriaProdutoMapaEstado.imagens.length;
    if (total <= 1) return;
    galeriaProdutoMapaEstado.indice = (galeriaProdutoMapaEstado.indice + delta + total) % total;
    atualizarGaleriaProdutoMapa();
}

function atualizarGaleriaProdutoMapa() {
    const modal = garantirGaleriaProdutoMapa();
    const { imagens, indice, nome } = galeriaProdutoMapaEstado;
    const total = imagens.length;
    const img = modal.querySelector(".mapas-produto-galeria-imagem");
    const legenda = modal.querySelector(".mapas-produto-galeria-legenda");
    const anterior = modal.querySelector(".mapas-produto-galeria-anterior");
    const seguinte = modal.querySelector(".mapas-produto-galeria-seguinte");
    const miniaturas = modal.querySelector(".mapas-produto-galeria-miniaturas");

    if (img) {
        img.src = imagens[indice];
        img.alt = `${nome} - foto ${indice + 1}`;
    }
    if (legenda) legenda.textContent = `${nome} - ${indice + 1} / ${total}`;
    [anterior, seguinte].forEach((botao) => {
        if (botao) botao.hidden = total <= 1;
    });
    if (miniaturas) {
        miniaturas.replaceChildren();
        imagens.forEach((url, fotoIndice) => {
            const botao = document.createElement("button");
            botao.type = "button";
            botao.className = `mapas-produto-galeria-miniatura${fotoIndice === indice ? " ativa" : ""}`;
            botao.setAttribute("aria-label", `Ver foto ${fotoIndice + 1}`);
            const thumb = document.createElement("img");
            thumb.src = url;
            thumb.alt = "";
            botao.appendChild(thumb);
            botao.addEventListener("click", () => {
                galeriaProdutoMapaEstado.indice = fotoIndice;
                atualizarGaleriaProdutoMapa();
            });
            miniaturas.appendChild(botao);
        });
    }
}

function preencherFichaProdutoMapa(produto) {
    const modal = garantirModalEdicaoProdutoMapa();
    const campos = modal.querySelector("#mapas-produto-form-campos");
    const status = modal.querySelector("#mapas-produto-status");
    const titulo = modal.querySelector("#mapas-produto-modal-titulo");
    campos.replaceChildren();
    if (status) status.textContent = "";
    modal.querySelector("#mapas-produto-modo").value = "ver";
    modal.querySelector("#mapas-editar-id").value = String(produto.id || "");
    modal.querySelector("#mapas-editar-sku-original").value = String(produto.sku || "");
    modal.dataset.produtoId = String(produto.id || "");
    if (titulo) {
        titulo.textContent = produto.nome || "Ficha do produto";
        // Clicar no nome copia só o nome (o Tema e o Subtema têm as suas próprias cópias).
        modal.dataset.textoCopiarTitulo = String(produto.nome || "").trim();
        titulo.classList.add("mapas-produto-titulo-copiar");
        titulo.title = `Clicar para copiar: ${modal.dataset.textoCopiarTitulo}`;
    }
    atualizarAcoesModalProdutoMapa("ver");

    const topo = document.createElement("div");
    topo.className = "mapas-produto-ficha-topo";
    topo.appendChild(criarFotoPrincipalFichaMapa(produto));

    const secaoIdentificacao = criarSecaoEdicaoMapa("Identificação", "mapas-produto-secao-identificacao");
    criarCampoLeituraMapa(secaoIdentificacao, "Ref.", produto.referencia || "");
    criarCampoLeituraMapa(secaoIdentificacao, "SKU", produto.sku || "");
    // Clicar no Tema copia "Nome (Tema)"; no Subtema copia "Nome (Subtema) (Tema)".
    const nomeCopiar = String(produto.nome || "").trim();
    const temaCopiar = String(formatarTemaProdutoMapa(produto.tema) || "").trim();
    const subtemaBruto = String(produto.subtema || "").trim();
    const subtemaCopiar = ["semsubtema", "sem subtema"].includes(subtemaBruto.toLowerCase()) ? "" : subtemaBruto;
    const textoComTema = [nomeCopiar, temaCopiar ? `(${temaCopiar})` : ""].filter(Boolean).join(" ");
    const blocoTema = criarCampoLeituraMapa(secaoIdentificacao, "Tema", temaCopiar);
    const blocoSubtema = criarCampoLeituraMapa(secaoIdentificacao, "Subtema", subtemaCopiar);
    if (temaCopiar) ligarCopiaCampoFichaMapa(blocoTema, textoComTema);
    if (subtemaCopiar) {
        ligarCopiaCampoFichaMapa(blocoSubtema, [nomeCopiar, `(${subtemaCopiar})`, temaCopiar ? `(${temaCopiar})` : ""].filter(Boolean).join(" "));
    }
    topo.appendChild(secaoIdentificacao);

    const secaoDetalhes = criarSecaoEdicaoMapa("Detalhes", "mapas-produto-secao-detalhes");
    criarCampoLeituraMapa(
        secaoDetalhes,
        "Stock",
        Number(produto.stock || 0),
        { classeValor: Number(produto.stock || 0) <= 0 ? "sem-stock" : "" }
    );
    explicarPortesPrecoCompraMapa(
        criarCampoLeituraMapa(secaoDetalhes, "preço compra", `${formatarEuroProdutoModal(produto.preco_compra)} €`),
        produto
    );
    const calcRecomendadoLeitura = calcularPrecoRecomendadoProdutoModal(produto.preco_compra, { produto });
    const precoVendaAtual = Number(produto.preco || 0);
    criarCampoLeituraMapa(secaoDetalhes, "preço venda", `${formatarEuroProdutoModal(produto.preco)} €`, {
        classeValor: !calcRecomendadoLeitura || precoVendaAtual <= 0 ? "" : (precoVendaAtual >= calcRecomendadoLeitura.recomendado - 0.0001 ? "atinge-recomendado" : "abaixo-recomendado")
    });
    {
        const manualTc = produto.preco_todocoleccion !== null && produto.preco_todocoleccion !== undefined && produto.preco_todocoleccion !== "";
        const precoTc = manualTc ? Number(produto.preco_todocoleccion) : precoTodocoleccionRegraMapa(produto.preco);
        const blocoTc = criarCampoLeituraMapa(secaoDetalhes, "preço Todocoleccion", `${formatarEuroProdutoModal(precoTc)} €${manualTc ? "" : " (regra)"}`);
        blocoTc.title = manualTc ? "Preço definido à mão" : "Preço venda × 1,10, arredondado para cima aos 5 cêntimos, mínimo 1,95 €";
    }
    criarCampoLeituraMapa(secaoDetalhes, "Peso (g)", Number(produto.peso || PESO_PADRAO_PRODUTO_GRAMAS || 10));
    criarCampoLeituraMapa(secaoDetalhes, "Lego", textoLegoProdutoModal(produto.lego) || "por verificar");
    const blocoRecomendadoLeitura = criarCampoLeituraMapa(
        secaoDetalhes,
        "preço recomendado",
        calcRecomendadoLeitura ? `${formatarEuroProdutoModal(calcRecomendadoLeitura.recomendado)} €` : "",
        { classeValor: "preco-recomendado" }
    );
    blocoRecomendadoLeitura.title = textoAjudaPrecoRecomendadoProdutoModal(calcRecomendadoLeitura);
    if (Number(produto.unidades_por_embalagem || 1) > 1) {
        criarCampoLeituraMapa(secaoDetalhes, "Unid/emb.", Number(produto.unidades_por_embalagem));
    }
    topo.appendChild(secaoDetalhes);

    const secaoMarcas = criarSecaoEdicaoMapa("Estado", "mapas-produto-secao-marcas");
    const flagsLista = document.createElement("div");
    flagsLista.className = "mapas-produto-leitura-badges mapas-produto-leitura-badges-vertical";
    secaoMarcas.appendChild(flagsLista);
    [
        ["Ativo", produto.ativo !== false],
        ["Top", Boolean(String(produto.top || "").trim())],
        ["Arquivado", Boolean(produto.arquivado)],
        ["Novidade", Boolean(produto.novidade)],
        ["Personalizada", Boolean(produto.personalizada)]
    ].forEach(([rotulo, ativo]) => criarBadgeLeituraMapa(flagsLista, rotulo, ativo));
    topo.appendChild(secaoMarcas);

    const linhaSecundaria = document.createElement("div");
    linhaSecundaria.className = "mapas-produto-ficha-secundaria";
    linhaSecundaria.appendChild(montarSecaoResumoMarcacoesFornecedoresMapa(produto));

    const observacoesTexto = String(produto.observacoes || "").trim();
    const secaoObsLeitura = criarSecaoEdicaoMapa("Notas de preparação", "mapas-produto-secao-media mapas-produto-secao-notas-leitura mapas-produto-secao-notas-preparacao");
    const textoObs = document.createElement("p");
    textoObs.className = "mapas-produto-observacoes-leitura";
    textoObs.textContent = observacoesTexto;
    secaoObsLeitura.appendChild(textoObs);
    linhaSecundaria.appendChild(secaoObsLeitura);

    const notasGestaoTexto = String(produto.notas_gestao || "").trim();
    const secaoGestaoLeitura = criarSecaoEdicaoMapa("Notas de gestão", "mapas-produto-secao-media mapas-produto-secao-notas-leitura mapas-produto-secao-notas-gestao");
    const textoGestao = document.createElement("p");
    textoGestao.className = "mapas-produto-observacoes-leitura";
    textoGestao.textContent = notasGestaoTexto;
    secaoGestaoLeitura.appendChild(textoGestao);
    linhaSecundaria.appendChild(secaoGestaoLeitura);

    topo.appendChild(linhaSecundaria);

    campos.appendChild(topo);

    montarSecaoPrecosFornecedoresMapa(campos, produto);
    montarSecaoHistoricoRececoesMapa(campos, produto);
    montarSecaoHistoricoVendasMapa(campos, produto);
    montarSecaoAvisosStockProdutoMapa(campos, produto);
}

function atualizarAcoesModalProdutoMapa(modo) {
    const acoesEdicao = document.getElementById("mapas-produto-acoes-edicao");
    const acoesVer = document.getElementById("mapas-produto-acoes-ver");
    const form = document.getElementById("mapas-produto-form");
    const botaoApagar = document.getElementById("mapas-produto-apagar");
    if (acoesEdicao) acoesEdicao.hidden = modo === "ver";
    if (acoesVer) acoesVer.hidden = modo !== "ver";
    if (form) form.classList.toggle("mapas-produto-form-leitura", modo === "ver");
    if (botaoApagar) botaoApagar.hidden = modo !== "editar";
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
    // Só o quadrado deve responder ao clique - qualquer clique na label (texto,
    // espaço vazio à volta) que não seja diretamente no input é ignorado.
    label.addEventListener("click", (evento) => {
        if (evento.target !== input) {
            evento.preventDefault();
        }
    });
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

// Secção que abre/fecha ao clicar no título; começa fechada e mostra um resumo no título.
function tornarSecaoRecolhivelMapa(secao, titulo, resumo) {
    const legenda = secao.querySelector(":scope > legend");
    if (!legenda) return;
    secao.classList.add("mapas-produto-secao-recolhivel", "recolhida");
    legenda.replaceChildren();
    const seta = document.createElement("span");
    seta.className = "mapas-produto-secao-seta";
    seta.textContent = "▸";
    const texto = document.createElement("span");
    texto.textContent = titulo;
    legenda.append(seta, texto);
    if (resumo) {
        const extra = document.createElement("span");
        extra.className = "mapas-produto-secao-resumo";
        extra.textContent = ` · ${resumo}`;
        legenda.appendChild(extra);
    }
    legenda.setAttribute("role", "button");
    legenda.tabIndex = 0;
    legenda.title = "Clicar para abrir / fechar";
    const alternar = () => {
        const fechada = secao.classList.toggle("recolhida");
        seta.textContent = fechada ? "▸" : "▾";
    };
    legenda.addEventListener("click", alternar);
    legenda.addEventListener("keydown", (evento) => {
        if (evento.key === "Enter" || evento.key === " ") { evento.preventDefault(); alternar(); }
    });
}

function criarSecaoEdicaoMapa(titulo, classe = "") {
    const secao = document.createElement("fieldset");
    secao.className = `mapas-produto-secao ${classe}`.trim();
    const legenda = document.createElement("legend");
    legenda.textContent = titulo;
    secao.appendChild(legenda);
    return secao;
}

function garantirModalEdicaoProdutoMapa() {
    let modal = document.getElementById("mapas-produto-modal");
    if (modal && modal.dataset.acoesLayout !== "editar-apagar-fechar-topo") {
        modal.remove();
        modal = null;
    }
    if (modal) return modal;
    modal = document.createElement("div");
    modal.id = "mapas-produto-modal";
    modal.className = "mapas-produto-modal";
    modal.dataset.acoesLayout = "editar-apagar-fechar-topo";
    modal.hidden = true;
    modal.innerHTML = `
        <div class="mapas-produto-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="mapas-produto-modal-titulo">
            <div class="mapas-produto-modal-topo">
                <h3 id="mapas-produto-modal-titulo">Ficha do produto</h3>
                <div class="mapas-produto-acoes mapas-produto-acoes-topo" id="mapas-produto-acoes-ver">
                    <button type="button" id="mapas-produto-passar-editar" class="wallapop-botao wallapop-botao-destaque">Editar</button>
                    <button type="button" id="mapas-produto-fechar-ficha" class="wallapop-botao">Fechar</button>
                </div>
                <div class="mapas-produto-acoes mapas-produto-acoes-topo" id="mapas-produto-acoes-edicao" hidden>
                    <button type="button" id="mapas-produto-apagar" class="wallapop-botao mapas-produto-apagar" hidden>Apagar</button>
                    <button type="submit" form="mapas-produto-form" id="mapas-produto-guardar" class="wallapop-botao wallapop-botao-destaque wallapop-botao-guardar">Gravar</button>
                    <button type="button" id="mapas-produto-cancelar" class="wallapop-botao mapas-produto-fechar-edicao">Fechar</button>
                </div>
            </div>
            <form id="mapas-produto-form" class="mapas-produto-form">
                <input type="hidden" id="mapas-produto-modo" value="ver">
                <input type="hidden" id="mapas-editar-id">
                <input type="hidden" id="mapas-editar-sku-original">
                <div class="mapas-produto-form-grid" id="mapas-produto-form-campos"></div>
                <p class="fornecedores-status mapas-produto-status" id="mapas-produto-status" role="status"></p>
            </form>
        </div>`;
    document.body.appendChild(modal);
    modal.querySelector("#mapas-produto-fechar-ficha")?.addEventListener("click", fecharEdicaoProdutoMapa);
    modal.querySelector("#mapas-produto-modal-titulo")?.addEventListener("click", (evento) => {
        const texto = modal.dataset.textoCopiarTitulo;
        if (!texto || document.getElementById("mapas-produto-modo")?.value !== "ver") return;
        copiarTextoFichaMapa(texto, evento.currentTarget);
    });
    modal.querySelector("#mapas-produto-cancelar")?.addEventListener("click", () => {
        const id = modal.dataset.produtoId || document.getElementById("mapas-editar-id")?.value;
        const modo = document.getElementById("mapas-produto-modo")?.value;
        if (modo === "criar" || !id) {
            fecharEdicaoProdutoMapa();
            return;
        }
        abrirFichaProdutoMapa(id);
    });
    modal.querySelector("#mapas-produto-passar-editar")?.addEventListener("click", () => {
        const id = modal.dataset.produtoId || document.getElementById("mapas-editar-id")?.value;
        if (id) abrirEdicaoProdutoMapa(id);
    });
    modal.querySelector("#mapas-produto-apagar")?.addEventListener("click", apagarProdutoMapa);
    modal.querySelector("#mapas-produto-form")?.addEventListener("submit", guardarEdicaoProdutoMapa);
    return modal;
}

function preencherFormularioProdutoMapa(produto, modo = "editar") {
    const modal = garantirModalEdicaoProdutoMapa();
    const campos = modal.querySelector("#mapas-produto-form-campos");
    const status = modal.querySelector("#mapas-produto-status");
    const titulo = modal.querySelector("#mapas-produto-modal-titulo");
    const botaoGravar = modal.querySelector("#mapas-produto-guardar");
    campos.replaceChildren();
    if (status) status.textContent = "";
    modal.querySelector("#mapas-produto-modo").value = modo;
    modal.querySelector("#mapas-editar-id").value = String(produto.id || "");
    modal.querySelector("#mapas-editar-sku-original").value = String(produto.sku || "");
    if (produto.id) modal.dataset.produtoId = String(produto.id);
    else delete modal.dataset.produtoId;
    if (titulo) {
        titulo.textContent = modo === "criar" ? "Novo produto" : "Editar produto";
        titulo.classList.remove("mapas-produto-titulo-copiar");
        titulo.removeAttribute("title");
        delete modal.dataset.textoCopiarTitulo;
    }
    if (botaoGravar) {
        botaoGravar.textContent = modo === "criar" ? "Criar" : "Gravar";
        botaoGravar.classList.toggle("wallapop-botao-guardar", modo !== "criar");
    }
    atualizarAcoesModalProdutoMapa(modo);

    const secaoIdentificacao = criarSecaoEdicaoMapa("Identificação", "mapas-produto-secao-identificacao");
    criarInputEdicaoMapa(secaoIdentificacao, "mapas-editar-nome", "Nome", produto.nome || "", "text", { required: true, largo: true });
    criarInputEdicaoMapa(secaoIdentificacao, "mapas-editar-referencia", "Ref.", produto.referencia || "");
    criarInputEdicaoMapa(secaoIdentificacao, "mapas-editar-sku", "SKU", produto.sku || "", "text", { required: true });
    const { temas, subtemas, subtemasPorTema } = obterTemasESubtemasExistentesMapa();
    const inputTema = criarInputEdicaoMapa(secaoIdentificacao, "mapas-editar-tema", "Tema", formatarTemaProdutoMapa(produto.tema), "text", { required: true, listaId: "mapas-lista-temas", listaOpcoes: temas });
    const inputSubtema = criarInputEdicaoMapa(secaoIdentificacao, "mapas-editar-subtema", "Subtema", produto.subtema === "semsubtema" ? "" : (produto.subtema || ""), "text", { listaId: "mapas-lista-subtemas", listaOpcoes: subtemas });
    const datalistSubtema = secaoIdentificacao.querySelector("#mapas-lista-subtemas");
    ligarAberturaSugestoesProdutoMapa(inputTema);
    ligarAberturaSugestoesProdutoMapa(inputSubtema);
    if (inputTema && datalistSubtema) {
        inputTema.addEventListener("input", () => {
            const temaAtual = inputTema.value.trim();
            const opcoesFiltradas = subtemasPorTema[temaAtual] || subtemas;
            preencherDatalistSugestoesProdutoMapa(datalistSubtema, opcoesFiltradas);
        });
    }
    campos.appendChild(secaoIdentificacao);

    const linhaDetalhesEstado = document.createElement("div");
    linhaDetalhesEstado.className = "mapas-produto-linha-detalhes-estado";

    const secaoDetalhes = criarSecaoEdicaoMapa("Detalhes", "mapas-produto-secao-detalhes");
    criarInputEdicaoMapa(secaoDetalhes, "mapas-editar-stock", "Stock", Number(produto.stock || 0), "number", { required: true, step: 1 });
    criarInputEdicaoMapa(secaoDetalhes, "mapas-editar-preco-compra", "preço compra", Number(produto.preco_compra || 0).toFixed(2), "number", { min: 0, step: "0.01" });
    criarInputEdicaoMapa(secaoDetalhes, "mapas-editar-preco", "preço venda", Number(produto.preco || 0).toFixed(2), "number", { required: true, min: 0, step: "0.01" });
    const valorTc = produto.preco_todocoleccion === null || produto.preco_todocoleccion === undefined || produto.preco_todocoleccion === ""
        ? "" : Number(produto.preco_todocoleccion).toFixed(2);
    const inputPrecoTc = criarInputEdicaoMapa(secaoDetalhes, "mapas-editar-preco-todocoleccion", "preço Todocoleccion", valorTc, "number", { min: 0, step: "0.01" });
    const atualizarRegraTc = () => {
        const regra = precoTodocoleccionRegraMapa(secaoDetalhes.querySelector("#mapas-editar-preco")?.value);
        inputPrecoTc.placeholder = regra.toFixed(2);
        inputPrecoTc.title = `Vazio = regra (preço venda × 1,10, mínimo 1,95 €): ${formatarEuroProdutoModal(regra)} €`;
    };
    secaoDetalhes.addEventListener("input", (evento) => { if (evento.target?.id === "mapas-editar-preco") atualizarRegraTc(); });
    atualizarRegraTc();
    criarInputEdicaoMapa(secaoDetalhes, "mapas-editar-peso", "Peso (g)", Number(produto.peso || PESO_PADRAO_PRODUTO_GRAMAS || 10), "number", { required: true, min: 1, step: 1 });
    criarSelectEdicaoMapa(secaoDetalhes, "mapas-editar-lego", "Lego", textoLegoProdutoModal(produto.lego), [
        { valor: "", texto: "por verificar" },
        { valor: "sim", texto: "sim" },
        { valor: "não", texto: "não" }
    ]);
    montarCampoPrecoRecomendadoEdicaoMapa(secaoDetalhes, produto);
    criarInputEdicaoMapa(secaoDetalhes, "mapas-editar-unidades-por-embalagem", "Unidades por embalagem", Number(produto.unidades_por_embalagem || 1), "number", { required: true, min: 1, step: 1 });
    linhaDetalhesEstado.appendChild(secaoDetalhes);

    const secaoEstado = criarSecaoEdicaoMapa("Estado", "mapas-produto-secao-marcas");
    criarCheckboxEdicaoMapa(secaoEstado, "mapas-editar-ativo", "Produto ativo", produto.ativo !== false);
    criarCheckboxEdicaoMapa(secaoEstado, "mapas-editar-top", "Top", Boolean(String(produto.top || "").trim()));
    criarCheckboxEdicaoMapa(secaoEstado, "mapas-editar-arquivado", "Arquivado", Boolean(produto.arquivado));
    criarCheckboxEdicaoMapa(secaoEstado, "mapas-editar-novidade", "Novidade", modo === "criar" ? true : Boolean(produto.novidade));
    criarCheckboxEdicaoMapa(secaoEstado, "mapas-editar-personalizada", "Personalizada", Boolean(produto.personalizada));
    linhaDetalhesEstado.appendChild(secaoEstado);

    campos.appendChild(linhaDetalhesEstado);

    if (modo !== "criar" && produto.id) {
        montarSecaoAvisosStockProdutoMapa(campos, produto);
    }

    montarSecoesExtraEdicaoMapa(campos, produto, modo);
    montarSecaoMediaEdicaoMapa(campos, produto);

    const nomeInput = modal.querySelector("#mapas-editar-nome");
    const skuInput = modal.querySelector("#mapas-editar-sku");
    if (modo === "criar" && nomeInput && skuInput) {
        const atualizarSkuAutomatico = () => {
            const nome = String(nomeInput.value || "").trim();
            if (!nome) {
                if (skuInput.dataset.skuAutomatico === "1") {
                    skuInput.value = "";
                    delete skuInput.dataset.skuAutomatico;
                    delete skuInput.dataset.skuOrigemNome;
                }
                return;
            }
            if (skuInput.dataset.skuManual === "1") return;
            if (typeof gerarSkuProduto !== "function") return;

            const origemAnterior = skuInput.dataset.skuOrigemNome || "";
            if (skuInput.dataset.skuAutomatico === "1" && origemAnterior === nome) return;

            skuInput.value = gerarSkuProduto(nome, mapasProdutos);
            skuInput.dataset.skuAutomatico = "1";
            skuInput.dataset.skuOrigemNome = nome;
        };

        nomeInput.addEventListener("blur", atualizarSkuAutomatico);
        skuInput.addEventListener("input", () => {
            delete skuInput.dataset.skuAutomatico;
            delete skuInput.dataset.skuOrigemNome;
            if (String(skuInput.value || "").trim()) {
                skuInput.dataset.skuManual = "1";
            } else {
                delete skuInput.dataset.skuManual;
            }
        });
    }
    nomeInput?.focus();
}

async function abrirFichaProdutoMapa(produtoId) {
    const produtoBase = mapasProdutos.find(item => String(item.id) === String(produtoId));
    if (!produtoBase) return;
    const modal = garantirModalEdicaoProdutoMapa();
    const status = modal.querySelector("#mapas-produto-status");
    const campos = modal.querySelector("#mapas-produto-form-campos");
    const token = `ver:${produtoId}:${Date.now()}`;
    modal.dataset.vistaToken = token;
    modal.dataset.produtoId = String(produtoId);
    campos.replaceChildren();
    if (status) {
        status.textContent = "A carregar ficha...";
        status.classList.remove("status-erro", "status-sucesso");
        status.classList.add("status-aviso");
    }
    atualizarAcoesModalProdutoMapa("ver");
    modal.hidden = false;
    document.body.classList.add("mapas-produto-modal-aberto");

    await Promise.all([
        carregarFichasFornecedoresMapa(false),
        carregarEncomendasFornecedorMapa(false)
    ]);
    const produto = await enriquecerMediaProdutoMapa(produtoBase);
    if (modal.dataset.vistaToken !== token) return;
    mapasProdutos = mapasProdutos.map((item) =>
        String(item.id) === String(produto.id) ? { ...item, imagens: produto.imagens, observacoes: produto.observacoes, notas_gestao: produto.notas_gestao } : item
    );
    preencherFichaProdutoMapa(produto);
}

async function abrirEdicaoProdutoMapa(produtoId) {
    const produtoBase = mapasProdutos.find(item => String(item.id) === String(produtoId));
    if (!produtoBase) return;
    const modal = garantirModalEdicaoProdutoMapa();
    const status = modal.querySelector("#mapas-produto-status");
    const campos = modal.querySelector("#mapas-produto-form-campos");
    const token = `editar:${produtoId}:${Date.now()}`;
    modal.dataset.vistaToken = token;
    modal.dataset.produtoId = String(produtoId);
    campos.replaceChildren();
    if (status) {
        status.textContent = "A carregar edição...";
        status.classList.remove("status-erro", "status-sucesso");
        status.classList.add("status-aviso");
    }
    atualizarAcoesModalProdutoMapa("editar");
    modal.hidden = false;
    document.body.classList.add("mapas-produto-modal-aberto");

    await Promise.all([
        carregarFichasFornecedoresMapa(false),
        carregarEncomendasFornecedorMapa(false)
    ]);
    const produto = await enriquecerMediaProdutoMapa(produtoBase);
    if (modal.dataset.vistaToken !== token) return;
    mapasProdutos = mapasProdutos.map((item) =>
        String(item.id) === String(produto.id) ? { ...item, imagens: produto.imagens, observacoes: produto.observacoes, notas_gestao: produto.notas_gestao } : item
    );
    preencherFormularioProdutoMapa(produto, "editar");
}

function abrirCriacaoProdutoMapa() {
    const modal = garantirModalEdicaoProdutoMapa();
    modal.hidden = false;
    document.body.classList.add("mapas-produto-modal-aberto");
    preencherFormularioProdutoMapa({
        id: "",
        sku: "",
        nome: "",
        referencia: "",
        lego: "",
        top: "",
        arquivado: false,
        descontinuado: false,
        novidade: true,
        personalizada: false,
        preco_compra: 0,
        preco: 0,
        peso: typeof PESO_PADRAO_PRODUTO_GRAMAS === "number" ? PESO_PADRAO_PRODUTO_GRAMAS : 10,
        stock: 0,
        tema: "",
        subtema: "",
        ativo: false,
        imagens: [],
        observacoes: "",
        notas_gestao: "",
        fornecedores: {}
    }, "criar");
}

function fecharEdicaoProdutoMapa() {
    const modal = document.getElementById("mapas-produto-modal");
    if (!modal) return;
    modal.hidden = true;
    document.body.classList.remove("mapas-produto-modal-aberto");
}

function lerProdutoEditadoMapa() {
    const produtoAtual = mapasProdutos.find(item => String(item.id) === String(document.getElementById("mapas-editar-id").value));
    const observacoesCampo = document.getElementById("mapas-editar-observacoes");
    const notasGestaoCampo = document.getElementById("mapas-editar-notas-gestao");
    const imagensCampo = document.getElementById("mapas-editar-imagens");
    const produto = {
        nome: document.getElementById("mapas-editar-nome").value.trim(),
        referencia: document.getElementById("mapas-editar-referencia").value.trim(),
        sku: normalizarSkuProdutoModal(document.getElementById("mapas-editar-sku").value),
        lego: document.getElementById("mapas-editar-lego").value,
        top: document.getElementById("mapas-editar-top").checked ? "sim" : "",
        arquivado: document.getElementById("mapas-editar-arquivado").checked,
        // A opção "Descontinuado" deixou de existir no site: gravar sempre como não descontinuado.
        descontinuado: false,
        novidade: document.getElementById("mapas-editar-novidade").checked,
        personalizada: Boolean(document.getElementById("mapas-editar-personalizada")?.checked),
        preco_compra: Number(document.getElementById("mapas-editar-preco-compra").value || 0),
        preco: Number(document.getElementById("mapas-editar-preco").value),
        // Vazio = usar a regra do Todocoleccion (fica null na BD)
        preco_todocoleccion: (() => {
            const campo = document.getElementById("mapas-editar-preco-todocoleccion");
            if (!campo) return undefined;
            const texto = String(campo.value || "").trim().replace(",", ".");
            // Lista sem esta informação (ex.: Fornecedores): campo vazio não apaga o preço gravado.
            if (texto === "" && produtoAtual && !("preco_todocoleccion" in produtoAtual)) return undefined;
            return texto === "" ? "" : Number(texto);
        })(),
        peso: Number(document.getElementById("mapas-editar-peso").value || 10),
        stock: Math.floor(Number(document.getElementById("mapas-editar-stock").value || 0)),
        unidades_por_embalagem: Math.max(1, Math.floor(Number(document.getElementById("mapas-editar-unidades-por-embalagem")?.value || 1))),
        tema: document.getElementById("mapas-editar-tema").value.trim(),
        subtema: document.getElementById("mapas-editar-subtema").value.trim() || "semsubtema",
        observacoes: observacoesCampo
            ? observacoesCampo.value.trim()
            : (produtoAtual?.observacoes || ""),
        notas_gestao: notasGestaoCampo
            ? notasGestaoCampo.value.trim()
            : (produtoAtual?.notas_gestao || ""),
        imagens: imagensCampo
            ? obterUrlsImagensEdicaoMapa()
            : normalizarImagensMapa(produtoAtual?.imagens),
        fornecedores: lerFornecedoresEditadosMapa(produtoAtual),
        ativo: document.getElementById("mapas-editar-ativo").checked
    };
    if (!produto.nome || !produto.sku || !produto.tema || !Number.isFinite(produto.preco) || produto.preco < 0 || !Number.isFinite(produto.preco_compra) || produto.preco_compra < 0 || !Number.isFinite(produto.peso) || produto.peso < 1 || !Number.isFinite(produto.stock)) {
        throw new Error("Preencha nome, SKU, tema, preço venda, preço compra, stock e peso corretamente.");
    }
    return {
        id: document.getElementById("mapas-editar-id").value,
        skuOriginal: document.getElementById("mapas-editar-sku-original").value,
        produto
    };
}

async function editarProdutoMapaRpc(id, skuOriginal, produto) {
    let { data, error } = await mapasClient.rpc("editar_produto_admin_v2", {
        p_id: id,
        p_sku_original: skuOriginal,
        p_produto: produto
    });
    if (error) {
        ({ data, error } = await mapasClient.rpc("editar_produto_mapa_admin", {
            p_id: id,
            p_sku_original: skuOriginal,
            p_produto: produto
        }));
    }
    return { data, error };
}

// A coluna "personalizada" é gravada à parte (as RPCs de edição têm lista fixa de colunas).
async function definirPersonalizadaProdutoMapa(id, valor) {
    const { error } = await mapasClient.rpc("definir_personalizada_produto_admin", {
        p_id: String(id),
        p_valor: Boolean(valor)
    });
    if (error) throw error;
    return Boolean(valor);
}

async function apagarProdutoMapa() {
    const modal = document.getElementById("mapas-produto-modal");
    const botao = document.getElementById("mapas-produto-apagar");
    const status = document.getElementById("mapas-produto-status");
    const id = document.getElementById("mapas-editar-id")?.value || modal?.dataset.produtoId || "";
    const produto = mapasProdutos.find(item => String(item.id) === String(id));
    if (!id || !produto) return;

    const nome = produto.nome || "este produto";
    const sku = produto.sku ? `\nSKU: ${produto.sku}` : "";
    const referencia = produto.referencia ? `\nRef.: ${produto.referencia}` : "";
    const confirmou = await mostrarConfirmacaoSite(
        `Apagar "${nome}"?${referencia}${sku}\n\nIsto apaga a ficha do produto do catálogo. As encomendas antigas não são alteradas.`,
        { titulo: "Apagar produto", textoConfirmar: "Apagar", textoCancelar: "Fechar" }
    );
    if (!confirmou) return;

    try {
        if (botao) botao.disabled = true;
        if (status) {
            status.textContent = "A apagar produto...";
            status.classList.remove("status-erro", "status-sucesso", "status-neutro");
            status.classList.add("status-aviso");
        }
        const { error } = await mapasClient.rpc("apagar_produto_admin", { p_id: String(id) });
        if (error) throw error;
        mapasProdutos = mapasProdutos.filter(item => String(item.id) !== String(id));
        chamarFuncaoPaginaMapa("sincronizarEstadoImportacaoMapa");
        chamarFuncaoPaginaMapa("atualizarResultadosMapa");
        fecharEdicaoProdutoMapa();
        chamarFuncaoPaginaMapa("definirStatusMapa", `Produto "${nome}" apagado.`);
    } catch (erro) {
        console.error(erro);
        if (status) {
            status.textContent = "Erro: " + (erro.message || "Não foi possível apagar o produto.");
            status.classList.remove("status-aviso", "status-sucesso", "status-neutro");
            status.classList.add("status-erro");
        }
    } finally {
        if (botao) botao.disabled = false;
    }
}

async function guardarEdicaoProdutoMapa(evento) {
    evento.preventDefault();
    const botao = document.getElementById("mapas-produto-guardar");
    const status = document.getElementById("mapas-produto-status");
    const modo = document.getElementById("mapas-produto-modo")?.value || "editar";
    if (modo === "ver") return;
    try {
        botao.disabled = true;
        if (status) {
            status.textContent = modo === "criar" ? "A criar..." : "A gravar...";
            status.classList.remove("status-erro", "status-sucesso", "status-neutro");
            status.classList.add("status-aviso");
        }
        const { id, skuOriginal, produto } = lerProdutoEditadoMapa();
        const skuDuplicado = mapasProdutos.some(item =>
            String(item.sku || "").trim().toUpperCase() !== String(skuOriginal || "").trim().toUpperCase()
            && String(item.sku || "").trim().toUpperCase() === produto.sku
        );
        if (skuDuplicado) throw new Error("Este SKU já existe noutro produto.");

        let data = null;
        let error = null;

        if (modo === "criar") {
            ({ data, error } = await mapasClient.rpc("criar_produto_admin", { p_produto: produto }));
            if (error) throw error;
            const precisaExtras = Boolean(produto.top) || produto.arquivado;
            if (precisaExtras && data?.id) {
                const extra = await editarProdutoMapaRpc(data.id, data.sku || produto.sku, {
                    ...produto,
                    fornecedores: data.fornecedores || {}
                });
                if (!extra.error && extra.data) data = extra.data;
            }
            let personalizadaCriado = false;
            if (produto.personalizada && data?.id) {
                personalizadaCriado = await definirPersonalizadaProdutoMapa(data.id, true);
            }
            const criado = normalizarProdutoPaginaMapa({
                ...produto,
                ...data,
                personalizada: personalizadaCriado,
                imagens: data?.imagens ?? produto.imagens,
                observacoes: data?.observacoes ?? produto.observacoes,
                notas_gestao: data?.notas_gestao ?? produto.notas_gestao,
                fornecedores: data?.fornecedores ?? produto.fornecedores
            });
            mapasProdutos = [criado, ...mapasProdutos.filter(item => String(item.id) !== String(criado.id))];
            chamarFuncaoPaginaMapa("sincronizarEstadoImportacaoMapa");
            chamarFuncaoPaginaMapa("atualizarResultadosMapa");
            chamarFuncaoPaginaMapa("definirStatusMapa", "Produto criado.");
            await abrirFichaProdutoMapa(criado.id);
            return;
        }

        const produtoAntes = mapasProdutos.find(item => String(item.id) === String(id));
        ({ data, error } = await editarProdutoMapaRpc(id, skuOriginal, produto));
        if (error) throw error;
        let personalizadaFinal = Boolean(produtoAntes?.personalizada);
        if (Boolean(produto.personalizada) !== personalizadaFinal) {
            personalizadaFinal = await definirPersonalizadaProdutoMapa(data?.id || id, produto.personalizada);
        }
        const atualizado = normalizarProdutoPaginaMapa({
            ...data,
            personalizada: personalizadaFinal,
            imagens: data?.imagens ?? produto.imagens,
            observacoes: data?.observacoes ?? produto.observacoes,
            notas_gestao: data?.notas_gestao ?? produto.notas_gestao,
            fornecedores: data?.fornecedores ?? produto.fornecedores
        });
        mapasProdutos = mapasProdutos.map(item => String(item.id) === String(atualizado.id) ? atualizado : item);
        chamarFuncaoPaginaMapa("sincronizarEstadoImportacaoMapa");
        chamarFuncaoPaginaMapa("atualizarResultadosMapa");
        chamarFuncaoPaginaMapa("definirStatusMapa", "Produto gravado.");
        await abrirFichaProdutoMapa(atualizado.id);
    } catch (erro) {
        console.error(erro);
        if (status) {
            status.textContent = "Erro: " + (erro.message || "Não foi possível gravar.");
            status.classList.remove("status-aviso", "status-sucesso", "status-neutro");
            status.classList.add("status-erro");
        }
    } finally {
        if (botao) botao.disabled = false;
    }
}


// Esc: fecha primeiro a galeria de fotos; se não houver galeria aberta, fecha a ficha do produto.
// Corre na fase de captura e pára o evento para as páginas (Encomendas, Compras...) não fecharem
// também o modal que está por baixo.
window.addEventListener("keydown", (evento) => {
    if (evento.key !== "Escape" || evento.defaultPrevented) return;
    if (document.body.classList.contains("fp-dialogo-site-aberto")) return;
    const galeria = document.getElementById("mapas-produto-galeria-modal");
    const ficha = document.getElementById("mapas-produto-modal");
    if (galeria && !galeria.hidden) {
        fecharGaleriaProdutoMapa();
    } else if (ficha && !ficha.hidden) {
        fecharEdicaoProdutoMapa();
    } else {
        return;
    }
    evento.preventDefault();
    evento.stopImmediatePropagation();
}, true);

window.MapasProdutoModal = {
  abrirFicha: abrirFichaProdutoMapa,
  abrirEdicao: abrirEdicaoProdutoMapa,
  abrirEditar: abrirEdicaoProdutoMapa,
  abrirFotos: abrirGaleriaProdutoMapa,
  abrirCriacao: abrirCriacaoProdutoMapa,
  fechar: fecharEdicaoProdutoMapa,
  guardar: guardarEdicaoProdutoMapa
};
})();
