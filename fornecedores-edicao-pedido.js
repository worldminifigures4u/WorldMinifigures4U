(function () {
'use strict';
let temporizadorPopupEdicaoFornecedor = null;

function mostrarPopupEdicaoFornecedor(tipo, mensagem) {
    const modal = document.getElementById("fornecedor-edicao-modal");
    if (!modal || modal.hidden || !mensagem) return;
    const dialog = modal.querySelector(".fornecedor-edicao-dialog") || modal;
    let popup = modal.querySelector("#fornecedor-edicao-popup");
    if (!popup) {
        popup = document.createElement("div");
        popup.id = "fornecedor-edicao-popup";
        popup.className = "fornecedor-edicao-popup";
        popup.setAttribute("role", "alert");
        dialog.appendChild(popup);
    }
    popup.textContent = mensagem;
    popup.className = `fornecedor-edicao-popup ${tipo === "erro" ? "erro" : tipo === "aviso" ? "aviso" : "sucesso"}`;
    popup.hidden = false;
    window.clearTimeout(temporizadorPopupEdicaoFornecedor);
    // Avisos e erros ficam até se clicar (para dar tempo de ler as referências); sucesso some sozinho.
    popup.title = "Clica para fechar";
    popup.onclick = () => { popup.hidden = true; };
    if (tipo !== "erro" && tipo !== "aviso") {
        temporizadorPopupEdicaoFornecedor = window.setTimeout(() => {
            popup.hidden = true;
        }, 3600);
    }
}

function definirStatusEdicaoFornecedor(status, tipo, mensagem) {
    if (status) {
        status.textContent = mensagem;
        status.title = mensagem || "";
        status.classList.remove("status-erro", "status-sucesso", "status-aviso", "status-neutro");
        status.classList.add(tipo === "erro" ? "status-erro" : tipo === "aviso" ? "status-aviso" : "status-sucesso");
    }
    mostrarPopupEdicaoFornecedor(tipo, mensagem);
}

function normalizarCodigoEdicaoFornecedor(valor) {
    return String(valor || "").trim();
}

function encontrarPedidoComCodigoEdicaoFornecedor(codigo, idAtual) {
    const codigoNormalizado = normalizarCodigoEdicaoFornecedor(codigo);
    if (!codigoNormalizado) return null;
    return (fornecedorPedidos || []).find((pedido) =>
        String(pedido?.id || "") !== String(idAtual || "")
        && normalizarCodigoEdicaoFornecedor(pedido?.codigo) === codigoNormalizado
    ) || null;
}

function obterMensagemErroEdicaoFornecedor(error) {
    const mensagem = String(error?.message || "Nao foi possivel gravar a ficha.");
    if (/encomendas_fornecedores_codigo_key|duplicate key value/i.test(mensagem)) {
        return "Esse código já existe noutra encomenda de fornecedor. Altere o código ou deixe vazio.";
    }
    return "Erro: " + mensagem;
}

function itemIgnoradoListaEdicaoFornecedor(item) {
    if (typeof itemPedidoIgnoradoListaFornecedor === "function") {
        return itemPedidoIgnoradoListaFornecedor(item);
    }
    const estado = String(item?.estado_fornecedor || "").trim().toUpperCase();
    const origem = String(item?.origem_ajuste || "").trim();
    return estado === "IGNORADO_LISTA" || origem === "ignorado-lista";
}

function normalizarCabecalhoListaFinalFornecedor(valor) {
    return String(valor || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
}

function tipoCabecalhoListaFinalFornecedor(valor) {
    const texto = normalizarCabecalhoListaFinalFornecedor(valor);
    if (!texto) return "";
    if (["CODE", "COD", "CODIGO", "REF", "REFERENCIA", "REFERENCE", "PRODUCTCODE", "ITEMCODE", "ITEM", "ITEMNO", "MODEL", "MODELNO", "PART", "PARTNO", "ARTIGO"].includes(texto)) return "referencia";
    if (["QTY", "QT", "QTD", "QTDE", "QUANTITY", "QUANTIDADE", "UNIDADES", "UNID", "PCS", "PIECES"].includes(texto)) return "quantidade";
    if (["PRICE", "UNITPRICE", "PRECO", "PRECOCOMPRA", "PRECOUNITARIO", "COST", "UNITCOST", "USD", "USDPRICE", "UNITUSD", "FOB"].includes(texto)) return "preco";
    if (["NOTE", "NOTES", "OBS", "OBSERVACAO", "OBSERVACOES", "STATUS", "REMARK", "REMARKS", "COMMENT", "COMMENTS", "COMENTARIO", "COMENTARIOS"].includes(texto)) return "nota";
    return "";
}

function dividirLinhaTabelaListaFinalFornecedor(linha) {
    const original = String(linha ?? "");
    const texto = original.trim();
    if (!texto) return [];
    if (original.includes("\t")) return original.split("\t").map((parte) => String(parte || "").trim());
    if (texto.includes(";")) return texto.split(";").map((parte) => String(parte || "").trim());
    return [];
}

function pareceReferenciaListaFinalFornecedor(valor) {
    const texto = normalizarReferenciaListaFornecedor(valor);
    return /[A-Z]/.test(texto) && /\d/.test(texto) && texto.length >= 3;
}

function pareceQuantidadeListaFinalFornecedor(valor) {
    const texto = String(valor || "").trim();
    if (!/^\d+$/.test(texto)) return false;
    const numero = Number(texto);
    // 0 também é quantidade válida: as linhas OUT OF STOCK do fornecedor vêm com QTY 0.
    return Number.isInteger(numero) && numero >= 0 && numero < 10000;
}

function parecePrecoListaFinalFornecedor(valor) {
    const texto = String(valor || "").trim();
    if (!texto) return false;
    if (/[$€]/.test(texto)) return true;
    return /^\d+([,.]\d{1,4})?$/.test(texto);
}

function textoIndicaSemStockListaFinalFornecedor(valor) {
    const texto = String(valor || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .toUpperCase();
    if (!texto) return false;
    return /\bOUT\s*(OF|DE|QE)?\s*STOCK\b/.test(texto)
        || /\bNO\s*STOCK\b/.test(texto)
        || /\bSEM\s*(STOCK|ESTOQUE)\b/.test(texto)
        || /\bESGOTAD[OA]S?\b/.test(texto)
        || /\bOOS\b/.test(texto)
        || texto === "OS";
}

function obterMapaCabecalhoListaFinalFornecedor(partes) {
    const mapa = {};
    let reconhecidas = 0;
    (partes || []).forEach((parte, indice) => {
        const tipo = tipoCabecalhoListaFinalFornecedor(parte);
        if (!tipo) return;
        reconhecidas += 1;
        if (mapa[tipo] == null) mapa[tipo] = indice;
    });
    if (mapa.referencia != null && mapa.quantidade != null && reconhecidas >= 2) return mapa;
    return null;
}

function inferirMapaTabelaListaFinalFornecedor(partes) {
    if (!Array.isArray(partes) || partes.length < 4) return null;
    const indiceReferencia = partes.findIndex(pareceReferenciaListaFinalFornecedor);
    if (indiceReferencia < 0) return null;
    const indiceQuantidade = partes.findIndex((parte, indice) => indice > indiceReferencia && pareceQuantidadeListaFinalFornecedor(parte));
    if (indiceQuantidade < 0) return null;
    const indicePreco = partes.findIndex((parte, indice) => indice > indiceQuantidade && parecePrecoListaFinalFornecedor(parte));
    const indiceNota = partes.findIndex((parte, indice) => indice > indiceQuantidade && textoIndicaSemStockListaFinalFornecedor(parte));
    if (indicePreco < 0 && indiceNota < 0) return null;
    return {
        referencia: indiceReferencia,
        quantidade: indiceQuantidade,
        preco: indicePreco >= 0 ? indicePreco : null,
        nota: indiceNota >= 0 ? indiceNota : null
    };
}

function obterValorColunaListaFinalFornecedor(partes, indice) {
    return Number.isInteger(indice) && indice >= 0 ? String(partes[indice] || "").trim() : "";
}

function analisarLinhaTabelaListaFinalFornecedor(linha, partes, colunas, numeroLinha) {
    const referencia = obterValorColunaListaFinalFornecedor(partes, colunas.referencia);
    if (!referencia) return null;
    if (!pareceReferenciaListaFinalFornecedor(referencia) && !encontrarProdutoListaFinalFornecedor(referencia)) return null;

    const nota = obterValorColunaListaFinalFornecedor(partes, colunas.nota);
    const semStock = textoIndicaSemStockListaFinalFornecedor(nota) || textoIndicaSemStockListaFinalFornecedor(partes.join(" "));
    const quantidadeTexto = obterValorColunaListaFinalFornecedor(partes, colunas.quantidade);
    const quantidade = Math.floor(converterNumeroListaFornecedor(quantidadeTexto));
    if (quantidade <= 0 && !semStock) {
        return { erro: `linha ${numeroLinha}: quantidade inválida`, original: linha };
    }

    const precoTexto = obterValorColunaListaFinalFornecedor(partes, colunas.preco);
    const precoCusto = semStock ? 0 : Math.max(0, converterNumeroListaFornecedor(precoTexto));
    return {
        referencia,
        quantidade,
        preco_custo: precoCusto,
        preco_lista_usd: precoCusto,
        sem_stock_fornecedor: semStock,
        quantidade_os: semStock && quantidade > 0 ? quantidade : null,
        original: linha
    };
}

function analisarLinhaListaFinalFornecedor(linha, numeroLinha, estadoParser = null) {
    estadoParser = estadoParser || {};
    const partesTabela = dividirLinhaTabelaListaFinalFornecedor(linha);
    if (partesTabela.length) {
        if (!estadoParser.colunas) {
            const cabecalho = obterMapaCabecalhoListaFinalFornecedor(partesTabela);
            if (cabecalho) {
                estadoParser.colunas = cabecalho;
                return { cabecalho: true };
            }
            if (partesTabela.some(tipoCabecalhoListaFinalFornecedor) && !partesTabela.some(pareceReferenciaListaFinalFornecedor)) {
                return { cabecalho: true };
            }
            const inferido = inferirMapaTabelaListaFinalFornecedor(partesTabela);
            if (inferido) estadoParser.colunas = inferido;
        }
        if (estadoParser.colunas) {
            return analisarLinhaTabelaListaFinalFornecedor(linha, partesTabela, estadoParser.colunas, numeroLinha);
        }
    }

    const partes = dividirLinhaListaFinalFornecedor(linha).map(parte => String(parte || "").trim()).filter(Boolean);
    if (!partes.length) return null;
    if (obterMapaCabecalhoListaFinalFornecedor(partes)) return { cabecalho: true };
    if (partes.length < 2) {
        return { erro: `linha ${numeroLinha}: falta quantidade`, original: linha };
    }

    const referencia = partes[0];
    // "OUT OF STOCK" em qualquer coluna depois da referência: fica OS, com ou sem quantidade
    // (ex.: "PG507 <vazio> out of stock" ou "PG507 0 out of stock"); sem quantidade, a OS é a quantidade da encomenda.
    const semStock = textoIndicaSemStockListaFinalFornecedor(partes.slice(1).join(" "));
    const temQuantidade = /^\d+$/.test(String(partes[1] || "").trim());
    const quantidade = temQuantidade ? Math.floor(converterNumeroListaFornecedor(partes[1])) : 0;
    if (!referencia || (quantidade <= 0 && !semStock)) {
        return { erro: `linha ${numeroLinha}: referência ou quantidade inválida`, original: linha };
    }

    // Só a coluna a seguir à quantidade é o preço (juntar tudo transformava "1  5" em 15).
    const precoTexto = temQuantidade ? (partes[2] || "") : "";
    const precoCusto = semStock ? 0 : Math.max(0, converterNumeroListaFornecedor(precoTexto));
    return {
        referencia,
        quantidade,
        preco_custo: precoCusto,
        preco_lista_usd: precoCusto,
        sem_stock_fornecedor: semStock,
        quantidade_os: semStock && quantidade > 0 ? quantidade : null,
        original: linha
    };
}

function obterItemExistenteListaFinalFornecedor(itensAtuais, item) {
    if (!item || !Array.isArray(itensAtuais)) return null;
    if (typeof encontrarItemPedidoFornecedor === "function") {
        return encontrarItemPedidoFornecedor(itensAtuais, item);
    }
    const chaveItem = normalizarReferenciaListaFornecedor(item.referencia || item.sku || item.id || item.nome);
    return itensAtuais.find((existente) => {
        const chaveExistente = normalizarReferenciaListaFornecedor(existente?.referencia || existente?.sku || existente?.id || existente?.nome);
        return chaveItem && chaveExistente && chaveItem === chaveExistente;
    }) || null;
}

function deveCalcularCustoRealListaAtualFornecedor(opcoes = {}) {
    return Math.max(0, Number(opcoes.totalPagoEur || 0) || 0) > 0;
}

function fundirItemListaFinalComExistenteFornecedor(importado, existente) {
    const veioSemStock = Boolean(importado?.sem_stock_fornecedor);
    // Se a figura estava "Ignorado na lista" (de uma lista anterior) e voltou nesta lista, deixa de estar ignorada.
    const existenteIgnorado = Boolean(existente) && itemIgnoradoListaEdicaoFornecedor(existente);
    if (veioSemStock) {
        const base = existente || importado;
        const quantidadeAtualAnterior = Math.max(0, Math.floor(Number(base.quantidade || 0)));
        const quantidadeOriginalAnterior = Math.max(
            quantidadeAtualAnterior,
            Math.floor(Number(base.quantidade_original ?? base.quantidade_inicial ?? base.quantidade ?? quantidadeAtualAnterior) || quantidadeAtualAnterior)
        );
        const quantidadeOsIndicada = Math.floor(Number(importado.quantidade_os || 0));
        const temQuantidadeOsIndicada = Number.isFinite(quantidadeOsIndicada) && quantidadeOsIndicada > 0;
        const quantidadeInformada = temQuantidadeOsIndicada ? quantidadeOsIndicada : 0;
        const quantidadeOriginal = Math.max(quantidadeOriginalAnterior, quantidadeInformada, 1);
        if (quantidadeOriginal <= 0) return null;
        const faltaOs = Math.max(1, Math.min(quantidadeOriginal, temQuantidadeOsIndicada ? quantidadeInformada : quantidadeOriginal));
        const quantidadeFinal = Math.max(0, quantidadeOriginal - faltaOs);
        const precoImportado = Math.max(0, Number(importado.preco_custo ?? importado.preco ?? 0) || 0);
        const precoExistente = Math.max(0, Number(base.preco_custo ?? base.preco ?? base.custo ?? 0) || 0);
        const precoCusto = precoImportado > 0 ? precoImportado : precoExistente;
        return normalizarItemPedidoFornecedor({
            ...base,
            id: importado.id || base.id,
            nome: importado.nome || base.nome,
            sku: importado.sku || base.sku || "",
            referencia: importado.referencia || base.referencia || "",
            tema: importado.tema || base.tema || "",
            subtema: importado.subtema || base.subtema || "",
            imagens: importado.imagens || base.imagens || [],
            quantidade: quantidadeFinal,
            quantidade_original: quantidadeOriginal,
            falta_os: faltaOs,
            data_os: base.data_os || dataOsHojeFornecedor(),
            estado_fornecedor: "OS",
            marcado_ex: false,
            origem_ajuste: existenteIgnorado ? "lista-final" : (base.origem_ajuste || "lista-final"),
            data_origem_ajuste: existenteIgnorado ? dataOsAgoraFornecedor() : (base.data_origem_ajuste || dataOsAgoraFornecedor()),
            recebido: Math.min(Math.max(0, Number(base.recebido || 0)), quantidadeFinal),
            preco_custo: precoCusto,
            preco: precoCusto
        });
    }
    if (!existente) return importado;
    const quantidadeAnterior = Math.max(0, Math.floor(Number(existente.quantidade || 0)));
    const quantidadeNova = Math.max(0, Math.floor(Number(importado.quantidade || 0)));
    const quantidadeOriginalAnterior = Math.max(
        quantidadeAnterior,
        Math.floor(Number(existente.quantidade_original ?? existente.quantidade ?? quantidadeAnterior) || quantidadeAnterior)
    );
    const quantidadeOriginal = Math.max(quantidadeOriginalAnterior, quantidadeNova);
    const aumentouQuantidade = quantidadeNova > quantidadeAnterior;
    const faltaOsAnterior = Math.max(0, Number(existente.falta_os || 0));
    const faltaOs = quantidadeNova < quantidadeOriginal
        ? Math.max(faltaOsAnterior, quantidadeOriginal - quantidadeNova)
        : 0;
    const estadoFornecedorAnterior = String(existente.estado_fornecedor || "").trim();
    const estadoFornecedor = faltaOs > 0
        ? "OS"
        : (["OS", "EX", "IGNORADO_LISTA"].includes(estadoFornecedorAnterior.toUpperCase()) ? "" : estadoFornecedorAnterior);
    const origemAtual = existenteIgnorado ? "lista-final" : String(existente.origem_ajuste || "").trim();
    const dataOrigemAtual = existenteIgnorado ? dataOsAgoraFornecedor() : (existente.data_origem_ajuste || null);
    const origemAjuste = aumentouQuantidade ? (origemAtual || "reforco") : origemAtual;
    const dataOrigemAjuste = aumentouQuantidade ? (dataOrigemAtual || dataOsAgoraFornecedor()) : dataOrigemAtual;
    const precoCusto = Math.max(0, Number(importado.preco_custo ?? importado.preco ?? existente.preco_custo ?? existente.preco ?? 0) || 0);

    return normalizarItemPedidoFornecedor({
        ...existente,
        id: importado.id || existente.id,
        nome: importado.nome || existente.nome,
        sku: importado.sku || existente.sku || "",
        referencia: importado.referencia || existente.referencia || "",
        tema: importado.tema || existente.tema || "",
        subtema: importado.subtema || existente.subtema || "",
        imagens: importado.imagens || existente.imagens || [],
        quantidade: quantidadeNova,
        quantidade_original: quantidadeOriginal,
        falta_os: faltaOs,
        estado_fornecedor: estadoFornecedor,
        marcado_ex: false,
        origem_ajuste: origemAjuste,
        data_origem_ajuste: dataOrigemAjuste,
        recebido: Math.min(Math.max(0, Number(existente.recebido || 0)), quantidadeNova),
        preco_lista_usd: Math.max(0, Number(importado.preco_lista_usd ?? importado.preco_custo ?? importado.preco ?? 0) || 0),
        preco_custo: precoCusto,
        preco: precoCusto
    });
}

function limparMetadadosImportacaoListaFinalFornecedor(item) {
    if (!item) return item;
    delete item.sem_stock_fornecedor;
    delete item.quantidade_os;
    // preco_lista_usd fica guardado: é a base para recalcular o custo quando se volta a gravar.
    delete item.custo_calculado_lista_atual;
    return item;
}

function arredondarPrecoCustoListaAtualFornecedor(valor) {
    const numero = Number(valor);
    if (!Number.isFinite(numero) || numero <= 0) return 0;
    return Math.round(numero * 100) / 100;
}

// Referência partilhada por várias fichas (um conjunto, ex.: TV8071 = Blurrg + Mandalorian): a linha
// do fornecedor vai para todas as figuras com o preço total; só a primeira conta para as unidades.
const CAMPOS_PRECO_CONJUNTO_FORNECEDOR = ["preco_custo", "preco", "preco_custo_moeda", "preco_custo_provisorio",
    "custo_calculado_lista_atual", "custo_eur_confirmado", "preco_custo_figura", "preco_custo_portes"];
function copiarPrecoConjuntoPartilhadoFornecedor(itens) {
    const principais = new Map();
    (itens || []).forEach((item) => {
        if (!item || item.conjunto_extra) return;
        const chave = normalizarReferenciaListaFornecedor(item.referencia);
        if (chave && !principais.has(chave)) principais.set(chave, item);
    });
    (itens || []).forEach((item) => {
        if (!item?.conjunto_extra) return;
        const principal = principais.get(normalizarReferenciaListaFornecedor(item.referencia));
        if (!principal) return;
        CAMPOS_PRECO_CONJUNTO_FORNECEDOR.forEach((campo) => {
            if (principal[campo] === undefined) delete item[campo];
            else item[campo] = principal[campo];
        });
    });
}

function itemContaParaCustoRealListaAtualFornecedor(item) {
    if (!item) return false;
    if (item.conjunto_extra) return false;
    if (itemIgnoradoListaEdicaoFornecedor(item)) return false;
    const estado = String(item.estado_fornecedor || "").trim().toUpperCase();
    // EX (mesmo comprada apesar do preço) fica com o preço escrito na figura: fora do preço igual / custo real.
    if (estado === "EX" || item.marcado_ex === true) return false;
    return Math.max(0, Number(item.quantidade || 0)) > 0;
}

function formatarMoedaResumoCustoListaAtualFornecedor(valor, moeda = "EUR") {
    const numero = Number(valor);
    if (!Number.isFinite(numero)) return moeda === "USD" ? "$0,00" : "0,00 €";
    if (moeda === "USD") return `$${numero.toFixed(2).replace(".", ",")}`;
    return `${numero.toFixed(2).replace(".", ",")} €`;
}

function obterResumoCustoRealListaAtualFornecedor(resumo) {
    if (!resumo?.aplicado) {
        if (resumo?.pendente) {
            const modo = resumo.rateioEnvio === "valor" ? "por valor" : "por unidade";
            return `\n\nCusto provisório: ainda falta o Total pago €. O preço compra será preenchido em USD, com o envio distribuído ${modo}.`;
        }
        return "";
    }
    if (resumo.precosProvisoriosUsd) {
        const origemTotal = resumo.totalCompraUsdManual ? "o total USD indicado manualmente" : "os preços provisórios em USD já guardados";
        return `\n\nCusto real: ${formatarMoedaResumoCustoListaAtualFornecedor(resumo.totalPagoEur)} / ${formatarMoedaResumoCustoListaAtualFornecedor(resumo.totalCompraUsd, "USD")} = câmbio ${resumo.cambio.toFixed(4)}. Usado ${origemTotal}.`;
    }
    const modo = resumo.rateioEnvio === "valor" ? "por valor" : "por unidade";
    return `\n\nCusto real: ${formatarMoedaResumoCustoListaAtualFornecedor(resumo.totalPagoEur)} / ${formatarMoedaResumoCustoListaAtualFornecedor(resumo.totalCompraUsd, "USD")} = câmbio ${resumo.cambio.toFixed(4)}. Envio distribuído ${modo}.`;
}

function itemTemPrecoCustoProvisorioUsdFornecedor(item) {
    return Boolean(item?.preco_custo_provisorio)
        || String(item?.preco_custo_moeda || "").trim().toUpperCase() === "USD";
}

function obterPrecoUsdListaAtualFornecedor(item, usarProvisorio = false) {
    const precoLista = Math.max(0, Number(item?.preco_lista_usd || 0) || 0);
    if (precoLista > 0) return precoLista;
    if (!usarProvisorio || !itemTemPrecoCustoProvisorioUsdFornecedor(item)) return 0;
    return Math.max(0, Number(item?.preco_custo ?? item?.preco ?? item?.custo ?? 0) || 0);
}

function itensTemPrecoUsdListaAtualFornecedor(itens) {
    return (itens || [])
        .filter(itemContaParaCustoRealListaAtualFornecedor)
        .some((item) => obterPrecoUsdListaAtualFornecedor(item, true) > 0);
}

function calcularCustoRealListaAtualFornecedor(itens, opcoes = {}) {
    const envioUsdInformado = Math.max(0, Number(opcoes.envioUsd || 0) || 0);
    const totalPagoEur = Math.max(0, Number(opcoes.totalPagoEur || 0) || 0);
    const totalCompraUsdManual = Math.max(0, Number(opcoes.totalCompraUsd || 0) || 0);

    const itensReceber = (itens || []).filter(itemContaParaCustoRealListaAtualFornecedor);
    const temPrecosListaUsd = itensReceber.some((item) => Math.max(0, Number(item?.preco_lista_usd || 0)) > 0);
    // Figura acrescentada à mão numa encomenda com preços USD do fornecedor: o "Preço compra" escrito
    // nela conta como preço USD da lista, para receber também a parte do envio e o câmbio.
    if (temPrecosListaUsd && deveCalcularCustoRealListaAtualFornecedor(opcoes)) {
        itensReceber.forEach((item) => {
            if (Math.max(0, Number(item?.preco_lista_usd || 0)) > 0) return;
            const precoEscrito = Math.max(0, Number(item?.preco_custo ?? item?.preco ?? 0) || 0);
            if (precoEscrito > 0) item.preco_lista_usd = precoEscrito;
        });
    }
    const temPrecosProvisoriosUsd = !temPrecosListaUsd
        && itensReceber.some((item) => obterPrecoUsdListaAtualFornecedor(item, true) > 0);
    const usarPrecosProvisoriosUsd = !temPrecosListaUsd && temPrecosProvisoriosUsd;
    const envioUsd = usarPrecosProvisoriosUsd ? 0 : envioUsdInformado;
    const temPrecosUsd = temPrecosListaUsd || temPrecosProvisoriosUsd;
    const pendente = (envioUsdInformado > 0 || temPrecosUsd) && totalPagoEur <= 0;

    const semPreco = itensReceber.filter((item) => obterPrecoUsdListaAtualFornecedor(item, usarPrecosProvisoriosUsd) <= 0);
    if (semPreco.length && deveCalcularCustoRealListaAtualFornecedor(opcoes)) {
        const refs = semPreco.slice(0, 6).map(item => item.referencia || item.sku || item.nome || "sem referência").join(", ");
        return { aplicado: false, erro: `Há ${semPreco.length} referência(s) a receber sem PRICE: ${refs}.` };
    }

    const totalUnidades = itensReceber.reduce((total, item) => total + Math.max(0, Math.floor(Number(item.quantidade || 0))), 0);
    const totalProdutosUsd = itensReceber.reduce((total, item) => {
        const quantidade = Math.max(0, Math.floor(Number(item.quantidade || 0)));
        const precoUsd = obterPrecoUsdListaAtualFornecedor(item, usarPrecosProvisoriosUsd);
        return total + (quantidade * precoUsd);
    }, 0);
    const totalCompraUsd = totalCompraUsdManual > 0 ? totalCompraUsdManual : totalProdutosUsd + envioUsd;
    if (!itensReceber.length || totalUnidades <= 0 || totalProdutosUsd <= 0 || totalCompraUsd <= 0) {
        if (deveCalcularCustoRealListaAtualFornecedor(opcoes)) {
            return { aplicado: false, erro: "A lista precisa de quantidades e PRICE em USD para calcular o custo real." };
        }
        return { aplicado: false, pendente: false };
    }

    const rateioEnvio = opcoes.rateioEnvio === "valor" ? "valor" : "unidades";
    const calcularEur = deveCalcularCustoRealListaAtualFornecedor(opcoes);
    const cambio = calcularEur ? totalPagoEur / totalCompraUsd : 1;
    const envioPorUnidadeUsd = rateioEnvio === "unidades" ? envioUsd / totalUnidades : 0;

    // Figuras "Não comprar" e EX: preço estimado em € com o mesmo câmbio e envio por unidade desta
    // encomenda, para comparar fornecedores na ficha do produto (não mexe no preço da encomenda).
    if (calcularEur) {
        (itens || []).forEach((item) => {
            if (!itemPedidoNaoComprarFornecedor(item) && !itemPedidoExNaoCompradoFornecedor(item)) return;
            const precoUsd = obterPrecoUsdListaAtualFornecedor(item, true)
                || (String(item?.preco_custo_moeda || "").toUpperCase() !== "EUR" ? Math.max(0, Number(item?.preco_custo || 0)) : 0);
            if (!(precoUsd > 0)) { delete item.preco_estimado_eur; return; }
            const envioUnitarioUsd = rateioEnvio === "valor"
                ? (totalProdutosUsd > 0 ? envioUsd * (precoUsd / totalProdutosUsd) : 0)
                : envioPorUnidadeUsd;
            item.preco_estimado_eur = arredondarPrecoCustoListaAtualFornecedor((precoUsd + envioUnitarioUsd) * cambio);
        });
    }

    itensReceber.forEach((item) => {
        const quantidade = Math.max(0, Math.floor(Number(item.quantidade || 0)));
        const precoUsd = obterPrecoUsdListaAtualFornecedor(item, usarPrecosProvisoriosUsd);
        const linhaUsd = quantidade * precoUsd;
        const envioLinhaUsd = rateioEnvio === "valor" && totalProdutosUsd > 0
            ? envioUsd * (linhaUsd / totalProdutosUsd)
            : 0;
        const envioUnitarioUsd = rateioEnvio === "valor"
            ? (quantidade > 0 ? envioLinhaUsd / quantidade : 0)
            : envioPorUnidadeUsd;
        const precoCusto = arredondarPrecoCustoListaAtualFornecedor((precoUsd + envioUnitarioUsd) * cambio);
        if (calcularEur) {
            const portesEur = Math.round(envioUnitarioUsd * cambio * 100) / 100;
            item.preco_custo_portes = portesEur;
            item.preco_custo_figura = Math.max(0, Math.round((precoCusto - portesEur) * 100) / 100);
        } else {
            delete item.preco_custo_portes;
            delete item.preco_custo_figura;
        }
        item.preco_custo = precoCusto;
        item.preco = precoCusto;
        item.preco_custo_moeda = calcularEur ? "EUR" : "USD";
        item.preco_custo_provisorio = !calcularEur;
        item.custo_calculado_lista_atual = calcularEur;
        if (calcularEur) item.custo_eur_confirmado = true;
    });

    copiarPrecoConjuntoPartilhadoFornecedor(itens);
    if (!calcularEur) {
        return {
            aplicado: false,
            pendente,
            totalProdutosUsd,
            envioUsd,
            totalCompraUsd,
            totalUnidades,
            rateioEnvio,
            precosProvisoriosUsd: usarPrecosProvisoriosUsd,
            totalCompraUsdManual: totalCompraUsdManual > 0
        };
    }

    return {
        aplicado: true,
        totalProdutosUsd,
        envioUsd,
        totalCompraUsd,
        totalPagoEur,
        cambio,
        totalUnidades,
        rateioEnvio,
        precosProvisoriosUsd: usarPrecosProvisoriosUsd,
        totalCompraUsdManual: totalCompraUsdManual > 0,
        moeda: "EUR"
    };
}

function lerOpcoesCustoFixoEurFornecedor(contexto = document) {
    if (contexto?.querySelector?.('#fornecedor-edicao-pagamento-1-eur')) sincronizarTotalPagamentosEdicaoFornecedor(contexto);
    const obterValor = (seletor) => converterNumeroListaFornecedor(contexto.querySelector(seletor)?.value || "");
    const precoUnitarioEur = Math.max(0, obterValor("#fornecedor-edicao-os-preco-unitario-eur"));
    const envioEur = Math.max(0, obterValor("#fornecedor-edicao-os-envio-eur"));
    const totalCompraEur = Math.max(0, obterValor("#fornecedor-edicao-os-total-compra-eur"));
    const unidadesPagas = Math.max(0, Math.floor(obterValor("#fornecedor-edicao-unidades-pagas")) || 0);
    // "Preço por figura €" preenchido: é o preço final de cada figura e os pagamentos são ignorados.
    return {
        unidadesPagas,
        precoUnitarioEur,
        envioEur,
        totalCompraEur: precoUnitarioEur > 0 ? 0 : totalCompraEur,
        ativo: precoUnitarioEur > 0 || envioEur > 0 || totalCompraEur > 0
    };
}

function obterResumoCustoFixoEurFornecedor(resumo) {
    if (!resumo?.aplicado) return "";
    if (resumo.modo === "total") {
        const descontoEx = resumo.custoExEur > 0
            ? ` (pago ${formatarMoedaResumoCustoListaAtualFornecedor(resumo.totalPagoEur)} - EX ${formatarMoedaResumoCustoListaAtualFornecedor(resumo.custoExEur)})`
            : "";
        return ` Total compra EUR: ${formatarMoedaResumoCustoListaAtualFornecedor(resumo.totalCompraEur)}${descontoEx} / ${resumo.totalUnidades} unidade(s) a receber = ${formatarMoedaResumoCustoListaAtualFornecedor(resumo.precoUnitarioFinal)} por unidade.`;
    }
    const envio = resumo.envioEur > 0
        ? ` + envio ${formatarMoedaResumoCustoListaAtualFornecedor(resumo.envioEur)} / ${resumo.totalUnidades}`
        : "";
    return ` Preço compra EUR: ${formatarMoedaResumoCustoListaAtualFornecedor(resumo.precoBaseEur)}${envio} = ${formatarMoedaResumoCustoListaAtualFornecedor(resumo.precoUnitarioFinal)} por unidade.`;
}

function aplicarCustoFixoEurItensFornecedor(itens, opcoes = {}) {
    if (!opcoes?.ativo) return { aplicado: false };
    const itensReceber = (itens || []).filter(itemContaParaCustoRealListaAtualFornecedor);
    const totalUnidades = itensReceber.reduce((total, item) => total + Math.max(0, Math.floor(Number(item.quantidade || 0))), 0);
    if (totalUnidades <= 0) {
        return { aplicado: false, erro: "Não há unidades a receber para dividir o custo EUR." };
    }

    // Figuras EX compradas apesar do preço: ficam com o preço escrito nelas, e o valor delas
    // sai do total pago antes de dividir pelas outras.
    const custoExEur = (itens || []).reduce((soma, item) => {
        if (!itemPedidoEstaExFornecedor(item)) return soma;
        const qtd = Math.max(0, Math.floor(Number(item.quantidade || 0)));
        return soma + qtd * Math.max(0, Number(item.preco_custo ?? item.preco ?? 0) || 0);
    }, 0);
    const totalPagoEur = Math.max(0, Number(opcoes.totalCompraEur || 0) || 0);
    const totalCompraEur = totalPagoEur > 0 ? Math.max(0, Math.round((totalPagoEur - custoExEur) * 100) / 100) : 0;
    if (totalPagoEur > 0 && totalCompraEur <= 0) {
        return { aplicado: false, erro: "O valor das figuras EX é igual ou maior do que o total pago." };
    }
    const precoBaseEur = Math.max(0, Number(opcoes.precoUnitarioEur || 0) || 0);
    const envioEur = Math.max(0, Number(opcoes.envioEur || 0) || 0);
    // O preço por figura já inclui os portes (os portes só servem para separar figura / portes).
    // "Figuras pagas": divide o total só pelas figuras pagas (as que vieram a mais, já pagas antes, ficam com o mesmo preço).
    const divisor = Math.max(0, Math.floor(Number(opcoes.unidadesPagas || 0))) || totalUnidades;
    const precoUnitarioFinal = totalCompraEur > 0
        ? totalCompraEur / divisor
        : precoBaseEur;

    if (!Number.isFinite(precoUnitarioFinal) || precoUnitarioFinal <= 0) {
        return { aplicado: false };
    }

    const precoCusto = arredondarPrecoCustoListaAtualFornecedor(precoUnitarioFinal);
    const portesUnidade = envioEur > 0 ? Math.round((envioEur / divisor) * 100) / 100 : 0;
    const figuraUnidade = Math.max(0, Math.round((precoCusto - portesUnidade) * 100) / 100);
    itensReceber.forEach((item) => {
        if (envioEur > 0) {
            item.preco_custo_portes = portesUnidade;
            item.preco_custo_figura = figuraUnidade;
        } else {
            delete item.preco_custo_portes;
            delete item.preco_custo_figura;
        }
        item.preco_custo = precoCusto;
        item.preco = precoCusto;
        item.preco_custo_moeda = "EUR";
        item.preco_custo_provisorio = false;
        item.custo_calculado_lista_atual = true;
        // Fica guardado: o preço desta figura já é o custo real em € (apaga o aviso "preços em USD?").
        item.custo_eur_confirmado = true;
    });
    copiarPrecoConjuntoPartilhadoFornecedor(itens);

    return {
        aplicado: true,
        modo: totalCompraEur > 0 ? "total" : "unitario",
        totalUnidades,
        totalCompraEur,
        totalPagoEur,
        custoExEur,
        precoBaseEur,
        envioEur,
        precoUnitarioFinal: precoCusto,
        moeda: "EUR"
    };
}

function renderizarItensEdicaoPedidoFornecedor(modal, pedido, itens) {
    const lista = modal?.querySelector("#fornecedor-edicao-produtos");
    if (!lista) return;
    // Resumo do cabeçalho acompanha a lista mostrada (ex.: depois de importar a lista do fornecedor).
    const resumoTitulo = modal.querySelector('#fornecedor-edicao-titulo-resumo');
    if (resumoTitulo && typeof formatarResumoCartaoPedidoFornecedor === 'function') {
        resumoTitulo.textContent = formatarResumoCartaoPedidoFornecedor(obterTotaisPedidoFornecedor({ itens: itens || [] }));
    }
    lista.replaceChildren();
    (itens || []).forEach((item, indice) => {
        lista.appendChild(montarLinhaEdicaoProdutoFornecedor(pedido, item, indice));
    });
}

function aplicarCustoFixoEurNaEdicaoFornecedor(modal) {
    const pedido = obterPedidoEdicaoFornecedor(modal);
    if (!pedido) return { aplicado: false, erro: "Encomenda não encontrada para calcular o custo EUR." };
    const opcoes = lerOpcoesCustoFixoEurFornecedor(modal);
    if (!opcoes.ativo) return { aplicado: false };
    const itens = lerItensEditadosPedidoFornecedor(pedido, modal);
    const resumo = aplicarCustoFixoEurItensFornecedor(itens, opcoes);
    if (resumo.erro) return resumo;
    if (!resumo.aplicado) return resumo;
    pedido.itens = itens;
    modal.dataset.itensAlteradosListaFinal = "1";
    renderizarItensEdicaoPedidoFornecedor(modal, pedido, itens);
    return resumo;
}

function criarItemAusenteListaFinalFornecedor(item) {
    if (!item) return false;
    const quantidadeAtual = Math.max(0, Math.floor(Number(item.quantidade || 0)));
    const quantidadeOriginal = Math.max(
        quantidadeAtual,
        Math.floor(Number(item.quantidade_original ?? item.quantidade_inicial ?? item.quantidade ?? quantidadeAtual) || quantidadeAtual)
    );
    if (quantidadeOriginal <= 0) return null;
    const estado = String(item.estado_fornecedor || "").trim().toUpperCase();
    const marcadoEx = Boolean(item.marcado_ex) || estado === "EX";
    if (marcadoEx) return normalizarItemPedidoFornecedor({ ...item, marcado_ex: true, estado_fornecedor: "EX" });
    return normalizarItemPedidoFornecedor({
        ...item,
        quantidade: 0,
        quantidade_original: quantidadeOriginal,
        falta_os: 0,
        data_os: null,
        estado_fornecedor: "IGNORADO_LISTA",
        origem_ajuste: "ignorado-lista",
        data_origem_ajuste: item.data_origem_ajuste || dataOsAgoraFornecedor(),
        marcado_ex: false,
        recebido: 0
    });
}

function processarLinhasListaFinalFornecedor(texto, itensAtuais = [], opcoesCusto = {}) {
    const linhas = String(texto || "").split(/\r?\n/);
    const itens = [];
    const erros = [];
    const foraCatalogo = [];
    const itensUsados = new Set();
    const estadoParser = {};
    let linhasImportadas = 0;
    let osImportadas = 0;

    linhas.forEach((linha, indice) => {
        const analisada = analisarLinhaListaFinalFornecedor(linha, indice + 1, estadoParser);
        if (!analisada) return;
        if (analisada.cabecalho) return;
        if (analisada.erro) {
            erros.push(analisada.erro);
            return;
        }
        linhasImportadas += 1;
        if (analisada.sem_stock_fornecedor) osImportadas += 1;

        let produto = encontrarProdutoListaFinalFornecedor(analisada.referencia);
        // Referência partilhada por várias fichas (conjunto): a linha vai para todas, com o preço total.
        let produtosConjunto = [];
        if (!produto) {
            const candidatos = obterProdutosPorReferenciaFornecedor(analisada.referencia);
            const ativos = candidatos.filter(candidato => candidato?.ativo !== false && !obterBooleanoProdutoFornecedor(candidato?.arquivado));
            produtosConjunto = (ativos.length > 1 ? ativos : candidatos.length > 1 ? candidatos : []);
            if (produtosConjunto.length === 1) { produto = produtosConjunto[0]; produtosConjunto = []; }
            if (produtosConjunto.length > 1) produto = produtosConjunto[0];
        }
        if (!produto) foraCatalogo.push(analisada.referencia);
        const extrasConjunto = produtosConjunto.slice(1);
        let item = criarItemFornecedorAPartirListaFinal(analisada, produto);
        item.sem_stock_fornecedor = Boolean(analisada.sem_stock_fornecedor);
        item.quantidade_os = analisada.sem_stock_fornecedor && Number(analisada.quantidade_os) > 0
            ? Math.floor(Number(analisada.quantidade_os))
            : null;
        item.preco_lista_usd = Math.max(0, Number(analisada.preco_lista_usd ?? analisada.preco_custo ?? 0) || 0);
        if (produto) {
            item.referencia = analisada.referencia;
            item.nome = produto.nome || item.nome;
            item.sku = produto.sku || item.sku || "";
            item.tema = produto.tema || item.tema || "";
            item.subtema = produto.subtema || item.subtema || "";
            item.imagens = produto.imagens || item.imagens || [];
        }
        const existente = obterItemExistenteListaFinalFornecedor(itensAtuais, item);
        if (existente) itensUsados.add(existente);
        const base = item;
        item = fundirItemListaFinalComExistenteFornecedor(item, existente);
        if (item) {
            if (extrasConjunto.length) delete item.conjunto_extra;
            itens.push(item);
        }
        extrasConjunto.forEach((produtoExtra) => {
            let extra = {
                ...base,
                id: produtoExtra.id,
                nome: produtoExtra.nome || base.nome,
                sku: produtoExtra.sku || "",
                tema: produtoExtra.tema || base.tema || "",
                subtema: produtoExtra.subtema || base.subtema || "",
                imagens: produtoExtra.imagens || [],
                conjunto_extra: true
            };
            const existenteExtra = obterItemExistenteListaFinalFornecedor(itensAtuais, extra);
            if (existenteExtra) itensUsados.add(existenteExtra);
            extra = fundirItemListaFinalComExistenteFornecedor(extra, existenteExtra);
            if (extra) {
                extra.conjunto_extra = true;
                itens.push(extra);
            }
        });
    });

    (Array.isArray(itensAtuais) ? itensAtuais : []).forEach((existente) => {
        if (itensUsados.has(existente)) return;
        const ausente = criarItemAusenteListaFinalFornecedor(existente);
        if (ausente) itens.push(ausente);
    });

    const custoReal = calcularCustoRealListaAtualFornecedor(itens, opcoesCusto);
    itens.forEach(limparMetadadosImportacaoListaFinalFornecedor);
    const unidades = itens.reduce((total, item) => total + Math.max(0, Number(item.quantidade || 0)), 0);
    return { itens, erros, foraCatalogo, unidades, linhasImportadas, osImportadas, custoReal };
}

function lerOpcoesCustoListaAtualFornecedor(contexto = document) {
    const obterValor = (seletor) => converterNumeroListaFornecedor(contexto.querySelector(seletor)?.value || "");
    const envioUsd = obterValor("#fornecedor-edicao-envio-usd, #fornecedor-envio-usd");
    const totalCompraUsd = obterValor("#fornecedor-edicao-total-compra-usd, #fornecedor-total-compra-usd");
    const totalPagoEur = obterValor("#fornecedor-edicao-total-eur, #fornecedor-total-eur");
    const rateioSelecionado = contexto.querySelector('input[name="fornecedor-edicao-rateio-envio"]:checked, input[name="fornecedor-rateio-envio"]:checked')?.value || "unidades";
    return {
        envioUsd,
        totalCompraUsd,
        totalPagoEur,
        rateioEnvio: rateioSelecionado === "valor" ? "valor" : "unidades",
        ativo: envioUsd > 0 || totalCompraUsd > 0 || totalPagoEur > 0
    };
}

function calcularTotalPagoEurSobreItensAtuaisFornecedor(itensAtuais = [], opcoesCusto = {}) {
    if (!(Math.max(0, Number(opcoesCusto?.totalPagoEur || 0)) > 0)) {
        return { aplicado: false, erro: "Preenche o Total pago € para recalcular o preço compra." };
    }
    const itens = (Array.isArray(itensAtuais) ? itensAtuais : [])
        .map(item => normalizarItemPedidoFornecedor({ ...item }))
        .filter(Boolean);
    const custoReal = calcularCustoRealListaAtualFornecedor(itens, opcoesCusto);
    if (custoReal?.erro) return { aplicado: false, erro: custoReal.erro };
    if (!custoReal?.aplicado) {
        return { aplicado: false, erro: "Não há preços provisórios em USD suficientes para calcular o preço compra em €." };
    }
    const unidades = itens
        .filter(itemContaParaCustoRealListaAtualFornecedor)
        .reduce((total, item) => total + Math.max(0, Math.floor(Number(item.quantidade || 0))), 0);
    return { aplicado: true, itens, custoReal, unidades };
}

async function aplicarListaFinalFornecedor() {
    const area = document.getElementById("fornecedor-lista-final");
    if (!area) return;
    const textoLista = String(area.value || "");
    if (textoLista.length > FORNECEDOR_LISTA_MAX_CARACTERES) {
        definirStatusFornecedor(`A lista é demasiado grande. Limite: ${FORNECEDOR_LISTA_MAX_CARACTERES.toLocaleString('pt-PT')} caracteres.`, true);
        return;
    }
    if (textoLista.split(/\r?\n/).filter(linha => linha.trim()).length > FORNECEDOR_LISTA_MAX_LINHAS) {
        definirStatusFornecedor(`A lista tem demasiadas linhas. Limite: ${FORNECEDOR_LISTA_MAX_LINHAS} referências por colagem.`, true);
        return;
    }

    const opcoesCusto = lerOpcoesCustoListaAtualFornecedor(document);
    const { itens: importados, erros, foraCatalogo, unidades, linhasImportadas, osImportadas, custoReal } = processarLinhasListaFinalFornecedor(textoLista, fornecedorSelecao, opcoesCusto);
    if (!linhasImportadas || !importados.length) {
        const totalAtual = calcularTotalPagoEurSobreItensAtuaisFornecedor(fornecedorSelecao, opcoesCusto);
        if (!String(textoLista || "").trim() && totalAtual.aplicado) {
            if (!(await mostrarConfirmacaoSite(
                `Aplicar o Total pago € aos preços da encomenda?\n\n${totalAtual.unidades} unidade(s) a receber serão recalculadas para preço compra em €.${obterResumoCustoRealListaAtualFornecedor(totalAtual.custoReal)}`,
                { titulo: "Confirmar preço compra", textoConfirmar: "Aplicar", textoCancelar: "Fechar" }
            ))) {
                return;
            }
            fornecedorSelecao = totalAtual.itens;
            guardarSelecaoFornecedor();
            renderizarResultadosFornecedor();
            renderizarSelecionadosFornecedor();
            definirStatusFornecedor(`Preço compra recalculado em EUR para ${totalAtual.unidades} unidade(s).`);
            return;
        }
        if (!String(textoLista || "").trim() && Math.max(0, Number(opcoesCusto.totalPagoEur || 0)) > 0) {
            definirStatusFornecedor(totalAtual.erro || "Não foi possível aplicar o Total pago € aos itens atuais.", true);
            return;
        }
        const detalhe = erros.length ? ` ${erros.join("; ")}` : "";
        definirStatusFornecedor(`Cole pelo menos uma referência válida antes de aplicar a lista atual.${detalhe}`, true);
        return;
    }
    if (custoReal?.erro) {
        definirStatusFornecedor(custoReal.erro, true);
        return;
    }

    if (!(await mostrarConfirmacaoSite(
        `Aplicar esta lista atual à encomenda?\n\n${linhasImportadas} referência(s) lida(s), ${unidades} unidade(s) a receber${osImportadas ? ` e ${osImportadas} referência(s) OS` : ""}.\nA lista atual da encomenda será substituída e as referências que não vierem na lista ficam como Ignorado na lista.${obterResumoCustoRealListaAtualFornecedor(custoReal)}`,
        { titulo: "Confirmar lista atual", textoConfirmar: "Aplicar", textoCancelar: "Fechar" }
    ))) {
        return;
    }

    fornecedorSelecao = importados;
    guardarSelecaoFornecedor();
    renderizarResultadosFornecedor();
    renderizarSelecionadosFornecedor();

    const avisos = [];
    if (foraCatalogo.length) avisos.push(`${foraCatalogo.length} referência(s) fora do catálogo incluída(s): ${foraCatalogo.join(", ")}`);
    if (erros.length) avisos.push(erros.join("; "));
    definirStatusFornecedor(`${importados.length} linha(s), ${unidades} unidade(s) a receber${osImportadas ? ` e ${osImportadas} OS` : ""} aplicadas à encomenda.${custoReal?.aplicado ? " Preço compra calculado em EUR." : ""}${custoReal?.pendente ? " Preço compra provisório em USD com envio incluído." : ""}${avisos.length ? " " + avisos.join(" | ") : ""}`, Boolean(avisos.length));
}

function limparTextoListaFinalFornecedor() {
    const area = document.getElementById("fornecedor-lista-final");
    if (area) area.value = "";
    definirStatusFornecedor("Texto da lista atual limpo.");
}

function obterPedidoEdicaoFornecedor(modal) {
    const id = modal?.querySelector("#fornecedor-edicao-id")?.value;
    return fornecedorPedidos.find(item => String(item.id) === String(id)) || null;
}

function obterInputsEdicaoMesmaColunaFornecedor(inputAtual) {
    const campo = inputAtual?.dataset?.campo || "";
    if (!["quantidade", "falta_os", "preco_custo"].includes(campo)) return [];

    const lista = inputAtual.closest("#fornecedor-edicao-produtos");
    if (!lista) return [];

    return Array.from(lista.querySelectorAll(".fornecedor-edicao-produto"))
        .map(linha => linha.querySelector(`input[data-campo="${campo}"]`))
        .filter(input => input && !input.disabled && input.offsetParent !== null);
}

function focarCampoEdicaoMesmaColunaFornecedor(inputAtual, direcao) {
    const inputs = obterInputsEdicaoMesmaColunaFornecedor(inputAtual);
    const indiceAtual = inputs.indexOf(inputAtual);
    if (indiceAtual < 0) return false;

    const proximo = inputs[indiceAtual + direcao];
    if (!proximo) return true;

    proximo.focus({ preventScroll: true });
    proximo.select();
    garantirCampoEdicaoVisivelFornecedor(proximo);
    return true;
}

function garantirCampoEdicaoVisivelFornecedor(input) {
    const linha = input?.closest(".fornecedor-edicao-produto") || input;
    const caixa = input?.closest(".fornecedor-edicao-corpo");
    if (!linha || !caixa) return;

    const ajustar = () => {
        const margem = 12;
        const caixaRect = caixa.getBoundingClientRect();
        const linhaRect = linha.getBoundingClientRect();

        if (linhaRect.bottom > caixaRect.bottom - margem) {
            caixa.scrollTop += linhaRect.bottom - caixaRect.bottom + margem;
        } else if (linhaRect.top < caixaRect.top + margem) {
            caixa.scrollTop -= caixaRect.top - linhaRect.top + margem;
        }
    };

    ajustar();
    requestAnimationFrame(ajustar);
}

function montarLinhaEdicaoProdutoFornecedor(pedido, item, indice) {
    const produtoAtual = obterProdutoParaPedidoFornecedor(item) || item;
    const quantidadeOriginal = Math.max(0, Number(item.quantidade_original ?? item.quantidade ?? 0));
    const quantidadeAtual = Math.max(0, Number(item.quantidade || 0));
    const itemMarcadoEx = item.estado_fornecedor === "EX" || item.marcado_ex === true;
    const itemIgnoradoLista = itemIgnoradoListaEdicaoFornecedor(item);
    const itemNaoComprar = itemPedidoNaoComprarFornecedor(item);
    const faltaAtual = itemMarcadoEx || itemNaoComprar
        ? 0
        : itemIgnoradoLista
        ? 0
        : Math.max(0, Number(item.falta_os || Math.max(0, quantidadeOriginal - quantidadeAtual)));
    const precoCustoAtual = Number(item.preco_custo ?? item.custo ?? item.preco ?? 0) || 0;
    const precoProvisorioUsd = Boolean(item.preco_custo_provisorio)
        || String(item.preco_custo_moeda || "").trim().toUpperCase() === "USD";
    const linha = document.createElement("div");
    linha.className = "fornecedor-edicao-produto";
    if (!itemMarcadoEx && (faltaAtual > 0 || item.estado_fornecedor === "OS")) linha.classList.add("tem-os");
    linha.dataset.indice = String(indice);
    linha.dataset.referencia = produtoAtual.referencia || item.referencia || "";
    linha.dataset.sku = produtoAtual.sku || item.sku || "";
    linha.dataset.quantidadeOriginal = String(quantidadeOriginal);
    linha.appendChild(criarImagemFornecedor(produtoAtual, "fornecedor-miniatura pequena"));

    const info = document.createElement("div");
    info.className = "fornecedor-info";
    const produtoIdFicha = produtoAtual?.id || item.id_produto || item.produto_id || "";
    const nome = document.createElement(produtoIdFicha ? "button" : "strong");
    nome.textContent = produtoAtual.nome || item.nome || "Produto";
    if (produtoIdFicha) {
        nome.type = "button";
        nome.className = "fornecedor-edicao-nome-botao";
        nome.title = "Abrir ficha da figura";
        nome.addEventListener("click", () => {
            if (typeof abrirEdicaoProdutoMapa === "function") abrirEdicaoProdutoMapa(produtoIdFicha);
        });
    }
    const ids = document.createElement("span");
    ids.className = "fornecedor-identificadores";
    ids.textContent = `Ref. ${produtoAtual.referencia || item.referencia || "-"} | SKU ${produtoAtual.sku || item.sku || "-"}`;
    const ajuste = document.createElement("span");
    ajuste.className = itemMarcadoEx
        ? "fornecedor-ajuste-os fornecedor-ajuste-ex ativo"
        : itemIgnoradoLista
        ? "fornecedor-ajuste-os ativo"
        : (faltaAtual > 0 ? "fornecedor-ajuste-os ativo" : "fornecedor-ajuste-os");
    // Sem "desde <data>": a data da marcação fica guardada e aparece na coluna Origem da encomenda.
    const dataOsTexto = "";
    ajuste.textContent = itemMarcadoEx
        ? `Inicial: ${quantidadeOriginal} | EX${quantidadeAtual <= 0 && quantidadeOriginal > 0 ? " | Não comprar" : ""}${dataOsTexto}`
        : itemNaoComprar
        ? `Inicial: ${quantidadeOriginal} | Não comprar`
        : itemIgnoradoLista
        ? `Inicial: ${quantidadeOriginal} | Ignorado na lista`
        : faltaAtual > 0
        ? `Inicial: ${quantidadeOriginal} | OS: ${faltaAtual}${dataOsTexto}`
        : `Inicial: ${quantidadeOriginal}`;
    if (item.origem_ajuste && !itemIgnoradoLista && !itemNaoComprar && !item.data_os) {
        // Só a data do ajuste (sem texto "Ajustado pela lista…" / "Adicionado depois").
        const dataAjuste = item.data_origem_ajuste ? formatarDataOsCurtaFornecedor(item.data_origem_ajuste) : "";
        if (dataAjuste) ajuste.textContent += ` | ${dataAjuste}`;
    }
    if (item.conjunto_extra) ajuste.textContent += " | conjunto (preço da ref.)";
    info.append(nome, ids, ajuste);

    const campos = document.createElement("div");
    campos.className = "fornecedor-edicao-produto-campos";
    const quantidade = document.createElement("label");
    quantidade.textContent = "A receber";
    const quantidadeInput = document.createElement("input");
    quantidadeInput.type = "text";
    quantidadeInput.inputMode = "numeric";
    quantidadeInput.autocomplete = "off";
    quantidadeInput.value = String(quantidadeAtual);
    quantidadeInput.dataset.campo = "quantidade";
    quantidade.appendChild(quantidadeInput);

    const falta = document.createElement("label");
    falta.textContent = "OS/Falta";
    const faltaInput = document.createElement("input");
    faltaInput.type = "text";
    faltaInput.inputMode = "numeric";
    faltaInput.autocomplete = "off";
    faltaInput.value = String(faltaAtual);
    faltaInput.dataset.campo = "falta_os";
    falta.appendChild(faltaInput);

    const precoCusto = document.createElement("label");
    precoCusto.textContent = precoProvisorioUsd ? "Preço compra USD" : "Preço compra";
    const precoCustoInput = document.createElement("input");
    precoCustoInput.type = "text";
    precoCustoInput.inputMode = "decimal";
    precoCustoInput.autocomplete = "off";
    precoCustoInput.value = precoCustoAtual.toFixed(2).replace(".", ",");
    precoCustoInput.dataset.campo = "preco_custo";
    precoCusto.appendChild(precoCustoInput);

    const recebido = document.createElement("div");
    recebido.className = "fornecedor-edicao-recebido-info";
    const recebidoAtual = ["A preparar", "Encomendada", "Caixote recebido"].includes(pedido.estado)
        ? 0
        : Math.max(0, Number(item.recebido || 0));
    recebido.dataset.campo = "recebido";
    recebido.dataset.valor = String(recebidoAtual);
    const recebidoTitulo = document.createElement("strong");
    recebidoTitulo.textContent = "Recebido";
    const recebidoValor = document.createElement("span");
    recebidoValor.textContent = String(recebidoAtual);
    recebido.append(recebidoTitulo, recebidoValor);

    const marcarOs = document.createElement("label");
    marcarOs.className = "fornecedor-edicao-marcar-os";
    marcarOs.title = "Marca a figura como OS neste fornecedor e regista a data na ficha do produto";
    const marcarOsInput = document.createElement("input");
    marcarOsInput.type = "checkbox";
    marcarOsInput.dataset.campo = "marcar_os";
    marcarOsInput.checked = !itemMarcadoEx && !itemIgnoradoLista && !itemNaoComprar && (faltaAtual > 0 || item.estado_fornecedor === "OS");
    marcarOs.append(marcarOsInput, document.createTextNode(" Marcar OS"));

    const marcarEx = document.createElement("label");
    marcarEx.className = "fornecedor-edicao-marcar-ex";
    marcarEx.title = "Marca a figura como EX (preço demasiado caro neste fornecedor) e regista a data na ficha do produto";
    const marcarExInput = document.createElement("input");
    marcarExInput.type = "checkbox";
    marcarExInput.dataset.campo = "marcar_ex";
    marcarExInput.checked = itemMarcadoEx;
    marcarEx.append(marcarExInput, document.createTextNode(" Marcar EX"));

    // "Não comprar": fica na encomenda com 0 a receber, guarda o preço e a data do fornecedor,
    // sem OS nem EX na ficha do produto.
    const naoComprar = document.createElement("label");
    naoComprar.className = "fornecedor-edicao-marcar-nc";
    naoComprar.title = "Não comprar nesta encomenda: guarda o preço e a data do fornecedor, sem marcar OS nem EX";
    const naoComprarInput = document.createElement("input");
    naoComprarInput.type = "checkbox";
    naoComprarInput.dataset.campo = "nao_comprar";
    // EX sem quantidade = EX não comprada: mostra as duas caixas ligadas.
    naoComprarInput.checked = itemNaoComprar || (itemMarcadoEx && quantidadeAtual <= 0 && quantidadeOriginal > 0);
    if (Number.isFinite(Number(item.preco_base_ex)) && item.preco_base_ex !== null && item.preco_base_ex !== "") {
        linha.dataset.precoBaseEx = String(item.preco_base_ex);
    }
    if (Number(item.extra_ex_usd) > 0) linha.dataset.extraExUsd = String(item.extra_ex_usd);
    naoComprar.append(naoComprarInput, document.createTextNode(" Não comprar"));
    // "Não comprar" e "Marcar EX" são independentes: EX diz que o fornecedor a considera cara
    // (com o preço dele); "Não comprar" decide se vem ou não. EX + Não comprar = EX não comprada.
    naoComprarInput.addEventListener("change", () => {
        if (naoComprarInput.checked) {
            marcarOsInput.checked = false;
            faltaInput.value = "0";
            quantidadeInput.value = "0";
        } else {
            quantidadeInput.value = String(quantidadeOriginal);
        }
        atualizarAjuste();
    });

    marcarExInput.addEventListener("change", () => {
        if (marcarExInput.checked) {
            if (marcarOsInput.checked) {
                marcarOsInput.checked = false;
                // Deixa de ser OS: volta à quantidade pedida (a não ser que esteja em "Não comprar").
                if (!naoComprarInput.checked) quantidadeInput.value = String(quantidadeOriginal);
            }
            faltaInput.value = "0";
            // Marcar EX já não tira a figura da encomenda: continua a vir, salvo se "Não comprar".
        } else if (!naoComprarInput.checked && lerNumeroCampo(quantidadeInput) <= 0) {
            quantidadeInput.value = String(quantidadeOriginal);
        }
        atualizarAjuste();
    });
    marcarOsInput.addEventListener("change", () => {
        if (marcarOsInput.checked && marcarExInput.checked) marcarExInput.checked = false;
        if (marcarOsInput.checked) naoComprarInput.checked = false;
    });

    const remover = document.createElement("button");
    remover.type = "button";
    remover.className = "fornecedor-edicao-remover-x";
    remover.textContent = "\u2715";
    remover.title = "Remover figura da encomenda";
    remover.setAttribute("aria-label", `Remover ${nome.textContent} da encomenda`);
    const removerInput = document.createElement("input");
    removerInput.type = "checkbox";
    removerInput.hidden = true;
    removerInput.dataset.campo = "remover";
    remover.addEventListener("click", async () => {
        const confirmado = typeof mostrarConfirmacaoSite === "function"
            ? await mostrarConfirmacaoSite(`Remover ${nome.textContent} da encomenda?`, {
                titulo: "Remover figura",
                textoConfirmar: "Remover"
            })
            : window.confirm(`Remover ${nome.textContent} da encomenda?`);
        if (!confirmado) return;
        removerInput.checked = true;
        linha.dataset.removido = "1";
        linha.hidden = true;
        const status = linha.closest("#fornecedor-edicao-modal")?.querySelector("#fornecedor-edicao-status");
        definirStatusEdicaoFornecedor(status, "aviso", `${nome.textContent} removida da lista. Clica em Gravar para guardar.`);
    });

    const lerNumeroCampo = (input, casas = 0) => {
        const bruto = String(input?.value || "").trim().replace(",", ".");
        const numero = Number(bruto);
        if (!Number.isFinite(numero) || numero < 0) return 0;
        if (casas <= 0) return Math.floor(numero);
        return Math.round(numero * (10 ** casas)) / (10 ** casas);
    };
    const atualizarAjuste = () => {
        const faltaValor = lerNumeroCampo(faltaInput);
        ajuste.className = marcarExInput.checked
            ? "fornecedor-ajuste-os fornecedor-ajuste-ex ativo"
            : naoComprarInput.checked
                ? "fornecedor-ajuste-os fornecedor-ajuste-nc ativo"
            : faltaValor > 0
                ? "fornecedor-ajuste-os ativo"
                : "fornecedor-ajuste-os";
        ajuste.textContent = marcarExInput.checked
            ? `Inicial: ${quantidadeOriginal} | EX${naoComprarInput.checked ? " | Não comprar" : ""}`
            : naoComprarInput.checked
            ? `Inicial: ${quantidadeOriginal} | Não comprar`
            : faltaValor > 0
            ? `Inicial: ${quantidadeOriginal} | OS: ${faltaValor}`
            : `Inicial: ${quantidadeOriginal}`;
        linha.classList.toggle("tem-os", !marcarExInput.checked && !naoComprarInput.checked && (faltaValor > 0 || marcarOsInput.checked));
    };

    const sincronizarFalta = () => {
        const pedidoValor = lerNumeroCampo(quantidadeInput);
        quantidadeInput.value = String(pedidoValor);
        if (naoComprarInput.checked) {
            // Pôr quantidade numa figura "Não comprar" volta a comprá-la.
            if (pedidoValor > 0) naoComprarInput.checked = false;
            else {
                atualizarAjuste();
                return;
            }
        }
        if (marcarExInput.checked) {
            // Marcado como EX: a quantidade pode ser ajustada livremente (comprar apesar do preço)
            // sem mexer em OS/Falta nem desmarcar EX. Com quantidade > 0 conta como comprada.
            atualizarAjuste();
            return;
        }
        const faltaValor = Math.max(0, quantidadeOriginal - pedidoValor);
        faltaInput.value = String(faltaValor);
        marcarOsInput.checked = faltaValor > 0;
        atualizarAjuste();
    };
    const sincronizarQuantidade = () => {
        const faltaValor = lerNumeroCampo(faltaInput);
        faltaInput.value = String(faltaValor);
        quantidadeInput.value = String(Math.max(0, quantidadeOriginal - faltaValor));
        marcarOsInput.checked = !marcarExInput.checked && faltaValor > 0;
        atualizarAjuste();
    };
    const confirmarPreco = () => {
        const preco = lerNumeroCampo(precoCustoInput, 2);
        precoCustoInput.value = preco.toFixed(2).replace(".", ",");
    };
    marcarOsInput.addEventListener("change", () => {
        if (marcarOsInput.checked) {
            const quantidadeAtualLinha = lerNumeroCampo(quantidadeInput);
            if (quantidadeAtualLinha >= quantidadeOriginal) {
                faltaInput.value = String(Math.max(1, quantidadeOriginal));
                quantidadeInput.value = "0";
            } else {
                const faltaValor = Math.max(1, quantidadeOriginal - quantidadeAtualLinha, lerNumeroCampo(faltaInput));
                faltaInput.value = String(faltaValor);
                quantidadeInput.value = String(Math.max(0, quantidadeOriginal - faltaValor));
            }
        } else {
            faltaInput.value = "0";
            quantidadeInput.value = String(quantidadeOriginal);
        }
        atualizarAjuste();
    });
    // Aceitar valor ao sair da célula (clicar fora) ou ao pressionar Enter
    quantidadeInput.addEventListener("change", sincronizarFalta);
    quantidadeInput.addEventListener("blur", sincronizarFalta);
    faltaInput.addEventListener("change", sincronizarQuantidade);
    faltaInput.addEventListener("blur", sincronizarQuantidade);
    precoCustoInput.addEventListener("change", confirmarPreco);
    precoCustoInput.addEventListener("blur", confirmarPreco);
    [quantidadeInput, faltaInput, precoCustoInput].forEach((inputNumero) => {
        inputNumero.addEventListener("keydown", (evento) => {
            if (evento.key === "Tab") {
                evento.preventDefault();
                evento.stopPropagation();
                evento.stopImmediatePropagation?.();
                const direcao = evento.shiftKey ? -1 : 1;
                focarCampoEdicaoMesmaColunaFornecedor(inputNumero, direcao);
                return;
            }
            if (evento.key === "Enter") {
                evento.preventDefault();
                inputNumero.blur();
            }
        });
    });

    campos.append(quantidade, falta, precoCusto, recebido, marcarOs, marcarEx, naoComprar, remover, removerInput);
    linha.append(info, campos);
    return linha;
}

function linhaEdicaoContemReferenciaFornecedor(linha, referencia) {
    if (!referencia) return false;
    return correspondeReferenciaListaFornecedor(linha.dataset.referencia, referencia);
}

async function aplicarListaFinalNaEdicaoFornecedor() {
    const modal = document.getElementById("fornecedor-edicao-modal");
    if (!modal || modal.hidden) return;
    const area = modal.querySelector("#fornecedor-edicao-lista-final");
    const status = modal.querySelector("#fornecedor-edicao-status");
    const texto = String(area?.value || "");
    if (texto.length > FORNECEDOR_LISTA_MAX_CARACTERES) {
        definirStatusEdicaoFornecedor(status, "erro", `A lista é demasiado grande. Limite: ${FORNECEDOR_LISTA_MAX_CARACTERES.toLocaleString('pt-PT')} caracteres.`);
        return;
    }
    if (texto.split(/\r?\n/).filter(linha => linha.trim()).length > FORNECEDOR_LISTA_MAX_LINHAS) {
        definirStatusEdicaoFornecedor(status, "erro", `A lista tem demasiadas linhas. Limite: ${FORNECEDOR_LISTA_MAX_LINHAS} referências por colagem.`);
        return;
    }

    const pedido = obterPedidoEdicaoFornecedor(modal);
    if (!pedido) {
        definirStatusEdicaoFornecedor(status, "erro", "Encomenda não encontrada para aplicar a lista.");
        return;
    }

    const opcoesCusto = lerOpcoesCustoListaAtualFornecedor(modal);
    const { itens, erros, foraCatalogo, unidades, linhasImportadas, osImportadas, custoReal } = processarLinhasListaFinalFornecedor(texto, pedido.itens || [], opcoesCusto);
    if (!linhasImportadas || !itens.length) {
        const totalAtual = calcularTotalPagoEurSobreItensAtuaisFornecedor(pedido.itens || [], opcoesCusto);
        if (!String(texto || "").trim() && totalAtual.aplicado) {
            if (!(await mostrarConfirmacaoSite(
                `Aplicar o Total pago € aos preços da encomenda?\n\n${totalAtual.unidades} unidade(s) a receber serão recalculadas para preço compra em €.${obterResumoCustoRealListaAtualFornecedor(totalAtual.custoReal)}`,
                { titulo: "Confirmar preço compra", textoConfirmar: "Aplicar", textoCancelar: "Fechar" }
            ))) {
                return;
            }
            pedido.itens = totalAtual.itens;
            modal.dataset.itensAlteradosListaFinal = "1";
            renderizarItensEdicaoPedidoFornecedor(modal, pedido, totalAtual.itens);
            definirStatusEdicaoFornecedor(
                status,
                "sucesso",
                `Preço compra recalculado em EUR para ${totalAtual.unidades} unidade(s). Clica em Gravar para guardar.`
            );
            return;
        }
        if (!String(texto || "").trim() && Math.max(0, Number(opcoesCusto.totalPagoEur || 0)) > 0) {
            definirStatusEdicaoFornecedor(status, "erro", totalAtual.erro || "Não foi possível aplicar o Total pago € aos itens atuais.");
            return;
        }
        definirStatusEdicaoFornecedor(status, "erro", erros.length ? erros.join("; ") : "Cole pelo menos uma referência válida antes de aplicar a lista atual.");
        return;
    }
    if (custoReal?.erro) {
        definirStatusEdicaoFornecedor(status, "erro", custoReal.erro);
        return;
    }

    if (!(await mostrarConfirmacaoSite(
        `Aplicar esta lista atual à encomenda?\n\n${linhasImportadas} referência(s) lida(s), ${unidades} unidade(s) a receber${osImportadas ? ` e ${osImportadas} referência(s) OS` : ""}.\nA lista atual da encomenda será substituída e as referências que não vierem na lista ficam como Ignorado na lista.${obterResumoCustoRealListaAtualFornecedor(custoReal)}`,
        { titulo: "Confirmar lista atual", textoConfirmar: "Aplicar", textoCancelar: "Fechar" }
    ))) {
        return;
    }

    pedido.itens = itens;
    modal.dataset.itensAlteradosListaFinal = "1";
    renderizarItensEdicaoPedidoFornecedor(modal, pedido, itens);

    const avisos = [];
    if (foraCatalogo.length) avisos.push(`${foraCatalogo.length} referência(s) fora do catálogo incluída(s): ${foraCatalogo.join(", ")}`);
    // Figuras da encomenda que o fornecedor não pôs na lista (ficam "Ignorado na lista").
    const ignoradas = itens.filter(itemIgnoradoListaEdicaoFornecedor)
        .map(item => item.referencia || item.sku || item.nome || "sem referência");
    if (ignoradas.length) avisos.push(`${ignoradas.length} ignorada(s) pelo fornecedor (não vieram na lista): ${ignoradas.join(", ")}`);
    if (erros.length) avisos.push(erros.join("; "));
    definirStatusEdicaoFornecedor(
        status,
        avisos.length ? "aviso" : "sucesso",
        `Lista aplicada: ${itens.length} linha(s), ${unidades} unidade(s) a receber${osImportadas ? ` e ${osImportadas} OS` : ""}.${custoReal?.aplicado ? " Preço compra calculado em EUR." : ""}${custoReal?.pendente ? " Preço compra provisório em USD com envio incluído." : ""}${avisos.length ? " " + avisos.join(" | ") : ""}`
    );
}

function limparListaFinalEdicaoFornecedor() {
    const modal = document.getElementById("fornecedor-edicao-modal");
    const area = modal?.querySelector("#fornecedor-edicao-lista-final");
    if (area) area.value = "";
    const envio = modal?.querySelector("#fornecedor-edicao-envio-usd");
    const totalCompraUsd = modal?.querySelector("#fornecedor-edicao-total-compra-usd");
    const total = modal?.querySelector("#fornecedor-edicao-total-eur");
    if (envio) envio.value = "";
    if (totalCompraUsd) totalCompraUsd.value = "";
    if (total) total.value = "";
}

function analisarLinhaListaOsFornecedor(linha, numeroLinha) {
    const partes = dividirLinhaListaFinalFornecedor(linha).map((parte) => String(parte || "").trim()).filter(Boolean);
    if (!partes.length) return null;

    const referencia = partes[0];
    if (!referencia) {
        return { erro: `linha ${numeroLinha}: referência inválida`, original: linha };
    }

    let quantidadeOs = null;
    if (partes.length >= 2) {
        const quantidade = Math.floor(converterNumeroListaFornecedor(partes[1]));
        if (quantidade > 0) quantidadeOs = quantidade;
        else if (/^\d+([.,]\d+)?$/.test(String(partes[1]).replace(/\s/g, ""))) {
            return { erro: `linha ${numeroLinha}: quantidade OS inválida`, original: linha };
        }
    }

    return { referencia, quantidadeOs, original: linha };
}

function processarLinhasListaOsFornecedor(texto) {
    const linhas = String(texto || "").split(/\r?\n/);
    const itens = [];
    const erros = [];

    linhas.forEach((linha, indice) => {
        const analisada = analisarLinhaListaOsFornecedor(linha, indice + 1);
        if (!analisada) return;
        if (analisada.erro) {
            erros.push(analisada.erro);
            return;
        }
        itens.push(analisada);
    });

    return { itens, erros };
}

function analisarLinhaListaExFornecedor(linha, numeroLinha) {
    const partes = dividirLinhaListaFinalFornecedor(linha).map((parte) => String(parte || "").trim()).filter(Boolean);
    if (!partes.length) return null;

    const referencia = partes[0];
    if (!referencia) {
        return { erro: `linha ${numeroLinha}: referência inválida`, original: linha };
    }
    // Formato do fornecedor: REF  QTD  VALOR (valor da linha em USD = extra pedido pelo fornecedor).
    let quantidadeEx = null;
    let valorExUsd = null;
    if (partes.length >= 2) {
        const qtd = Math.floor(converterNumeroListaFornecedor(partes[1]));
        if (qtd > 0) quantidadeEx = qtd;
    }
    if (partes.length >= 3) {
        const valor = converterNumeroListaFornecedor(partes[2]);
        if (valor > 0) valorExUsd = valor;
    }
    return { referencia, quantidadeEx, valorExUsd, original: linha };
}

function processarLinhasListaExFornecedor(texto) {
    const linhas = String(texto || "").split(/\r?\n/);
    const itens = [];
    const erros = [];

    linhas.forEach((linha, indice) => {
        const analisada = analisarLinhaListaExFornecedor(linha, indice + 1);
        if (!analisada) return;
        if (analisada.erro) {
            erros.push(analisada.erro);
            return;
        }
        itens.push(analisada);
    });

    return { itens, erros };
}

function aplicarListaOsNaLinhaEdicaoFornecedor(linha, quantidadeOsIndicada = null) {
    if (linha?.dataset?.removido === "1") return false;
    const quantidadeOriginal = Math.max(0, Math.floor(Number(linha.dataset.quantidadeOriginal || 0)));
    const quantidadeInput = linha.querySelector('[data-campo="quantidade"]');
    const faltaInput = linha.querySelector('[data-campo="falta_os"]');
    const marcarOsInput = linha.querySelector('[data-campo="marcar_os"]');
    const marcarExInput = linha.querySelector('[data-campo="marcar_ex"]');
    const removerInput = linha.querySelector('[data-campo="remover"]');
    if (!quantidadeInput || !faltaInput || !marcarOsInput) return false;

    const faltaOs = Math.max(
        1,
        Math.min(
            quantidadeOriginal || 1,
            quantidadeOsIndicada == null ? (quantidadeOriginal || 1) : Math.floor(Number(quantidadeOsIndicada) || 0)
        )
    );
    if (removerInput) removerInput.checked = false;
    if (marcarExInput) marcarExInput.checked = false;
    marcarOsInput.checked = true;
    faltaInput.value = String(faltaOs);
    quantidadeInput.value = String(Math.max(0, quantidadeOriginal - faltaOs));
    linha.classList.add("tem-os");

    const ajuste = linha.querySelector(".fornecedor-ajuste-os");
    if (ajuste) {
        ajuste.className = "fornecedor-ajuste-os ativo";
        ajuste.textContent = `Inicial: ${quantidadeOriginal} | OS: ${faltaOs}`;
    }
    return true;
}

// Preço normal de uma figura nesta encomenda: "Preço por figura €" se preenchido; senão o preço
// mais usado nas figuras não EX com preço (ex. Lote 50 = 0,57 €).
function obterPrecoBaseHabitualEdicaoFornecedor(contexto) {
    const precoFixo = converterNumeroListaFornecedor(contexto?.querySelector?.("#fornecedor-edicao-os-preco-unitario-eur")?.value || "");
    if (precoFixo > 0) return precoFixo;
    const contagem = new Map();
    (contexto?.querySelectorAll?.(".fornecedor-edicao-produto") || []).forEach((linha) => {
        if (linha.dataset.removido === "1") return;
        if (linha.querySelector('[data-campo="marcar_ex"]')?.checked) return;
        const preco = Math.round(converterNumeroListaFornecedor(linha.querySelector('[data-campo="preco_custo"]')?.value || "") * 100) / 100;
        if (preco > 0) contagem.set(preco, (contagem.get(preco) || 0) + 1);
    });
    let melhor = 0;
    let vezes = 0;
    contagem.forEach((total, preco) => {
        if (total > vezes) { melhor = preco; vezes = total; }
    });
    return melhor;
}

// Soma ao preço de compra o extra EX por unidade (valor da linha em USD ÷ quantidade × câmbio).
// O preço sem extra fica em data-preco-base-ex, para colar a lista outra vez não somar duas vezes.
function aplicarPrecoExNaLinhaEdicaoFornecedor(linha, valorExUsd, quantidadeEx, cambio) {
    const precoInput = linha.querySelector('[data-campo="preco_custo"]');
    if (!precoInput || !(valorExUsd > 0) || !(cambio > 0)) return null;
    const quantidadeOriginal = Math.max(0, Math.floor(Number(linha.dataset.quantidadeOriginal || 0)));
    const unidades = Math.max(1, Math.floor(Number(quantidadeEx || 0)) || quantidadeOriginal || 1);
    // Base guardada de uma aplicação anterior (pode ser 0 se a figura não tinha preço: aí usa o habitual).
    const temBase = linha.dataset.precoBaseEx !== undefined && linha.dataset.precoBaseEx !== "";
    let base = temBase
        ? Math.max(0, Number(linha.dataset.precoBaseEx) || 0)
        : Math.max(0, converterNumeroListaFornecedor(precoInput.value));
    // Figura sem preço (ex. substituta acabada de juntar): a base é o preço habitual da encomenda,
    // senão o extra era somado a 0 €.
    if (!(base > 0)) base = obterPrecoBaseHabitualEdicaoFornecedor(linha.closest("#fornecedor-edicao-modal") || document);
    const extraUnitarioEur = (valorExUsd / unidades) * cambio;
    const novo = Math.round((base + extraUnitarioEur) * 100) / 100;
    linha.dataset.precoBaseEx = String(base);
    linha.dataset.extraExUsd = String(Math.round((valorExUsd / unidades) * 10000) / 10000);
    precoInput.value = novo.toFixed(2).replace(".", ",");
    return novo;
}

function aplicarListaExNaLinhaEdicaoFornecedor(linha) {
    if (linha?.dataset?.removido === "1") return false;
    const quantidadeOriginal = Math.max(0, Math.floor(Number(linha.dataset.quantidadeOriginal || 0)));
    const quantidadeInput = linha.querySelector('[data-campo="quantidade"]');
    const faltaInput = linha.querySelector('[data-campo="falta_os"]');
    const marcarOsInput = linha.querySelector('[data-campo="marcar_os"]');
    const marcarExInput = linha.querySelector('[data-campo="marcar_ex"]');
    const removerInput = linha.querySelector('[data-campo="remover"]');
    if (!quantidadeInput || !faltaInput || !marcarExInput) return false;

    if (removerInput) removerInput.checked = false;
    const naoComprarInput = linha.querySelector('[data-campo="nao_comprar"]');
    const eraOs = Boolean(marcarOsInput?.checked);
    if (marcarOsInput) marcarOsInput.checked = false;
    marcarExInput.checked = true;
    faltaInput.value = "0";
    // EX já não tira a figura da encomenda: continua a vir (salvo se já estava em "Não comprar").
    const naoComprar = Boolean(naoComprarInput?.checked);
    if (naoComprar) quantidadeInput.value = "0";
    else if (eraOs || Math.floor(Number(quantidadeInput.value || 0)) <= 0) quantidadeInput.value = String(quantidadeOriginal);
    linha.classList.remove("tem-os");

    const ajuste = linha.querySelector(".fornecedor-ajuste-os");
    if (ajuste) {
        ajuste.className = "fornecedor-ajuste-os fornecedor-ajuste-ex ativo";
        ajuste.textContent = `Inicial: ${quantidadeOriginal} | EX${naoComprar ? " | Não comprar" : ""}`;
    }
    return true;
}

async function aplicarListaOsNaEdicaoFornecedor() {
    const modal = document.getElementById("fornecedor-edicao-modal");
    if (!modal || modal.hidden) return;
    const area = modal.querySelector("#fornecedor-edicao-lista-os");
    const status = modal.querySelector("#fornecedor-edicao-status");
    const texto = String(area?.value || "");

    if (texto.length > FORNECEDOR_LISTA_MAX_CARACTERES) {
        definirStatusEdicaoFornecedor(status, "erro", `A lista OS é demasiado grande. Limite: ${FORNECEDOR_LISTA_MAX_CARACTERES.toLocaleString("pt-PT")} caracteres.`);
        return;
    }
    if (texto.split(/\r?\n/).filter((linha) => linha.trim()).length > FORNECEDOR_LISTA_MAX_LINHAS) {
        definirStatusEdicaoFornecedor(status, "erro", `A lista OS tem demasiadas linhas. Limite: ${FORNECEDOR_LISTA_MAX_LINHAS} referências por colagem.`);
        return;
    }

    const { itens, erros } = processarLinhasListaOsFornecedor(texto);
    if (!itens.length) {
        definirStatusEdicaoFornecedor(status, "erro", erros.length ? erros.join("; ") : "Cole a lista OS do fornecedor antes de aplicar.");
        return;
    }

    const linhas = Array.from(modal.querySelectorAll(".fornecedor-edicao-produto"));
    const aplicar = [];
    const naoEncontradas = [];
    const vistas = new Set();

    itens.forEach((item) => {
        const chave = normalizarReferenciaListaFornecedor(item.referencia);
        if (vistas.has(chave)) return;
        vistas.add(chave);

        const linha = linhas.find((atual) => linhaEdicaoContemReferenciaFornecedor(atual, item.referencia));
        if (!linha) {
            naoEncontradas.push(item.referencia);
            return;
        }
        aplicar.push({ referencia: item.referencia, quantidadeOs: item.quantidadeOs, linha });
    });

    const avisos = [];
    if (naoEncontradas.length) {
        avisos.push(`${naoEncontradas.length} não estão nesta encomenda: ${naoEncontradas.join(", ")}`);
    }
    if (erros.length) avisos.push(erros.join("; "));
    if (!aplicar.length) {
        definirStatusEdicaoFornecedor(
            status,
            "erro",
            avisos.length
                ? `Nenhuma figura OS aplicada. ${avisos.join(" | ")}`
                : "Nenhuma figura da lista OS coincide com esta encomenda."
        );
        return;
    }

    if (!(await mostrarConfirmacaoSite(
        `Marcar ${aplicar.length} figura(s) como OS?\n\nEssas figuras vão sair do “a receber” e ficar marcadas como OS/Falta.${avisos.length ? "\n\nAtenção: " + avisos.join(" | ") : ""}`,
        { titulo: "Confirmar lista OS", textoConfirmar: "Marcar OS", textoCancelar: "Fechar" }
    ))) {
        return;
    }

    const aplicadas = [];
    aplicar.forEach((item) => {
        if (aplicarListaOsNaLinhaEdicaoFornecedor(item.linha, item.quantidadeOs)) {
            aplicadas.push(item.referencia);
        }
    });
    const resumoCusto = aplicarCustoFixoEurNaEdicaoFornecedor(modal);
    if (resumoCusto.erro) {
        definirStatusEdicaoFornecedor(status, "aviso", `${aplicadas.length} figura(s) marcada(s) como OS. ${resumoCusto.erro}`);
        return;
    }
    definirStatusEdicaoFornecedor(
        status,
        avisos.length ? "aviso" : "sucesso",
        `${aplicadas.length} figura(s) marcada(s) como OS (removidas do a receber).${resumoCusto.aplicado ? obterResumoCustoFixoEurFornecedor(resumoCusto) : ""}${avisos.length ? " " + avisos.join(" | ") : ""}`
    );
}

async function aplicarListaExNaEdicaoFornecedor() {
    const modal = document.getElementById("fornecedor-edicao-modal");
    if (!modal || modal.hidden) return;
    const area = modal.querySelector("#fornecedor-edicao-lista-ex");
    const status = modal.querySelector("#fornecedor-edicao-status");
    const texto = String(area?.value || "");

    if (texto.length > FORNECEDOR_LISTA_MAX_CARACTERES) {
        definirStatusEdicaoFornecedor(status, "erro", `A lista EX é demasiado grande. Limite: ${FORNECEDOR_LISTA_MAX_CARACTERES.toLocaleString("pt-PT")} caracteres.`);
        return;
    }
    if (texto.split(/\r?\n/).filter((linha) => linha.trim()).length > FORNECEDOR_LISTA_MAX_LINHAS) {
        definirStatusEdicaoFornecedor(status, "erro", `A lista EX tem demasiadas linhas. Limite: ${FORNECEDOR_LISTA_MAX_LINHAS} referências por colagem.`);
        return;
    }

    const { itens, erros } = processarLinhasListaExFornecedor(texto);
    if (!itens.length) {
        definirStatusEdicaoFornecedor(status, "erro", erros.length ? erros.join("; ") : "Cole a lista EX do fornecedor antes de aplicar.");
        return;
    }

    const linhas = Array.from(modal.querySelectorAll(".fornecedor-edicao-produto"));
    const aplicar = [];
    const naoEncontradas = [];
    const vistas = new Set();

    itens.forEach((item) => {
        const chave = normalizarReferenciaListaFornecedor(item.referencia);
        if (vistas.has(chave)) return;
        vistas.add(chave);

        const linha = linhas.find((atual) => linhaEdicaoContemReferenciaFornecedor(atual, item.referencia));
        if (!linha) {
            naoEncontradas.push(item.referencia);
            return;
        }
        aplicar.push({ referencia: item.referencia, linha, quantidadeEx: item.quantidadeEx, valorExUsd: item.valorExUsd });
    });

    const comValor = aplicar.filter((item) => item.valorExUsd > 0);
    const cambioInput = modal.querySelector("#fornecedor-edicao-ex-cambio");
    const cambio = converterNumeroListaFornecedor(cambioInput?.value || "");
    if (comValor.length && !(cambio > 0)) {
        definirStatusEdicaoFornecedor(status, "erro", "A lista EX traz valores em USD: preenche o câmbio (1 USD = ? €) para somar o extra ao preço de compra.");
        cambioInput?.focus();
        return;
    }
    if (cambio > 0) {
        try { localStorage.setItem("fp_fornecedor_ex_cambio", String(cambio)); } catch (erro) { /* sem armazenamento */ }
    }

    const avisos = [];
    if (naoEncontradas.length) {
        avisos.push(`${naoEncontradas.length} não estão nesta encomenda: ${naoEncontradas.join(", ")}`);
    }
    if (erros.length) avisos.push(erros.join("; "));
    if (!aplicar.length) {
        definirStatusEdicaoFornecedor(
            status,
            "erro",
            avisos.length
                ? `Nenhuma figura EX aplicada. ${avisos.join(" | ")}`
                : "Nenhuma figura da lista EX coincide com esta encomenda."
        );
        return;
    }

    if (!(await mostrarConfirmacaoSite(
        `Marcar ${aplicar.length} figura(s) como EX?\n\nContinuam na encomenda (para não comprar, marca também “Não comprar” na figura).${comValor.length ? `\n\n${comValor.length} com valor do fornecedor: o extra por unidade (USD × ${cambio.toLocaleString("pt-PT", { maximumFractionDigits: 4 })}) é somado ao preço de compra.` : ""}${avisos.length ? "\n\nAtenção: " + avisos.join(" | ") : ""}`,
        { titulo: "Confirmar lista EX", textoConfirmar: "Marcar EX", textoCancelar: "Fechar" }
    ))) {
        return;
    }

    const aplicadas = [];
    let comPreco = 0;
    aplicar.forEach((item) => {
        if (aplicarListaExNaLinhaEdicaoFornecedor(item.linha)) {
            aplicadas.push(item.referencia);
            if (item.valorExUsd > 0 && aplicarPrecoExNaLinhaEdicaoFornecedor(item.linha, item.valorExUsd, item.quantidadeEx, cambio) !== null) comPreco += 1;
        }
    });
    definirStatusEdicaoFornecedor(
        status,
        avisos.length ? "aviso" : "sucesso",
        `${aplicadas.length} figura(s) marcada(s) como EX${comPreco ? `, ${comPreco} com o preço do fornecedor somado` : ""}. Clica em Gravar para guardar.${avisos.length ? " " + avisos.join(" | ") : ""}`
    );
}

function limparListaExEdicaoFornecedor() {
    const modal = document.getElementById("fornecedor-edicao-modal");
    const area = modal?.querySelector("#fornecedor-edicao-lista-ex");
    if (area) area.value = "";
}


function mostrarSeparadorListaEdicaoFornecedor(modal, separador) {
    modal?.querySelectorAll('.fornecedor-edicao-separador').forEach(botao => {
        const ativo = botao.dataset.separador === separador;
        botao.classList.toggle('ativo', ativo);
        botao.setAttribute('aria-selected', ativo ? 'true' : 'false');
    });
    modal?.querySelectorAll('.fornecedor-edicao-painel-lista').forEach(painel => {
        painel.hidden = painel.dataset.painel !== separador;
    });
}

function chaveModoPrecoFornecedor(fornecedor) {
    return 'fp-fornecedor-modo-preco:' + String(fornecedor || '').trim().toLowerCase().replace(/\s+/g, '');
}

function mostrarModoPrecoEdicaoFornecedor(modal, modo, limparOutro = false) {
    const modoFinal = modo === 'eur' ? 'eur' : 'usd';
    const radio = modal?.querySelector(`input[name="fornecedor-edicao-modo-preco"][value="${modoFinal}"]`);
    if (radio) radio.checked = true;
    modal?.querySelectorAll('.fornecedor-edicao-painel-preco').forEach(painel => {
        const visivel = painel.dataset.modoPreco === modoFinal;
        painel.hidden = !visivel;
        if (!visivel && limparOutro) {
            painel.querySelectorAll('input[type="text"]').forEach(input => { input.value = ''; });
        }
    });
}

// Preço igual para todas: até 5 pagamentos; o Total pago € é a soma deles.
const IDS_PAGAMENTOS_EDICAO_FORNECEDOR = [1, 2, 3, 4, 5].map(n => `#fornecedor-edicao-pagamento-${n}-eur`);

function sincronizarTotalPagamentosEdicaoFornecedor(modal) {
    const campoTotal = modal?.querySelector('#fornecedor-edicao-os-total-compra-eur');
    if (!campoTotal) return 0;
    const valor = (id) => Math.max(0, converterNumeroListaFornecedor(modal.querySelector(id)?.value || '') || 0);
    const total = Math.round(IDS_PAGAMENTOS_EDICAO_FORNECEDOR.reduce((soma, id) => soma + valor(id), 0) * 100) / 100;
    campoTotal.value = total > 0 ? total.toFixed(2).replace('.', ',') : '';
    return total;
}

function atualizarResultadoPrecoIgualEdicaoFornecedor(modal) {
    const destino = modal?.querySelector('#fornecedor-edicao-preco-resultado');
    if (!destino) return;
    const total = sincronizarTotalPagamentosEdicaoFornecedor(modal);
    const temSegundo = IDS_PAGAMENTOS_EDICAO_FORNECEDOR.slice(1).some(id => String(modal.querySelector(id)?.value || '').trim());
    let unidades = 0;
    let custoEx = 0;
    const pedidoAtual = typeof obterPedidoEdicaoFornecedor === 'function' ? obterPedidoEdicaoFornecedor(modal) : null;
    modal.querySelectorAll('.fornecedor-edicao-produto').forEach(linha => {
        if (linha.hidden || linha.dataset.removido === '1') return;
        if (linha.querySelector('[data-campo="marcar_ex"]')?.checked) {
            // EX comprada: fica com o preço dela e o valor sai do total pago.
            const qtdEx = Math.max(0, Math.floor(Number(String(linha.querySelector('[data-campo="quantidade"]')?.value || '0').replace(',', '.')) || 0));
            const precoEx = Math.max(0, converterNumeroListaFornecedor(linha.querySelector('[data-campo="preco_custo"]')?.value || '') || 0);
            custoEx += qtdEx * precoEx;
            return;
        }
        // Segunda figura de um conjunto (mesma referência): não conta como unidade paga.
        if (pedidoAtual?.itens?.[Number(linha.dataset.indice)]?.conjunto_extra) return;
        const quantidade = Math.max(0, Math.floor(Number(String(linha.querySelector('[data-campo="quantidade"]')?.value || '0').replace(',', '.')) || 0));
        unidades += quantidade;
    });
    const precoPorFigura = Math.max(0, converterNumeroListaFornecedor(modal.querySelector('#fornecedor-edicao-os-preco-unitario-eur')?.value || '') || 0);
    // A (preço por figura) ou B (pagamentos): a opção em uso fica destacada e a outra esbatida.
    const opcaoUsada = precoPorFigura > 0 ? 'figura' : (total > 0 ? 'pagamentos' : '');
    modal.querySelectorAll('.fornecedor-preco-opcao').forEach(caixa => {
        const estado = !opcaoUsada ? '' : (caixa.dataset.opcaoPreco === opcaoUsada ? 'ativa' : 'inativa');
        if (estado) caixa.dataset.estado = estado; else delete caixa.dataset.estado;
        const etiqueta = caixa.querySelector('.fornecedor-preco-opcao-estado');
        if (etiqueta) etiqueta.textContent = estado === 'ativa' ? 'em uso' : (estado === 'inativa' ? 'não usada' : '');
    });
    if (precoPorFigura > 0) {
        const textoUnidades = `${unidades} ${unidades === 1 ? 'unidade' : 'unidades'} a receber`;
        destino.textContent = `= ${precoPorFigura.toFixed(2).replace('.', ',')} € por figura (${textoUnidades}${unidades > 0 ? `, total ${(precoPorFigura * unidades).toFixed(2).replace('.', ',')} €` : ''})`;
        return;
    }
    if (!(total > 0)) {
        destino.textContent = unidades > 0 ? `${unidades} ${unidades === 1 ? 'unidade' : 'unidades'} a receber` : '';
        return;
    }
    if (unidades <= 0) {
        destino.textContent = 'Não há unidades a receber para dividir o total.';
        return;
    }
    const unidadesPagas = Math.max(0, Math.floor(converterNumeroListaFornecedor(modal.querySelector('#fornecedor-edicao-unidades-pagas')?.value || '') || 0));
    const divisor = unidadesPagas > 0 ? unidadesPagas : unidades;
    custoEx = Math.round(custoEx * 100) / 100;
    const totalDividir = Math.round((total - custoEx) * 100) / 100;
    if (totalDividir <= 0) {
        destino.textContent = `O valor das figuras EX (${custoEx.toFixed(2).replace('.', ',')} €) é igual ou maior do que o total pago.`;
        return;
    }
    const porFigura = totalDividir / divisor;
    const prefixo = (temSegundo || custoEx > 0 ? `Total ${total.toFixed(2).replace('.', ',')} € ` : '')
        + (custoEx > 0 ? `- EX ${custoEx.toFixed(2).replace('.', ',')} € ` : '');
    const portesTotal = Math.max(0, converterNumeroListaFornecedor(modal.querySelector('#fornecedor-edicao-os-envio-eur')?.value || '') || 0);
    const fmt = (v) => v.toFixed(2).replace('.', ',');
    const divisao = portesTotal > 0 && portesTotal < total
        ? ` · figura ${fmt(porFigura - portesTotal / divisor)} € + portes ${fmt(portesTotal / divisor)} €`
        : '';
    const textoDivisor = unidadesPagas > 0
        ? `÷ ${unidadesPagas} pagas; ${unidades} ${unidades === 1 ? 'unidade' : 'unidades'} a receber`
        : `${unidades} ${unidades === 1 ? 'unidade' : 'unidades'} a receber`;
    destino.textContent = `${prefixo}= ${fmt(porFigura)} € por figura${divisao} (${textoDivisor})`;
}

function ligarBlocosEdicaoFornecedor(modal) {
    const atualizarPreco = () => atualizarResultadoPrecoIgualEdicaoFornecedor(modal);
    modal.addEventListener('input', atualizarPreco);
    modal.addEventListener('change', atualizarPreco);
    modal.addEventListener('click', evento => {
        if (evento.target.closest('.fornecedor-edicao-produto, .fornecedor-lista-final-acoes')) setTimeout(atualizarPreco, 0);
    });
    new MutationObserver(atualizarPreco).observe(modal.querySelector('#fornecedor-edicao-produtos') || modal, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    modal.querySelectorAll('.fornecedor-edicao-painel-lista textarea').forEach(area => {
        const envoltorio = document.createElement('div');
        envoltorio.className = 'fornecedor-edicao-lista-campo';
        area.parentNode.insertBefore(envoltorio, area);
        envoltorio.appendChild(area);
        const limpar = document.createElement('button');
        limpar.type = 'button';
        limpar.className = 'fornecedor-edicao-lista-limpar';
        limpar.textContent = '\u2715';
        limpar.title = 'Limpar texto';
        limpar.setAttribute('aria-label', 'Limpar texto');
        const atualizar = () => { limpar.hidden = !area.value; };
        limpar.addEventListener('click', () => {
            area.value = '';
            atualizar();
            area.focus();
        });
        area.addEventListener('input', atualizar);
        area.addEventListener('change', atualizar);
        envoltorio.appendChild(limpar);
        atualizar();
    });
    modal.querySelectorAll('.fornecedor-edicao-separador').forEach(botao => {
        botao.addEventListener('click', () => mostrarSeparadorListaEdicaoFornecedor(modal, botao.dataset.separador));
    });
    modal.querySelectorAll('input[name="fornecedor-edicao-modo-preco"]').forEach(radio => {
        radio.addEventListener('change', () => {
            if (!radio.checked) return;
            mostrarModoPrecoEdicaoFornecedor(modal, radio.value, true);
            atualizarResultadoPrecoIgualEdicaoFornecedor(modal);
            const fornecedor = modal.querySelector('#fornecedor-edicao-nome')?.value || '';
            try { localStorage.setItem(chaveModoPrecoFornecedor(fornecedor), radio.value); } catch (erro) { /* sem armazenamento */ }
        });
    });
}

function prepararBlocosAoAbrirEdicaoFornecedor(modal, pedido) {
    modal.querySelectorAll('.fornecedor-edicao-bloco').forEach(bloco => { bloco.open = false; });
    [...IDS_PAGAMENTOS_EDICAO_FORNECEDOR, '#fornecedor-edicao-os-total-compra-eur', '#fornecedor-edicao-unidades-pagas'].forEach(id => {
        const campo = modal.querySelector(id);
        if (campo) campo.value = '';
    });
    modal.querySelectorAll('.fornecedor-edicao-lista-limpar').forEach(botao => {
        const area = botao.parentElement?.querySelector('textarea');
        botao.hidden = !area?.value;
    });
    mostrarSeparadorListaEdicaoFornecedor(modal, 'final');
    let modo = '';
    try { modo = localStorage.getItem(chaveModoPrecoFornecedor(pedido?.fornecedor)) || ''; } catch (erro) { modo = ''; }
    mostrarModoPrecoEdicaoFornecedor(modal, modo || 'usd', false);
    atualizarResultadoPrecoIgualEdicaoFornecedor(modal);
}

function garantirModalEdicaoFornecedor() {
    let modal = document.getElementById('fornecedor-edicao-modal');
    // Recria se faltar alguma secção nova (modal antigo em memória)
    if (modal && (!modal.querySelector('#fornecedor-edicao-lista-os') || !modal.querySelector('#fornecedor-edicao-lista-ex') || !modal.querySelector('#fornecedor-edicao-ex-cambio') || !modal.querySelector('#fornecedor-edicao-total-eur') || !modal.querySelector('#fornecedor-edicao-total-compra-usd') || !modal.querySelector('#fornecedor-edicao-os-total-compra-eur') || !modal.querySelector('#fornecedor-edicao-pagamento-5-eur') || !modal.querySelector('#fornecedor-edicao-bloco-listas'))) {
        modal.remove();
        modal = null;
    }
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'fornecedor-edicao-modal';
    modal.className = 'fornecedor-edicao-modal';
    modal.hidden = true;
    modal.innerHTML = `
        <div class="fornecedor-edicao-dialog" role="dialog" aria-modal="true" aria-labelledby="fornecedor-edicao-titulo">
            <div class="fornecedor-edicao-topo">
                <h3 id="fornecedor-edicao-titulo">Editar encomenda do fornecedor <span class="fornecedor-edicao-titulo-resumo" id="fornecedor-edicao-titulo-resumo"></span></h3>
                <p class="fornecedores-status fornecedor-edicao-status" id="fornecedor-edicao-status" role="status"></p>
                <div class="fornecedor-edicao-topo-acoes">
                    <select id="fornecedor-edicao-estado" class="fornecedor-status-select fornecedor-edicao-estado-topo" form="fornecedor-edicao-form" aria-label="Estado da encomenda" title="Estado da encomenda (só muda ao Gravar)"></select>
                    <button type="submit" form="fornecedor-edicao-form" id="fornecedor-edicao-guardar" class="wallapop-botao wallapop-botao-destaque wallapop-botao-guardar">Gravar</button>
                    <button type="button" class="fornecedor-edicao-fechar" id="fornecedor-edicao-fechar">Fechar</button>
                </div>
            </div>
            <form id="fornecedor-edicao-form" class="fornecedor-edicao-form">
                <input type="hidden" id="fornecedor-edicao-id">
                <div class="fornecedor-edicao-corpo">
                    <p class="fornecedor-edicao-aviso-antiga" id="fornecedor-edicao-aviso-antiga" hidden>Encomenda antiga: só regista preços e histórico. Não mexe no stock nem nas marcações das figuras, e só põe o preço de compra nas figuras sem preço (ou com um preço mais antigo). Cola a lista do fornecedor em "Importar lista do fornecedor", preenche o Preço de compra e grava.</p>
                    <div class="fornecedor-edicao-grid">
                        <label>
                            Código da encomenda
                            <input type="text" id="fornecedor-edicao-codigo" placeholder="Código de seguimento do fornecedor">
                        </label>
                        <label>
                            Fornecedor
                            <input type="text" id="fornecedor-edicao-nome" required>
                        </label>
                        <label>
                            Referencia interna
                            <input type="text" id="fornecedor-edicao-referencia">
                        </label>
                        <label>
                            Data da encomenda
                            <input type="datetime-local" id="fornecedor-edicao-data-encomendada" title="Data em que a encomenda foi feita ao fornecedor (conta os dias e as datas no histórico)">
                        </label>
                    </div>
                    <details class="fornecedor-edicao-bloco" id="fornecedor-edicao-bloco-listas">
                        <summary>Importar lista do fornecedor</summary>
                        <div class="fornecedor-edicao-bloco-conteudo">
                            <div class="fornecedor-edicao-separadores" role="tablist" aria-label="Tipo de lista">
                                <button type="button" role="tab" class="fornecedor-edicao-separador ativo" data-separador="final" aria-selected="true">Lista atual</button>
                                <button type="button" role="tab" class="fornecedor-edicao-separador" data-separador="os" aria-selected="false">Lista OS</button>
                                <button type="button" role="tab" class="fornecedor-edicao-separador" data-separador="ex" aria-selected="false">Lista EX</button>
                            </div>
                            <section class="fornecedor-edicao-painel-lista fornecedor-lista-final-edicao" data-painel="final" aria-label="Lista atual enviada pelo fornecedor">
                                <p class="fornecedor-custo-real-ajuda">Cola a tabela do fornecedor (CODE, QTY, PRICE, NOTE). As figuras com OUT OF STOCK ficam marcadas como OS.</p>
                                <textarea id="fornecedor-edicao-lista-final" rows="5" placeholder="Ex.:&#10;CODE	SKU	QTY	PRICE	AMOUNT	NOTE&#10;AF301	AF301	2	$1,25	$2,50&#10;PG634	PG634	1		$0,00	OUT OF STOCK"></textarea>
                                <div class="fornecedor-lista-final-acoes">
                                    <button type="button" id="fornecedor-edicao-aplicar-lista-final" class="wallapop-botao-destaque">Aplicar lista</button>
                                </div>
                            </section>
                            <section class="fornecedor-edicao-painel-lista fornecedor-lista-os-edicao" data-painel="os" aria-label="Lista OS enviada pelo fornecedor" hidden>
                                <p class="fornecedor-custo-real-ajuda">Usa só se a lista atual não trouxer OUT OF STOCK. Uma referência por linha, com quantidade opcional.</p>
                                <textarea id="fornecedor-edicao-lista-os" rows="5" placeholder="Ex.:&#10;AF301&#10;PG634&#10;ou com quantidade:&#10;AF301	2"></textarea>
                                <div class="fornecedor-lista-final-acoes">
                                    <button type="button" id="fornecedor-edicao-aplicar-lista-os" class="wallapop-botao-destaque">Marcar OS</button>
                                </div>
                            </section>
                            <section class="fornecedor-edicao-painel-lista fornecedor-lista-ex-edicao" data-painel="ex" aria-label="Lista EX enviada pelo fornecedor" hidden>
                                <p class="fornecedor-custo-real-ajuda">Cola a lista EX do fornecedor: REF, QTD e VALOR (USD da linha). As figuras ficam marcadas EX e continuam a vir; o extra por unidade é somado ao preço de compra. Para não comprar, marca também “Não comprar” na figura.</p>
                                <label class="fornecedor-edicao-ex-cambio">1 USD = <input type="text" id="fornecedor-edicao-ex-cambio" inputmode="decimal" autocomplete="off" placeholder="0,9132" size="7"> €</label>
                                <textarea id="fornecedor-edicao-lista-ex" rows="5" placeholder="Ex.:&#10;XH1833	5	10&#10;WM2166	3	2.1&#10;(só a referência: marca EX sem mudar o preço)"></textarea>
                                <div class="fornecedor-lista-final-acoes">
                                    <button type="button" id="fornecedor-edicao-aplicar-lista-ex" class="wallapop-botao-destaque">Marcar EX</button>
                                </div>
                            </section>
                        </div>
                    </details>
                    <details class="fornecedor-edicao-bloco" id="fornecedor-edicao-bloco-preco">
                        <summary>Preço de compra</summary>
                        <div class="fornecedor-edicao-bloco-conteudo">
                            <div class="fornecedor-edicao-modo-preco" role="radiogroup" aria-label="Tipo de preço">
                                <label><input type="radio" name="fornecedor-edicao-modo-preco" value="usd" checked> Preço diferente para cada figura</label>
                                <label><input type="radio" name="fornecedor-edicao-modo-preco" value="eur"> Preço igual para todas</label>
                            </div>
                            <div class="fornecedor-edicao-painel-preco" data-modo-preco="usd">
                                <div class="fornecedor-custo-real-grid" aria-label="Custo real da compra">
                                    <label>
                                        Total compra (USD)
                                        <input type="text" id="fornecedor-edicao-total-compra-usd" inputmode="decimal" autocomplete="off" placeholder="$0,00">
                                    </label>
                                    <label>
                                        Envio (USD)
                                        <input type="text" id="fornecedor-edicao-envio-usd" inputmode="decimal" autocomplete="off" placeholder="$0,00">
                                    </label>
                                    <label>
                                        Total pago (€)
                                        <input type="text" id="fornecedor-edicao-total-eur" inputmode="decimal" autocomplete="off" placeholder="0,00 €">
                                    </label>
                                    <div class="fornecedor-custo-real-campo-opcoes" role="radiogroup" aria-label="Distribuir envio">
                                        <span class="fornecedor-custo-real-campo-rotulo">Distribuir envio</span>
                                        <div class="fornecedor-custo-real-campo-caixa">
                                            <label><input type="radio" name="fornecedor-edicao-rateio-envio" value="unidades" checked> Por unidade</label>
                                            <label><input type="radio" name="fornecedor-edicao-rateio-envio" value="valor"> Por valor</label>
                                        </div>
                                    </div>
                                </div>
                                <p class="fornecedor-custo-real-ajuda">Sem o Total pago (€), o preço fica provisório em USD com o envio incluído. Com ele, passa a €.</p>
                            </div>
                            <div class="fornecedor-edicao-painel-preco" data-modo-preco="eur" hidden>
                                <div class="fornecedor-preco-opcoes" aria-label="Preço igual para todas as figuras: usar a opção A ou a opção B">
                                    <section class="fornecedor-preco-opcao" data-opcao-preco="figura">
                                        <h4 class="fornecedor-preco-opcao-titulo"><span class="fornecedor-preco-opcao-letra">A</span> Preço por figura <small class="fornecedor-preco-opcao-estado"></small></h4>
                                        <div class="fornecedor-custo-real-grid fornecedor-preco-opcao-grid">
                                            <label>
                                                Preço por figura (€)
                                                <input type="text" id="fornecedor-edicao-os-preco-unitario-eur" inputmode="decimal" autocomplete="off" placeholder="0,00 €" title="Preço final de cada figura (já com portes). Se preenchido, os pagamentos são ignorados.">
                                            </label>
                                        </div>
                                        <p class="fornecedor-preco-opcao-ajuda">O preço final de cada figura, já com portes.</p>
                                    </section>
                                    <div class="fornecedor-preco-opcoes-ou" aria-hidden="true">ou</div>
                                    <section class="fornecedor-preco-opcao" data-opcao-preco="pagamentos">
                                        <h4 class="fornecedor-preco-opcao-titulo"><span class="fornecedor-preco-opcao-letra">B</span> Pagamentos <small class="fornecedor-preco-opcao-estado"></small></h4>
                                        <div class="fornecedor-custo-real-grid fornecedor-preco-opcao-grid fornecedor-preco-pagamentos-grid">
                                            <label>
                                                1.º pagamento (€)
                                                <input type="text" id="fornecedor-edicao-pagamento-1-eur" inputmode="decimal" autocomplete="off" placeholder="0,00 €">
                                            </label>
                                            <label>
                                                2.º pagamento (€, opcional)
                                                <input type="text" id="fornecedor-edicao-pagamento-2-eur" inputmode="decimal" autocomplete="off" placeholder="0,00 €">
                                            </label>
                                            <label>
                                                3.º pagamento (€, opcional)
                                                <input type="text" id="fornecedor-edicao-pagamento-3-eur" inputmode="decimal" autocomplete="off" placeholder="0,00 €">
                                            </label>
                                            <label>
                                                4.º pagamento (€, opcional)
                                                <input type="text" id="fornecedor-edicao-pagamento-4-eur" inputmode="decimal" autocomplete="off" placeholder="0,00 €">
                                            </label>
                                            <label>
                                                5.º pagamento (€, opcional)
                                                <input type="text" id="fornecedor-edicao-pagamento-5-eur" inputmode="decimal" autocomplete="off" placeholder="0,00 €">
                                            </label>
                                            <label>
                                                Total pago (€)
                                                <input type="text" id="fornecedor-edicao-os-total-compra-eur" class="fornecedor-edicao-total-pagamentos" readonly tabindex="-1" placeholder="0,00 €" title="Soma dos pagamentos 1 a 5">
                                            </label>
                                            <label>
                                                Figuras pagas (opcional)
                                                <input type="text" id="fornecedor-edicao-unidades-pagas" inputmode="numeric" autocomplete="off" placeholder="0" title="Quantas figuras pagaste nesta encomenda, se for diferente das unidades a receber (ex.: figuras em falta da encomenda anterior que vieram agora sem pagar). O total pago é dividido por este número.">
                                            </label>
                                        </div>
                                        <p class="fornecedor-preco-opcao-ajuda">O Total pago (soma dos pagamentos, já com envio) é dividido pelas unidades a receber.</p>
                                    </section>
                                </div>
                                <p class="fornecedor-edicao-preco-resultado" id="fornecedor-edicao-preco-resultado" aria-live="polite"></p>
                                <p class="fornecedor-custo-real-ajuda">As figuras OS ou removidas não contam; as EX compradas ficam com o preço escrito nelas e o valor delas é descontado do total pago.</p>
                            </div>
                        </div>
                    </details>
                    <div class="fornecedor-edicao-produtos" id="fornecedor-edicao-produtos"></div>
                </div>
            </form>
        </div>
    `;

    document.body.appendChild(modal);
    modal.querySelector('#fornecedor-edicao-fechar')?.addEventListener('click', fecharEdicaoPedidoFornecedor);
    ligarBlocosEdicaoFornecedor(modal);
    modal.querySelector('#fornecedor-edicao-aplicar-lista-final')?.addEventListener('click', aplicarListaFinalNaEdicaoFornecedor);
    modal.querySelector('#fornecedor-edicao-limpar-lista-final')?.addEventListener('click', limparListaFinalEdicaoFornecedor);
    modal.querySelector('#fornecedor-edicao-aplicar-lista-os')?.addEventListener('click', aplicarListaOsNaEdicaoFornecedor);
    modal.querySelector('#fornecedor-edicao-limpar-lista-os')?.addEventListener('click', limparListaOsEdicaoFornecedor);
    modal.querySelector('#fornecedor-edicao-aplicar-lista-ex')?.addEventListener('click', aplicarListaExNaEdicaoFornecedor);
    modal.querySelector('#fornecedor-edicao-limpar-lista-ex')?.addEventListener('click', limparListaExEdicaoFornecedor);
    ligarFechoModalPorFundo(modal, fecharEdicaoPedidoFornecedor);
    modal.querySelector('#fornecedor-edicao-form')?.addEventListener('submit', guardarEdicaoPedidoFornecedor);
    modal.querySelector('#fornecedor-edicao-form')?.addEventListener('keydown', (evento) => {
        if (evento.key !== 'Enter') return;
        const alvo = evento.target;
        if (!(alvo instanceof HTMLElement)) return;
        if (alvo.tagName === 'TEXTAREA') return;
        if (alvo.closest('button[type="submit"], input[type="submit"]')) return;
        // Evita o Enter nos campos gravar a meio da edição e "saltar" o modal
        evento.preventDefault();
    });
    return modal;
}

function abrirEdicaoPedidoFornecedor(id) {
    const pedido = fornecedorPedidos.find(item => item.id === id);
    if (!pedido) return;
    const modal = garantirModalEdicaoFornecedor();
    const estadoSelect = modal.querySelector('#fornecedor-edicao-estado');
    estadoSelect.replaceChildren();
    obterEstadosPedidoFornecedor().forEach(opcao => {
        const opt = document.createElement('option');
        opt.value = opcao;
        opt.textContent = opcao;
        opt.selected = pedido.estado === opcao;
        estadoSelect.appendChild(opt);
    });

    modal.querySelector('#fornecedor-edicao-id').value = pedido.id;
    // Cópia dos itens tal como estavam ao abrir: "Aplicar lista" e o custo fixo substituem pedido.itens
    // durante a edição, e a sincronização das fichas precisa de comparar com o estado real anterior.
    modal._itensOriginaisEdicao = { id: String(pedido.id), itens: JSON.parse(JSON.stringify(pedido.itens || [])) };
    const avisoAntiga = modal.querySelector('#fornecedor-edicao-aviso-antiga');
    if (avisoAntiga) avisoAntiga.hidden = pedido.historico !== true;
    const seletorEstado = modal.querySelector('#fornecedor-edicao-estado');
    if (seletorEstado) seletorEstado.disabled = pedido.historico === true;
    const resumoTitulo = modal.querySelector('#fornecedor-edicao-titulo-resumo');
    if (resumoTitulo) {
        resumoTitulo.textContent = typeof formatarResumoCartaoPedidoFornecedor === 'function'
            ? formatarResumoCartaoPedidoFornecedor(obterTotaisPedidoFornecedor(pedido))
            : '';
    }
    modal.querySelector('#fornecedor-edicao-codigo').value = pedido.codigo || '';
    modal.querySelector('#fornecedor-edicao-nome').value = pedido.fornecedor || '';
    modal.querySelector('#fornecedor-edicao-referencia').value = pedido.referencia || '';
    const campoDataEncomendada = modal.querySelector('#fornecedor-edicao-data-encomendada');
    if (campoDataEncomendada) {
        campoDataEncomendada.value = paraDatetimeLocalEdicaoFornecedor(pedido.data_encomendada);
        campoDataEncomendada.dataset.original = campoDataEncomendada.value;
    }
    modal.querySelector('#fornecedor-edicao-status').textContent = '';
    modal.querySelector('#fornecedor-edicao-status').title = '';
    // Mensagens da encomenda anterior não passam para esta.
    const popupAnterior = modal.querySelector('#fornecedor-edicao-popup');
    if (popupAnterior) popupAnterior.hidden = true;
    window.clearTimeout(temporizadorPopupEdicaoFornecedor);
    delete modal.dataset.itensAlteradosListaFinal;
    modal.querySelector('#fornecedor-edicao-lista-final').value = '';
    preencherCustosGuardadosEdicaoFornecedor(modal, pedido.custos);
    const listaOs = modal.querySelector('#fornecedor-edicao-lista-os');
    if (listaOs) listaOs.value = '';
    const precoUnitarioEur = modal.querySelector('#fornecedor-edicao-os-preco-unitario-eur');
    const envioEur = modal.querySelector('#fornecedor-edicao-os-envio-eur');
    const totalCompraEur = modal.querySelector('#fornecedor-edicao-os-total-compra-eur');
    if (precoUnitarioEur) precoUnitarioEur.value = '';
    if (envioEur) envioEur.value = '';
    if (totalCompraEur) totalCompraEur.value = '';
    const listaEx = modal.querySelector('#fornecedor-edicao-lista-ex');
    if (listaEx) listaEx.value = '';
    const cambioEx = modal.querySelector('#fornecedor-edicao-ex-cambio');
    if (cambioEx && !cambioEx.value) {
        try { cambioEx.value = String(localStorage.getItem('fp_fornecedor_ex_cambio') || '').replace('.', ','); } catch (erro) { /* sem armazenamento */ }
    }

    renderizarItensEdicaoPedidoFornecedor(modal, pedido, pedido.itens);
    prepararBlocosAoAbrirEdicaoFornecedor(modal, pedido);

    modal.hidden = false;
    document.body.classList.add('fornecedor-edicao-modal-aberto');
    modal.querySelector('#fornecedor-edicao-nome')?.focus();
}

function fecharEdicaoPedidoFornecedor() {
    const modal = document.getElementById('fornecedor-edicao-modal');
    if (!modal) return;
    modal.hidden = true;
    const popup = modal.querySelector('#fornecedor-edicao-popup');
    if (popup) popup.hidden = true;
    document.body.classList.remove('fornecedor-edicao-modal-aberto');
}

function lerItensEditadosPedidoFornecedor(pedido, modal) {
    const linhas = Array.from(modal.querySelectorAll('.fornecedor-edicao-produto'));
    return linhas.map(linha => {
        const indice = Number(linha.dataset.indice);
        const item = pedido.itens[indice];
        if (!item) return null;
        const remover = linha.querySelector('[data-campo="remover"]')?.checked;
        if (remover) return null;
        const quantidadeLida = Math.max(0, Math.floor(Number(linha.querySelector('[data-campo="quantidade"]')?.value || 0)));
        const quantidadeOriginal = Math.max(quantidadeLida, Math.floor(Number(item.quantidade_original ?? item.quantidade ?? quantidadeLida) || quantidadeLida));
        const marcarEx = Boolean(linha.querySelector('[data-campo="marcar_ex"]')?.checked);
        const marcarOs = Boolean(linha.querySelector('[data-campo="marcar_os"]')?.checked) && !marcarEx;
        const naoComprarMarcado = Boolean(linha.querySelector('[data-campo="nao_comprar"]')?.checked) && !marcarOs;
        const marcarNaoComprar = naoComprarMarcado && !marcarEx;
        // EX + Não comprar: fica EX com 0 a receber (o resto do site já trata EX sem quantidade como não comprada).
        const exNaoComprar = naoComprarMarcado && marcarEx;
        const precoBaseExLinha = linha.dataset.precoBaseEx;
        const extraExUsdLinha = Number(linha.dataset.extraExUsd || 0);
        const camposPrecoEx = marcarEx && precoBaseExLinha !== undefined && precoBaseExLinha !== ""
            ? { preco_base_ex: Number(precoBaseExLinha), extra_ex_usd: extraExUsdLinha > 0 ? extraExUsdLinha : (item.extra_ex_usd ?? null) }
            : {};
        const quantidade = exNaoComprar ? 0 : quantidadeLida;
        if (marcarNaoComprar) {
            const produtoNc = obterProdutoParaPedidoFornecedor(item) || item;
            const precoNc = Math.max(0, Number(String(linha.querySelector('[data-campo="preco_custo"]')?.value || '').replace(',', '.')) || 0);
            return {
                ...item,
                id: produtoNc.id || item.id,
                nome: produtoNc.nome || item.nome,
                sku: produtoNc.sku || item.sku || "",
                referencia: produtoNc.referencia || item.referencia || "",
                tema: produtoNc.tema || item.tema || "",
                subtema: produtoNc.subtema || item.subtema || "",
                imagens: produtoNc.imagens || item.imagens || [],
                quantidade_original: quantidadeOriginal,
                quantidade: 0,
                falta_os: 0,
                data_os: null,
                preco_custo: precoNc,
                preco: precoNc,
                estado_fornecedor: 'NAO_COMPRAR',
                origem_ajuste: 'nao-comprar',
                data_origem_ajuste: itemPedidoNaoComprarFornecedor(item) && item.data_origem_ajuste ? item.data_origem_ajuste : dataOsAgoraFornecedor(),
                marcado_ex: false,
                recebido: 0
            };
        }
        let faltaOsIndicada = Math.max(0, Math.floor(Number(linha.querySelector('[data-campo="falta_os"]')?.value || 0)));
        if (marcarOs && faltaOsIndicada === 0) {
            faltaOsIndicada = Math.max(1, quantidadeOriginal - quantidade);
        }
        const itemIgnoradoLista = itemIgnoradoListaEdicaoFornecedor(item);
        const continuarIgnoradoLista = itemIgnoradoLista && !marcarEx && !marcarOs && quantidade <= 0;
        // A diferença entre quantidade original e a receber só implica OS quando
        // não é um caso de EX (aí a quantidade foi reduzida por preço, não por falta).
        const faltaOs = marcarEx || continuarIgnoradoLista ? 0 : Math.max(faltaOsIndicada, quantidadeOriginal - quantidade);
        const precoCusto = Math.max(0, Number(String(linha.querySelector('[data-campo="preco_custo"]')?.value || '').replace(',', '.')) || 0);
        const recebido = Math.max(0, Math.floor(Number(linha.querySelector('[data-campo="recebido"]')?.dataset.valor || item.recebido || 0)));
        const estaOs = !marcarEx && !continuarIgnoradoLista && (faltaOs > 0 || marcarOs);
        const quantidadeFinal = estaOs ? Math.max(0, quantidadeOriginal - faltaOs) : quantidade;
        const estavaOs = itemPedidoEstavaOsFornecedor(item);
        const estavaEx = itemPedidoEstaExFornecedor(item);
        const mudouParaOsOuEx = (estaOs && !estavaOs) || (marcarEx && !estavaEx);
        const produtoAtual = obterProdutoParaPedidoFornecedor(item) || item;
        const divisaoValida = Number.isFinite(Number(item.preco_custo_figura)) && Number.isFinite(Number(item.preco_custo_portes))
            && Math.abs(Number(item.preco_custo_figura) + Number(item.preco_custo_portes) - precoCusto) <= 0.011;
        const itemBase = { ...item };
        if (!divisaoValida) {
            delete itemBase.preco_custo_figura;
            delete itemBase.preco_custo_portes;
        }
        return {
            ...itemBase,
            id: produtoAtual.id || item.id,
            nome: produtoAtual.nome || item.nome,
            sku: produtoAtual.sku || item.sku || "",
            referencia: produtoAtual.referencia || item.referencia || "",
            tema: produtoAtual.tema || item.tema || "",
            subtema: produtoAtual.subtema || item.subtema || "",
            imagens: produtoAtual.imagens || item.imagens || [],
            quantidade_original: quantidadeOriginal,
            quantidade: quantidadeFinal,
            falta_os: faltaOs,
            data_os: (estaOs || marcarEx) ? (item.data_os || (mudouParaOsOuEx ? dataOsHojeFornecedor() : null)) : null,
            preco_custo: precoCusto,
            preco: precoCusto,
            estado_fornecedor: continuarIgnoradoLista ? 'IGNORADO_LISTA' : (estaOs ? 'OS' : (marcarEx ? 'EX' : (['OS', 'EX', 'IGNORADO_LISTA', 'NAO_COMPRAR'].includes(String(item.estado_fornecedor || '').toUpperCase()) ? '' : item.estado_fornecedor || ''))),
            origem_ajuste: continuarIgnoradoLista ? 'ignorado-lista' : (['ignorado-lista', 'nao-comprar'].includes(item.origem_ajuste) ? '' : item.origem_ajuste || ''),
            data_origem_ajuste: continuarIgnoradoLista ? (item.data_origem_ajuste || dataOsAgoraFornecedor()) : (['ignorado-lista', 'nao-comprar'].includes(item.origem_ajuste) ? null : item.data_origem_ajuste || null),
            marcado_ex: marcarEx,
            ...camposPrecoEx,
            recebido: Math.min(recebido, quantidadeFinal)
        };
    }).filter(item => item && (Number(item.quantidade || 0) > 0 || Number(item.falta_os || 0) > 0 || item.marcado_ex || itemIgnoradoListaEdicaoFornecedor(item) || itemPedidoNaoComprarFornecedor(item)));
}

function obterInteiroCampoEdicaoFornecedor(linha, campo) {
    return Math.max(0, Math.floor(Number(linha.querySelector(`[data-campo="${campo}"]`)?.value || 0)));
}

function obterPrecoCampoEdicaoFornecedor(linha) {
    const valor = linha.querySelector('[data-campo="preco_custo"]')?.value || "";
    return Math.round(Math.max(0, converterNumeroListaFornecedor(valor)) * 100);
}

function obterPrecoItemEdicaoFornecedor(item) {
    return Math.round(Math.max(0, Number(item?.preco_custo ?? item?.custo ?? item?.preco ?? 0) || 0) * 100);
}

function pedidoTemItensAlteradosEdicaoFornecedor(pedido, modal) {
    const linhas = Array.from(modal.querySelectorAll('.fornecedor-edicao-produto'));
    if (linhas.length !== (pedido.itens || []).length) return true;

    return linhas.some(linha => {
        const indice = Number(linha.dataset.indice);
        const item = pedido.itens[indice];
        if (!item) return true;
        if (linha.querySelector('[data-campo="remover"]')?.checked) return true;

        const quantidadeOriginal = Math.max(0, Number(item.quantidade_original ?? item.quantidade ?? 0));
        const quantidadeAtual = Math.max(0, Number(item.quantidade || 0));
        const itemMarcadoEx = itemPedidoEstaExFornecedor(item);
        const itemIgnoradoLista = itemIgnoradoListaEdicaoFornecedor(item);
        const faltaAtual = itemMarcadoEx
            ? 0
            : itemIgnoradoLista
            ? 0
            : Math.max(0, Number(item.falta_os || Math.max(0, quantidadeOriginal - quantidadeAtual)));
        const marcarOsAtual = !itemMarcadoEx && !itemIgnoradoLista && (faltaAtual > 0 || item.estado_fornecedor === "OS");

        const marcarEx = Boolean(linha.querySelector('[data-campo="marcar_ex"]')?.checked);
        const marcarOs = Boolean(linha.querySelector('[data-campo="marcar_os"]')?.checked) && !marcarEx;
        const marcarNaoComprar = Boolean(linha.querySelector('[data-campo="nao_comprar"]')?.checked);

        const naoComprarAtual = itemPedidoNaoComprarFornecedor(item) || (itemMarcadoEx && quantidadeAtual <= 0 && quantidadeOriginal > 0);
        return marcarNaoComprar !== naoComprarAtual
            || String(linha.dataset.precoBaseEx ?? "") !== String(item.preco_base_ex ?? "")
            || obterInteiroCampoEdicaoFornecedor(linha, "quantidade") !== Math.floor(quantidadeAtual)
            || obterInteiroCampoEdicaoFornecedor(linha, "falta_os") !== Math.floor(faltaAtual)
            || obterPrecoCampoEdicaoFornecedor(linha) !== obterPrecoItemEdicaoFornecedor(item)
            || marcarEx !== itemMarcadoEx
            || marcarOs !== marcarOsAtual;
    });
}

// Valores do "Preço de compra" guardados na encomenda (coluna custos): voltam preenchidos ao editar.
function formatarValorCustoEdicaoFornecedor(valor) {
    const numero = Number(valor);
    if (!Number.isFinite(numero) || numero <= 0) return '';
    return numero.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
}

function preencherCustosGuardadosEdicaoFornecedor(modal, custos) {
    const dados = custos && typeof custos === 'object' ? custos : {};
    const campos = {
        '#fornecedor-edicao-envio-usd': dados.envio_usd,
        '#fornecedor-edicao-total-compra-usd': dados.total_compra_usd,
        '#fornecedor-edicao-total-eur': dados.total_pago_eur
    };
    Object.entries(campos).forEach(([seletor, valor]) => {
        const campo = modal.querySelector(seletor);
        if (campo) campo.value = formatarValorCustoEdicaoFornecedor(valor);
    });
    const rateio = dados.rateio_envio === 'valor' ? 'valor' : 'unidades';
    const radio = modal.querySelector(`input[name="fornecedor-edicao-rateio-envio"][value="${rateio}"]`);
    if (radio) radio.checked = true;
}

function lerCustosParaGuardarEdicaoFornecedor(modal) {
    const opcoes = lerOpcoesCustoListaAtualFornecedor(modal);
    const custos = {
        envio_usd: opcoes.envioUsd > 0 ? opcoes.envioUsd : null,
        total_compra_usd: opcoes.totalCompraUsd > 0 ? opcoes.totalCompraUsd : null,
        total_pago_eur: opcoes.totalPagoEur > 0 ? opcoes.totalPagoEur : null,
        rateio_envio: opcoes.rateioEnvio
    };
    const temValores = custos.envio_usd || custos.total_compra_usd || custos.total_pago_eur;
    return temValores ? custos : null;
}

function custosIguaisEdicaoFornecedor(a, b) {
    const normalizar = (c) => JSON.stringify({
        envio_usd: Number(c?.envio_usd) || null,
        total_compra_usd: Number(c?.total_compra_usd) || null,
        total_pago_eur: Number(c?.total_pago_eur) || null,
        rateio_envio: c ? (c.rateio_envio === 'valor' ? 'valor' : 'unidades') : null
    });
    return normalizar(a) === normalizar(b);
}

function paraDatetimeLocalEdicaoFornecedor(valor) {
    const data = valor ? new Date(valor) : null;
    if (!data || Number.isNaN(data.getTime())) return '';
    const dois = (n) => String(n).padStart(2, '0');
    return `${data.getFullYear()}-${dois(data.getMonth() + 1)}-${dois(data.getDate())}T${dois(data.getHours())}:${dois(data.getMinutes())}`;
}

// Grava a data da encomenda escolhida à mão (o Supabase não a deixa mudar por outra via).
async function guardarDataEncomendadaPedidoFornecedor(id, valorLocal) {
    const data = new Date(valorLocal);
    if (Number.isNaN(data.getTime())) throw new Error('Data da encomenda inválida.');
    const { data: resposta, error } = await fornecedoresClient.rpc('definir_data_encomendada_fornecedor_admin', {
        p_id: String(id),
        p_data: data.toISOString()
    });
    if (error) throw error;
    const guardada = resposta?.data_encomendada || data.toISOString();
    fornecedorPedidos = fornecedorPedidos.map(item => String(item.id) === String(id) ? { ...item, data_encomendada: guardada } : item);
    guardarPedidosFornecedores();
    return guardada;
}

async function guardarCustosPedidoFornecedor(id, custos) {
    const { data, error } = await fornecedoresClient.rpc('guardar_custos_encomenda_fornecedor_admin', {
        p_id: String(id),
        p_custos: custos
    });
    if (error) throw error;
    const guardados = data && Object.keys(data).length ? data : null;
    fornecedorPedidos = fornecedorPedidos.map(item => String(item.id) === String(id) ? { ...item, custos: guardados } : item);
    guardarPedidosFornecedores();
    return guardados;
}

async function guardarEdicaoPedidoFornecedor(evento) {
    evento.preventDefault();
    const modal = document.getElementById('fornecedor-edicao-modal');
    if (!modal || modal.hidden) return;
    const status = modal.querySelector('#fornecedor-edicao-status');
    const botao = modal.querySelector('#fornecedor-edicao-guardar');
    const id = modal.querySelector('#fornecedor-edicao-id')?.value || '';
    const pedido = fornecedorPedidos.find(item => String(item.id) === String(id));
    if (!pedido) {
        if (status) {
            status.textContent = 'Encomenda nao encontrada para gravar.';
            status.classList.remove('status-aviso', 'status-sucesso', 'status-neutro');
            status.classList.add('status-erro');
        }
        return;
    }

    const codigo = normalizarCodigoEdicaoFornecedor(modal.querySelector('#fornecedor-edicao-codigo').value);
    const codigoOriginal = normalizarCodigoEdicaoFornecedor(pedido.codigo);
    const fornecedor = modal.querySelector('#fornecedor-edicao-nome').value.trim();
    const referencia = modal.querySelector('#fornecedor-edicao-referencia').value.trim();
    // Encomenda antiga: só histórico de preços (não mexe no stock nem nas marcações das figuras).
    const encomendaAntiga = pedido.historico === true;
    const estado = encomendaAntiga ? pedido.estado : modal.querySelector('#fornecedor-edicao-estado').value;
    const estadoAnterior = pedido.estado;
    let itensAlterados = modal.dataset.itensAlteradosListaFinal === "1" || pedidoTemItensAlteradosEdicaoFornecedor(pedido, modal);
    const deveAtualizarHistoricoConfirmacao = deveConfirmarHistoricoPedidoFornecedor(estadoAnterior, estado);
    const itens = lerItensEditadosPedidoFornecedor(pedido, modal);
    // Assinatura dos preços antes de recalcular: os valores guardados do "Preço de compra" voltam a ser
    // aplicados em cada gravação, mas só contam como alteração se algum preço mudar de facto.
    const assinaturaPrecosItens = (lista) => JSON.stringify((lista || []).map(item => [
        Math.round(Number(item?.preco_custo ?? 0) * 10000),
        Math.round(Number(item?.preco_custo_figura ?? -1) * 10000),
        Math.round(Number(item?.preco_custo_portes ?? -1) * 10000),
        String(item?.preco_custo_moeda || ''),
        Boolean(item?.preco_custo_provisorio),
        Math.round(Number(item?.preco_estimado_eur ?? -1) * 10000)
    ]));
    const precosAntesRecalculo = assinaturaPrecosItens(itens);
    const opcoesCustoListaAtual = lerOpcoesCustoListaAtualFornecedor(modal);
    const resumoCustoRealListaAtual = deveCalcularCustoRealListaAtualFornecedor(opcoesCustoListaAtual)
        && itensTemPrecoUsdListaAtualFornecedor(itens)
        ? calcularCustoRealListaAtualFornecedor(itens, opcoesCustoListaAtual)
        : { aplicado: false };
    if (resumoCustoRealListaAtual.erro) {
        definirStatusEdicaoFornecedor(status, "erro", resumoCustoRealListaAtual.erro);
        status.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
    }
    const resumoCustoFixoEur = aplicarCustoFixoEurItensFornecedor(itens, lerOpcoesCustoFixoEurFornecedor(modal));
    if (resumoCustoFixoEur.erro) {
        definirStatusEdicaoFornecedor(status, "erro", resumoCustoFixoEur.erro);
        status.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
    }
    if ((resumoCustoRealListaAtual.aplicado || resumoCustoFixoEur.aplicado)
        && assinaturaPrecosItens(itens) !== precosAntesRecalculo) {
        itensAlterados = true;
    }

    if (!fornecedor) {
        status.textContent = 'Indique o fornecedor.';
        status.classList.remove('status-aviso', 'status-sucesso', 'status-neutro');
        status.classList.add('status-erro');
        status.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
    }
    if (!itens.length) {
        status.textContent = 'A encomenda precisa de pelo menos um produto. Cola a lista atual em Importar lista do fornecedor e clica em "Aplicar lista", ou fecha sem gravar para recuperar os produtos removidos.';
        status.classList.remove('status-aviso', 'status-sucesso', 'status-neutro');
        status.classList.add('status-erro');
        status.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
    }
    const pedidoComMesmoCodigo = codigo !== codigoOriginal
        ? encontrarPedidoComCodigoEdicaoFornecedor(codigo, id)
        : null;
    if (pedidoComMesmoCodigo) {
        definirStatusEdicaoFornecedor(status, "erro", `Esse código já pertence à encomenda ${pedidoComMesmoCodigo.codigo}.`);
        status.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
    }

    if (itensAlterados
        && typeof confirmarReferenciasItensFornecedor === "function"
        && !(await confirmarReferenciasItensFornecedor(itens, "gravar a encomenda"))) {
        definirStatusEdicaoFornecedor(status, "aviso", "Gravação cancelada para rever as referencias.");
        return;
    }

    let guardadoComSucesso = false;
    try {
        botao.disabled = true;
        status.textContent = 'A gravar ficha...';
        status.classList.remove('status-erro', 'status-sucesso', 'status-aviso');
        status.classList.add('status-neutro');
        const dadosPedido = {
            fornecedor,
            referencia: referencia || null,
            estado
        };
        if (itensAlterados) {
            dadosPedido.itens = itens;
        }
        if (codigo !== codigoOriginal) {
            dadosPedido.codigo = codigo || null;
        }
        let atualizado = await atualizarPedidoFornecedor(id, dadosPedido);
        if (encomendaAntiga && itensAlterados) {
            status.textContent = 'A dar as unidades como recebidas (sem mexer no stock)...';
            const { data: dadosAntiga, error: erroAntiga } = await fornecedoresClient.rpc('acertar_recebido_encomenda_antiga_fornecedor_admin', { p_id: String(id) });
            if (erroAntiga) throw erroAntiga;
            atualizado = normalizarPedidoFornecedor(dadosAntiga);
            fornecedorPedidos = fornecedorPedidos.map(item => String(item.id) === String(id) ? atualizado : item);
            guardarPedidosFornecedores();
        }
        let avisoData = '';
        const campoData = modal.querySelector('#fornecedor-edicao-data-encomendada');
        if (campoData && campoData.value && campoData.value !== (campoData.dataset.original || '')) {
            status.textContent = 'A guardar a data da encomenda...';
            try {
                atualizado.data_encomendada = await guardarDataEncomendadaPedidoFornecedor(id, campoData.value);
                // Volta a pôr as datas do histórico das figuras na data certa da encomenda.
                if (!deveAtualizarHistoricoConfirmacao && !encomendaAntiga
                    && (estadoPedidoFornecedorEhEncomendada(estado) || estadoPedidoFornecedorEhRecebida(estado))) {
                    status.textContent = 'A acertar as datas no histórico das figuras...';
                    await sincronizarHistoricoPedidosFornecedor(itens, fornecedor, {
                        modo: "confirmar",
                        dataPedido: atualizado.data_encomendada
                    });
                }
            } catch (erroData) {
                console.warn('Nao foi possivel guardar a data da encomenda.', erroData);
                avisoData = ' A data da encomenda não ficou guardada: falta correr o SQL supabase-data-encomendada-manter.sql no Supabase.';
            }
        }
        let avisoCustos = '';
        const custosNovos = lerCustosParaGuardarEdicaoFornecedor(modal);
        if (!custosIguaisEdicaoFornecedor(custosNovos, pedido.custos)) {
            status.textContent = 'A guardar valores do preço de compra...';
            try {
                await guardarCustosPedidoFornecedor(id, custosNovos);
            } catch (erroCustos) {
                console.warn('Nao foi possivel guardar os valores do preço de compra.', erroCustos);
                avisoCustos = ' Os valores do preço de compra (Envio, Total compra, Total pago) não ficaram guardados: falta correr o SQL supabase-custos-encomenda-fornecedor.sql no Supabase.';
            }
        }
        if (encomendaAntiga) {
            // Encomenda antiga: as marcações atuais das figuras não mudam.
        } else if (itensAlterados) {
            status.textContent = 'A atualizar histórico na ficha do produto...';
            await sincronizarHistoricoPedidosFornecedor(itens, fornecedor, {
                modo: "editar",
                itensAnteriores: (modal._itensOriginaisEdicao?.id === String(id) ? modal._itensOriginaisEdicao.itens : null) || pedido.itens || [],
                estadoPedido: estado,
                dataPedido: pedido.data_encomendada || pedido.criado_em || ''
            });
        }
        if (deveAtualizarHistoricoConfirmacao && !encomendaAntiga) {
            status.textContent = 'A confirmar histórico na ficha do produto...';
            await sincronizarHistoricoPedidosFornecedor(itens, fornecedor, {
                modo: "confirmar",
                dataPedido: atualizado.data_encomendada || atualizado.criado_em || pedido.data_encomendada || pedido.criado_em || ''
            });
        }
        if (!encomendaAntiga && typeof acertarMarcacoesAtuaisOsExFornecedor === 'function') {
            // Garantia final: cada linha OS/EX da encomenda fica com essa marcação na ficha do produto.
            status.textContent = 'A verificar marcações OS/EX na ficha do produto...';
            try {
                await acertarMarcacoesAtuaisOsExFornecedor(itens, fornecedor);
            } catch (erroMarcacao) {
                console.warn('Nao foi possivel acertar a marcação atual OS/EX.', erroMarcacao);
            }
        }
        let produtosComPrecoAtualizado = 0;
        let avisoPrecoCompra = '';
        // Ficha com um preço vindo desta encomenda diferente do que está agora na encomenda (ex.: figuras
        // marcadas EX depois de gravado o "Preço igual para todas"): acerta a ficha mesmo sem outras mudanças.
        const fichaComPrecoDesatualizado = !encomendaAntiga && itens.some((item) => {
            if (Math.max(0, Math.floor(Number(item?.quantidade || 0))) <= 0) return false;
            if (item?.preco_custo_provisorio || String(item?.preco_custo_moeda || '').trim().toUpperCase() === 'USD') return false;
            const preco = Number(item?.preco_custo ?? 0);
            if (!(preco > 0)) return false;
            const produto = fornecedorProdutos.find((atual) => String(atual.id) === String(item.id));
            if (!produto) return false;
            const fornecedoresProduto = obterObjetoFornecedoresProduto(produto);
            const chave = Object.keys(fornecedoresProduto).find((atual) => normalizarChaveFornecedor(atual) === normalizarChaveFornecedor(fornecedor));
            const entrada = chave ? fornecedoresProduto[chave] : null;
            if (!entrada || typeof entrada !== 'object' || String(entrada.pedido_preco_compra || '') !== String(id)) return false;
            return Math.abs(Number(entrada.preco_compra || 0) - preco) > 0.004;
        });
        if (itensAlterados || fichaComPrecoDesatualizado) {
            status.textContent = 'A atualizar preço compra nos produtos...';
            try {
                produtosComPrecoAtualizado = await sincronizarPrecoCompraProdutosFornecedor(itens, fornecedor, atualizado.data_encomendada || pedido.data_encomendada || pedido.criado_em || atualizado.criado_em || '', id, { soPreencher: encomendaAntiga });
            } catch (erroPrecoCompra) {
                console.warn('Nao foi possivel sincronizar preço compra nos produtos.', erroPrecoCompra);
                avisoPrecoCompra = ` O preço compra ficou gravado na encomenda, mas ainda não foi atualizado na ficha do produto (${erroPrecoCompra?.message || 'erro desconhecido'}).`;
            }
        }
        guardadoComSucesso = true;
        fecharEdicaoPedidoFornecedor();
        renderizarResultadosFornecedor();
        renderizarPedidosFornecedores();
        const detalhe = itensAlterados || deveAtualizarHistoricoConfirmacao
            ? `${resumoCustoRealListaAtual.aplicado ? obterResumoCustoRealListaAtualFornecedor(resumoCustoRealListaAtual).replace(/\n+/g, ' ') : ''}${resumoCustoFixoEur.aplicado ? obterResumoCustoFixoEurFornecedor(resumoCustoFixoEur) : ''}${produtosComPrecoAtualizado ? ` Preço compra atualizado em ${produtosComPrecoAtualizado} produto(s).` : ''}${avisoPrecoCompra}`
            : '';
        definirStatusFornecedor(`Encomenda ${atualizado.codigo || ''} gravada.${detalhe}${avisoCustos}${avisoData}`, Boolean(avisoPrecoCompra || avisoCustos || avisoData));
    } catch (error) {
        console.error(error);
        definirStatusEdicaoFornecedor(status, "erro", obterMensagemErroEdicaoFornecedor(error));
    } finally {
        botao.disabled = false;
        if (guardadoComSucesso) fecharEdicaoPedidoFornecedor();
    }
}


window.FornecedoresEdicaoPedido = {
  abrir: abrirEdicaoPedidoFornecedor,
  guardar: guardarEdicaoPedidoFornecedor
};
})();
