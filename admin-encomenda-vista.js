window.AdminEncomendaVista = (function () {
    const ANEXOS_BUCKET = "anexos-encomendas";
    const ANEXO_MAX_BYTES = 10 * 1024 * 1024;
    const ANEXO_TIPOS_PERMITIDOS = new Set([
        "application/pdf",
        "image/jpeg",
        "image/png",
        "image/webp"
    ]);
    const ESTADOS_ENCOMENDA = [
        "A aguardar pagamento",
        "Pago",
        "Em preparação",
        "Enviado",
        "Concluído",
        "Devolvido",
        "Cancelado"
    ];
    const MARCACOES_ORDEM_STORAGE_KEY = "figures-planet-encomenda-marcacoes-ordem";
    const ANEXOS_RETENCAO_MESES = 2;
    const SEM_IMAGEM = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="100%" height="100%" fill="#222"/><text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" fill="#888" font-family="Arial" font-size="13">Sem foto</text></svg>'
    );
    const SUPABASE_FUNCTIONS_URL = "https://gksndzxadndrsynvzgzb.supabase.co";

    let client = null;
    let hooks = {
        definirStatus: () => {},
        renderizarLista: () => {},
        renderizarModal: () => {},
        atualizarResumo: () => {},
        obterLista: () => [],
        definirLista: () => {},
        onEncomendaApagada: () => {},
        abrirProduto: null
    };

    let imagensProdutos = new Map();
    let imagensProdutosPorSku = new Map();
    let imagensProdutosPorReferencia = new Map();
    let imagensProdutosListas = new Map();
    let imagensProdutosListasPorSku = new Map();
    let imagensProdutosListasPorReferencia = new Map();
    let referenciasProdutos = new Map();
    let referenciasProdutosPorSku = new Map();
    let referenciasProdutosPorReferencia = new Map();
    let temasProdutos = new Map();
    let temasProdutosPorSku = new Map();
    let temasProdutosPorReferencia = new Map();
    let subtemasProdutos = new Map();
    let subtemasProdutosPorSku = new Map();
    let subtemasProdutosPorReferencia = new Map();
    let observacoesProdutos = new Map();
    let observacoesProdutosPorSku = new Map();
    let observacoesProdutosPorNome = new Map();
    let observacoesProdutosPorReferencia = new Map();
    let imagemProdutoGaleria = { imagens: [], indice: 0, nome: "" };
    let imagemProdutoGaleriaEventosLigados = false;

    function configurar(opcoes = {}) {
        if (opcoes.client) client = opcoes.client;
        if (opcoes.hooks) hooks = { ...hooks, ...opcoes.hooks };
    }

    function obterClient() {
        if (!client) throw new Error("Cliente Supabase nao configurado.");
        return client;
    }

    function normalizar(valor) {
        return String(valor || "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    }

    function obterClassePlataforma(origem) {
        const normalizada = normalizar(origem).replace(/\s+/g, "-");
        return normalizada ? ` plataforma-${normalizada}` : "";
    }

    function formatarEuro(valor) {
        return Number(valor || 0).toFixed(2).replace(".", ",") + " €";
    }

    function formatarData(valor) {
        if (!valor) return "Data indisponível";
        const data = new Date(valor);
        if (Number.isNaN(data.getTime())) return String(valor);
        return new Intl.DateTimeFormat("pt-PT", {
            day: "2-digit", month: "2-digit", year: "numeric",
            hour: "2-digit", minute: "2-digit"
        }).format(data).replace(",", "");
    }

    function estadoNormalizado(estado) {
        return String(estado || "").toLowerCase() === "pendente"
            ? "A aguardar pagamento"
            : (estado || "A aguardar pagamento");
    }

    function estadoRepostoNormalizado(estado) {
        const normalizado = estadoNormalizado(estado);
        return normalizado === "Cancelado" || normalizado === "Devolvido";
    }

    function anexosEncomendaExpirados(encomenda) {
        const base = encomenda?.data_pagamento || encomenda?.created_at;
        if (!base) return false;
        const limite = new Date(base);
        if (Number.isNaN(limite.getTime())) return false;
        limite.setMonth(limite.getMonth() + ANEXOS_RETENCAO_MESES);
        return limite.getTime() <= Date.now();
    }

    function formatarNomeTituloEncomenda(valor) {
        const texto = String(valor || "").trim();
        return texto;
    }

    function obterPrimeiroUltimoNomeCliente(valor) {
        const partes = String(valor || "").trim().split(/\s+/).filter(Boolean);
        if (!partes.length) return "";
        if (partes.length === 1) return partes[0];
        return `${partes[0]} ${partes[partes.length - 1]}`;
    }

    function normalizarPartesNomeCliente(valor) {
        return normalizar(valor)
            .replace(/[^\p{L}\p{N}]+/gu, " ")
            .split(/\s+/)
            .filter(Boolean);
    }

    function nomesClienteEquivalentes(a, b) {
        const partesA = normalizarPartesNomeCliente(a);
        const partesB = normalizarPartesNomeCliente(b);
        if (!partesA.length || !partesB.length) return false;
        const textoA = partesA.join(" ");
        const textoB = partesB.join(" ");
        if (textoA === textoB) return true;
        const conjuntoA = new Set(partesA);
        const conjuntoB = new Set(partesB);
        return partesA.every(parte => conjuntoB.has(parte)) || partesB.every(parte => conjuntoA.has(parte));
    }

    function obterNomeTituloEncomenda(encomenda) {
        const nick = formatarNomeTituloEncomenda(
            encomenda?.clientes_gestao?.nome_utilizador
            || encomenda?.cliente_gestao?.nome_utilizador
            || encomenda?.nome_utilizador_cliente
        );
        const nomeCurto = obterPrimeiroUltimoNomeCliente(
            encomenda?.clientes_gestao?.nome
            || encomenda?.cliente_gestao?.nome
            || encomenda?.nome_cliente
        );

        if (nick && nomeCurto && !nomesClienteEquivalentes(nick, nomeCurto)) {
            return `${nick} · ${nomeCurto}`;
        }
        return nick || nomeCurto || "";
    }

    function obterFichaClienteGestaoEncomenda(encomenda) {
        return encomenda?.clientes_gestao || encomenda?.cliente_gestao || {};
    }

    function obterDadoClienteEncomenda(encomenda, campoEncomenda, campoFicha) {
        const ficha = obterFichaClienteGestaoEncomenda(encomenda);
        const valorFicha = String(ficha?.[campoFicha] || "").trim();
        if (valorFicha) return valorFicha;
        const valorEncomenda = String(encomenda?.[campoEncomenda] || "").trim();
        if (valorEncomenda) return valorEncomenda;
        return "";
    }

    function obterEncomendaComDadosCliente(encomenda) {
        const nomeFicha = obterDadoClienteEncomenda(encomenda, "nome_cliente", "nome");
        const nomeUtilizadorFicha = obterDadoClienteEncomenda(encomenda, "nome_utilizador_cliente", "nome_utilizador");
        return {
            ...encomenda,
            nome_cliente: nomeFicha || nomeUtilizadorFicha || encomenda?.nome_cliente,
            email_cliente: obterDadoClienteEncomenda(encomenda, "email_cliente", "email"),
            telefone_cliente: obterDadoClienteEncomenda(encomenda, "telefone_cliente", "telefone"),
            morada_cliente: obterDadoClienteEncomenda(encomenda, "morada_cliente", "morada"),
            cp_cliente: obterDadoClienteEncomenda(encomenda, "cp_cliente", "cp"),
            cidade_cliente: obterDadoClienteEncomenda(encomenda, "cidade_cliente", "cidade"),
            pais_cliente: obterDadoClienteEncomenda(encomenda, "pais_cliente", "pais")
        };
    }

    function aplicarFichaClienteEncomenda(encomenda, dadosFicha = {}) {
        if (!encomenda) return encomenda;
        const cliente = dadosFicha?.cliente || dadosFicha?.clientes_gestao || dadosFicha?.cliente_gestao || null;
        if (!cliente) return encomenda;

        const ficha = {
            ...(encomenda.clientes_gestao || encomenda.cliente_gestao || {})
        };
        [
            "nome_utilizador",
            "nome",
            "email",
            "telefone",
            "morada",
            "cp",
            "cidade",
            "pais",
            "tem_aviso"
        ].forEach(campo => {
            if (Object.prototype.hasOwnProperty.call(cliente, campo)) {
                ficha[campo] = cliente[campo];
            }
        });
        const clienteId = cliente.id || dadosFicha.cliente_id || encomenda.cliente_gestao_id || null;
        if (clienteId) ficha.id = clienteId;
        encomenda.clientes_gestao = ficha;
        encomenda.cliente_gestao = ficha;
        encomenda.cliente_gestao_id = clienteId;
        return encomenda;
    }

    function normalizarTextoEnvio(valor) {
        return String(valor || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .trim();
    }

    function obterRotuloEnvioRegistado(encomenda) {
        const nome = String(encomenda?.metodo_envio_nome || "").trim();
        if (nome) return nome;
        const metodoId = normalizarTextoEnvio(encomenda?.metodo_envio).replace(/\s+/g, "_");
        if (metodoId === "inpost_registado") return "InPost com seguimento";
        if (metodoId === "ctt_registado") return "CTT Registado";
        return "envio registado";
    }

    function envioExigeCodigoSeguimento(encomenda) {
        if (origemEncomenda(encomenda) === "wallapop" || origemEncomenda(encomenda) === "vinted") return false;
        const metodoId = normalizarTextoEnvio(encomenda?.metodo_envio).replace(/\s+/g, "_");
        if (metodoId === "entrega_tomar") return false;
        if (typeof obterMetaMetodoEnvio === "function") {
            const meta = obterMetaMetodoEnvio(metodoId);
            if (meta) return meta.registado === true;
        }
        if (metodoId === "ctt_registado" || metodoId === "inpost_registado") return true;
        if (metodoId.includes("registado")) return true;
        const nome = normalizarTextoEnvio(encomenda?.metodo_envio_nome);
        if (nome.includes("entrega em mao")) return false;
        return nome.includes("registado");
    }

    function mostrarCampoSeguimento(encomenda) {
        const metodoId = normalizarTextoEnvio(encomenda?.metodo_envio).replace(/\s+/g, "_");
        if (metodoId === "entrega_tomar") return false;
        const nome = normalizarTextoEnvio(encomenda?.metodo_envio_nome);
        if (nome.includes("entrega em mao") || nome.includes("entrega em mão")) return false;
        return true;
    }

    async function pedirCodigoSeguimento(encomenda) {
        const codigoEncomenda = encomenda.codigo_encomenda || encomenda.id || "";
        const rotuloEnvio = obterRotuloEnvioRegistado(encomenda);
        const atual = String(encomenda.codigo_seguimento || "").trim();
        const resposta = await pedirTextoSite(
            `Encomenda ${codigoEncomenda} · ${rotuloEnvio}\nIndique o código de envio/seguimento:`,
            atual,
            { titulo: "Código de envio", textoConfirmar: "Gravar" }
        );
        if (resposta === null) return null;
        const codigo = String(resposta).trim();
        if (!codigo) {
            await mostrarAvisoSite(`O código de envio é obrigatório para ${rotuloEnvio}.`, { titulo: "Código obrigatório" });
            return null;
        }
        return codigo;
    }

    async function guardarCodigoSeguimento(encomenda, codigo) {
        const codigoLimpo = String(codigo || "").trim();
        const { data, error } = await obterClient()
            .from("encomendas")
            .update({ codigo_seguimento: codigoLimpo || null })
            .eq("id", String(encomenda.id))
            .select("id, codigo_seguimento")
            .single();
        if (error) {
            throw new Error(
                detalheErro(error)
                + " Execute supabase-codigo-seguimento-encomendas.sql no Supabase se a coluna ainda não existir."
            );
        }
        return data;
    }

    function criarLinhaSeguimentoEditavel(encomenda) {
        const linha = criarElemento("div", "admin-encomenda-detalhe-linha admin-encomenda-detalhe-linha-seguimento");
        linha.appendChild(criarElemento("strong", "", "Seguimento"));
        const input = document.createElement("input");
        input.type = "text";
        input.className = "admin-encomenda-seguimento-input";
        input.autocomplete = "off";
        input.spellcheck = false;
        input.placeholder = "Código de envio";
        input.title = "Código de envio / seguimento";
        let valorGravado = String(encomenda.codigo_seguimento || "").trim();
        input.value = valorGravado;
        input.addEventListener("click", evento => evento.stopPropagation());
        input.addEventListener("keydown", evento => evento.stopPropagation());

        function temAlteracao() {
            return String(input.value || "").trim() !== valorGravado;
        }

        function reverter() {
            input.value = valorGravado;
        }

        async function guardar() {
            const codigo = String(input.value || "").trim();
            if (codigo === valorGravado) return true;
            try {
                const guardado = await guardarCodigoSeguimento(encomenda, codigo);
                const novo = String(guardado?.codigo_seguimento || "").trim();
                valorGravado = novo;
                input.value = novo;
                sincronizarEncomendaNaLista(encomenda, { codigo_seguimento: novo || null });
                hooks.definirStatus(novo ? `Código de envio atualizado: ${novo}.` : "Código de envio removido.");
                return true;
            } catch (error) {
                reverter();
                hooks.definirStatus("Erro ao gravar o código de envio: " + detalheErro(error), true);
                return false;
            }
        }

        let ignorarBlur = false;
        let promessaGravacao = null;

        async function gravarAoSair() {
            if (!temAlteracao()) return true;
            if (promessaGravacao) return promessaGravacao;
            promessaGravacao = guardar().finally(() => {
                promessaGravacao = null;
            });
            return promessaGravacao;
        }

        function ignorarProximoBlur() {
            ignorarBlur = true;
        }

        input.addEventListener("blur", () => {
            window.setTimeout(async () => {
                if (ignorarBlur) {
                    ignorarBlur = false;
                    return;
                }
                if (linha.contains(document.activeElement)) return;
                await gravarAoSair();
            }, 0);
        });

        linha.appendChild(input);
        return { elemento: linha, temAlteracao, reverter, guardar, gravarAoSair, ignorarProximoBlur };
    }

    function detalheErro(error) {
        if (!error) return "sem detalhe";
        const partes = [
            error.message,
            error.details,
            error.hint,
            error.code ? `código ${error.code}` : "",
            error.status ? `estado HTTP ${error.status}` : ""
        ].filter(Boolean);
        return partes.join(" | ") || String(error);
    }

    async function confirmarRecuperacaoStockNegativo(produtosSemStock) {
        const lista = Array.isArray(produtosSemStock) ? produtosSemStock : [];
        if (!lista.length) return false;
        const detalhes = lista.map(item => {
            const nome = item.nome || item.id_produto || "Produto";
            const stock = Number.isFinite(Number(item.stock_registado))
                ? Number(item.stock_registado)
                : (Number.isFinite(Number(item.disponivel)) ? Number(item.disponivel) : "?");
            const necessario = Number.isFinite(Number(item.necessario)) ? Number(item.necessario) : "?";
            const resultante = Number.isFinite(Number(stock)) && Number.isFinite(Number(necessario))
                ? Number(stock) - Number(necessario)
                : null;
            return `• ${nome}\n  Stock registado: ${stock} | Necessário: ${necessario}`
                + (resultante !== null ? ` | Stock após recuperar: ${resultante}` : "");
        }).join("\n\n");
        return mostrarConfirmacaoSite(
            "Há figuras sem stock suficiente para recuperar esta encomenda.\n\n"
            + detalhes
            + "\n\nConfirmas que queres recuperar mesmo assim? O stock pode ficar negativo.\n"
            + "Quando receberes a encomenda do fornecedor, o stock soma a esse valor (ex.: -1 + 5 = 4).",
            { titulo: "Stock insuficiente", textoConfirmar: "Recuperar", textoCancelar: "Fechar" }
        );
    }

    function criarElemento(tag, classe, texto) {
        const elemento = document.createElement(tag);
        if (classe) elemento.className = classe;
        if (texto !== undefined) elemento.textContent = texto;
        return elemento;
    }

    function obterProdutos(encomenda) {
        let produtos = encomenda.produtos;
        if (typeof produtos === "string") {
            try { produtos = JSON.parse(produtos); } catch (_) { produtos = []; }
        }
        return Array.isArray(produtos) ? produtos : [];
    }

    function chaveItemMarcacaoOrdem(item, indice) {
        return String(
            item?.sku || item?.id_produto || item?.produto_id || item?.id || item?.referencia || item?.nome || `linha-${indice}`
        ).trim().toUpperCase();
    }

    function normalizarMarcacaoOrdem(valor) {
        const texto = String(valor || "").trim().toLowerCase();
        return texto === "ultimo" || texto === "penultimo" ? texto : "";
    }

    function lerMarcacoesOrdemGuardadas() {
        try {
            const dados = JSON.parse(localStorage.getItem(MARCACOES_ORDEM_STORAGE_KEY) || "{}");
            return dados && typeof dados === "object" && !Array.isArray(dados) ? dados : {};
        } catch (_) {
            return {};
        }
    }

    function obterMarcacaoOrdemItem(encomenda, item, indice) {
        const marcacaoProduto = normalizarMarcacaoOrdem(
            item?.marcacao_ordem || item?.marcacao_preparacao || item?.ordem_preparacao
        );
        if (marcacaoProduto) return marcacaoProduto;
        const encomendaId = String(encomenda?.id || encomenda?.codigo_encomenda || "").trim();
        if (!encomendaId) return "";
        const mapa = lerMarcacoesOrdemGuardadas()[encomendaId] || {};
        return normalizarMarcacaoOrdem(mapa[chaveItemMarcacaoOrdem(item, indice)]);
    }

    function guardarMarcacaoOrdemItem(encomenda, item, indice, marcacao) {
        const encomendaId = String(encomenda?.id || encomenda?.codigo_encomenda || "").trim();
        if (!encomendaId) return;
        const todos = lerMarcacoesOrdemGuardadas();
        const mapa = { ...(todos[encomendaId] || {}) };
        const chave = chaveItemMarcacaoOrdem(item, indice);
        const valor = String(marcacao || "").trim().toLowerCase();
        if (valor === "ultimo" || valor === "penultimo") mapa[chave] = valor;
        else delete mapa[chave];
        if (Object.keys(mapa).length) todos[encomendaId] = mapa;
        else delete todos[encomendaId];
        try {
            localStorage.setItem(MARCACOES_ORDEM_STORAGE_KEY, JSON.stringify(todos));
        } catch (_) {
            // Ignora quota / modo privado
        }
    }

    async function guardarMarcacaoOrdemItemRemota(encomenda, item, indice, marcacao) {
        if (!encomenda?.id) return false;
        const chave = chaveItemMarcacaoOrdem(item, indice);
        const valor = normalizarMarcacaoOrdem(marcacao);
        const produtos = obterProdutos(encomenda).map((produto, produtoIndice) => {
            const copia = { ...produto };
            if (chaveItemMarcacaoOrdem(copia, produtoIndice) !== chave) return copia;
            if (valor) copia.marcacao_ordem = valor;
            else delete copia.marcacao_ordem;
            return copia;
        });
        const { data, error } = await obterClient()
            .from("encomendas")
            .update({ produtos })
            .eq("id", String(encomenda.id))
            .select("id, produtos")
            .single();
        if (error) throw error;
        const produtosGravados = obterProdutos(data || { produtos });
        sincronizarEncomendaNaLista(encomenda, { produtos: produtosGravados });
        return true;
    }

    function aplicarDestaqueMarcacaoOrdem(linha, marcacao) {
        linha.classList.toggle("marcado-ultimo", marcacao === "ultimo");
        linha.classList.toggle("marcado-penultimo", marcacao === "penultimo");
        // O painel "Stock verificado" desta encomenda atualiza a lista de Penúltimo/Último.
        linha.dispatchEvent(new CustomEvent("fp-marcacao-ordem", { bubbles: true }));
    }

    // Painel à direita das notas: "Stock verificado" (guardado na encomenda) e as figuras
    // marcadas como Penúltimo / Último, para tirar os anúncios das plataformas.
    function criarPainelVerificacaoStock(encomenda) {
        const painel = criarElemento("div", "admin-encomenda-verificacao-stock");
        const rotulo = criarElemento("label", "admin-encomenda-verificacao-stock-check");
        const caixa = document.createElement("input");
        caixa.type = "checkbox";
        caixa.checked = Boolean(encomenda.stock_verificado_em);
        const concluida = () => estadoNormalizado(encomenda?.estado) === "Concluído";
        if (concluida()) {
            rotulo.classList.add("bloqueada");
            rotulo.title = "Encomenda concluída: não é possível alterar";
        }
        const texto = criarElemento("span", "", "Stock verificado");
        rotulo.append(caixa, texto);
        const listas = criarElemento("div", "admin-encomenda-verificacao-stock-listas");
        painel.append(rotulo, listas);

        // A data/hora fica gravada na encomenda, mas não é mostrada.
        // Sem Penúltimo nem Último não há nada a verificar: aparece marcado (sem gravar nada),
        // e volta a "por verificar" se alguém marcar uma figura depois.
        let semMarcacoes = false;
        const mostrarQuando = () => {
            const verificado = Boolean(encomenda.stock_verificado_em) || semMarcacoes;
            caixa.checked = verificado;
            painel.classList.toggle("verificado", verificado);
            rotulo.classList.toggle("automatico", semMarcacoes && !encomenda.stock_verificado_em);
            rotulo.title = semMarcacoes && !encomenda.stock_verificado_em
                ? "Sem Penúltimo nem Último: nada a verificar"
                : (concluida() ? "Encomenda concluída: não é possível alterar" : "");
        };

        const atualizarListas = () => {
            const raiz = painel.closest(".admin-encomenda-detalhes") || painel.parentElement;
            // Cada figura marcada: nome + botão do nome na lista (para abrir a mesma ficha do produto).
            const nomes = (classe) => Array.from(raiz ? raiz.querySelectorAll(`.admin-encomenda-produto.${classe}`) : [])
                .map((linha) => ({
                    nome: linha.dataset.nomeFigura || "",
                    origem: linha.querySelector(".admin-encomenda-produto-nome-botao")
                }))
                .filter((figura) => figura.nome);
            const penultimo = nomes("marcado-penultimo");
            const ultimo = nomes("marcado-ultimo");
            listas.replaceChildren();
            semMarcacoes = !penultimo.length && !ultimo.length;
            mostrarQuando();
            if (semMarcacoes) {
                listas.appendChild(criarElemento("span", "admin-encomenda-verificacao-stock-vazio", "Sem Penúltimo nem Último."));
                return;
            }
            [["Penúltimo", penultimo, "penultimo"], ["Último", ultimo, "ultimo"]].forEach(([titulo, lista, classe]) => {
                if (!lista.length) return;
                const linha = criarElemento("div", `admin-encomenda-verificacao-stock-linha ${classe}`);
                linha.appendChild(criarElemento("strong", "", `${titulo}:`));
                lista.forEach((figura, posicao) => {
                    if (posicao > 0) linha.appendChild(document.createTextNode(", "));
                    if (figura.origem) {
                        const botao = criarElemento("button", "admin-encomenda-verificacao-stock-figura", figura.nome);
                        botao.type = "button";
                        botao.title = "Abrir ficha do produto";
                        botao.addEventListener("click", (evento) => {
                            evento.preventDefault();
                            evento.stopPropagation();
                            figura.origem.click();
                        });
                        linha.appendChild(botao);
                    } else {
                        linha.appendChild(criarElemento("span", "", figura.nome));
                    }
                });
                listas.appendChild(linha);
            });
        };

        caixa.addEventListener("click", (evento) => {
            evento.stopPropagation();
            // Concluída, ou sem nada a verificar: a caixa não muda.
            if (concluida() || (semMarcacoes && !encomenda.stock_verificado_em)) evento.preventDefault();
        });
        caixa.addEventListener("change", async (evento) => {
            evento.stopPropagation();
            const valor = caixa.checked ? new Date().toISOString() : null;
            const anterior = encomenda.stock_verificado_em || null;
            caixa.disabled = true;
            try {
                const { error } = await obterClient()
                    .from("encomendas")
                    .update({ stock_verificado_em: valor })
                    .eq("id", String(encomenda.id));
                if (error) throw error;
                sincronizarEncomendaNaLista(encomenda, { stock_verificado_em: valor });
                encomenda.stock_verificado_em = valor;
            } catch (error) {
                caixa.checked = Boolean(anterior);
                hooks.definirStatus("Erro ao gravar 'Stock verificado': " + detalheErro(error), true);
            } finally {
                caixa.disabled = false;
                mostrarQuando();
            }
        });

        painel.addEventListener("click", (evento) => evento.stopPropagation());
        mostrarQuando();
        // Depois de a encomenda estar montada (lista de produtos já existe) e sempre que a marcação muda.
        requestAnimationFrame(atualizarListas);
        const aoMudar = () => atualizarListas();
        setTimeout(() => {
            const raiz = painel.closest(".admin-encomenda-detalhes");
            if (raiz) raiz.addEventListener("fp-marcacao-ordem", aoMudar);
            atualizarListas();
        }, 0);
        return { elemento: painel, atualizar: atualizarListas };
    }

    function criarCelulaCheckboxMarcacaoOrdem(encomenda, item, indice, tipo, linhaProduto, outroRef) {
        const rotulo = tipo === "ultimo" ? "Último" : "Penúltimo";
        const celula = criarElemento("label", `admin-encomenda-produto-marcacao admin-encomenda-produto-marcacao-${tipo}`);
        const input = document.createElement("input");
        input.type = "checkbox";
        input.className = "admin-encomenda-produto-marcacao-input";
        input.title = rotulo;
        input.setAttribute("aria-label", rotulo);
        const texto = criarElemento("span", "admin-encomenda-produto-marcacao-texto", rotulo);
        texto.setAttribute("aria-hidden", "true");

        const marcacaoAtual = obterMarcacaoOrdemItem(encomenda, item, indice);
        input.checked = marcacaoAtual === tipo;
        celula.classList.toggle("marcacao-ativa", input.checked);
        // Encomenda concluída: a marcação fica fixa.
        // (sem "disabled", para manter as cores da marcação; o clique é simplesmente ignorado)
        const concluida = () => estadoNormalizado(encomenda?.estado) === "Concluído";
        if (concluida()) {
            celula.classList.add("marcacao-bloqueada");
            celula.title = "Encomenda concluída: não é possível alterar";
        }

        input.addEventListener("click", evento => {
            evento.stopPropagation();
            if (concluida()) evento.preventDefault();
        });
        input.addEventListener("change", async evento => {
            evento.stopPropagation();
            const selecionado = input.checked;
            const marcacaoAnterior = obterMarcacaoOrdemItem(encomenda, item, indice);
            if (selecionado && outroRef.atual) {
                outroRef.atual.input.checked = false;
                outroRef.atual.celula.classList.remove("marcacao-ativa");
            }
            celula.classList.toggle("marcacao-ativa", selecionado);
            const novaMarcacao = selecionado ? tipo : "";
            guardarMarcacaoOrdemItem(encomenda, item, indice, novaMarcacao);
            aplicarDestaqueMarcacaoOrdem(linhaProduto, novaMarcacao);
            input.disabled = true;
            if (outroRef.atual) outroRef.atual.input.disabled = true;
            try {
                await guardarMarcacaoOrdemItemRemota(encomenda, item, indice, novaMarcacao);
            } catch (error) {
                guardarMarcacaoOrdemItem(encomenda, item, indice, marcacaoAnterior);
                input.checked = marcacaoAnterior === tipo;
                celula.classList.toggle("marcacao-ativa", input.checked);
                if (outroRef.atual) {
                    outroRef.atual.input.checked = !!marcacaoAnterior && marcacaoAnterior !== tipo;
                    outroRef.atual.celula.classList.toggle("marcacao-ativa", outroRef.atual.input.checked);
                }
                aplicarDestaqueMarcacaoOrdem(linhaProduto, marcacaoAnterior);
                hooks.definirStatus("Erro ao gravar marcação: " + detalheErro(error), true);
            } finally {
                input.disabled = false;
                if (outroRef.atual) outroRef.atual.input.disabled = false;
            }
        });

        celula.append(input, texto);
        return { celula, input };
    }

    function resumirQuantidadesProdutos(encomenda) {
        const itens = obterProdutos(encomenda);
        let totalPecas = 0;
        let temMultiplasUnidades = false;
        const distintos = new Set();
        itens.forEach((item, indice) => {
            const quantidade = Math.max(1, Number(item.quantidade || item.qtd || 1) || 1);
            totalPecas += quantidade;
            if (quantidade > 1) temMultiplasUnidades = true;
            const chave = String(item.sku || item.id_produto || item.id || item.nome || `linha-${indice}`).trim().toUpperCase();
            distintos.add(chave);
        });
        return { totalPecas, diferentes: distintos.size, temMultiplasUnidades };
    }

    function criarResumoPecasProdutos(encomenda) {
        const { totalPecas, diferentes, temMultiplasUnidades } = resumirQuantidadesProdutos(encomenda);
        const resumo = criarElemento("div", "admin-encomenda-resumo-pecas");

        function adicionarItem(rotulo, valor, titulo) {
            const item = criarElemento("span", "admin-encomenda-resumo-pecas-item");
            const rotuloElemento = criarElemento("span", "admin-encomenda-resumo-rotulo", rotulo);
            rotuloElemento.title = titulo;
            item.append(
                rotuloElemento,
                criarElemento("strong", "admin-encomenda-resumo-valor", String(valor))
            );
            resumo.appendChild(item);
        }

        adicionarItem("Peças:", totalPecas, "Total de figuras");
        adicionarItem("Diferentes:", diferentes, "Figuras diferentes");
        if (temMultiplasUnidades) {
            const alerta = criarElemento("span", "admin-encomenda-resumo-alerta", "Atenção às unidades");
            alerta.title = "Há pelo menos uma figura com mais de uma unidade";
            resumo.appendChild(alerta);
        }
        return resumo;
    }

    function criarResumoValoresEncomenda(encomenda) {
        const resumo = criarElemento("div", "admin-encomenda-resumo-valores");

        function adicionarValor(rotulo, valor, destaque = false) {
            const item = criarElemento("span", `admin-encomenda-resumo-valor-item${destaque ? " destaque" : ""}`);
            item.append(
                criarElemento("span", "admin-encomenda-resumo-rotulo", rotulo),
                criarElemento("strong", "admin-encomenda-resumo-valor", formatarEuro(valor))
            );
            resumo.appendChild(item);
        }

        adicionarValor("Portes:", Number(encomenda?.portes || 0));
        adicionarValor("Total:", Number(encomenda?.total || 0), true);
        adicionarLucroResumoEncomenda(resumo, encomenda);
        return resumo;
    }

    // Lucro das figuras: custo gravado na venda (custo_unitario) ou, em vendas antigas, o preco de compra atual.
    let custosProdutosLucro = null;
    let promessaCustosProdutosLucro = null;

    function carregarCustosProdutosLucro() {
        if (custosProdutosLucro) return Promise.resolve(custosProdutosLucro);
        if (promessaCustosProdutosLucro) return promessaCustosProdutosLucro;
        promessaCustosProdutosLucro = (async () => {
            const custos = new Map();
            for (const nomeRpc of ["listar_produtos_mapas_admin", "listar_produtos_admin"]) {
                try {
                    custos.clear();
                    const tamanhoPagina = 500;
                    for (let inicio = 0; ; inicio += tamanhoPagina) {
                        const { data, error } = await obterClient().rpc(nomeRpc, { p_limite: tamanhoPagina, p_offset: inicio });
                        if (error) throw error;
                        const pagina = Array.isArray(data) ? data : [];
                        pagina.forEach(produto => {
                            const custo = Number(produto?.preco_compra);
                            if (produto?.id != null && Number.isFinite(custo) && custo > 0) custos.set(String(produto.id), custo);
                        });
                        if (pagina.length < tamanhoPagina) break;
                    }
                    custosProdutosLucro = custos;
                    return custos;
                } catch (erro) {
                    console.warn(`Custos dos produtos indisponiveis (${nomeRpc}).`, erro);
                }
            }
            custosProdutosLucro = custos;
            return custos;
        })();
        return promessaCustosProdutosLucro;
    }

    function calcularLucroEncomenda(encomenda, custos) {
        let receita = 0;
        let custo = 0;
        let semCusto = 0;
        let estimado = false;
        obterProdutos(encomenda).forEach(item => {
            const quantidade = Math.max(1, Number(item.quantidade || item.qtd || 1) || 1);
            const preco = Number(item?.preco_unitario ?? item?.preco ?? 0) || 0;
            const gravado = Number(item?.custo_unitario);
            let unitario = Number.isFinite(gravado) && gravado > 0 ? gravado : 0;
            if (!unitario) {
                const atual = Number(custos?.get(String(item.id_produto || item.id || "")));
                if (Number.isFinite(atual) && atual > 0) {
                    unitario = atual;
                    estimado = true;
                }
            }
            if (!unitario) {
                semCusto += quantidade;
                return;
            }
            receita += quantidade * preco;
            custo += quantidade * unitario;
        });
        return { receita, custo, lucro: receita - custo, semCusto, estimado };
    }

    function adicionarLucroResumoEncomenda(resumo, encomenda) {
        if (!obterProdutos(encomenda).length) return;
        const itemCusto = criarElemento("span", "admin-encomenda-resumo-valor-item admin-encomenda-resumo-custo");
        const valorCusto = criarElemento("strong", "admin-encomenda-resumo-valor", "…");
        itemCusto.append(criarElemento("span", "admin-encomenda-resumo-rotulo", "Custo:"), valorCusto);
        const itemLucro = criarElemento("span", "admin-encomenda-resumo-valor-item admin-encomenda-resumo-lucro");
        const valorLucro = criarElemento("strong", "admin-encomenda-resumo-valor", "…");
        itemLucro.append(criarElemento("span", "admin-encomenda-resumo-rotulo", "Lucro:"), valorLucro);
        resumo.prepend(itemCusto, itemLucro);

        const preencher = custos => {
            const dados = calcularLucroEncomenda(encomenda, custos);
            if (!dados.receita && dados.semCusto) {
                valorCusto.textContent = "—";
                valorLucro.textContent = "—";
                itemLucro.title = "Nenhuma figura desta encomenda tem preço de compra.";
                return;
            }
            const margem = dados.receita ? (dados.lucro / dados.receita * 100) : 0;
            valorCusto.textContent = formatarEuro(dados.custo);
            valorLucro.textContent = `${formatarEuro(dados.lucro)} (${margem.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} %)`;
            itemLucro.classList.toggle("negativo", dados.lucro < 0);
            const notas = ["Lucro das figuras (sem portes)."];
            if (dados.estimado) notas.push("Custo estimado com o preço de compra atual.");
            if (dados.semCusto) notas.push(`${dados.semCusto} un. sem preço de compra ficam fora do cálculo.`);
            itemLucro.title = notas.join(" ");
            itemCusto.title = notas.join(" ");
            if (dados.estimado || dados.semCusto) valorLucro.textContent += " *";
        };

        const todosComCusto = obterProdutos(encomenda).every(item => Number(item?.custo_unitario) > 0);
        if (todosComCusto) preencher(null);
        else carregarCustosProdutosLucro().then(preencher).catch(() => {
            valorCusto.textContent = "—";
            valorLucro.textContent = "—";
        });
    }

    function normalizarListaImagensProduto(imagens) {
        let lista = imagens;
        if (typeof lista === "string") {
            try { lista = JSON.parse(lista); }
            catch (_) { lista = lista.split(",").map(item => item.trim()).filter(Boolean); }
        }
        return Array.isArray(lista) ? lista.map(item => String(item || "").trim()).filter(Boolean) : [];
    }

    function obterPrimeiraImagem(imagens) {
        return normalizarListaImagensProduto(imagens)[0] || "";
    }

    function otimizarMiniatura(url) {
        const original = String(url || "");
        if (!original.includes("res.cloudinary.com/") || !original.includes("/image/upload/")) return original;
        return original.replace("/image/upload/", "/image/upload/f_auto,q_auto,w_120,h_120,c_fit/");
    }

    function obterImagemProduto(item) {
        return imagensProdutos.get(String(item.id_produto || item.id || ""))
            || imagensProdutosPorSku.get(String(item.sku || "").toUpperCase())
            || imagensProdutosPorReferencia.get(chaveReferenciaProduto(item))
            || "";
    }

    function obterImagensProduto(item) {
        const id = String(item.id_produto || item.id || "");
        const sku = String(item.sku || "").toUpperCase();
        const referencia = chaveReferenciaProduto(item);
        const diretas = normalizarListaImagensProduto(item.imagens);
        const lista = (id ? imagensProdutosListas.get(id) : null)
            || (sku ? imagensProdutosListasPorSku.get(sku) : null)
            || (referencia ? imagensProdutosListasPorReferencia.get(referencia) : null)
            || diretas;
        if (Array.isArray(lista) && lista.length) return lista;
        const primeira = obterImagemProduto(item);
        return primeira ? [primeira] : [];
    }

    function obterReferenciaProduto(item) {
        return item.referencia
            || referenciasProdutos.get(String(item.id_produto || item.id || ""))
            || referenciasProdutosPorSku.get(String(item.sku || "").toUpperCase())
            || referenciasProdutosPorReferencia.get(chaveReferenciaProduto(item))
            || "";
    }

    function limparTextoProduto(valor) {
        const texto = String(valor ?? "").trim();
        if (!texto || /^undefined$/i.test(texto) || /^null$/i.test(texto)) return "";
        return texto;
    }

    function formatarSubtemaProduto(valor) {
        const texto = limparTextoProduto(valor);
        if (!texto || texto === "semsubtema" || /^sem\s*subtema$/i.test(texto)) return "";
        return texto;
    }

    function formatarTemaProduto(valor) {
        const texto = limparTextoProduto(valor);
        if (typeof formatarTemaSite === "function") return formatarTemaSite(texto);
        return /^dc comics$/i.test(texto) ? "DC" : texto;
    }

    function obterTemaProduto(item) {
        const tema = limparTextoProduto(item.tema)
            || temasProdutos.get(String(item.id_produto || item.id || ""))
            || temasProdutosPorSku.get(String(item.sku || "").toUpperCase())
            || temasProdutosPorReferencia.get(chaveReferenciaProduto(item))
            || "";
        return formatarTemaProduto(tema);
    }

    function obterSubtemaProduto(item) {
        const subtema = limparTextoProduto(item.subtema)
            || subtemasProdutos.get(String(item.id_produto || item.id || ""))
            || subtemasProdutosPorSku.get(String(item.sku || "").toUpperCase())
            || subtemasProdutosPorReferencia.get(chaveReferenciaProduto(item))
            || "";
        return formatarSubtemaProduto(subtema);
    }

    function obterObservacoesProduto(item) {
        const id = String(item.id_produto || item.id || "");
        const sku = String(item.sku || "").toUpperCase();
        const nome = chaveNomeProduto(item);
        const referencia = chaveReferenciaProduto(item);
        const observacoes = (id ? observacoesProdutos.get(id) : "")
            || (sku ? observacoesProdutosPorSku.get(sku) : "")
            || (nome ? observacoesProdutosPorNome.get(nome) : "")
            || (referenciaSeguraParaObservacoes(referencia) ? observacoesProdutosPorReferencia.get(referencia) : "");
        return limparTextoProduto(observacoes);
    }

    function chaveNomeProduto(item) {
        return normalizar(item?.nome || "");
    }

    function chaveReferenciaProduto(item) {
        return String(item?.referencia || item?.ref || "").trim().toUpperCase();
    }

    function referenciaSeguraParaObservacoes(referencia) {
        const valor = normalizar(referencia).replace(/\s+/g, " ");
        if (!valor || valor === "-") return false;
        return !new Set([
            "personalizado",
            "personalizada",
            "custom",
            "sem ref",
            "sem referencia",
            "por verificar"
        ]).has(valor);
    }

    function abrirImagemProduto(imagens, nome, indice = 0) {
        const lista = Array.isArray(imagens) ? imagens.filter(Boolean) : normalizarListaImagensProduto(imagens);
        if (!lista.length) return;
        const modal = document.getElementById("admin-imagem-modal");
        const foto = document.getElementById("admin-imagem-modal-foto");
        if (!modal || !foto) return;
        imagemProdutoGaleria = {
            imagens: lista,
            indice: Math.min(Math.max(0, Number(indice) || 0), lista.length - 1),
            nome: nome || "Fotografia do produto"
        };
        garantirControlosGaleriaImagemProduto();
        atualizarGaleriaImagemProduto();
        modal.hidden = false;
        document.body.classList.add("admin-imagem-modal-aberto");
        document.getElementById("admin-imagem-modal-fechar")?.focus();
    }

    function fecharImagemProduto() {
        const modal = document.getElementById("admin-imagem-modal");
        const foto = document.getElementById("admin-imagem-modal-foto");
        if (!modal || !foto) return;
        modal.hidden = true;
        foto.removeAttribute("src");
        imagemProdutoGaleria = { imagens: [], indice: 0, nome: "" };
        document.body.classList.remove("admin-imagem-modal-aberto");
    }

    function garantirControlosGaleriaImagemProduto() {
        const modal = document.getElementById("admin-imagem-modal");
        if (!modal) return;
        if (!modal.querySelector(".admin-imagem-galeria-anterior")) {
            const anterior = criarElemento("button", "admin-imagem-galeria-nav admin-imagem-galeria-anterior", "\u2039");
            anterior.type = "button";
            anterior.setAttribute("aria-label", "Foto anterior");
            anterior.addEventListener("click", () => navegarGaleriaImagemProduto(-1));
            const seguinte = criarElemento("button", "admin-imagem-galeria-nav admin-imagem-galeria-seguinte", "\u203A");
            seguinte.type = "button";
            seguinte.setAttribute("aria-label", "Foto seguinte");
            seguinte.addEventListener("click", () => navegarGaleriaImagemProduto(1));
            const contador = criarElemento("div", "admin-imagem-galeria-contador");
            const miniaturas = criarElemento("div", "admin-imagem-galeria-miniaturas");
            miniaturas.setAttribute("aria-label", "Todas as fotos");
            modal.append(anterior, seguinte, contador, miniaturas);
        }
        if (!imagemProdutoGaleriaEventosLigados) {
            document.addEventListener("keydown", evento => {
                const atual = document.getElementById("admin-imagem-modal");
                if (!atual || atual.hidden) return;
                if (evento.key === "ArrowLeft") navegarGaleriaImagemProduto(-1);
                if (evento.key === "ArrowRight") navegarGaleriaImagemProduto(1);
            });
            imagemProdutoGaleriaEventosLigados = true;
        }
    }

    function navegarGaleriaImagemProduto(delta) {
        const total = imagemProdutoGaleria.imagens.length;
        if (total <= 1) return;
        imagemProdutoGaleria.indice = (imagemProdutoGaleria.indice + delta + total) % total;
        atualizarGaleriaImagemProduto();
    }

    function atualizarGaleriaImagemProduto() {
        const modal = document.getElementById("admin-imagem-modal");
        const foto = document.getElementById("admin-imagem-modal-foto");
        if (!modal || !foto) return;
        const { imagens, indice, nome } = imagemProdutoGaleria;
        const total = imagens.length;
        foto.src = imagens[indice] || "";
        foto.alt = total > 1 ? `${nome} - foto ${indice + 1}` : nome;
        const contador = modal.querySelector(".admin-imagem-galeria-contador");
        if (contador) {
            contador.hidden = total <= 1;
            contador.textContent = total > 1 ? `${indice + 1} / ${total}` : "";
        }
        modal.querySelectorAll(".admin-imagem-galeria-nav").forEach(botao => {
            botao.hidden = total <= 1;
        });
        const miniaturas = modal.querySelector(".admin-imagem-galeria-miniaturas");
        if (!miniaturas) return;
        miniaturas.hidden = total <= 1;
        miniaturas.replaceChildren();
        imagens.forEach((url, fotoIndice) => {
            const botao = criarElemento("button", `admin-imagem-galeria-miniatura${fotoIndice === indice ? " ativa" : ""}`);
            botao.type = "button";
            botao.setAttribute("aria-label", `Ver foto ${fotoIndice + 1}`);
            const thumb = document.createElement("img");
            thumb.src = otimizarMiniatura(url);
            thumb.alt = "";
            botao.appendChild(thumb);
            botao.addEventListener("click", () => {
                imagemProdutoGaleria.indice = fotoIndice;
                atualizarGaleriaImagemProduto();
            });
            miniaturas.appendChild(botao);
        });
    }

    function criarMiniaturaProduto(item) {
        const imagens = obterImagensProduto(item);
        const url = imagens[0] || "";
        const botao = criarElemento("button", "admin-encomenda-produto-foto");
        botao.type = "button";
        botao.dataset.produtoId = String(item.id_produto || item.id || "");
        botao.dataset.sku = String(item.sku || "");
        botao.dataset.nome = String(item.nome || "Produto");
        botao.title = url ? "Ampliar fotografia" : "Produto sem fotografia";
        botao.disabled = !url;
        const imagem = document.createElement("img");
        imagem.src = url ? otimizarMiniatura(url) : SEM_IMAGEM;
        imagem.alt = item.nome || "Produto";
        imagem.loading = "lazy";
        imagem.onerror = () => {
            imagem.onerror = null;
            imagem.src = SEM_IMAGEM;
            botao.disabled = true;
        };
        if (url) botao.onclick = () => abrirImagemProduto(imagens, item.nome);
        botao.appendChild(imagem);
        return botao;
    }

    function obterIdProdutoEncomenda(item) {
        return String(
            item?.id_produto
            || item?.produto_id
            || item?.produtoId
            || item?.id
            || ""
        ).trim();
    }

    function criarNomeProdutoEncomenda(item) {
        const nome = item?.nome || "Produto";
        const podeAbrir = typeof hooks.abrirProduto === "function"
            && (
                obterIdProdutoEncomenda(item)
                || String(item?.sku || "").trim()
                || chaveReferenciaProduto(item)
                || String(item?.nome || "").trim()
            );
        if (!podeAbrir) {
            return criarElemento("strong", "admin-encomenda-produto-nome", nome);
        }

        const botao = criarElemento("button", "admin-encomenda-produto-nome admin-encomenda-produto-nome-botao", nome);
        botao.type = "button";
        botao.title = "Abrir ficha do produto";
        botao.addEventListener("click", evento => {
            evento.preventDefault();
            evento.stopPropagation();
            Promise.resolve(hooks.abrirProduto(item)).catch(error => {
                hooks.definirStatus("Erro ao abrir ficha do produto: " + detalheErro(error), true);
            });
        });
        return botao;
    }

    function atualizarMiniaturasProdutos(raiz = document) {
        raiz.querySelectorAll(".admin-encomenda-produto-foto").forEach(botao => {
            const item = {
                id_produto: botao.dataset.produtoId || "",
                id: botao.dataset.produtoId || "",
                sku: botao.dataset.sku || "",
                nome: botao.dataset.nome || "Produto"
            };
            const imagens = obterImagensProduto(item);
            const url = imagens[0] || "";
            const imagem = botao.querySelector("img");
            if (!imagem || !url) return;
            imagem.onerror = () => {
                imagem.onerror = null;
                imagem.src = SEM_IMAGEM;
                botao.disabled = true;
            };
            imagem.src = otimizarMiniatura(url);
            imagem.alt = item.nome;
            botao.title = "Ampliar fotografia";
            botao.disabled = false;
            botao.onclick = () => abrirImagemProduto(imagens, item.nome);
        });
    }

    function pastaAnexos(encomenda) {
        return String(encomenda.id);
    }

    function limparNomeAnexo(nome) {
        const partes = String(nome || "anexo").split(".");
        const extensao = partes.length > 1 ? `.${partes.pop().toLowerCase()}` : "";
        const base = partes.join(".")
            .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
            .replace(/[\\/:*?"<>|#\u0000-\u001f]/g, "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 100) || "anexo";
        return `${base}${extensao}`;
    }

    function nomeVisivelAnexo(nome) {
        return String(nome || "").replace(/^\d{13}-[a-z0-9]{6}-/i, "");
    }

    // Alerta "pago, mas à espera que o comprador diga se quer um anúncio com todas as figuras".
    // Fica nas notas internas (a automação do Wallapop escreve a mesma frase).
    const NOTA_AGUARDA_RESPOSTA = "PAGO - a aguardar resposta do comprador";
    const REGEX_NOTA_AGUARDA_RESPOSTA = /^[ \t]*PAGO\s*-\s*a aguardar resposta do comprador[ \t]*(\r?\n)?/im;

    function aguardaRespostaComprador(encomenda) {
        const estado = estadoNormalizado(encomenda?.estado);
        if (estado === "Concluído" || estado === "Cancelado") return false;
        return REGEX_NOTA_AGUARDA_RESPOSTA.test(String(encomenda?.notas_internas || ""));
    }

    function alternarNotaAguardaResposta(notas, ativar) {
        const texto = String(notas || "");
        const tem = REGEX_NOTA_AGUARDA_RESPOSTA.test(texto);
        if (ativar && !tem) return texto.trim() ? `${NOTA_AGUARDA_RESPOSTA}\n${texto}` : NOTA_AGUARDA_RESPOSTA;
        if (!ativar && tem) return texto.replace(REGEX_NOTA_AGUARDA_RESPOSTA, "").replace(/^\s*\n/, "");
        return texto;
    }

    function criarSeloAguardaResposta() {
        const selo = criarElemento("span", "admin-encomenda-aguarda-resposta", "Aguarda resposta");
        selo.title = "Pago, mas à espera da resposta do comprador (anúncio com todas as figuras). Não preparar ainda.";
        return selo;
    }

    function formatarTextoContagemAnexos(quantidade) {
        const n = Number(quantidade);
        if (!Number.isFinite(n) || n < 0) return "…";
        if (n === 0) return "0 anexos";
        return n === 1 ? "1 anexo" : `${n} anexos`;
    }

    function anexosObrigatoriosEmFalta(encomenda, quantidade) {
        if (estadoNormalizado(encomenda?.estado) === "Concluído") return false;
        const origem = origemEncomenda(encomenda);
        return Number(quantidade) === 0 && (origem === "wallapop" || origem === "vinted");
    }

    function atualizarContagemAnexosLista(encomenda, quantidade) {
        const valor = Number(quantidade);
        if (!Number.isFinite(valor) || valor < 0) return;
        sincronizarEncomendaNaLista(encomenda, { num_anexos: valor });
        document
            .querySelectorAll(`.admin-encomenda-anexos-contagem[data-encomenda-id="${String(encomenda.id)}"]`)
            .forEach((elemento) => {
                elemento.textContent = formatarTextoContagemAnexos(valor);
                elemento.title = formatarTextoContagemAnexos(valor);
                elemento.classList.toggle("sem-anexos", valor === 0);
                elemento.classList.toggle("anexos-obrigatorios-falta", anexosObrigatoriosEmFalta(encomenda, valor));
            });
    }

    async function contarAnexos(encomenda) {
        const anexos = await listarAnexos(encomenda);
        return anexos.length;
    }

    async function carregarContagensAnexosLista(encomendas) {
        if (!Array.isArray(encomendas) || !encomendas.length) return;
        await Promise.all(encomendas.map(async (encomenda) => {
            try {
                const quantidade = await contarAnexos(encomenda);
                atualizarContagemAnexosLista(encomenda, quantidade);
            } catch (error) {
                console.warn("Contagem de anexos indisponivel para encomenda.", encomenda.id, error);
                if (typeof encomenda.num_anexos === "number") {
                    atualizarContagemAnexosLista(encomenda, encomenda.num_anexos);
                }
            }
        }));
    }

    async function listarAnexos(encomenda) {
        const { data, error } = await obterClient().storage
            .from(ANEXOS_BUCKET)
            .list(pastaAnexos(encomenda), {
                limit: 1000,
                sortBy: { column: "created_at", order: "desc" }
            });
        if (error) throw error;
        return (data || []).filter(item => item.name && item.name !== ".emptyFolderPlaceholder");
    }

    async function abrirAnexo(encomenda, anexo) {
        const caminho = `${pastaAnexos(encomenda)}/${anexo.name}`;
        const { data, error } = await obterClient().storage
            .from(ANEXOS_BUCKET)
            .createSignedUrl(caminho, 300);
        if (error) throw error;
        window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    }

    async function apagarAnexos(encomenda) {
        const anexos = await listarAnexos(encomenda);
        if (!anexos.length) return 0;
        const caminhos = anexos.map(item => `${pastaAnexos(encomenda)}/${item.name}`);
        const { error } = await obterClient().storage.from(ANEXOS_BUCKET).remove(caminhos);
        if (error) throw error;
        return caminhos.length;
    }

    // opcoes.silencioso: verificação automática em segundo plano (sem "A carregar..." e sem refazer a lista
    // se os anexos forem os mesmos, para não piscar). opcoes.haPendentes: há ficheiros escolhidos por gravar.
    async function carregarAnexos(encomenda, lista, status, opcoes = {}) {
        const silencioso = opcoes.silencioso === true;
        const haPendentes = typeof opcoes.haPendentes === "function" ? opcoes.haPendentes : () => false;
        if (!silencioso) status.textContent = "A carregar anexos...";
        try {
            const anexos = await listarAnexos(encomenda);
            const chave = anexos.map(item => item.name).join("|");
            if (silencioso && lista.dataset.chaveAnexos === chave) {
                atualizarContagemAnexosLista(encomenda, anexos.length);
                return anexos.length;
            }
            lista.dataset.chaveAnexos = chave;
            lista.replaceChildren();
            if (!anexos.length) {
                const vazio = criarElemento("p", "admin-encomenda-anexos-vazio", "Sem anexos.");
                vazio.hidden = haPendentes();
                lista.appendChild(vazio);
            } else {
                anexos.forEach(anexo => {
                    const linha = criarElemento("div", "admin-encomenda-anexo");
                    const nome = criarElemento("span", "", nomeVisivelAnexo(anexo.name));
                    nome.title = nome.textContent;
                    const abrir = criarElemento("button", "wallapop-botao admin-encomenda-modal-botao admin-encomenda-anexo-botao", "Abrir");
                    abrir.type = "button";
                    abrir.addEventListener("click", async () => {
                        abrir.disabled = true;
                        status.textContent = "A abrir anexo...";
                        try {
                            await abrirAnexo(encomenda, anexo);
                            status.textContent = "";
                        } catch (error) {
                            status.textContent = "Erro ao abrir: " + (error.message || "sem detalhe");
                        } finally {
                            abrir.disabled = false;
                        }
                    });
                    const apagar = criarElemento("button", "wallapop-botao admin-encomenda-modal-botao admin-encomenda-anexo-botao admin-encomenda-anexo-apagar", "Eliminar");
                    apagar.type = "button";
                    apagar.addEventListener("click", async () => {
                        if (!(await mostrarConfirmacaoSite(`Eliminar o anexo "${nome.textContent}"?`, {
                            titulo: "Eliminar anexo",
                            textoConfirmar: "Eliminar",
                            textoCancelar: "Fechar"
                        }))) return;
                        apagar.disabled = true;
                        const caminho = `${pastaAnexos(encomenda)}/${anexo.name}`;
                        const { error } = await obterClient().storage.from(ANEXOS_BUCKET).remove([caminho]);
                        if (error) {
                            status.textContent = "Erro ao eliminar: " + error.message;
                            apagar.disabled = false;
                            return;
                        }
                        await carregarAnexos(encomenda, lista, status, { haPendentes });
                    });
                    linha.append(nome, abrir, apagar);
                    lista.appendChild(linha);
                });
            }
            atualizarContagemAnexosLista(encomenda, anexos.length);
            if (!silencioso) status.textContent = "";
            return anexos.length;
        } catch (error) {
            if (silencioso) {
                console.warn("Verificação de anexos falhou.", error);
                return null;
            }
            delete lista.dataset.chaveAnexos;
            lista.replaceChildren();
            status.textContent = "Anexos indisponíveis. Execute primeiro o ficheiro SQL de configuração.";
            console.warn("Erro ao carregar anexos da encomenda.", error);
            return null;
        }
    }

    function criarSecaoNotasInternasEncomenda(encomenda, opcoes = {}) {
        const compacto = opcoes.compacto === true;
        const semBotao = opcoes.semBotao === true;
        const notasSecao = criarElemento("section", `admin-encomenda-notas${compacto ? " admin-encomenda-notas-cabecalho" : ""}`);
        const notas = document.createElement("textarea");
        notas.rows = compacto ? 1 : 4;
        notas.maxLength = 10000;
        let valorGravado = encomenda.notas_internas || "";
        notas.value = valorGravado;
        notas.placeholder = "";
        // Telemovel: a caixa de notas fica com a altura do texto
        const ajustarAlturaNotasTelemovel = () => {
            if (!window.matchMedia || !window.matchMedia("(max-width: 700px)").matches) {
                return;
            }
            notas.style.height = "auto";
            notas.style.height = `${notas.scrollHeight + 2}px`;
        };
        notas.addEventListener("input", ajustarAlturaNotasTelemovel);
        requestAnimationFrame(() => requestAnimationFrame(ajustarAlturaNotasTelemovel));
        window.addEventListener("resize", ajustarAlturaNotasTelemovel);
        notas.addEventListener("click", evento => evento.stopPropagation());
        notas.addEventListener("keydown", evento => evento.stopPropagation());
        const statusNotas = criarElemento("p", "admin-encomenda-gestao-status");

        function temAlteracoesPendentes() {
            return notas.value !== valorGravado;
        }

        async function guardarNotasInternas() {
            if (!temAlteracoesPendentes()) return true;
            if (!compacto) statusNotas.textContent = "A gravar...";
            const { data, error } = await obterClient().rpc("guardar_notas_encomenda_admin", {
                p_encomenda_id: String(encomenda.id),
                p_notas: notas.value
            });
            if (error || data?.sucesso === false) {
                const mensagem = "Erro ao gravar notas: " + (error?.message || data?.erro || "sem detalhe");
                if (compacto) hooks.definirStatus(mensagem, true);
                else statusNotas.textContent = mensagem;
                return false;
            }
            valorGravado = notas.value;
            encomenda.notas_internas = notas.value;
            if (!compacto) statusNotas.textContent = "";
            return true;
        }

        function reverterNotas() {
            notas.value = valorGravado;
            if (!compacto) statusNotas.textContent = "";
        }

        let ignorarBlurNotas = false;
        let promessaGravacaoNotas = null;

        async function gravarNotasAoSair() {
            if (!temAlteracoesPendentes()) return true;
            if (promessaGravacaoNotas) return promessaGravacaoNotas;
            promessaGravacaoNotas = guardarNotasInternas().finally(() => {
                promessaGravacaoNotas = null;
            });
            return promessaGravacaoNotas;
        }

        function ignorarProximoBlurNotas() {
            ignorarBlurNotas = true;
        }

        notas.addEventListener("blur", () => {
            window.setTimeout(async () => {
                if (ignorarBlurNotas) {
                    ignorarBlurNotas = false;
                    return;
                }
                if (notasSecao.contains(document.activeElement)) return;
                await gravarNotasAoSair();
            }, 0);
        });

        // Atualiza a caixa quando as notas mudam por outro lado (ex.: botão "Aguarda resposta").
        function definirNotasGravadas(texto) {
            valorGravado = String(texto || "");
            notas.value = valorGravado;
            encomenda.notas_internas = valorGravado;
            ajustarAlturaNotasTelemovel();
        }

        const controloNotas = {
            guardar: guardarNotasInternas,
            definirNotasGravadas,
            gravarAoSair: gravarNotasAoSair,
            temAlteracoesPendentes,
            reverter: reverterNotas,
            ignorarProximoBlur: ignorarProximoBlurNotas
        };

        if (!semBotao) {
            const guardarNotas = criarElemento("button", "wallapop-botao wallapop-botao-destaque wallapop-botao-guardar", compacto ? "Gravar" : "Gravar notas");
            guardarNotas.type = "button";
            guardarNotas.addEventListener("click", evento => evento.stopPropagation());
            guardarNotas.addEventListener("mousedown", ignorarProximoBlurNotas);
            guardarNotas.addEventListener("click", async () => {
                guardarNotas.disabled = true;
                await guardarNotasInternas();
                guardarNotas.disabled = false;
            });

            if (compacto) {
                const linhaNotas = criarElemento("div", "admin-encomenda-notas-linha");
                linhaNotas.append(notas, guardarNotas);
                notasSecao.appendChild(linhaNotas);
            } else {
                notasSecao.append(notas, guardarNotas, statusNotas);
            }

            return {
                elemento: notasSecao,
                ...controloNotas
            };
        }

        notasSecao.appendChild(notas);
        return {
            elemento: notasSecao,
            ...controloNotas
        };
    }

    function criarGestaoEncomenda(encomenda) {
        const bloco = criarElemento("div", "admin-encomenda-gestao-bloco admin-encomenda-gestao-anexos");
        const conteudo = criarElemento("div", "admin-encomenda-anexos-conteudo");
        const lista = criarElemento("div", "admin-encomenda-anexos-lista");
        const statusAnexos = criarElemento("p", "admin-encomenda-gestao-status");
        const concluida = estadoNormalizado(encomenda.estado) === "Concluído";
        let haAnexosPendentes = () => false;

        if (concluida) {
            // Concluída: só mostra os anexos que existirem, sem frases.
        } else {
            const upload = criarElemento("div", "admin-encomenda-gestao-caixa admin-encomenda-anexos-upload");
            const campoFicheiro = criarElemento("label", "wallapop-botao admin-encomenda-anexos-escolher");
            const input = document.createElement("input");
            input.type = "file";
            input.className = "admin-encomenda-anexos-input";
            input.accept = ".pdf,image/jpeg,image/png,image/webp";
            input.multiple = true;
            campoFicheiro.append(
                input,
                criarElemento("span", "admin-encomenda-anexos-escolher-texto", "Anexos")
            );
            upload.appendChild(campoFicheiro);
            bloco.botaoEscolherAnexos = campoFicheiro;
            bloco.removerCaixaUploadAnexos = () => upload.remove();
            const listaPendentes = criarElemento("div", "admin-encomenda-anexos-pendentes");
            conteudo.append(upload, listaPendentes);

            function atualizarAnexosPendentes() {
                listaPendentes.replaceChildren();
                const ficheiros = [...input.files];
                const semAnexos = lista.querySelector(".admin-encomenda-anexos-vazio");
                if (semAnexos) semAnexos.hidden = ficheiros.length > 0;
                if (!ficheiros.length) return;
                ficheiros.forEach(ficheiro => {
                    const linha = criarElemento("div", "admin-encomenda-anexo admin-encomenda-anexo-pendente");
                    const nome = criarElemento("span", "", ficheiro.name);
                    nome.title = ficheiro.name;
                    linha.appendChild(nome);
                    listaPendentes.appendChild(linha);
                });
            }

            input.addEventListener("change", atualizarAnexosPendentes);
            haAnexosPendentes = () => Boolean(input.files?.length);

            bloco.temAnexosPendentes = () => Boolean(input.files?.length);
            bloco.reverterAnexos = () => {
                input.value = "";
                atualizarAnexosPendentes();
            };
            bloco.enviarAnexosPendentes = async () => {
                const ficheiros = [...input.files];
                if (!ficheiros.length) return true;
                const tiposInvalidos = ficheiros.filter(item => !ANEXO_TIPOS_PERMITIDOS.has(item.type));
                if (tiposInvalidos.length) {
                    statusAnexos.textContent = "Só são permitidos anexos PDF, JPEG, PNG ou WebP.";
                    return false;
                }
                const demasiadoGrandes = ficheiros.filter(item => item.size > ANEXO_MAX_BYTES);
                if (demasiadoGrandes.length) {
                    statusAnexos.textContent = "Cada anexo pode ter no máximo 10 MB.";
                    return false;
                }
                input.disabled = true;
                statusAnexos.textContent = "A enviar anexos...";
                try {
                    for (const ficheiro of ficheiros) {
                        const aleatorio = Math.random().toString(36).slice(2, 8);
                        const nome = `${Date.now()}-${aleatorio}-${limparNomeAnexo(ficheiro.name)}`;
                        const caminho = `${pastaAnexos(encomenda)}/${nome}`;
                        const { error } = await obterClient().storage
                            .from(ANEXOS_BUCKET)
                            .upload(caminho, ficheiro, { cacheControl: "3600", upsert: false });
                        if (error) throw error;
                    }
                    input.value = "";
                    atualizarAnexosPendentes();
                    await carregarAnexos(encomenda, lista, statusAnexos, { haPendentes: haAnexosPendentes });
                    statusAnexos.textContent = `${ficheiros.length} anexo(s) gravado(s).`;
                    return true;
                } catch (error) {
                    statusAnexos.textContent = "Erro no envio: " + (error.message || "sem detalhe");
                    return false;
                } finally {
                    input.disabled = false;
                }
            };
        }

        conteudo.append(lista, statusAnexos);
        bloco.appendChild(conteudo);
        bloco.carregarAnexos = async () => {
            if (bloco.dataset.anexosCarregados === "true") return;
            bloco.dataset.anexosCarregados = "true";
            let quantidadeAnexos = await carregarAnexos(encomenda, lista, statusAnexos, { haPendentes: haAnexosPendentes });
            // Ao voltar a este separador (ex.: depois de criar a etiqueta no "Abrir envio" do Wallapop,
            // que a junta à encomenda), vê os anexos de 3 em 3 s durante até 30 s e pára quando aparece um novo.
            let verificacao = null;
            const pararVerificacao = () => { if (verificacao) clearInterval(verificacao); verificacao = null; };
            const recarregarAoVoltar = () => {
                if (!bloco.isConnected) {
                    pararVerificacao();
                    document.removeEventListener("visibilitychange", recarregarAoVoltar);
                    window.removeEventListener("focus", recarregarAoVoltar);
                    return;
                }
                if (document.visibilityState !== "visible" || verificacao) return;
                const inicio = Date.now();
                const quantidadeAntes = quantidadeAnexos;
                const verificar = async () => {
                    if (!bloco.isConnected || Date.now() - inicio > 30000) { pararVerificacao(); return; }
                    const quantidade = await carregarAnexos(encomenda, lista, statusAnexos, { silencioso: true, haPendentes: haAnexosPendentes });
                    if (quantidade !== null) quantidadeAnexos = quantidade;
                    if (quantidade !== null && quantidadeAntes !== null && quantidade > quantidadeAntes) pararVerificacao();
                };
                verificacao = setInterval(verificar, 3000);
                verificar();
            };
            document.addEventListener("visibilitychange", recarregarAoVoltar);
            window.addEventListener("focus", recarregarAoVoltar);
        };
        return bloco;
    }

    function textoProdutos(encomenda) {
        return obterProdutos(encomenda).map(item => {
            const quantidade = Number(item.quantidade || item.qtd || 1);
            const nome = item.nome || "Produto";
            const referencia = obterReferenciaProduto(item);
            const sufixo = referencia ? ` (${referencia})` : "";
            const preco = Number(item.preco_unitario ?? item.preco ?? 0);
            return `${quantidade}x ${nome}${sufixo} - ${formatarEuro(preco)}`;
        }).join("\n");
    }

    function textoCompleto(encomenda) {
        const morada = window.MoradaFormato?.formatarMoradaTexto(encomenda)
            || [encomenda.morada_cliente, encomenda.cp_cliente, encomenda.cidade_cliente, encomenda.pais_cliente]
                .filter(Boolean).join(", ");
        return [
            `Encomenda: ${encomenda.codigo_encomenda || encomenda.id}`,
            `Data: ${formatarData(dataExibidaEncomenda(encomenda))}`,
            `Estado: ${estadoNormalizado(encomenda.estado)}`,
            `Origem: ${encomenda.origem || "Site"}`,
            encomenda.referencia_externa ? `Referência: ${encomenda.referencia_externa}` : "",
            "",
            `Cliente: ${encomenda.nome_cliente || ""}`,
            `E-mail: ${encomenda.email_cliente || ""}`,
            `Telemóvel: ${encomenda.telefone_cliente || ""}`,
            "Morada:",
            morada,
            "",
            `Envio: ${encomenda.metodo_envio_nome || encomenda.metodo_envio || ""}`,
            encomenda.codigo_seguimento ? `Seguimento: ${encomenda.codigo_seguimento}` : "",
            `Portes: ${formatarEuro(encomenda.portes)}`,
            `Pagamento: ${encomenda.metodo_pagamento || ""}`,
            "",
            "Produtos:",
            textoProdutos(encomenda),
            "",
            `Total: ${formatarEuro(encomenda.total)}`
        ].join("\n");
    }

    async function copiarEncomenda(encomenda) {
        try {
            await navigator.clipboard.writeText(textoCompleto(encomenda));
            hooks.definirStatus(`Encomenda ${encomenda.codigo_encomenda || ""} copiada.`);
        } catch (_) {
            hooks.definirStatus("Não foi possível copiar os dados.", true);
        }
    }

    const EXPORTACAO_SEM_IMAGEM = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500"><rect width="100%" height="100%" fill="#f1f1f1"/><text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" fill="#777" font-family="Arial" font-size="34">Sem foto</text></svg>'
    );
    const EXPORTACAO_ITENS_POR_FOLHA = 10;
    const EXPORTACAO_LARGURA_FOLHA = 794;
    const EXPORTACAO_ALTURA_FOLHA_MINIMA = Math.ceil(1123 / 2);
    const EXPORTACAO_MARGEM_FOLHA = 42;
    const EXPORTACAO_ALTURA_LINHA = 96;
    const EXPORTACAO_COLUNA_FOTO_LARGURA = 90;
    const EXPORTACAO_COLUNA_QUANTIDADE_LARGURA = 40;
    const EXPORTACAO_COLUNA_PRECO_LARGURA = 78;
    const EXPORTACAO_COLUNA_ESPACO = 16;
    const EXPORTACAO_ALTURA_CABECALHO = 42;
    const EXPORTACAO_TITULO_LOTE = "Lista de figuras";

    function formatarEuroExportacao(valor) {
        return Number(valor || 0).toFixed(2).replace(".", ",");
    }

    function obterQuantidadeExportacao(item) {
        return Math.max(1, Number(item?.quantidade || item?.qtd || 1) || 1);
    }

    function obterPrecoExportacao(item) {
        return Number(item?.preco_unitario ?? item?.preco ?? 0) || 0;
    }

    function obterPlataformaExportacao(encomenda) {
        return String(encomenda?.origem || "Site").trim() || "Site";
    }

    function obterNomeClienteExportacao(encomenda) {
        return obterNomeTituloEncomenda(encomenda)
            || encomenda?.nome_cliente
            || encomenda?.nome_utilizador_cliente
            || "Cliente";
    }

    function comporNomePastaExportacao(encomenda) {
        return [
            obterNomeClienteExportacao(encomenda),
            obterPlataformaExportacao(encomenda),
            String(encomenda?.codigo_encomenda || encomenda?.id || "").trim()
        ].filter(Boolean).join(" ");
    }

    function limparNomePastaExportacao(nome) {
        const limpo = String(nome || "")
            .replace(/[<>:"/\\|?*\x00-\x1F]/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 120);
        if (!limpo || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(limpo)) return "";
        return limpo;
    }

    function prepararItensExportacao(encomenda) {
        return obterProdutos(encomenda).map((item, indice) => ({
            ...item,
            nome: String(item.nome || "Produto").trim() || "Produto",
            quantidade: obterQuantidadeExportacao(item),
            preco_unitario: obterPrecoExportacao(item),
            imagem_exportacao: obterPrimeiraImagem(obterImagensProduto(item)) || obterImagemProduto(item),
            ordem_exportacao: indice
        }));
    }

    function calcularSubtotalExportacao(itens) {
        return (itens || []).reduce((total, item) => (
            total + obterQuantidadeExportacao(item) * obterPrecoExportacao(item)
        ), 0);
    }

    function calcularTotalFigurasExportacao(itens) {
        return (itens || []).reduce((total, item) => total + obterQuantidadeExportacao(item), 0);
    }

    function normalizarChaveEnvioExportacao(valor) {
        return normalizarTextoEnvio(valor)
            .replace(/[^\p{L}\p{N}]+/gu, "_")
            .replace(/^_+|_+$/g, "");
    }

    function calcularPesoExportacao(itens) {
        return (itens || []).reduce((total, item) => {
            const peso = Number(
                item?.peso
                ?? item?.peso_g
                ?? item?.peso_gramas
                ?? item?.peso_produto
                ?? 10
            ) || 10;
            return total + obterQuantidadeExportacao(item) * peso;
        }, 0);
    }

    function obterPaisEnvioExportacao(encomenda) {
        const dados = obterEncomendaComDadosCliente(encomenda);
        return normalizarChaveEnvioExportacao(
            encomenda?.regiao_envio
            || encomenda?.pais_envio
            || dados?.pais_cliente
            || encomenda?.pais_cliente
            || "portugal"
        ) || "portugal";
    }

    function obterTabelaPortesExportacao() {
        if (typeof TABELA_PORTES_POR_PESO !== "undefined" && TABELA_PORTES_POR_PESO) {
            return TABELA_PORTES_POR_PESO;
        }
        return null;
    }

    function obterOpcoesEnvioExportacao(encomenda, itens) {
        const tabela = obterTabelaPortesExportacao();
        const peso = calcularPesoExportacao(itens);
        if (!tabela || peso <= 0) return [];
        const pais = obterPaisEnvioExportacao(encomenda);
        const zona = typeof obterZonaPortesPorPais === "function"
            ? obterZonaPortesPorPais(pais)
            : (pais === "portugal" ? "portugal" : (pais === "espanha" ? "espanha" : "europa"));
        const escaloes = tabela[zona] || tabela.portugal || [];
        const escalao = escaloes.find(linha => peso <= linha.ate) || escaloes[escaloes.length - 1];
        return Array.isArray(escalao?.opcoes) ? escalao.opcoes : [];
    }

    function formatarValorEnvioExportacao(valor) {
        if (typeof valorPortesComIva === "function") return valorPortesComIva(valor);
        return Math.round(Number(valor || 0) * 100) / 100;
    }

    function envioInPostExportacao(opcao) {
        const id = normalizarChaveEnvioExportacao(opcao?.id || opcao?.metodo_envio);
        const nome = normalizarTextoEnvio(opcao?.nome || opcao?.nome_exibicao || opcao?.metodo_envio_nome);
        return id.includes("inpost") || nome.includes("inpost");
    }

    function criarNotaInPostExportacao() {
        return "Nota: com a InPost, a encomenda não é entregue em casa, mas sim num ponto de recolha à sua escolha. Se preferir este envio, indique-me o seu e-mail: vai receber uma mensagem da InPost onde pode escolher o ponto mais conveniente e completar os dados de envio.";
    }

    // Uma opção de envio no TXT do OLX: nome numa linha, portes e total bem separados na seguinte.
    function linhasOpcaoEnvioTxtExportacao(nome, portes, total) {
        return [
            `- ${nome}`,
            `    Custo: ${Number(portes || 0) > 0 ? `${formatarEuroExportacao(portes)} €` : 'sem custo'}   |   Total: ${formatarEuroExportacao(total)} €`,
            ""
        ];
    }

    function criarLinhasOutrosEnviosOlxExportacao(encomenda, itens, baseFiguras = null, opcaoAtual = null) {
        const opcoes = obterOpcoesEnvioExportacao(encomenda, itens);
        const metodoAtual = normalizarChaveEnvioExportacao(encomenda?.metodo_envio);
        const nomeAtual = normalizarTextoEnvio(encomenda?.metodo_envio_nome);
        const alternativas = opcoes.filter(opcao => {
            const id = normalizarChaveEnvioExportacao(opcao?.id);
            const nome = normalizarTextoEnvio(opcao?.nome || opcao?.nome_exibicao);
            if (metodoAtual && id === metodoAtual) return false;
            if (nomeAtual && nome === nomeAtual) return false;
            return true;
        });
        const incluirNotaInPost = envioInPostExportacao({
            id: encomenda?.metodo_envio,
            nome: encomenda?.metodo_envio_nome
        }) || alternativas.some(envioInPostExportacao);

        if (!alternativas.length && !opcaoAtual) {
            return [
                "Pode ainda optar por outros tipos de envio disponíveis de acordo com as opções configuradas no site.",
                ...(incluirNotaInPost ? ["", criarNotaInPostExportacao()] : [])
            ];
        }

        const linhasOpcoes = [];
        // Todas as opções disponíveis (incluindo a escolhida, que nesta fase não tem destaque).
        const listaOpcoes = alternativas.map(opcao => ({
            nome: String(opcao?.nome || opcao?.nome_exibicao || opcao?.id || "Envio").trim(),
            portes: Number(formatarValorEnvioExportacao(opcao?.valor) || 0)
        }));
        if (opcaoAtual && baseFiguras !== null) listaOpcoes.push({ nome: opcaoAtual.nome, portes: Number(opcaoAtual.portes || 0) });
        // A Entrega em mão não está na tabela de portes: entra sempre na lista (como no exportador das Plataformas).
        const temEntregaMao = listaOpcoes.some(opcao => String(opcao.nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes("entrega em mao"));
        if (!temEntregaMao) listaOpcoes.push({ nome: "Entrega em mão em Tomar", portes: 0 });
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
                linhasOpcoes.push(`- ${nome}: ${formatarEuroExportacao(portes)} €`);
                return;
            }
            // Total com estes portes (o valor das figuras, com um eventual total manual, mantém-se).
            const totalOpcao = Math.round((baseFiguras + portes) * 100) / 100;
            linhasOpcoes.push(...linhasOpcaoEnvioTxtExportacao(nome, portes, totalOpcao));
        });
        while (linhasOpcoes.length && linhasOpcoes[linhasOpcoes.length - 1] === "") linhasOpcoes.pop();
        return [
            "Ao valor das figuras acresce o custo da forma de entrega que escolher:",
            "",
            ...linhasOpcoes,
            ...(incluirNotaInPost ? ["", criarNotaInPostExportacao()] : []),
            // No fim, pergunta ao cliente qual das opções quer.
            "",
            "Qual destas formas de entrega prefere?"
        ];
    }

    function criarCabecalhoTxtExportacao(encomenda) {
        const codigo = String(encomenda?.codigo_encomenda || encomenda?.id || "").trim();
        if (!codigo) return [];
        return [`${obterNomeClienteExportacao(encomenda)} - Lote personalizado – ${codigo}`, ""];
    }

    function criarTextoAnuncioExportacao(encomenda, itens) {
        const linhas = criarCabecalhoTxtExportacao(encomenda).concat(itens.map(item => [
            obterQuantidadeExportacao(item),
            String(item.nome || "").trim(),
            `${formatarEuroExportacao(obterPrecoExportacao(item))} €`
        ].join("\t")));
        const subtotal = calcularSubtotalExportacao(itens);
        const portes = Number(encomenda?.portes || 0) || 0;
        linhas.push("");
        // Com portes (ex.: WhatsApp): subtotal e portes antes do total, como nas encomendas do site.
        if (portes > 0) {
            const envio = String(encomenda?.metodo_envio_nome || encomenda?.metodo_envio || "").trim();
            linhas.push(`Subtotal:\t${formatarEuroExportacao(subtotal)} €`);
            linhas.push(`Portes de envio${envio ? ` (${envio})` : ""}:\t${formatarEuroExportacao(portes)} €`);
            linhas.push(`Total:\t${formatarEuroExportacao(Number(encomenda?.total || 0) || (subtotal + portes))} €`);
        } else {
            linhas.push(`Total:\t${formatarEuroExportacao(subtotal)} €`);
        }
        return "\ufeff" + linhas.join("\r\n");
    }

    function envioEntregaMaoExportacao(encomenda) {
        const metodoId = normalizarTextoEnvio(encomenda?.metodo_envio).replace(/\s+/g, "_");
        if (metodoId === "entrega_tomar") return true;
        const nome = normalizarTextoEnvio(encomenda?.metodo_envio_nome);
        return nome.includes("entrega em mao") || nome.includes("entrega em mão");
    }

    // Encomendas do site: preço em vez do SKU e, no fim, subtotal, portes (ou entrega em mão) e total.
    function criarTextoSiteExportacao(encomenda, itens) {
        const subtotal = calcularSubtotalExportacao(itens);
        const portes = Number(encomenda?.portes || 0) || 0;
        const total = Number(encomenda?.total || 0) || (subtotal + portes);
        const linhas = criarCabecalhoTxtExportacao(encomenda).concat(itens.map(item => [
            obterQuantidadeExportacao(item),
            String(item.nome || "").trim(),
            `${formatarEuroExportacao(obterPrecoExportacao(item))} €`
        ].join("\t")));
        linhas.push("", `Subtotal:\t${formatarEuroExportacao(subtotal)} €`);
        if (envioEntregaMaoExportacao(encomenda)) {
            linhas.push(`${String(encomenda?.metodo_envio_nome || "").trim() || "Entrega em mão em Tomar"}:\t${formatarEuroExportacao(portes)} €`);
        } else {
            const envio = String(encomenda?.metodo_envio_nome || encomenda?.metodo_envio || "").trim();
            linhas.push(`Portes de envio${envio ? ` (${envio})` : ""}:\t${formatarEuroExportacao(portes)} €`);
        }
        linhas.push(`Total:\t${formatarEuroExportacao(total)} €`);
        return "\ufeff" + linhas.join("\r\n");
    }

    function criarTextoInternoExportacao(encomenda, itens) {
        const linhas = criarCabecalhoTxtExportacao(encomenda).concat(itens.map(item => [
            obterQuantidadeExportacao(item),
            String(item.nome || "").trim(),
            String(obterReferenciaProduto(item) || item.sku || "").trim()
        ].join("\t")));
        return "\ufeff" + linhas.join("\r\n");
    }

    function criarLinhasDadosClienteExportacao(encomenda) {
        const dados = obterEncomendaComDadosCliente(encomenda);
        const morada = [
            dados.morada_cliente,
            dados.cp_cliente,
            dados.cidade_cliente,
            dados.pais_cliente
        ].filter(Boolean).join(", ");
        return [
            `Nome:\t${dados.nome_cliente || obterNomeClienteExportacao(encomenda)}`,
            `Morada:\t${morada}`,
            `Telefone:\t${dados.telefone_cliente || ""}`
        ];
    }

    function criarTextoClienteOlxExportacao(encomenda, itens) {
        const subtotal = calcularSubtotalExportacao(itens);
        const portes = Number(encomenda?.portes || 0);
        const total = Number(encomenda?.total || 0) || (subtotal + portes);
        const envio = encomenda?.metodo_envio_nome || encomenda?.metodo_envio || "Envio";
        const numeroFiguras = itens.reduce((soma, item) => soma + obterQuantidadeExportacao(item), 0);
        const baseFiguras = Math.round((total - portes) * 100) / 100;
        // OLX: o texto vai para o cliente, por isso não leva a linha "Nome - Lote personalizado – CÓDIGO".
        const linhas = ["Produtos:"];
        itens.forEach(item => {
            const totalLinha = obterQuantidadeExportacao(item) * obterPrecoExportacao(item);
            linhas.push(`${obterQuantidadeExportacao(item)}x ${item.nome} ${formatarEuroExportacao(totalLinha)} €`);
        });
        // Portes a 0 num envio que não é Entrega em mão = portes oferecidos: mostra só esse envio e o total a pagar.
        const temEnvio = Boolean(String(encomenda?.metodo_envio || encomenda?.metodo_envio_nome || "").trim());
        if (portes === 0 && temEnvio && !envioEntregaMaoExportacao(encomenda)) {
            const inpost = envioInPostExportacao({ id: encomenda?.metodo_envio, nome: encomenda?.metodo_envio_nome });
            linhas.push(
                "",
                `Figuras:\t${numeroFiguras}`,
                `Total das figuras:\t${formatarEuroExportacao(baseFiguras)} €`,
                "",
                `Envio: ${String(envio || "Envio").trim()} – portes oferecidos`,
                `Total a pagar:\t${formatarEuroExportacao(total)} €`,
                ...(inpost ? ["", criarNotaInPostExportacao()] : [])
            );
        } else {
        // Um só valor das figuras; os portes vêm na lista de envios (o escolhido em primeiro), cada um com o total.
        linhas.push(
            "",
            `Figuras:\t${numeroFiguras}`,
            `Total das figuras:\t${formatarEuroExportacao(baseFiguras)} €`,
            "",
            ...criarLinhasOutrosEnviosOlxExportacao(encomenda, itens, baseFiguras, { nome: String(envio || "Envio"), portes })
        );
        }
        linhas.push("", ...criarLinhasDadosClienteExportacao(encomenda));
        return "\ufeff" + linhas.join("\r\n");
    }

    function criarTextoNotasExportacao(encomenda) {
        const notas = String(encomenda?.notas_internas || "").trim();
        if (!notas) return "";
        return "\ufeff" + [obterNomeClienteExportacao(encomenda), "", notas].join("\r\n");
    }

    // OLX e WhatsApp: TXT para o cliente (produtos, opções de envio e dados), imagem sem total e sem ficheiro do preço.
    function origemFicheiroClienteOlx(encomenda) {
        return ["olx", "whatsapp"].includes(origemEncomenda(encomenda));
    }

    function origemExportaImagem(encomenda) {
        return ["wallapop", "vinted", "whatsapp", "olx"].includes(origemEncomenda(encomenda));
    }

    function origemUsaTextoAnuncio(encomenda) {
        return ["wallapop", "vinted", "whatsapp"].includes(origemEncomenda(encomenda));
    }

    function dividirItensExportacao(itens, tamanho = EXPORTACAO_ITENS_POR_FOLHA) {
        const paginas = [];
        for (let indice = 0; indice < itens.length; indice += tamanho) {
            paginas.push(itens.slice(indice, indice + tamanho));
        }
        return paginas;
    }

    function obterLayoutFolhaExportacao(totalItens, incluirTotal = false) {
        const xConteudo = EXPORTACAO_MARGEM_FOLHA;
        const xQuantidade = xConteudo + EXPORTACAO_COLUNA_FOTO_LARGURA + EXPORTACAO_COLUNA_ESPACO;
        const xPreco = xQuantidade + EXPORTACAO_COLUNA_QUANTIDADE_LARGURA + EXPORTACAO_COLUNA_ESPACO;
        const xNome = xPreco + EXPORTACAO_COLUNA_PRECO_LARGURA + EXPORTACAO_COLUNA_ESPACO;
        const xLinhaFim = EXPORTACAO_LARGURA_FOLHA - EXPORTACAO_MARGEM_FOLHA;
        const yItens = EXPORTACAO_MARGEM_FOLHA + EXPORTACAO_ALTURA_CABECALHO;
        const itens = Math.max(1, Math.min(EXPORTACAO_ITENS_POR_FOLHA, Number(totalItens) || 0));
        const alturaLista = itens * EXPORTACAO_ALTURA_LINHA;
        const yAposLista = yItens + alturaLista + 14;
        const alturaTotal = incluirTotal ? 50 : 0;
        const yRodape = yAposLista + alturaTotal + 20;
        return {
            altura: Math.max(EXPORTACAO_ALTURA_FOLHA_MINIMA, yRodape + 38),
            yTitulo: EXPORTACAO_MARGEM_FOLHA + 12,
            yLinhaTitulo: EXPORTACAO_MARGEM_FOLHA + 32,
            yItens,
            yTotal: incluirTotal ? yAposLista + 28 : null,
            yLinhaRodape: yAposLista + alturaTotal,
            yRodape,
            colunas: {
                xConteudo,
                xQuantidade,
                xPreco,
                xNome,
                xLinhaFim,
                larguraNome: xLinhaFim - xNome
            }
        };
    }

    function otimizarImagemExportacao(url, largura = 320) {
        const original = String(url || "");
        if (!original.includes("res.cloudinary.com/") || !original.includes("/image/upload/")) return original;
        return original.replace("/image/upload/", `/image/upload/f_auto,q_auto,w_${largura},h_${largura},c_fit/`);
    }

    function carregarImagemExportacao(src) {
        return new Promise(resolve => {
            const imagem = new Image();
            const url = otimizarImagemExportacao(src, 320) || EXPORTACAO_SEM_IMAGEM;
            if (!url.startsWith("data:")) imagem.crossOrigin = "anonymous";
            imagem.onload = () => resolve(imagem);
            imagem.onerror = () => {
                const fallback = new Image();
                fallback.onload = () => resolve(fallback);
                fallback.src = EXPORTACAO_SEM_IMAGEM;
            };
            imagem.src = url;
        });
    }

    function desenharLinhaExportacao(ctx, xInicio, xFim, y) {
        ctx.save();
        ctx.strokeStyle = "#d0d0d0";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(xInicio, y + 0.5);
        ctx.lineTo(xFim, y + 0.5);
        ctx.stroke();
        ctx.restore();
    }

    function desenharImagemContidaExportacao(ctx, imagem, x, y, largura, altura) {
        const origemLargura = imagem.naturalWidth || imagem.width || largura;
        const origemAltura = imagem.naturalHeight || imagem.height || altura;
        const escala = Math.min(largura / origemLargura, altura / origemAltura);
        const destinoLargura = origemLargura * escala;
        const destinoAltura = origemAltura * escala;
        const destinoX = x + (largura - destinoLargura) / 2;
        const destinoY = y + (altura - destinoAltura) / 2;
        ctx.drawImage(imagem, destinoX, destinoY, destinoLargura, destinoAltura);
    }

    function quebrarTextoCanvasExportacao(ctx, texto, larguraMaxima, maximoLinhas = 2) {
        const palavras = String(texto || "").split(/\s+/).filter(Boolean);
        const linhas = [];
        let linha = "";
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
        if (linhas.length <= maximoLinhas) return linhas;
        const cortadas = linhas.slice(0, maximoLinhas);
        let ultima = cortadas[maximoLinhas - 1];
        while (ultima.length > 1 && ctx.measureText(`${ultima}...`).width > larguraMaxima) {
            ultima = ultima.slice(0, -1).trimEnd();
        }
        cortadas[maximoLinhas - 1] = `${ultima}...`;
        return cortadas;
    }

    async function gerarCanvasFolhaExportacao(itensPagina, numeroPagina, totalPaginas, totalFiguras, totalLote = null) {
        const incluirTotal = numeroPagina === totalPaginas && totalLote != null;
        const layout = obterLayoutFolhaExportacao(itensPagina.length, incluirTotal);
        const escala = 2;
        const canvas = document.createElement("canvas");
        canvas.width = EXPORTACAO_LARGURA_FOLHA * escala;
        canvas.height = layout.altura * escala;
        const ctx = canvas.getContext("2d");
        ctx.scale(escala, escala);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, EXPORTACAO_LARGURA_FOLHA, layout.altura);
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#111111";
        ctx.font = "700 18px Arial, Helvetica, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(EXPORTACAO_TITULO_LOTE, EXPORTACAO_LARGURA_FOLHA / 2, layout.yTitulo);
        desenharLinhaExportacao(ctx, layout.colunas.xConteudo, layout.colunas.xLinhaFim, layout.yLinhaTitulo);

        for (let indice = 0; indice < itensPagina.length; indice += 1) {
            const item = itensPagina[indice];
            const y = layout.yItens + (indice * EXPORTACAO_ALTURA_LINHA);
            const centroY = y + (EXPORTACAO_ALTURA_LINHA / 2);
            const imagem = await carregarImagemExportacao(item.imagem_exportacao);
            desenharImagemContidaExportacao(ctx, imagem, layout.colunas.xConteudo, y + 3, EXPORTACAO_COLUNA_FOTO_LARGURA, EXPORTACAO_COLUNA_FOTO_LARGURA);

            ctx.font = "700 17px Arial, Helvetica, sans-serif";
            ctx.textAlign = "left";
            ctx.fillText(`${obterQuantidadeExportacao(item)}x`, layout.colunas.xQuantidade, centroY);
            ctx.font = "700 16px Arial, Helvetica, sans-serif";
            ctx.fillText(`${formatarEuroExportacao(obterPrecoExportacao(item))} €`, layout.colunas.xPreco, centroY);
            const linhasNome = quebrarTextoCanvasExportacao(ctx, item.nome, layout.colunas.larguraNome, 2);
            const linhaAltura = 19;
            const inicioNomeY = centroY - ((linhasNome.length - 1) * linhaAltura / 2);
            linhasNome.forEach((linha, linhaIndice) => {
                ctx.fillText(linha, layout.colunas.xNome, inicioNomeY + (linhaIndice * linhaAltura));
            });
        }

        if (incluirTotal && layout.yTotal != null) {
            desenharLinhaExportacao(ctx, layout.colunas.xConteudo, layout.colunas.xLinhaFim, layout.yTotal - 24);
            ctx.font = "700 22px Arial, Helvetica, sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(`Total: ${formatarEuroExportacao(totalLote)} €`, EXPORTACAO_LARGURA_FOLHA / 2, layout.yTotal);
        }

        desenharLinhaExportacao(ctx, layout.colunas.xConteudo, layout.colunas.xLinhaFim, layout.yLinhaRodape);
        ctx.font = "700 14px Arial, Helvetica, sans-serif";
        ctx.fillStyle = "#333333";
        ctx.textAlign = "center";
        ctx.fillText(
            `${totalFiguras} ${totalFiguras === 1 ? "figura" : "figuras"} • Página ${numeroPagina} de ${totalPaginas}`,
            EXPORTACAO_LARGURA_FOLHA / 2,
            layout.yRodape
        );
        return canvas;
    }

    function canvasParaBlobExportacao(canvas) {
        return new Promise((resolve, reject) => {
            canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Não foi possível gerar o PNG.")), "image/png");
        });
    }

    async function criarFicheirosImagemExportacao(itens, { incluirTotal = true } = {}) {
        const paginas = dividirItensExportacao(itens);
        const totalPaginas = paginas.length;
        const totalFiguras = calcularTotalFigurasExportacao(itens);
        const totalLote = incluirTotal ? calcularSubtotalExportacao(itens) : null;
        const ficheiros = [];
        for (let indice = 0; indice < paginas.length; indice += 1) {
            const canvas = await gerarCanvasFolhaExportacao(paginas[indice], indice + 1, totalPaginas, totalFiguras, totalLote);
            ficheiros.push({
                nome: paginas.length === 1 ? "foto anuncio.png" : `foto anuncio ${indice + 1}.png`,
                conteudo: await canvasParaBlobExportacao(canvas)
            });
        }
        return ficheiros;
    }

    async function obterPastaBaseExportacao() {
        if (!window.showDirectoryPicker) {
            throw new Error("A escolha de pasta não está disponível neste navegador.");
        }
        return window.showDirectoryPicker({ id: "figuresplanet-encomendas", mode: "readwrite" });
    }

    async function escreverFicheiroExportacao(pasta, nome, conteudo) {
        const ficheiro = await pasta.getFileHandle(nome, { create: true });
        const escrita = await ficheiro.createWritable({ keepExistingData: false });
        try {
            await escrita.write(conteudo);
            await escrita.close();
        } catch (error) {
            try { await escrita.abort(); } catch (_) { /* ignora */ }
            throw error;
        }
    }

    function mensagemErroExportacao(error) {
        if (error?.name === "AbortError") return "Exportação cancelada.";
        if (error?.name === "NotAllowedError") return "Sem permissão para gravar na pasta escolhida.";
        if (/user gesture|showDirectoryPicker/i.test(String(error?.message || ""))) {
            return "O Chrome bloqueou a escolha da pasta. Clica outra vez em Exportar.";
        }
        return "Não foi possível exportar: " + (error?.message || "erro desconhecido");
    }

    // --- Exportacao sem escolha de pasta (telemovel): ficheiro .zip descarregado ---
    const TABELA_CRC32_EXPORTACAO = (() => {
        const tabela = new Uint32Array(256);
        for (let n = 0; n < 256; n += 1) {
            let c = n;
            for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            tabela[n] = c >>> 0;
        }
        return tabela;
    })();

    function crc32Exportacao(bytes) {
        let crc = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i += 1) crc = TABELA_CRC32_EXPORTACAO[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
        return (crc ^ 0xFFFFFFFF) >>> 0;
    }

    async function bytesFicheiroExportacao(conteudo) {
        if (conteudo instanceof Blob) return new Uint8Array(await conteudo.arrayBuffer());
        return new TextEncoder().encode(String(conteudo ?? ""));
    }

    async function criarZipExportacao(nomePasta, ficheiros) {
        const codificador = new TextEncoder();
        const partes = [];
        const central = [];
        let deslocamento = 0;
        const agora = new Date();
        const horaDos = (agora.getHours() << 11) | (agora.getMinutes() << 5) | Math.floor(agora.getSeconds() / 2);
        const dataDos = ((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate();
        for (const ficheiro of ficheiros) {
            const nome = codificador.encode(`${nomePasta}/${ficheiro.nome}`);
            const dados = await bytesFicheiroExportacao(ficheiro.conteudo);
            const crc = crc32Exportacao(dados);
            const local = new DataView(new ArrayBuffer(30));
            local.setUint32(0, 0x04034b50, true);
            local.setUint16(4, 20, true);
            local.setUint16(6, 0x0800, true);
            local.setUint16(8, 0, true);
            local.setUint16(10, horaDos, true);
            local.setUint16(12, dataDos, true);
            local.setUint32(14, crc, true);
            local.setUint32(18, dados.length, true);
            local.setUint32(22, dados.length, true);
            local.setUint16(26, nome.length, true);
            local.setUint16(28, 0, true);
            partes.push(new Uint8Array(local.buffer), nome, dados);
            const registo = new DataView(new ArrayBuffer(46));
            registo.setUint32(0, 0x02014b50, true);
            registo.setUint16(4, 20, true);
            registo.setUint16(6, 20, true);
            registo.setUint16(8, 0x0800, true);
            registo.setUint16(10, 0, true);
            registo.setUint16(12, horaDos, true);
            registo.setUint16(14, dataDos, true);
            registo.setUint32(16, crc, true);
            registo.setUint32(20, dados.length, true);
            registo.setUint32(24, dados.length, true);
            registo.setUint16(28, nome.length, true);
            registo.setUint32(42, deslocamento, true);
            central.push(new Uint8Array(registo.buffer), nome);
            deslocamento += 30 + nome.length + dados.length;
        }
        const tamanhoCentral = central.reduce((total, parte) => total + parte.length, 0);
        const fim = new DataView(new ArrayBuffer(22));
        fim.setUint32(0, 0x06054b50, true);
        fim.setUint16(8, ficheiros.length, true);
        fim.setUint16(10, ficheiros.length, true);
        fim.setUint32(12, tamanhoCentral, true);
        fim.setUint32(16, deslocamento, true);
        return new Blob([...partes, ...central, new Uint8Array(fim.buffer)], { type: "application/zip" });
    }

    function descarregarBlobExportacao(blob, nome) {
        const url = URL.createObjectURL(blob);
        const ligacao = document.createElement("a");
        ligacao.href = url;
        ligacao.download = nome;
        document.body.appendChild(ligacao);
        ligacao.click();
        ligacao.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    function perguntarTotalFotoExportacao() {
        return new Promise(resolve => {
            document.getElementById("fp-dialogo-site")?.remove();
            const modal = document.createElement("div");
            modal.id = "fp-dialogo-site";
            modal.className = "fp-dialogo-site";
            modal.setAttribute("role", "dialog");
            modal.setAttribute("aria-modal", "true");
            modal.setAttribute("aria-labelledby", "fp-dialogo-site-titulo");
            const caixa = document.createElement("div");
            caixa.className = "fp-dialogo-site-caixa";
            const titulo = document.createElement("h2");
            titulo.id = "fp-dialogo-site-titulo";
            titulo.textContent = "Exportar";
            const mensagem = document.createElement("p");
            mensagem.className = "fp-dialogo-site-mensagem";
            mensagem.textContent = "Incluir o preço total na foto?";
            const acoes = document.createElement("div");
            acoes.className = "fp-dialogo-site-acoes";
            const fechar = valor => {
                modal.remove();
                document.body.classList.remove("fp-dialogo-site-aberto");
                resolve(valor);
            };
            const criarBotao = (texto, classe, valor) => {
                const botao = document.createElement("button");
                botao.type = "button";
                botao.className = classe;
                botao.textContent = texto;
                botao.addEventListener("click", evento => {
                    evento.stopPropagation();
                    fechar(valor);
                });
                return botao;
            };
            const semTotal = criarBotao("Sem total", "fp-dialogo-site-botao fp-dialogo-site-botao-principal", false);
            acoes.append(
                semTotal,
                criarBotao("Com total", "fp-dialogo-site-botao fp-dialogo-site-botao-secundario", true),
                criarBotao("Fechar", "fp-dialogo-site-botao fp-dialogo-site-botao-secundario", null)
            );
            caixa.append(titulo, mensagem, acoes);
            modal.appendChild(caixa);
            modal.addEventListener("click", evento => evento.stopPropagation());
            modal.addEventListener("keydown", evento => {
                if (evento.key === "Escape") {
                    evento.stopPropagation();
                    fechar(null);
                }
            });
            document.body.appendChild(modal);
            document.body.classList.add("fp-dialogo-site-aberto");
            semTotal.focus();
        });
    }

    async function exportarEncomendaDireta(encomenda, atualizarStatus = () => {}, opcoesExportacao = {}) {
        const codigo = String(encomenda?.codigo_encomenda || encomenda?.id || "").trim();
        if (!codigo) throw new Error("A encomenda não tem código para exportar.");
        let itens = prepararItensExportacao(encomenda);
        if (!itens.length) throw new Error("A encomenda não tem produtos para exportar.");
        const nomePasta = limparNomePastaExportacao(comporNomePastaExportacao(encomenda));
        if (!nomePasta) throw new Error("Não foi possível criar um nome válido para a pasta.");

        const usarPasta = typeof window.showDirectoryPicker === "function";
        let pastaBase = null;
        if (usarPasta) {
            atualizarStatus("Escolhe a pasta", "processando");
            pastaBase = await obterPastaBaseExportacao();
        }
        atualizarStatus("A preparar ficheiros", "processando");
        await carregarImagensParaEncomendas([encomenda]).catch(error => {
            console.warn("Nao foi possivel carregar todas as imagens para exportacao.", error);
        });
        if (origemFicheiroClienteOlx(encomenda) && typeof garantirTabelaPortesCarregada === "function") {
            await garantirTabelaPortesCarregada().catch(error => {
                console.warn("Nao foi possivel carregar a tabela de portes para a exportacao OLX.", error);
            });
        }
        itens = prepararItensExportacao(encomenda);

        const ficheiros = [];
        // TXT com o nome da linha "Nome - Lote personalizado – CÓDIGO" (fácil de copiar para o anúncio).
        const nomeTxt = `${limparNomePastaExportacao(criarCabecalhoTxtExportacao(encomenda)[0] || "") || nomePasta}.txt`;
        if (origemFicheiroClienteOlx(encomenda)) {
            ficheiros.push({ nome: nomeTxt, conteudo: criarTextoClienteOlxExportacao(encomenda, itens) });
        } else if (origemUsaTextoAnuncio(encomenda)) {
            ficheiros.push({ nome: nomeTxt, conteudo: criarTextoAnuncioExportacao(encomenda, itens) });
        } else if (origemEncomenda(encomenda) === "site" || origemEncomenda(encomenda) === "loja") {
            ficheiros.push({ nome: nomeTxt, conteudo: criarTextoSiteExportacao(encomenda, itens) });
        } else {
            ficheiros.push({ nome: nomeTxt, conteudo: criarTextoInternoExportacao(encomenda, itens) });
        }
        // Ficheiro com o preço no nome (ex.: "53,40.txt"): F2 + Ctrl+C para colar o preço no anúncio.
        const totalEncomenda = Number(encomenda?.total || 0)
            || (calcularSubtotalExportacao(itens) + (Number(encomenda?.portes || 0) || 0));
        // No OLX não é preciso o ficheiro do preço (o de uma exportação anterior é apagado mais abaixo).
        const nomePreco = origemFicheiroClienteOlx(encomenda) ? null : `${formatarEuroExportacao(totalEncomenda)}.txt`;
        if (nomePreco) ficheiros.push({ nome: nomePreco, conteudo: formatarEuroExportacao(totalEncomenda) });

        const notas = criarTextoNotasExportacao(encomenda);
        if (notas) ficheiros.push({ nome: "notas encomenda.txt", conteudo: notas });
        if (origemExportaImagem(encomenda)) {
            atualizarStatus("A gerar imagens", "processando");
            ficheiros.push(...await criarFicheirosImagemExportacao(itens, { incluirTotal: opcoesExportacao.incluirTotal === true }));
        }

        if (!usarPasta) {
            atualizarStatus("A criar o ficheiro .zip...", "processando");
            descarregarBlobExportacao(await criarZipExportacao(nomePasta, ficheiros), `${nomePasta}.zip`);
            atualizarStatus(`Descarregado: ${nomePasta}.zip`);
            hooks.definirStatus(`Encomenda ${codigo} exportada para "${nomePasta}.zip".`);
            return true;
        }
        atualizarStatus("A gravar ficheiros", "processando");
        const pastaEncomenda = await pastaBase.getDirectoryHandle(nomePasta, { create: true });
        // Ao exportar outra vez: apaga o ficheiro do preço anterior e o TXT com o nome antigo da pasta.
        try {
            const antigos = [];
            for await (const [nome, entrada] of pastaEncomenda.entries()) {
                if (entrada.kind !== "file" || nome === nomePreco || nome === nomeTxt) continue;
                if (/^\d+,\d{2}\.txt$/.test(nome) || nome === `${nomePasta}.txt`) antigos.push(nome);
            }
            for (const nome of antigos) await pastaEncomenda.removeEntry(nome);
        } catch (erroLimpeza) {
            console.warn("Não foi possível apagar ficheiros antigos da pasta.", erroLimpeza);
        }
        for (const ficheiro of ficheiros) {
            await escreverFicheiroExportacao(pastaEncomenda, ficheiro.nome, ficheiro.conteudo);
        }
        atualizarStatus("Exportado");
        hooks.definirStatus(`Encomenda ${codigo} exportada para a pasta "${nomePasta}".`);
        return true;
    }

    function dataExibidaEncomenda(encomenda) {
        return encomenda?.data_pagamento || encomenda?.created_at || null;
    }

    async function atualizarEstadoDireto(encomenda, estado, dataPagamentoIso = null) {
        const { data, error } = await obterClient()
            .from("encomendas")
            .update({ estado })
            .eq("id", String(encomenda.id))
            .select("id, estado, created_at, data_pagamento")
            .single();
        if (error) throw error;
        if (!dataPagamentoIso) return data;

        try {
            return await atualizarDataPagamento(encomenda, dataPagamentoIso);
        } catch (erroData) {
            console.warn("Nao foi possivel atualizar data de pagamento.", erroData);
            return data;
        }
    }

    function deveAtualizarDataPagamento(estadoAnterior, estadoNovo) {
        return estadoNormalizado(estadoNovo) === "Pago"
            && estadoNormalizado(estadoAnterior) !== "Pago";
    }

    async function atualizarDataPagamento(encomenda, dataPagamentoIso) {
        const { data, error } = await obterClient()
            .from("encomendas")
            .update({ data_pagamento: dataPagamentoIso })
            .eq("id", String(encomenda.id))
            .select("id, created_at, data_pagamento")
            .single();
        if (error) throw error;
        return data;
    }

    function criarLinhaResumoEncomenda(encomenda) {
        const linha = criarElemento("div", "admin-encomenda-total-linha");
        linha.append(
            criarResumoPecasProdutos(encomenda),
            criarResumoValoresEncomenda(encomenda)
        );
        return { elemento: linha };
    }

    async function atualizarPrioridade(encomenda, prioritaria, checkbox) {
        checkbox.disabled = true;
        hooks.definirStatus("A gravar prioridade...");
        try {
            const { data, error } = await obterClient().rpc("atualizar_prioridade_encomenda_admin", {
                p_encomenda_id: String(encomenda.id),
                p_prioritaria: prioritaria
            });
            if (error || data?.sucesso === false) {
                throw error || new Error(data?.erro || "Não foi possível gravar a prioridade.");
            }
            encomenda.prioritaria = prioritaria;
            sincronizarEncomendaNaLista(encomenda, { prioritaria });
            atualizarListaAposAlteracaoEncomenda();
            hooks.definirStatus(prioritaria ? "Encomenda marcada como prioritária." : "Prioridade removida.");
        } catch (error) {
            checkbox.checked = !prioritaria;
            hooks.definirStatus(
                "Erro ao gravar prioridade: " + detalheErro(error)
                + ". Execute o SQL atualizado do painel de encomendas no Supabase.",
                true
            );
        } finally {
            checkbox.disabled = false;
        }
    }

    function sincronizarEncomendaNaLista(encomenda, alteracoes = {}) {
        const lista = hooks.obterLista();
        const indice = lista.findIndex(item => String(item.id) === String(encomenda.id));
        if (indice < 0) return;
        Object.assign(lista[indice], alteracoes);
        Object.assign(encomenda, alteracoes);
    }

    function atualizarListaAposAlteracaoEncomenda() {
        hooks.atualizarResumo();
        hooks.renderizarLista();
        hooks.renderizarModal();
    }

    const ORIGENS_FATURA_MOLONI_OPCIONAL = new Set(["olx", "site"]);

    function origemEncomenda(encomenda) {
        return normalizar(encomenda?.origem || "site");
    }

    function encomendaFaturaMoloniOpcional(encomenda) {
        return ORIGENS_FATURA_MOLONI_OPCIONAL.has(origemEncomenda(encomenda));
    }

    function rotuloOrigemFatura(encomenda) {
        return origemEncomenda(encomenda) === "olx" ? "OLX" : "Site";
    }

    function rotuloOrigemEncomenda(encomenda) {
        return String(encomenda?.origem || "Site").trim() || "Site";
    }

    function podeEmitirFaturaMoloni(encomenda) {
        if (encomenda?.moloni_document_id) return false;
        return true;
    }

    function deveEmitirFaturaMoloniAutomaticamente(encomenda) {
        if (!podeEmitirFaturaMoloni(encomenda)) return false;
        return !encomendaFaturaMoloniOpcional(encomenda);
    }

    function criarModalDecisaoEncomenda(opcoes = {}) {
        return new Promise((resolve) => {
            const existente = document.getElementById("admin-fatura-confirmacao");
            if (existente) existente.remove();

            const fundo = criarElemento("div", "admin-fatura-confirmacao");
            fundo.id = "admin-fatura-confirmacao";
            fundo.setAttribute("role", "dialog");
            fundo.setAttribute("aria-modal", "true");

            const caixa = criarElemento("div", "admin-fatura-confirmacao-caixa");
            if (opcoes.titulo) {
                const titulo = criarElemento("h3", "admin-fatura-confirmacao-titulo", opcoes.titulo);
                // Plataforma com a mesma etiqueta colorida da lista de encomendas (Wallapop, Todocoleccion, ...).
                if (opcoes.tituloOrigem) {
                    titulo.append(" ", criarElemento("span", `admin-encomenda-modal-titulo-origem${obterClassePlataforma(opcoes.tituloOrigem)}`, opcoes.tituloOrigem));
                    if (opcoes.tituloSufixo) titulo.append(opcoes.tituloSufixo);
                }
                caixa.appendChild(titulo);
            }
            (opcoes.mensagens || []).forEach(mensagem => {
                caixa.appendChild(criarElemento("p", "admin-fatura-confirmacao-texto", mensagem));
            });
            const acoes = criarElemento("div", "admin-fatura-confirmacao-acoes");

            const fechar = (valor) => {
                document.removeEventListener("keydown", aoTecla);
                fundo.remove();
                resolve(valor);
            };
            const aoTecla = (evento) => {
                if (evento.key === "Escape") {
                    evento.preventDefault();
                    fechar(opcoes.valorCancelar ?? null);
                }
            };

            (opcoes.botoes || []).forEach(definicao => {
                const botao = criarElemento("button", definicao.classe || "wallapop-botao", definicao.texto);
                botao.type = "button";
                botao.addEventListener("click", () => fechar(definicao.valor));
                acoes.appendChild(botao);
                if (definicao.foco) {
                    window.setTimeout(() => botao.focus(), 0);
                }
            });
            fundo.addEventListener("click", (evento) => {
                if (evento.target === fundo) fechar(opcoes.valorCancelar ?? null);
            });
            document.addEventListener("keydown", aoTecla);

            caixa.appendChild(acoes);
            fundo.appendChild(caixa);
            document.body.appendChild(fundo);
        });
    }

    function pedirConfirmacaoFatura(mensagem) {
        return criarModalDecisaoEncomenda({
            mensagens: [mensagem],
            valorCancelar: false,
            botoes: [
                { texto: "Mais tarde", valor: false, classe: "wallapop-botao" },
                { texto: "Emitir agora", valor: true, classe: "wallapop-botao admin-encomenda-recibo-moloni", foco: true }
            ]
        });
    }

    function pedirConclusaoEncomenda(encomenda) {
        const codigo = encomenda.codigo_encomenda || "";
        const origem = rotuloOrigemEncomenda(encomenda);
        const mensagens = [
            "Os anexos serão mantidos e eliminados automaticamente após 2 meses. As notas internas serão mantidas."
        ];
        const botoes = [
            { texto: "Fechar", valor: null, classe: "wallapop-botao admin-fatura-confirmacao-cancelar", foco: true }
        ];
        if (podeEmitirFaturaMoloni(encomenda)) {
            mensagens.push("Pode emitir a fatura-recibo no Moloni agora ou deixar para mais tarde.");
            mensagens.push("Se emitir agora, a data de emissão é a de hoje e o pagamento fica com a data real.");
            botoes.push(
                { texto: "Recibo mais tarde", valor: "mais_tarde", classe: "wallapop-botao" },
                { texto: "Concluir e emitir recibo", valor: "emitir", classe: "wallapop-botao admin-encomenda-recibo-moloni" }
            );
        } else {
            mensagens.push("Esta encomenda já não tem recibo Moloni pendente.");
            botoes.push({ texto: "Concluir encomenda", valor: "concluir", classe: "wallapop-botao wallapop-botao-destaque" });
        }
        return criarModalDecisaoEncomenda({
            titulo: `Concluir encomenda ${codigo}`,
            tituloOrigem: origem,
            tituloSufixo: "?",
            mensagens,
            valorCancelar: null,
            botoes
        });
    }

    function pedirEmissaoFaturaMoloni(encomenda) {
        const codigo = encomenda.codigo_encomenda || "";
        return pedirConfirmacaoFatura(
            `Encomenda ${rotuloOrigemFatura(encomenda)} ${codigo}: emitir fatura-recibo Moloni?`
        );
    }

    async function emitirFaturaMoloni(encomenda, opcoes = {}) {
        const forcarEmissao = Boolean(opcoes.forcarEmissao);
        if (!podeEmitirFaturaMoloni(encomenda)) return null;
        if (encomendaFaturaMoloniOpcional(encomenda) && !forcarEmissao) return null;

        const { data: { session } } = await obterClient().auth.getSession();
        if (!session?.access_token) {
            throw new Error("Sessao invalida para emitir fatura.");
        }

        const resposta = await fetch(`${SUPABASE_FUNCTIONS_URL}/functions/v1/emitir-fatura-moloni`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${session.access_token}`
            },
            body: JSON.stringify({
                encomenda_id: String(encomenda.id),
                forcar_olx: forcarEmissao,
                forcar_emissao: forcarEmissao
            })
        });
        const resultado = await resposta.json().catch(() => ({}));

        if (resultado?.ignorada) return null;
        if (!resposta.ok || !resultado?.sucesso) {
            throw new Error(resultado?.error || "Nao foi possivel emitir a fatura no Moloni.");
        }

        encomenda.moloni_document_id = resultado.document_id;
        encomenda.moloni_fatura_numero = resultado.numero ?? encomenda.moloni_fatura_numero;
        sincronizarEncomendaNaLista(encomenda, {
            moloni_document_id: encomenda.moloni_document_id,
            moloni_fatura_numero: encomenda.moloni_fatura_numero
        });
        return resultado;
    }

    function emitirFaturaMoloniEmSegundoPlano(encomenda, opcoes = {}) {
        const codigo = encomenda.codigo_encomenda || "";
        setTimeout(async () => {
            hooks.definirStatus(`A emitir fatura-recibo Moloni para ${codigo}...`, "processando");
            try {
                if (!encomenda.data_pagamento) {
                    try {
                        const agora = new Date().toISOString();
                        const dataAtualizada = await atualizarDataPagamento(encomenda, agora);
                        encomenda.data_pagamento = dataAtualizada?.data_pagamento || agora;
                        sincronizarEncomendaNaLista(encomenda, { data_pagamento: encomenda.data_pagamento });
                    } catch (erroData) {
                        console.warn("Nao foi possivel gravar data de pagamento antes da fatura.", erroData);
                    }
                }

                const fatura = await emitirFaturaMoloni(encomenda, opcoes);
                if (fatura?.sucesso) {
                    const numeroFatura = fatura.numero && String(fatura.numero) !== "0"
                        ? ` n. ${fatura.numero}`
                        : " (rascunho)";
                    hooks.definirStatus(`Fatura-recibo Moloni${numeroFatura} criada para ${codigo}.`);
                } else {
                    hooks.definirStatus(`Moloni não emitiu documento para ${codigo}.`, true);
                }
            } catch (erroFatura) {
                hooks.definirStatus(`Fatura-recibo Moloni não emitida para ${codigo}: ${erroFatura.message || "erro desconhecido"}.`, true);
            } finally {
                atualizarListaAposAlteracaoEncomenda();
            }
        }, 0);
    }

    function criarBotaoEmitirFaturaMoloni(encomenda) {
        if (estadoNormalizado(encomenda.estado) !== "Concluído" || !podeEmitirFaturaMoloni(encomenda)) return null;
        const botao = criarElemento("button", "wallapop-botao admin-encomenda-recibo-moloni", "Recibo");
        botao.type = "button";
        botao.addEventListener("click", async evento => {
            evento.stopPropagation();
            const codigo = encomenda.codigo_encomenda || "";
            if (!(await mostrarConfirmacaoSite(`Emitir fatura-recibo Moloni para a encomenda ${codigo}?`, {
                titulo: "Recibo Moloni",
                textoConfirmar: "Emitir recibo",
                textoCancelar: "Fechar"
            }))) return;
            botao.disabled = true;
            hooks.definirStatus(`A emitir fatura-recibo Moloni para ${codigo}...`, "processando");
            try {
                const fatura = await emitirFaturaMoloni(encomenda, { forcarEmissao: true });
                if (fatura?.sucesso) {
                    const numeroFatura = fatura.numero && String(fatura.numero) !== "0"
                        ? ` n. ${fatura.numero}`
                        : " (rascunho)";
                    botao.textContent = "Recibo OK";
                    hooks.definirStatus(`Fatura-recibo Moloni${numeroFatura} criada para ${codigo}.`);
                } else {
                    botao.disabled = false;
                    hooks.definirStatus(`Moloni não emitiu documento para ${codigo}.`, true);
                }
            } catch (error) {
                botao.disabled = false;
                hooks.definirStatus(`Erro ao emitir recibo para ${codigo}: ${detalheErro(error)}`, true);
            }
        });
        return botao;
    }

    async function atualizarEstado(encomenda, estado, select, opcoes = {}) {
        const estadoAnterior = estadoNormalizado(encomenda.estado);
        const atualizarDataPagamentoFlag = deveAtualizarDataPagamento(estadoAnterior, estado);
        const dataPagamentoIso = atualizarDataPagamentoFlag ? new Date().toISOString() : null;
        let reporStock = true;

        // Concluir com Penúltimo/Último ainda por verificar: avisa antes.
        if (estado === "Concluído" && estadoAnterior !== "Concluído" && !encomenda.stock_verificado_em) {
            const marcadas = { penultimo: [], ultimo: [] };
            obterProdutos(encomenda).forEach((item, indice) => {
                const marcacao = obterMarcacaoOrdemItem(encomenda, item, indice);
                if (marcadas[marcacao]) marcadas[marcacao].push(String(item?.nome || "Figura").trim());
            });
            if (marcadas.penultimo.length || marcadas.ultimo.length) {
                const linhas = [];
                if (marcadas.penultimo.length) linhas.push(`Penúltimo: ${marcadas.penultimo.join(", ")}`);
                if (marcadas.ultimo.length) linhas.push(`Último: ${marcadas.ultimo.join(", ")}`);
                const continuar = await mostrarConfirmacaoSite(
                    `O stock desta encomenda ainda não foi verificado.\n\n${linhas.join("\n")}\n\nConcluir mesmo assim?`,
                    { titulo: "Stock por verificar", textoConfirmar: "Concluir", textoCancelar: "Fechar" }
                );
                if (!continuar) {
                    select.value = estadoAnterior;
                    return;
                }
            }
        }

        if (estado === "Concluído" && estadoAnterior !== "Concluído" && opcoes.semConfirmacaoConclusao !== true) {
            const escolhaConclusao = await pedirConclusaoEncomenda(encomenda);
            if (!escolhaConclusao) {
                select.value = estadoAnterior;
                return;
            }
            if (escolhaConclusao === "emitir") {
                opcoes.emitirFaturaMoloni = true;
                opcoes.forcarEmissaoFatura = true;
            } else if (escolhaConclusao === "mais_tarde") {
                opcoes.emitirFaturaMoloni = false;
                opcoes.naoPerguntarFaturaMoloni = true;
            }
        }

        // Recuar no fluxo (ex.: Pago -> A aguardar pagamento) pede confirmacao
        const indiceAnteriorFluxo = ESTADOS_ENCOMENDA.indexOf(estadoAnterior);
        const indiceNovoFluxo = ESTADOS_ENCOMENDA.indexOf(estado);
        const recuaNoFluxo = !estadoRepostoNormalizado(estadoAnterior)
            && !estadoRepostoNormalizado(estado)
            && indiceAnteriorFluxo >= 0 && indiceNovoFluxo >= 0
            && indiceNovoFluxo < indiceAnteriorFluxo;
        if (recuaNoFluxo) {
            const codigoRecuo = encomenda.codigo_encomenda || "";
            const confirmouRecuo = await mostrarConfirmacaoSite(
                `Mudar a encomenda ${codigoRecuo} de «${estadoAnterior}» para «${estado}»?`,
                { titulo: "Voltar a um estado anterior", textoConfirmar: "Mudar", textoCancelar: "Fechar" }
            );
            if (!confirmouRecuo) {
                select.value = estadoAnterior;
                return;
            }
        }

        if (estadoRepostoNormalizado(estadoAnterior) && !estadoRepostoNormalizado(estado)) {
            const codigo = encomenda.codigo_encomenda || "";
            let mensagemRecuperacao = `Recuperar a encomenda ${codigo} para o estado «${estado}»?`;
            if (encomenda.stock_reposto) {
                mensagemRecuperacao += "\n\nO stock dos produtos será novamente reduzido.";
            }
            if (!(await mostrarConfirmacaoSite(mensagemRecuperacao, {
                titulo: "Recuperar encomenda",
                textoConfirmar: "Recuperar",
                textoCancelar: "Fechar"
            }))) {
                select.value = estadoAnterior;
                return;
            }
        }

        if (estadoRepostoNormalizado(estado)) {
            const codigo = encomenda.codigo_encomenda || "";
            const mensagemCancelamento = encomenda.stock_reposto
                ? `${estado} novamente a encomenda ${codigo}?`
                : estado === "Devolvido"
                    ? `Marcar a encomenda ${codigo} como devolvida e repor automaticamente o stock dos produtos?\n\nConfirme apenas quando já recebeu a devolução e verificou as figuras.`
                    : `Cancelar a encomenda ${codigo} e repor automaticamente o stock dos produtos?`;
            if (!(await mostrarConfirmacaoSite(mensagemCancelamento, {
                titulo: estado === "Devolvido" ? "Marcar devolvida" : "Cancelar encomenda",
                textoConfirmar: estado === "Devolvido" ? "Marcar devolvida" : "Cancelar encomenda",
                textoCancelar: "Voltar"
            }))) {
                select.value = estadoAnterior;
                return;
            }
        }

        if (estado === "Pago" && estadoAnterior !== "Pago") {
            const codigo = encomenda.codigo_encomenda || "";
            const origem = encomenda.origem || "Site";
            if (!(await mostrarConfirmacaoSite(`Marcar a encomenda ${codigo} (${origem}) como Pago?`, {
                titulo: "Marcar como pago",
                textoConfirmar: "Marcar pago",
                textoCancelar: "Fechar"
            }))) {
                select.value = estadoAnterior;
                return;
            }
        }

        let codigoSeguimentoPendente = null;

        // Envios com seguimento: pede o código antes de passar a Enviado/Concluído.
        // Todocoleccion: sem ele o lote não fica marcado como enviado no TC nem o comprador recebe o seguimento.
        // Wallapop e Vinted: o envio é tratado pela plataforma (não pede).
        const origemEncomenda = String(encomenda.origem || "");
        const ehTodocoleccion = origemEncomenda === "Todocoleccion";
        const metodoComSeguimento = ["ctt_registado", "inpost_registado", "ctt_azul_internacional"]
            .includes(normalizarTextoEnvio(encomenda.metodo_envio).replace(/\s+/g, "_"));
        if (
            (ehTodocoleccion || (metodoComSeguimento && !["Wallapop", "Vinted"].includes(origemEncomenda)))
            && (estado === "Enviado" || estado === "Concluído")
            && estadoAnterior !== estado
            && !String(encomenda.codigo_seguimento || "").trim()
            && mostrarCampoSeguimento(encomenda)
        ) {
            const codigoEncomenda = encomenda.codigo_encomenda || encomenda.id || "";
            const resposta = await pedirTextoSite(
                `Encomenda ${codigoEncomenda} (${origemEncomenda || "Site"}) · ${obterRotuloEnvioRegistado(encomenda)}\n`
                + (ehTodocoleccion
                    ? "Indique o código de seguimento. Sem ele, a venda não fica marcada como enviada no Todocoleccion e o comprador não recebe o número de seguimento."
                    : "Indique o código de seguimento deste envio."),
                "",
                { titulo: "Falta o código de seguimento", textoConfirmar: "Gravar", textoCancelar: "Fechar" }
            );
            if (resposta === null) {
                select.value = estadoAnterior;
                return;
            }
            const codigo = String(resposta).trim();
            if (codigo) {
                codigoSeguimentoPendente = codigo;
            } else if (!(await mostrarConfirmacaoSite(
                `Mudar a encomenda ${codigoEncomenda} para «${estado}» sem código de seguimento?`
                + (ehTodocoleccion ? "\n\nNo Todocoleccion continuará por marcar como enviada." : ""),
                { titulo: "Sem código de seguimento", textoConfirmar: "Mudar sem código", textoCancelar: "Voltar" }
            ))) {
                select.value = estadoAnterior;
                return;
            }
        }

        select.disabled = true;
        hooks.definirStatus("A atualizar o estado...");
        try {
            let data = null;
            let error = null;

            if (estadoRepostoNormalizado(estado)) {
                ({ data, error } = await obterClient().rpc("cancelar_encomenda_plataforma_admin", {
                    p_encomenda_id: String(encomenda.id),
                    p_repor_stock: reporStock
                }));
                if (!error && estado === "Devolvido") {
                    try {
                        const dataAtualizada = await atualizarEstadoDireto(encomenda, "Devolvido", null);
                        data = {
                            ...(data || {}),
                            sucesso: true,
                            estado: "Devolvido",
                            created_at: dataAtualizada?.created_at || data?.created_at,
                            stock_reposto: true
                        };
                    } catch (erroEstado) {
                        error = erroEstado;
                    }
                }
            } else if (estadoRepostoNormalizado(estadoAnterior)) {
                if (estadoAnterior === "Devolvido") {
                    await atualizarEstadoDireto(encomenda, "Cancelado", null);
                }
                ({ data, error } = await obterClient().rpc("recuperar_encomenda_admin", {
                    p_encomenda_id: String(encomenda.id),
                    p_estado: estado,
                    p_permitir_stock_negativo: false
                }));

                if (
                    !error
                    && data?.sucesso === false
                    && Array.isArray(data.produtos_sem_stock)
                    && data.produtos_sem_stock.length
                ) {
                    if (!(await confirmarRecuperacaoStockNegativo(data.produtos_sem_stock))) {
                        select.value = estadoAnterior;
                        hooks.definirStatus("Recuperação cancelada: stock insuficiente.");
                        return;
                    }
                    ({ data, error } = await obterClient().rpc("recuperar_encomenda_admin", {
                        p_encomenda_id: String(encomenda.id),
                        p_estado: estado,
                        p_permitir_stock_negativo: true
                    }));
                }

                if (!error && dataPagamentoIso) {
                    try {
                        const dataAtualizada = await atualizarDataPagamento(encomenda, dataPagamentoIso);
                        data = {
                            ...(data || {}),
                            data_pagamento: dataAtualizada?.data_pagamento || dataPagamentoIso
                        };
                    } catch (erroData) {
                        console.warn("Nao foi possivel atualizar data de pagamento.", erroData);
                        data = { ...(data || {}), data_pagamento: dataPagamentoIso };
                    }
                }
            } else {
                let respostaRpc;
                try {
                    respostaRpc = await obterClient().rpc("atualizar_estado_encomenda_admin", {
                        p_encomenda_id: String(encomenda.id),
                        p_estado: estado
                    });
                } catch (erroRede) {
                    respostaRpc = { data: null, error: erroRede };
                }
                data = respostaRpc.data;
                error = respostaRpc.error;

                if (error) {
                    try {
                        const dataAtualizada = await atualizarEstadoDireto(encomenda, estado, dataPagamentoIso);
                        data = {
                            sucesso: true,
                            estado,
                            created_at: dataAtualizada?.created_at,
                            data_pagamento: dataAtualizada?.data_pagamento || dataPagamentoIso
                        };
                        error = null;
                    } catch (erroFallback) {
                        throw new Error(
                            `RPC: ${detalheErro(respostaRpc.error)}. Atualização direta: ${detalheErro(erroFallback)}`
                        );
                    }
                } else if (dataPagamentoIso) {
                    try {
                        const dataAtualizada = await atualizarDataPagamento(encomenda, dataPagamentoIso);
                        data = {
                            ...(data || {}),
                            data_pagamento: dataAtualizada?.data_pagamento || dataPagamentoIso
                        };
                    } catch (erroData) {
                        console.warn("Nao foi possivel atualizar data de pagamento.", erroData);
                        data = { ...(data || {}), data_pagamento: dataPagamentoIso };
                    }
                }
            }
            if (error) throw error;
            if (data?.sucesso === false) throw new Error(data.erro || "Não foi possível atualizar.");

            if (codigoSeguimentoPendente) {
                const guardado = await guardarCodigoSeguimento(encomenda, codigoSeguimentoPendente);
                encomenda.codigo_seguimento = guardado?.codigo_seguimento || codigoSeguimentoPendente;
            }

            encomenda.estado = estado;
            if (data?.created_at) encomenda.created_at = data.created_at;
            if (data?.data_pagamento) encomenda.data_pagamento = data.data_pagamento;
            else if (dataPagamentoIso) encomenda.data_pagamento = dataPagamentoIso;
            if (typeof data?.stock_reposto === "boolean") encomenda.stock_reposto = data.stock_reposto;
            else if (data?.stock_reposto) encomenda.stock_reposto = true;
            sincronizarEncomendaNaLista(encomenda, {
                estado,
                created_at: encomenda.created_at,
                data_pagamento: encomenda.data_pagamento,
                stock_reposto: encomenda.stock_reposto,
                codigo_seguimento: encomenda.codigo_seguimento
            });
            select.dataset.estadoAtual = estado;
            atualizarListaAposAlteracaoEncomenda();
            let emitirFaturaDepois = false;
            let forcarEmissaoFatura = false;
            if (estado === "Concluído" && estadoAnterior !== "Concluído" && podeEmitirFaturaMoloni(encomenda)) {
                let emitirFatura = null;
                if (opcoes.emitirFaturaMoloni === true) {
                    emitirFatura = true;
                } else if (opcoes.emitirFaturaMoloni === false) {
                    emitirFatura = false;
                } else {
                    emitirFatura = deveEmitirFaturaMoloniAutomaticamente(encomenda);
                }
                if (!emitirFatura && encomendaFaturaMoloniOpcional(encomenda) && opcoes.naoPerguntarFaturaMoloni !== true) {
                    emitirFatura = await pedirEmissaoFaturaMoloni(encomenda);
                }
                if (emitirFatura) {
                    emitirFaturaDepois = true;
                    forcarEmissaoFatura = opcoes.forcarEmissaoFatura === true || encomendaFaturaMoloniOpcional(encomenda);
                }
            }
            const reposicao = estadoRepostoNormalizado(estado) && data?.stock_reposto_agora ? " Stock reposto." : "";
            const recuperacao = estadoRepostoNormalizado(estadoAnterior) && !estadoRepostoNormalizado(estado)
                ? (data?.stock_reduzido ? " Stock reduzido novamente." : " Encomenda recuperada.")
                : "";
            const seguimento = codigoSeguimentoPendente
                ? ` Seguimento: ${encomenda.codigo_seguimento}.`
                : "";
            hooks.definirStatus(
                `Estado da encomenda ${encomenda.codigo_encomenda || ""} atualizado.${reposicao}${recuperacao}${seguimento}`
            );
            if (typeof opcoes.fecharAoAlterarEstado === "function") {
                opcoes.fecharAoAlterarEstado(encomenda);
            } else if (estado === "Concluído" && typeof opcoes.fecharAoConcluir === "function") {
                opcoes.fecharAoConcluir(encomenda);
            } else if (estado === "Pago" && estadoAnterior !== "Pago" && typeof opcoes.fecharAoPagar === "function") {
                opcoes.fecharAoPagar(encomenda);
            }
            if (emitirFaturaDepois) {
                if (opcoes.aguardarFaturaMoloni === true) {
                    hooks.definirStatus(
                        `A emitir fatura-recibo Moloni para ${encomenda.codigo_encomenda || ""}...`,
                        "processando"
                    );
                    const fatura = await emitirFaturaMoloni(encomenda, { forcarEmissao: forcarEmissaoFatura });
                    if (fatura?.sucesso) {
                        const numeroFatura = fatura.numero && String(fatura.numero) !== "0"
                            ? ` n. ${fatura.numero}`
                            : " (rascunho)";
                        hooks.definirStatus(`Fatura-recibo Moloni${numeroFatura} criada para ${encomenda.codigo_encomenda || ""}.`);
                    }
                } else {
                    emitirFaturaMoloniEmSegundoPlano(encomenda, { forcarEmissao: forcarEmissaoFatura });
                }
            }
            return true;
        } catch (error) {
            select.value = estadoAnterior;
            hooks.definirStatus("Erro ao atualizar estado: " + detalheErro(error), true);
            return false;
        } finally {
            select.disabled = false;
        }
    }

    async function apagarEncomenda(encomenda, botao) {
        const codigo = encomenda.codigo_encomenda || `#${encomenda.id}`;
        if (!estadoRepostoNormalizado(encomenda.estado)) {
            hooks.definirStatus(`Para apagar a encomenda ${codigo}, cancele/devolva primeiro para repor o stock.`, true);
            return;
        }
        if (!encomenda.stock_reposto) {
            hooks.definirStatus(`Não é possível apagar a encomenda ${codigo}: o stock ainda não está marcado como reposto.`, true);
            return;
        }
        if (!(await mostrarConfirmacaoSite(`Apagar definitivamente a encomenda ${codigo}? Esta ação não pode ser desfeita.`, {
            titulo: "Apagar encomenda",
            textoConfirmar: "Apagar",
            textoCancelar: "Fechar"
        }))) return;

        botao.disabled = true;
        hooks.definirStatus("A apagar encomenda...");
        try {
            try {
                await apagarAnexos(encomenda);
            } catch (erroAnexos) {
                console.warn("Nao foi possivel eliminar anexos antes de apagar a encomenda.", erroAnexos);
            }

            const { data, error } = await obterClient().rpc("apagar_encomenda_admin", {
                p_encomenda_id: String(encomenda.id)
            });
            if (error || data?.sucesso === false) {
                throw error || new Error(data?.erro || "Erro ao apagar encomenda");
            }

            const lista = hooks.obterLista().filter(item => String(item.id) !== String(encomenda.id));
            hooks.definirLista(lista);
            atualizarListaAposAlteracaoEncomenda();
            hooks.onEncomendaApagada(encomenda);
            hooks.definirStatus(`Encomenda ${codigo} apagada.`);
        } catch (error) {
            botao.disabled = false;
            hooks.definirStatus("Erro ao apagar encomenda: " + detalheErro(error), true);
        }
    }

    function criarLinhaDetalhe(rotulo, valor) {
        const linha = criarElemento("div", "admin-encomenda-detalhe-linha");
        linha.append(
            criarElemento("strong", "", rotulo),
            criarElemento("span", "", valor || "—")
        );
        return linha;
    }

    // Wallapop: link para a página do envio (onde se imprime a etiqueta), guardado pela automação dos emails.
    function acrescentarLinkEnvioWallapop(linha, encomenda) {
        if (origemEncomenda(encomenda) !== "wallapop" || !encomenda?.id) return;
        const valor = linha.querySelector("span");
        if (!valor) return;
        obterClient().rpc("obter_link_envio_wallapop_admin", { p_encomenda_id: Number(encomenda.id) })
            .then(({ data, error }) => {
                if (error || typeof data !== "string" || !/^https:\/\/www\.wallapop\.com\/delivery\/timeline\?/.test(data)) return;
                if (!linha.isConnected || linha.querySelector(".admin-encomenda-envio-wallapop-link")) return;
                const link = criarElemento("a", "admin-encomenda-envio-wallapop-link", "Abrir envio ↗");
                link.href = data;
                link.target = "_blank";
                link.rel = "noopener noreferrer";
                link.title = "Abrir a página do envio no Wallapop (para imprimir a etiqueta)";
                link.addEventListener("click", evento => evento.stopPropagation());
                valor.append(" ", link);
            })
            .catch(() => {});
    }

    function criarLinhaDetalheMorada(encomenda) {
        const linha = criarElemento("div", "admin-encomenda-detalhe-linha admin-encomenda-detalhe-linha-morada");
        linha.appendChild(criarElemento("strong", "", "Morada"));
        const formatar = window.MoradaFormato;
        if (formatar?.criarBlocoMorada) {
            linha.appendChild(formatar.criarBlocoMorada(formatar.formatarLinhasMorada(encomenda), criarElemento));
        } else {
            const morada = [encomenda.morada_cliente, encomenda.cp_cliente, encomenda.cidade_cliente, encomenda.pais_cliente]
                .filter(Boolean).join(", ");
            linha.appendChild(criarElemento("span", "", morada || "—"));
        }
        return linha;
    }

    function ligarAlturaNotasComInfo(card, grupoInfo, controloNotas, colunaAcoes) {
        const textarea = controloNotas?.elemento?.querySelector("textarea");
        if (!grupoInfo || !textarea) return;

        const ajustar = () => {
            // Telemovel: as notas ficam com a altura do proprio texto
            if (window.matchMedia && window.matchMedia("(max-width: 700px)").matches) {
                textarea.style.minHeight = "";
                textarea.style.height = "auto";
                textarea.style.height = `${textarea.scrollHeight + 2}px`;
                if (colunaAcoes) {
                    colunaAcoes.style.height = "";
                    colunaAcoes.style.maxHeight = "";
                }
                return;
            }
            const altura = Math.round(grupoInfo.offsetHeight);
            if (altura > 0) {
                textarea.style.height = `${altura}px`;
                textarea.style.minHeight = `${altura}px`;
                if (colunaAcoes) {
                    colunaAcoes.style.height = `${altura}px`;
                    colunaAcoes.style.maxHeight = `${altura}px`;
                }
            }
        };

        requestAnimationFrame(() => requestAnimationFrame(ajustar));

        if (typeof ResizeObserver !== "undefined") {
            const observador = new ResizeObserver(ajustar);
            observador.observe(grupoInfo);
            card._limparAlturaNotas = () => observador.disconnect();
        } else {
            window.addEventListener("resize", ajustar);
            card._limparAlturaNotas = () => window.removeEventListener("resize", ajustar);
        }

        card._ajustarAlturaNotas = ajustar;
    }

    function criarCardEncomenda(encomenda, opcoes = {}) {
        const modoModal = opcoes.modoModal === true;
        const ocultarCliente = opcoes.ocultarCliente === true;
        const card = criarElemento(
            "article",
            `admin-encomenda-card${encomenda.prioritaria ? " prioritaria" : ""}${modoModal ? " admin-encomenda-card-modal" : ""}`
        );
        card.dataset.encomendaId = String(encomenda.id);

        let statusGravacao = null;
        let temporizadorStatusGravacao = null;

        const cabecalho = criarElemento("div", "admin-encomenda-cabecalho");
        if (!modoModal) {
            cabecalho.tabIndex = 0;
            cabecalho.setAttribute("role", "button");
        } else {
            cabecalho.classList.add("admin-encomenda-cabecalho-fixo");
        }

        const linha = criarElemento("div", "admin-encomenda-linha");
        linha.append(
            criarElemento("strong", "admin-encomenda-codigo", encomenda.codigo_encomenda || `#${encomenda.id}`),
            criarElemento("span", "admin-encomenda-data", formatarData(dataExibidaEncomenda(encomenda))),
            criarElemento("span", `admin-encomenda-origem${obterClassePlataforma(encomenda.origem)}`, encomenda.origem || "Site")
        );

        if (!ocultarCliente) {
            const nomeTitulo = obterNomeTituloEncomenda(encomenda) || "Cliente sem nome";
            const abrirCliente = criarElemento("button", "admin-encomenda-cliente-link", nomeTitulo);
            abrirCliente.type = "button";
            abrirCliente.title = "Abrir ficha do cliente";
            abrirCliente.addEventListener("click", evento => {
                evento.stopPropagation();
                if (typeof opcoes.abrirCliente === "function") opcoes.abrirCliente(encomenda);
            });
            abrirCliente.addEventListener("keydown", evento => evento.stopPropagation());
            linha.appendChild(abrirCliente);
        } else {
            linha.appendChild(criarElemento("span", "admin-encomenda-cliente-link admin-encomenda-cliente-texto", obterNomeTituloEncomenda(encomenda) || "Cliente sem nome"));
        }

        linha.appendChild(criarElemento("strong", "admin-encomenda-valor-linha", formatarEuro(encomenda.total)));

        if (!modoModal) {
            linha.appendChild(criarElemento(
                "span",
                `estado-encomenda estado-${normalizar(estadoNormalizado(encomenda.estado)).replace(/\s+/g, "-")}`,
                estadoNormalizado(encomenda.estado)
            ));

            const anexosContagem = criarElemento(
                "span",
                `admin-encomenda-anexos-contagem${Number(encomenda.num_anexos) === 0 ? " sem-anexos" : ""}${anexosObrigatoriosEmFalta(encomenda, encomenda.num_anexos) ? " anexos-obrigatorios-falta" : ""}`,
                formatarTextoContagemAnexos(encomenda.num_anexos)
            );
            anexosContagem.dataset.encomendaId = String(encomenda.id);
            anexosContagem.title = formatarTextoContagemAnexos(encomenda.num_anexos);
            // Depois dos anexos: estado da verificação de stock (Em preparação / Enviado).
            const estadoLinha = estadoNormalizado(encomenda.estado);
            if (estadoLinha === "Em preparação" || estadoLinha === "Enviado") {
                const temMarcacoes = obterProdutos(encomenda)
                    .some((item, indice) => Boolean(obterMarcacaoOrdemItem(encomenda, item, indice)));
                const verificado = Boolean(encomenda.stock_verificado_em) || !temMarcacoes;
                const grupo = criarElemento("span", "admin-encomenda-anexos-stock");
                grupo.append(
                    anexosContagem,
                    criarElemento(
                        "span",
                        `admin-encomenda-stock-estado ${verificado ? "verificado" : "por-verificar"}`,
                        verificado ? "Stock verificado" : "Stock por verificar"
                    )
                );
                linha.appendChild(grupo);
            } else {
                linha.appendChild(anexosContagem);
            }
        }

        if (estadoNormalizado(encomenda.estado) === "Pago") {
            const prioridade = criarElemento("label", "admin-encomenda-prioridade");
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.checked = Boolean(encomenda.prioritaria);
            checkbox.addEventListener("click", evento => evento.stopPropagation());
            checkbox.addEventListener("keydown", evento => evento.stopPropagation());
            checkbox.addEventListener("change", () => atualizarPrioridade(encomenda, checkbox.checked, checkbox));
            prioridade.addEventListener("click", evento => evento.stopPropagation());
            prioridade.append(checkbox, criarElemento("span", "", "Prioritária"));
            if (!modoModal && aguardaRespostaComprador(encomenda)) {
                const grupoPrioridade = criarElemento("span", "admin-encomenda-prioridade-com-aguarda");
                grupoPrioridade.append(prioridade, criarSeloAguardaResposta());
                linha.appendChild(grupoPrioridade);
            } else {
                linha.appendChild(prioridade);
            }
        } else if (!modoModal && aguardaRespostaComprador(encomenda)) {
            linha.appendChild(criarSeloAguardaResposta());
        } else {
            linha.appendChild(criarElemento("span", "admin-encomenda-prioridade-vazia", ""));
        }

        statusGravacao = criarElemento(
            "span",
            `admin-encomenda-gravar-status ${modoModal ? "admin-encomenda-gravar-status-modal" : "admin-encomenda-gravar-status-cabecalho"}`
        );
        statusGravacao.setAttribute("aria-live", "polite");
        if (!modoModal) linha.appendChild(statusGravacao);

        cabecalho.append(linha);
        if (!modoModal) cabecalho.appendChild(criarElemento("span", "admin-encomenda-seta", "▾"));

        const detalhes = criarElemento("div", "admin-encomenda-detalhes");
        detalhes.hidden = false;
        let gestaoEncomenda = null;
        let controloNotas = null;
        let controloSeguimento = null;
        let gravarTudo = null;

        function temAlteracoesPendentes() {
            return Boolean(
                controloNotas?.temAlteracoesPendentes?.()
                || controloSeguimento?.temAlteracao?.()
                || gestaoEncomenda?.temAnexosPendentes?.()
            );
        }

        function reverterAlteracoesPendentes() {
            gestaoEncomenda?.reverterAnexos?.();
            controloSeguimento?.reverter?.();
        }

        function mostrarStatusGravacao(mensagem, tipo = "sucesso") {
            const tipoAviso = tipo === true ? "erro" : tipo;
            if (typeof window.mostrarAvisoFlutuante === "function") {
                // Aviso flutuante partilhado (em cima ao centro, por cima dos modais)
                const textos = { Gravado: "Encomenda gravada.", "A gravar": "A gravar...", Erro: "Erro ao gravar a encomenda." };
                const texto = textos[mensagem] || mensagem;
                window.clearTimeout(temporizadorStatusGravacao);
                if (statusGravacao) {
                    statusGravacao.textContent = "";
                    statusGravacao.classList.remove("sucesso", "erro", "processando");
                }
                window.mostrarAvisoFlutuante(texto, tipoAviso === "processando" ? "em-curso" : (tipoAviso === "erro" ? "erro" : "sucesso"));
                return;
            }
            if (!statusGravacao) return;
            window.clearTimeout(temporizadorStatusGravacao);
            statusGravacao.textContent = mensagem;
            statusGravacao.classList.remove("sucesso", "erro", "processando");
            statusGravacao.classList.add(tipo === true ? "erro" : tipo);
            if (tipo !== "processando") {
                temporizadorStatusGravacao = window.setTimeout(() => {
                    statusGravacao.textContent = "";
                    statusGravacao.classList.remove("sucesso", "erro", "processando");
                }, 4500);
            }
        }

        async function gravarAlteracoesPendentes() {
            if (!temAlteracoesPendentes()) {
                mostrarStatusGravacao("Gravado");
                return true;
            }
            if (gravarTudo) gravarTudo.disabled = true;
            mostrarStatusGravacao("A gravar", "processando");
            let ok = true;

            if (controloNotas?.temAlteracoesPendentes?.()) {
                ok = (await controloNotas.guardar()) && ok;
            }
            if (ok && controloSeguimento?.temAlteracao?.()) {
                ok = (await controloSeguimento.guardar()) && ok;
            }
            if (ok && gestaoEncomenda?.temAnexosPendentes?.()) {
                ok = (await gestaoEncomenda.enviarAnexosPendentes()) && ok;
            }
            if (!ok) {
                hooks.definirStatus("Algumas alterações não foram gravadas.", true);
                mostrarStatusGravacao("Erro", "erro");
            } else {
                mostrarStatusGravacao("Gravado");
            }
            if (gravarTudo) gravarTudo.disabled = false;
            return ok;
        }

        async function prepararSaidaEncomenda() {
            await controloNotas?.gravarAoSair?.();
            await controloSeguimento?.gravarAoSair?.();
            reverterAlteracoesPendentes();
        }

        if (!modoModal) {
            detalhes.hidden = true;
            card.classList.remove("aberta");
            const alternarDetalhes = async () => {
                if (typeof opcoes.abrirEncomenda === "function") {
                    opcoes.abrirEncomenda(encomenda);
                    return;
                }
                if (!detalhes.hidden) {
                    await prepararSaidaEncomenda();
                }
                detalhes.hidden = !detalhes.hidden;
                card.classList.toggle("aberta", !detalhes.hidden);
                if (!detalhes.hidden) {
                    gestaoEncomenda?.carregarAnexos?.();
                    card._ajustarAlturaNotas?.();
                }
            };
            cabecalho.addEventListener("click", alternarDetalhes);
            cabecalho.addEventListener("keydown", evento => {
                if (evento.key !== "Enter" && evento.key !== " ") return;
                evento.preventDefault();
                alternarDetalhes();
            });
        }

        const dados = criarElemento("div", "admin-encomenda-dados");
        const colunaCliente = criarElemento("div", "admin-encomenda-dados-coluna admin-encomenda-dados-cliente");
        const colunaContacto = criarElemento("div", "admin-encomenda-dados-coluna admin-encomenda-dados-contacto");
        const colunaNotas = criarElemento("div", "admin-encomenda-dados-coluna admin-encomenda-dados-notas");
        const colunaAcoes = criarElemento("div", "admin-encomenda-dados-coluna admin-encomenda-dados-acoes");
        const dadosClienteEncomenda = obterEncomendaComDadosCliente(encomenda);

        colunaCliente.append(
            criarLinhaDetalhe("Nome", dadosClienteEncomenda.nome_cliente),
            criarLinhaDetalheMorada(dadosClienteEncomenda),
            criarLinhaDetalhe("Telemóvel", dadosClienteEncomenda.telefone_cliente)
        );

        const linhaEnvio = criarLinhaDetalhe("Envio", encomenda.metodo_envio_nome || encomenda.metodo_envio);
        colunaContacto.append(
            criarLinhaDetalhe("E-mail", dadosClienteEncomenda.email_cliente),
            linhaEnvio
        );
        acrescentarLinkEnvioWallapop(linhaEnvio, encomenda);
        colunaContacto.appendChild(criarLinhaDetalhe("Pagamento", encomenda.metodo_pagamento));

        if (encomenda.referencia_externa) {
            colunaContacto.appendChild(criarLinhaDetalhe("Referência externa", encomenda.referencia_externa));
        }
        if (encomenda.stock_reposto) {
            const rotuloStockReposto = estadoNormalizado(encomenda.estado) === "Devolvido"
                ? "Reposto após devolução"
                : "Reposto após cancelamento";
            colunaContacto.appendChild(criarLinhaDetalhe("Stock", rotuloStockReposto));
        }
        if (mostrarCampoSeguimento(encomenda)) {
            controloSeguimento = criarLinhaSeguimentoEditavel(encomenda);
            colunaContacto.appendChild(controloSeguimento.elemento);
        }

        const grupoInfo = criarElemento("div", "admin-encomenda-dados-info-grupo");
        grupoInfo.append(colunaCliente, colunaContacto);

        const grupoConteudo = criarElemento("div", "admin-encomenda-dados-conteudo");
        grupoConteudo.append(grupoInfo, colunaNotas);

        controloNotas = criarSecaoNotasInternasEncomenda(encomenda, { compacto: true, semBotao: true });
        const notasComVerificacao = criarElemento("div", "admin-encomenda-notas-com-verificacao");
        notasComVerificacao.append(controloNotas.elemento, criarPainelVerificacaoStock(encomenda).elemento);
        colunaNotas.appendChild(notasComVerificacao);

        gravarTudo = criarElemento("button", "wallapop-botao wallapop-botao-destaque wallapop-botao-guardar admin-encomenda-gravar", "Gravar");
        gravarTudo.type = "button";
        gravarTudo.addEventListener("mousedown", () => {
            controloNotas?.ignorarProximoBlur?.();
            controloSeguimento?.ignorarProximoBlur?.();
        });
        gravarTudo.addEventListener("click", evento => {
            evento.stopPropagation();
            gravarAlteracoesPendentes();
        });
        const origem = normalizar(encomenda.origem);
        const plataformaExterna = ["wallapop", "vinted", "olx", "todocoleccion", "whatsapp"].includes(origem);
        const podeEditar = (plataformaExterna || origemEncomenda(encomenda) === "site")
            && !estadoRepostoNormalizado(encomenda.estado)
            && encomenda.codigo_encomenda;

        gestaoEncomenda = criarGestaoEncomenda(encomenda);

        const botoesAcoes = criarElemento("div", "admin-encomenda-dados-botoes");
        if (podeEditar) {
            const editar = criarElemento("a", "wallapop-botao wallapop-botao-destaque admin-encomenda-editar", "Editar");
            const destinoEditar = new URL("plataforma.html", window.location.href);
            destinoEditar.searchParams.set("editar", encomenda.codigo_encomenda);
            if (opcoes.voltarAoEditar) {
                destinoEditar.searchParams.set("voltar", opcoes.voltarAoEditar);
            }
            editar.href = destinoEditar.pathname + destinoEditar.search;
            editar.addEventListener("click", evento => evento.stopPropagation());
            botoesAcoes.appendChild(editar);
            if (modoModal && plataformaExterna) {
                const exportar = criarElemento("button", "wallapop-botao wallapop-botao-exportar admin-encomenda-exportar", "Exportar");
                exportar.type = "button";
                exportar.title = "Exportar ficheiros da encomenda";
                exportar.addEventListener("click", async evento => {
                    evento.stopPropagation();
                    controloNotas?.ignorarProximoBlur?.();
                    controloSeguimento?.ignorarProximoBlur?.();
                    const notasAtuais = controloNotas?.elemento?.querySelector("textarea")?.value;
                    if (notasAtuais !== undefined) encomenda.notas_internas = notasAtuais;
                    // Imagens: OLX sempre sem total; as outras plataformas (WhatsApp incluído) sempre com total.
                    const incluirTotal = origemExportaImagem(encomenda) && origemEncomenda(encomenda) !== "olx";
                    exportar.disabled = true;
                    try {
                        await exportarEncomendaDireta(encomenda, mostrarStatusGravacao, { incluirTotal });
                    } catch (error) {
                        const mensagem = mensagemErroExportacao(error);
                        mostrarStatusGravacao(mensagem, "erro");
                        hooks.definirStatus(mensagem, true);
                    } finally {
                        exportar.disabled = false;
                    }
                });
                botoesAcoes.appendChild(exportar);
            }
        }
        if (gestaoEncomenda.botaoEscolherAnexos) {
            gestaoEncomenda.botaoEscolherAnexos.classList.add("admin-encomenda-anexos-escolher-acao", "wallapop-botao-exportar");
            if (!modoModal) {
                botoesAcoes.appendChild(gestaoEncomenda.botaoEscolherAnexos);
                gestaoEncomenda.removerCaixaUploadAnexos?.();
            }
        }
        const emitirMoloni = criarBotaoEmitirFaturaMoloni(encomenda);
        if (emitirMoloni) botoesAcoes.appendChild(emitirMoloni);
        if (estadoRepostoNormalizado(encomenda.estado) && encomenda.stock_reposto) {
            const apagar = criarElemento("button", "wallapop-botao admin-encomenda-apagar", "Apagar");
            apagar.type = "button";
            apagar.title = "Apagar definitivamente a encomenda";
            apagar.addEventListener("click", evento => {
                evento.stopPropagation();
                apagarEncomenda(encomenda, apagar);
            });
            botoesAcoes.appendChild(apagar);
        }
        botoesAcoes.appendChild(gravarTudo);
        if (modoModal) {
            colunaAcoes.append(botoesAcoes, statusGravacao);
        } else {
            colunaAcoes.append(botoesAcoes);
        }
        dados.append(grupoConteudo, colunaAcoes);

        const produtos = criarElemento("div", "admin-encomenda-produtos");
        const lista = criarElemento("div", "admin-encomenda-produtos-lista");
        obterProdutos(encomenda).forEach((item, indice) => {
            const linhaProduto = criarElemento("div", "admin-encomenda-produto");
            linhaProduto.dataset.nomeFigura = String(item?.nome || "").trim();
            const quantidade = Number(item.quantidade || item.qtd || 1);
            const preco = Number(item.preco_unitario ?? item.preco ?? 0);
            const marcacaoAtual = obterMarcacaoOrdemItem(encomenda, item, indice);
            aplicarDestaqueMarcacaoOrdem(linhaProduto, marcacaoAtual);

            const refUltimo = { atual: null };
            const celulaPenultimo = criarCelulaCheckboxMarcacaoOrdem(
                encomenda, item, indice, "penultimo", linhaProduto, refUltimo
            );
            const celulaUltimo = criarCelulaCheckboxMarcacaoOrdem(
                encomenda, item, indice, "ultimo", linhaProduto, { atual: celulaPenultimo }
            );
            refUltimo.atual = celulaUltimo;
            const observacoesTexto = obterObservacoesProduto(item);

            linhaProduto.append(
                criarMiniaturaProduto(item),
                criarElemento("span", "admin-encomenda-produto-quantidade", quantidade > 1 ? `${quantidade} x` : ""),
                criarNomeProdutoEncomenda(item),
                criarElemento(
                    "span",
                    `admin-encomenda-produto-observacoes${observacoesTexto ? " com-nota" : " sem-nota"}`,
                    observacoesTexto
                ),
                criarElemento("span", "admin-encomenda-produto-tema", obterTemaProduto(item)),
                criarElemento("span", "admin-encomenda-produto-subtema", obterSubtemaProduto(item)),
                criarElemento("span", "admin-encomenda-produto-referencia", obterReferenciaProduto(item) || "—"),
                criarElemento("span", "admin-encomenda-produto-preco", formatarEuro(preco)),
                celulaPenultimo.celula,
                celulaUltimo.celula
            );
            lista.appendChild(linhaProduto);
        });
        produtos.append(lista, criarLinhaResumoEncomenda(encomenda).elemento);

        const gestaoLinha = criarElemento("div", "admin-encomenda-gestao");
        const blocoEstado = criarElemento("div", "admin-encomenda-gestao-bloco admin-encomenda-gestao-estado");
        blocoEstado.appendChild(criarElemento("span", "admin-encomenda-gestao-rotulo", "Estado"));
        const caixaEstado = criarElemento("div", "admin-encomenda-gestao-caixa admin-encomenda-estado-caixa");
        const select = document.createElement("select");
        const estadoAtual = estadoNormalizado(encomenda.estado);
        ESTADOS_ENCOMENDA.forEach(estado => {
            const option = new Option(estado, estado, false, estado === estadoAtual);
            select.add(option);
        });
        select.dataset.estadoAtual = estadoAtual;
        select.addEventListener("click", evento => evento.stopPropagation());
        select.addEventListener("keydown", evento => evento.stopPropagation());
        select.addEventListener("change", evento => {
            evento.stopPropagation();
            // Tira o foco para teclas soltas (setas/letras) nao mudarem o estado sem querer
            select.blur();
            if (select.value === select.dataset.estadoAtual) return;
            atualizarEstado(encomenda, select.value, select, opcoes);
        });
        caixaEstado.appendChild(select);
        blocoEstado.appendChild(caixaEstado);
        // Botao para avancar um passo no fluxo normal (ex.: Pago -> Em preparacao)
        const FLUXO_AVANCO_ESTADO = ["A aguardar pagamento", "Pago", "Em preparação", "Enviado", "Concluído"];
        const indiceFluxoAtual = FLUXO_AVANCO_ESTADO.indexOf(estadoAtual);
        const proximoEstado = indiceFluxoAtual >= 0 ? FLUXO_AVANCO_ESTADO[indiceFluxoAtual + 1] : null;
        if (proximoEstado) {
            const avancar = criarElemento("button", "wallapop-botao admin-encomenda-estado-avancar");
            const svgNs = "http://www.w3.org/2000/svg";
            const seta = document.createElementNS(svgNs, "svg");
            seta.setAttribute("viewBox", "0 0 24 24");
            seta.setAttribute("width", "20");
            seta.setAttribute("height", "20");
            seta.setAttribute("aria-hidden", "true");
            seta.setAttribute("focusable", "false");
            const caminho = document.createElementNS(svgNs, "path");
            caminho.setAttribute("d", "M4 12h15M13 6l6 6-6 6");
            caminho.setAttribute("fill", "none");
            caminho.setAttribute("stroke", "currentColor");
            caminho.setAttribute("stroke-width", "2.6");
            caminho.setAttribute("stroke-linecap", "round");
            caminho.setAttribute("stroke-linejoin", "round");
            seta.appendChild(caminho);
            avancar.appendChild(seta);
            avancar.type = "button";
            avancar.title = `Avançar para ${proximoEstado}`;
            avancar.setAttribute("aria-label", `Avançar para ${proximoEstado}`);
            avancar.addEventListener("click", evento => {
                evento.stopPropagation();
                avancar.blur();
                select.value = proximoEstado;
                atualizarEstado(encomenda, proximoEstado, select, opcoes);
            });
            blocoEstado.appendChild(avancar);
        }

        // Botão "Aguarda resposta do comprador": põe/tira a nota nas notas internas.
        if (!["Concluído", "Cancelado"].includes(estadoAtual)) {
            const botaoAguarda = criarElemento("button", "wallapop-botao admin-encomenda-aguarda-resposta-botao");
            botaoAguarda.type = "button";
            let ativo = false;
            // Só o ícone (ampulheta), da largura da seta, para não roubar espaço ao nome do cliente.
            const svgNsAguarda = "http://www.w3.org/2000/svg";
            const ampulheta = document.createElementNS(svgNsAguarda, "svg");
            ampulheta.setAttribute("viewBox", "0 0 24 24");
            ampulheta.setAttribute("width", "20");
            ampulheta.setAttribute("height", "20");
            ampulheta.setAttribute("aria-hidden", "true");
            ampulheta.setAttribute("focusable", "false");
            const caminhoAmpulheta = document.createElementNS(svgNsAguarda, "path");
            caminhoAmpulheta.setAttribute("d", "M6 3h12M6 21h12M7 3c0 5 10 6 10 9s-10 4-10 9M17 3c0 5-10 6-10 9s10 4 10 9");
            caminhoAmpulheta.setAttribute("fill", "none");
            caminhoAmpulheta.setAttribute("stroke", "currentColor");
            caminhoAmpulheta.setAttribute("stroke-width", "2.2");
            caminhoAmpulheta.setAttribute("stroke-linecap", "round");
            caminhoAmpulheta.setAttribute("stroke-linejoin", "round");
            ampulheta.appendChild(caminhoAmpulheta);
            botaoAguarda.appendChild(ampulheta);
            const mostrarEstadoAguarda = () => {
                ativo = aguardaRespostaComprador(encomenda);
                botaoAguarda.classList.toggle("ativo", ativo);
                const texto = ativo
                    ? "Aguarda resposta do comprador (ativo). Clique para tirar o alerta."
                    : "Aguarda resposta do comprador: marcar que está paga mas à espera da resposta (não preparar ainda).";
                botaoAguarda.title = texto;
                botaoAguarda.setAttribute("aria-label", texto);
                botaoAguarda.setAttribute("aria-pressed", ativo ? "true" : "false");
            };
            mostrarEstadoAguarda();
            botaoAguarda.addEventListener("mousedown", () => controloNotas?.ignorarProximoBlur?.());
            botaoAguarda.addEventListener("click", async (evento) => {
                evento.stopPropagation();
                botaoAguarda.disabled = true;
                // Primeiro grava o que estiver escrito nas notas, para não se perder.
                if (controloNotas?.temAlteracoesPendentes?.()) {
                    const gravou = await controloNotas.guardar();
                    if (!gravou) { botaoAguarda.disabled = false; return; }
                }
                const notasNovas = alternarNotaAguardaResposta(encomenda.notas_internas, !ativo);
                const { data, error } = await obterClient().rpc("guardar_notas_encomenda_admin", {
                    p_encomenda_id: String(encomenda.id),
                    p_notas: notasNovas
                });
                if (error || data?.sucesso === false) {
                    hooks.definirStatus("Erro ao gravar o alerta: " + (error?.message || data?.erro || "sem detalhe"), true);
                    botaoAguarda.disabled = false;
                    return;
                }
                sincronizarEncomendaNaLista(encomenda, { notas_internas: notasNovas });
                encomenda.notas_internas = notasNovas;
                controloNotas?.definirNotasGravadas?.(notasNovas);
                const posto = !ativo;
                mostrarEstadoAguarda();
                botaoAguarda.disabled = false;
                hooks.definirStatus(posto ? "Alerta posto: a aguardar resposta do comprador." : "Alerta tirado.");
                atualizarListaAposAlteracaoEncomenda();
            });
            blocoEstado.appendChild(botaoAguarda);
        }

        gestaoLinha.append(blocoEstado, gestaoEncomenda);

        detalhes.append(dados, gestaoLinha, produtos);
        if (!modoModal) card.appendChild(cabecalho);
        card.appendChild(detalhes);
        ligarAlturaNotasComInfo(card, grupoInfo, controloNotas, colunaAcoes);

        if (modoModal) {
            gestaoEncomenda.carregarAnexos?.();
            card._ajustarAlturaNotas?.();
        }
        return card;
    }

    function aplicarMetadadosProdutoEncomenda(produto) {
        if (!produto) return;
        const id = String(produto.id || "");
        const sku = String(produto.sku || "").trim();
        const skuChave = sku.toUpperCase();
        const referenciaChave = chaveReferenciaProduto(produto);

        const referencia = String(produto.referencia || "").trim();
        if (referencia) {
            if (id) referenciasProdutos.set(id, referencia);
            if (skuChave) referenciasProdutosPorSku.set(skuChave, referencia);
            if (referenciaChave) referenciasProdutosPorReferencia.set(referenciaChave, referencia);
        }

        const tema = String(produto.tema || "").trim();
        if (tema) {
            if (id) temasProdutos.set(id, tema);
            if (skuChave) temasProdutosPorSku.set(skuChave, tema);
            if (referenciaChave) temasProdutosPorReferencia.set(referenciaChave, tema);
        }

        const subtema = String(produto.subtema || "").trim();
        if (subtema) {
            if (id) subtemasProdutos.set(id, subtema);
            if (skuChave) subtemasProdutosPorSku.set(skuChave, subtema);
            if (referenciaChave) subtemasProdutosPorReferencia.set(referenciaChave, subtema);
        }

        const observacoes = String(produto.observacoes || "").trim();
        if (observacoes) {
            const nomeChave = chaveNomeProduto(produto);
            if (id) observacoesProdutos.set(id, observacoes);
            if (skuChave) observacoesProdutosPorSku.set(skuChave, observacoes);
            if (nomeChave) observacoesProdutosPorNome.set(nomeChave, observacoes);
            if (referenciaSeguraParaObservacoes(referenciaChave)) observacoesProdutosPorReferencia.set(referenciaChave, observacoes);
        }

        const imagens = normalizarListaImagensProduto(produto.imagens);
        const imagem = imagens[0] || "";
        if (imagem) {
            if (id) imagensProdutos.set(id, imagem);
            if (skuChave) imagensProdutosPorSku.set(skuChave, imagem);
            if (referenciaChave) imagensProdutosPorReferencia.set(referenciaChave, imagem);
            if (id) imagensProdutosListas.set(id, imagens);
            if (skuChave) imagensProdutosListasPorSku.set(skuChave, imagens);
            if (referenciaChave) imagensProdutosListasPorReferencia.set(referenciaChave, imagens);
        }
    }

    async function carregarMetadadosProdutosLojaPorIds(ids) {
        for (let inicio = 0; inicio < ids.length; inicio += 200) {
            const loteIds = ids.slice(inicio, inicio + 200);
            const { data, error } = await obterClient()
                .from("produtos_loja")
                .select("id, sku, tema, subtema, imagens")
                .in("id", loteIds);
            if (error) {
                console.warn("Nao foi possivel carregar tema/subtema por id.", error);
                continue;
            }
            (data || []).forEach(aplicarMetadadosProdutoEncomenda);
        }
    }

    async function carregarMetadadosProdutosLojaPorSkus(skus) {
        for (let inicio = 0; inicio < skus.length; inicio += 200) {
            const loteSkus = skus.slice(inicio, inicio + 200);
            const { data, error } = await obterClient()
                .from("produtos_loja")
                .select("id, sku, tema, subtema, imagens")
                .in("sku", loteSkus);
            if (error) {
                console.warn("Nao foi possivel carregar tema/subtema por sku.", error);
                continue;
            }
            (data || []).forEach(aplicarMetadadosProdutoEncomenda);
        }
    }

    async function carregarMetadadosProdutosAdminCompletos(itens) {
        const lista = Array.isArray(itens) ? itens : [];
        if (!lista.some(item => {
            const id = String(item.id_produto || item.id || "");
            const sku = String(item.sku || "").toUpperCase();
            const nome = chaveNomeProduto(item);
            const referencia = chaveReferenciaProduto(item);
            return (id || sku || nome || referencia)
                && (
                    !obterTemaProduto(item)
                    || !obterReferenciaProduto(item)
                    || !obterImagemProduto(item)
                    || !obterObservacoesProduto(item)
                );
        })) return;

        const ids = new Set(lista.map(item => String(item.id_produto || item.id || "")).filter(Boolean));
        const skus = new Set(lista.map(item => String(item.sku || "").toUpperCase()).filter(Boolean));
        const nomes = new Set(lista.map(chaveNomeProduto).filter(Boolean));
        const referencias = new Set(lista.map(chaveReferenciaProduto).filter(Boolean));
        const tamanhoPagina = 500;
        let inicio = 0;

        while (ids.size || skus.size || nomes.size || referencias.size) {
            const { data, error } = await obterClient().rpc("listar_produtos_admin", {
                p_limite: tamanhoPagina,
                p_offset: inicio
            });
            if (error) {
                console.warn("Nao foi possivel carregar observacoes administrativas dos produtos.", error);
                return;
            }

            const produtos = Array.isArray(data) ? data : [];
            produtos.forEach(produto => {
                const id = String(produto.id || "");
                const sku = String(produto.sku || "").toUpperCase();
                const nome = chaveNomeProduto(produto);
                const referencia = chaveReferenciaProduto(produto);
                if (!ids.has(id) && !skus.has(sku) && !nomes.has(nome) && !referencias.has(referencia)) return;
                aplicarMetadadosProdutoEncomenda(produto);
                if (id) ids.delete(id);
                if (sku) skus.delete(sku);
                if (nome) nomes.delete(nome);
                if (referencia) referencias.delete(referencia);
            });

            if (produtos.length < tamanhoPagina) break;
            inicio += tamanhoPagina;
        }
    }

    async function carregarImagensParaEncomendas(encomendas) {
        const itens = (encomendas || []).flatMap(obterProdutos);
        const ids = [...new Set(itens.map(item => String(item.id_produto || item.id || "")).filter(Boolean))];
        const skus = [...new Set(itens.map(item => String(item.sku || "").trim()).filter(Boolean))];
        const referencias = [...new Set(itens.map(chaveReferenciaProduto).filter(Boolean))];
        if (!ids.length && !skus.length && !referencias.length) return;

        if (ids.length) {
            for (let inicio = 0; inicio < ids.length; inicio += 200) {
                const loteIds = ids.slice(inicio, inicio + 200);
                const respostaAdmin = await obterClient().rpc("obter_imagens_produtos_encomendas_admin", {
                    p_ids: loteIds
                });

                if (!respostaAdmin.error) {
                    const produtos = Array.isArray(respostaAdmin.data) ? respostaAdmin.data : [];
                    produtos.forEach(aplicarMetadadosProdutoEncomenda);
                }
            }
            await carregarMetadadosProdutosLojaPorIds(ids);
        }

        const skusEmFalta = skus.filter(sku => !temasProdutosPorSku.has(sku.toUpperCase()));
        if (skusEmFalta.length) {
            await carregarMetadadosProdutosLojaPorSkus(skusEmFalta);
        }
        await carregarMetadadosProdutosAdminCompletos(itens);
    }

    function limparCacheImagens() {
        imagensProdutos = new Map();
        imagensProdutosPorSku = new Map();
        imagensProdutosPorReferencia = new Map();
        imagensProdutosListas = new Map();
        imagensProdutosListasPorSku = new Map();
        imagensProdutosListasPorReferencia = new Map();
        referenciasProdutos = new Map();
        referenciasProdutosPorSku = new Map();
        referenciasProdutosPorReferencia = new Map();
        temasProdutos = new Map();
        temasProdutosPorSku = new Map();
        temasProdutosPorReferencia = new Map();
        subtemasProdutos = new Map();
        subtemasProdutosPorSku = new Map();
        subtemasProdutosPorReferencia = new Map();
        observacoesProdutos = new Map();
        observacoesProdutosPorSku = new Map();
        observacoesProdutosPorNome = new Map();
        observacoesProdutosPorReferencia = new Map();
    }

    return {
        ESTADOS_ENCOMENDA,
        configurar,
        criarCardEncomenda,
        carregarContagensAnexosLista,
        atualizarContagemAnexosLista,
        carregarImagensParaEncomendas,
        atualizarMiniaturasProdutos,
        atualizarEstado,
        limparCacheImagens,
        aplicarFichaClienteEncomenda,
        formatarEuro,
        formatarData,
        estadoNormalizado,
        obterNomeTituloEncomenda,
        normalizar,
        abrirImagemProduto,
        fecharImagemProduto
    };
})();
