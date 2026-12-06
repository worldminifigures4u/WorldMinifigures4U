(function () {
'use strict';
function limparCampoExportacaoFornecedor(valor) {
    return String(valor ?? '').replace(/[\t\r\n]+/g, ' ').trim();
}

function criarNomeFicheiroExportacaoFornecedor(pedido) {
    const codigo = limparCampoExportacaoFornecedor(pedido?.codigo || 'encomenda').replace(/[^a-z0-9_-]+/gi, '-');
    const data = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
    return `${codigo || 'encomenda'}-${data}.txt`;
}

function obterTextoExportacaoPedidoFornecedor(pedido) {
    const porReferencia = new Map();
    ordenarItensPedidoFornecedor(pedido?.itens || []).forEach(item => {
        const referencia = limparCampoExportacaoFornecedor(item.referencia);
        if (!referencia) return;
        const chave = typeof normalizarReferenciaListaFornecedor === 'function'
            ? normalizarReferenciaListaFornecedor(referencia)
            : referencia.toUpperCase().replace(/\s+/g, '');
        const quantidade = Math.max(0, Math.floor(Number(item.quantidade || 0)));
        const anterior = porReferencia.get(chave);
        porReferencia.set(chave, {
            referencia: anterior?.referencia || referencia,
            quantidade: Math.max(Number(anterior?.quantidade || 0), quantidade)
        });
    });

    // Só as figuras a encomendar: OS, EX e "Não comprar" (quantidade 0) não vão para o fornecedor.
    return [...porReferencia.values()]
        .filter(item => Number(item.quantidade) > 0)
        .map(item => `${item.referencia}\t${item.quantidade}`)
        .join('\r\n');
}

function exportarTxtTextoFornecedor(texto, nomeBase = 'encomenda') {
    if (!texto) return;
    const blob = new Blob([texto], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = criarNomeFicheiroExportacaoFornecedor({ codigo: nomeBase });
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportarTxtPedidoFornecedor(pedido) {
    exportarTxtTextoFornecedor(obterTextoExportacaoPedidoFornecedor(pedido), pedido?.codigo || 'encomenda');
}

function exportarTxtItensFornecedor(itens, nomeBase = 'encomenda') {
    exportarTxtTextoFornecedor(obterTextoExportacaoPedidoFornecedor({ itens }), nomeBase);
}

function normalizarTextoAvisoStockFornecedor(valor) {
    return String(valor || '').trim();
}

function avisoStockFornecedorEstaPendente(aviso) {
    return normalizarTextoAvisoStockFornecedor(aviso?.estado).toLowerCase() === "por avisar";
}

function obterProdutoAvisoStockFornecedor(rececao) {
    const produtoId = normalizarTextoAvisoStockFornecedor(rececao?.produto_id || rececao?.id);
    if (!produtoId) return null;
    return fornecedorProdutos.find(item => String(item.id) === produtoId) || null;
}

function stockDepoisAvisoStockFornecedor(rececao, produto) {
    if (Number.isFinite(Number(rececao?.stock_depois))) return Number(rececao.stock_depois);
    return Number(produto?.stock || 0);
}

function formatarLinhaAvisoStockRecebidoFornecedor(aviso, produto) {
    const produtoNome = normalizarTextoAvisoStockFornecedor(aviso?.produto_nome) || produto?.nome || "Figura";
    const cliente = normalizarTextoAvisoStockFornecedor(aviso?.cliente_nome) || "Cliente";
    const plataforma = normalizarTextoAvisoStockFornecedor(aviso?.plataforma);
    const referencia = normalizarTextoAvisoStockFornecedor(aviso?.produto_referencia || produto?.referencia);
    const sku = normalizarTextoAvisoStockFornecedor(aviso?.produto_sku || produto?.sku);
    const identificadores = [referencia ? `Ref. ${referencia}` : "", sku ? `SKU ${sku}` : ""].filter(Boolean).join(" · ");
    return `${produtoNome}${identificadores ? ` (${identificadores})` : ""}: ${cliente}${plataforma ? ` · ${plataforma}` : ""}`;
}

async function obterLinhasAvisoStockRecebidoFornecedor(aplicado) {
    if (!window.AvisosStockAdmin || !Array.isArray(aplicado) || !aplicado.length) return [];
    const vistos = new Set();
    const linhas = [];
    for (const rececao of aplicado) {
        const produto = obterProdutoAvisoStockFornecedor(rececao);
        if (!produto || stockDepoisAvisoStockFornecedor(rececao, produto) <= 0) continue;
        let avisos = [];
        try {
            avisos = await window.AvisosStockAdmin.listarPorProduto(produto);
        } catch (erro) {
            console.warn("Nao foi possivel carregar avisos de stock para produto recebido.", erro);
        }
        avisos.filter(avisoStockFornecedorEstaPendente).forEach(aviso => {
            const chave = normalizarTextoAvisoStockFornecedor(aviso.id)
                || [
                    normalizarTextoAvisoStockFornecedor(aviso.cliente_id),
                    normalizarTextoAvisoStockFornecedor(aviso.produto_id || produto.id),
                    normalizarTextoAvisoStockFornecedor(aviso.produto_sku || produto.sku),
                    normalizarTextoAvisoStockFornecedor(aviso.produto_referencia || produto.referencia)
                ].join("|");
            if (!chave || vistos.has(chave)) return;
            vistos.add(chave);
            linhas.push(formatarLinhaAvisoStockRecebidoFornecedor(aviso, produto));
        });
    }
    return linhas;
}

async function mostrarAvisosStockRecebidoFornecedor(aplicado) {
    const linhas = await obterLinhasAvisoStockRecebidoFornecedor(aplicado);
    if (!linhas.length) return;
    if (typeof confirmarFornecedorNoSite !== "function") {
        await mostrarAvisoSite(`Clientes a avisar:\n\n${linhas.slice(0, 8).join("\n")}`, {
            titulo: "Clientes a avisar",
            textoConfirmar: "OK"
        });
        return;
    }
    await confirmarFornecedorNoSite({
        titulo: "Clientes a avisar",
        texto: "Estas figuras já têm stock e há clientes à espera de aviso.",
        itens: linhas,
        textoConfirmar: "OK",
        apenasConfirmar: true
    });
}


async function imprimirPedidoFornecedor(id) {
    const pedido = fornecedorPedidos.find(item => String(item.id) === String(id));
    if (!pedido) return;

    const janela = window.open('', '_blank', 'width=900,height=700');
    if (!janela) {
        definirStatusFornecedor('O navegador bloqueou a janela de impressao. Autorize pop-ups para imprimir.', true);
        return;
    }
    try { janela.opener = null; } catch (_) {}
    janela.document.open();
    janela.document.write('<!DOCTYPE html><html lang="pt"><head><meta charset="UTF-8"><title>A preparar impressao</title></head><body>A preparar impressão...</body></html>');
    janela.document.close();

    let produtosCompletos = [];
    try {
        produtosCompletos = await carregarProdutosCompletosPedidoFornecedor(pedido);
    } catch (error) {
        console.warn('Nao foi possivel carregar produtos completos para impressao.', error);
    }

    const produtosImpressao = produtosCompletos.length ? produtosCompletos : fornecedorProdutos;
    const doc = janela.document;
    const larguras = ['32%', '12%', '18%', '16%', '14%', '8%'];
    const titulos = ['Nome da figura', 'Tema', 'Subtema', 'Referência', 'Qtd.', 'Nota'];

    const aplicarEstiloCelula = (celula, indice, cabecalho = false) => {
        celula.style.boxSizing = 'border-box';
        celula.style.width = larguras[indice];
        celula.style.border = '0';
        celula.style.padding = '4px 6px';
        celula.style.margin = '0';
        celula.style.textAlign = 'left';
        celula.style.verticalAlign = 'top';
        celula.style.fontFamily = 'Arial, Helvetica, sans-serif';
        celula.style.fontSize = '11px';
        celula.style.lineHeight = '1.25';
        celula.style.fontWeight = cabecalho ? '700' : '400';
        celula.style.background = 'transparent';
        celula.style.color = '#000';
        celula.style.wordWrap = 'break-word';
        celula.style.overflowWrap = 'break-word';
        celula.style.whiteSpace = 'normal';
    };

    doc.open();
    doc.write('<!DOCTYPE html><html lang="pt"><head><meta charset="UTF-8"><title></title></head><body></body></html>');
    doc.close();
    doc.title = pedido.codigo || 'Encomenda';

    const estiloPagina = doc.createElement('style');
    estiloPagina.textContent = '@page{size:A4;margin:12mm}html,body{margin:0;padding:0;color:#000;background:#fff;font-family:Arial,Helvetica,sans-serif}table{width:100%;border-collapse:collapse;table-layout:fixed;border:0}thead{display:table-header-group}th,td{text-align:left!important;border:0!important;background:transparent!important}tr{background:transparent!important}';
    doc.head.appendChild(estiloPagina);

    const titulo = doc.createElement('h1');
    titulo.textContent = pedido.codigo || 'Encomenda';
    titulo.style.margin = '0 0 12px';
    titulo.style.fontSize = '20px';
    titulo.style.fontFamily = 'Arial, Helvetica, sans-serif';
    titulo.style.textAlign = 'left';
    doc.body.appendChild(titulo);

    const tabela = doc.createElement('table');
    const colgroup = doc.createElement('colgroup');
    larguras.forEach(largura => {
        const col = doc.createElement('col');
        col.style.width = largura;
        colgroup.appendChild(col);
    });
    tabela.appendChild(colgroup);

    const thead = doc.createElement('thead');
    const linhaCabecalho = doc.createElement('tr');
    titulos.forEach((texto, indice) => {
        // Usar td (nao th) para evitar o text-align:center por defeito do browser na impressao
        const celula = doc.createElement('td');
        celula.textContent = texto;
        aplicarEstiloCelula(celula, indice, true);
        linhaCabecalho.appendChild(celula);
    });
    thead.appendChild(linhaCabecalho);
    tabela.appendChild(thead);

    const tbody = doc.createElement('tbody');
    const itens = (pedido.itens || []).filter(item => Math.max(0, Math.floor(Number(item.quantidade || 0))) > 0);
    if (!itens.length) {
        const linha = doc.createElement('tr');
        const celula = doc.createElement('td');
        celula.colSpan = 6;
        celula.textContent = 'Sem produtos.';
        aplicarEstiloCelula(celula, 0, false);
        celula.style.width = '100%';
        linha.appendChild(celula);
        tbody.appendChild(linha);
    } else {
        itens.forEach(item => {
            const produtoAtual = obterProdutoParaPedidoFornecedor(item, produtosImpressao) || item;
            const subtemaProduto = produtoAtual.subtema && produtoAtual.subtema !== 'semsubtema' ? produtoAtual.subtema : '';
            const subtemaItem = item.subtema && item.subtema !== 'semsubtema' ? item.subtema : '';
            const novidade = itemPedidoEhNovaNotaFornecedor(item);
            const valores = [
                produtoAtual.nome || item.nome || '',
                produtoAtual.tema || item.tema || '',
                subtemaProduto || subtemaItem || '',
                produtoAtual.referencia || item.referencia || '',
                String(Math.max(0, Math.floor(Number(item.quantidade || 0)))),
                novidade ? 'NOVA' : ''
            ];
            const linha = doc.createElement('tr');
            valores.forEach((valor, indice) => {
                const celula = doc.createElement('td');
                celula.textContent = valor;
                aplicarEstiloCelula(celula, indice, false);
                if (indice === 5) celula.style.fontWeight = '700';
                linha.appendChild(celula);
            });
            tbody.appendChild(linha);
        });
    }
    tabela.appendChild(tbody);
    doc.body.appendChild(tabela);

    janela.focus();
    setTimeout(() => janela.print(), 300);
}


const receberStockFornecedorEmCurso = new Set();

// Depois de receber stock: descarrega logo um TXT com as figuras que estavam a 0 ou negativas
// antes de receber (Nome, Ref., stock antes), separado por tabulações.
function exportarTxtSemStockAntesFornecedor(linhas, codigo) {
    const ordenadas = linhas.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt', { sensitivity: 'base' }));
    const texto = ordenadas
        .map(l => [limparCampoExportacaoFornecedor(l.nome), limparCampoExportacaoFornecedor(l.referencia), String(l.stockAntes)].join('\t'))
        .join('\r\n');
    exportarTxtTextoFornecedor(texto, `stock-0-${codigo || 'encomenda'}`);
}

async function avisarProblemaReceberStockFornecedor(mensagem) {
    definirStatusFornecedor(mensagem, true);
    if (typeof mostrarAvisoSite === "function") {
        await mostrarAvisoSite(mensagem, {
            titulo: "Receber stock",
            textoConfirmar: "OK"
        });
    }
}

async function receberPedidoFornecedor(id) {
    const idPedido = String(id || '');
    if (!idPedido || receberStockFornecedorEmCurso.has(idPedido)) return;

    let pedido = fornecedorPedidos.find(item => String(item.id) === idPedido);
    if (!pedido) return;
    if (typeof confirmarReferenciasItensFornecedor === "function"
        && !(await confirmarReferenciasItensFornecedor(pedido.itens || [], "receber stock"))) {
        definirStatusFornecedor("Rececao cancelada para rever as referencias.", true);
        return;
    }
    const linhas = Array.from(document.querySelectorAll(`.fornecedor-recebido-input[data-pedido="${CSS.escape(idPedido)}"]`));
    const quantidadesPorLinha = new Map();
    linhas.forEach(input => {
        const indice = Number(input.dataset.indice);
        const itemPedido = Number.isInteger(indice) && indice >= 0 ? (pedido.itens || [])[indice] : null;
        if (!itemPedido) return;
        const pendente = Math.max(0, Number(itemPedido?.quantidade || 0) - Number(itemPedido?.recebido || 0));
        const quantidade = Math.min(pendente, Math.max(0, Math.floor(Number(input.value) || 0)));
        if (quantidade > 0) quantidadesPorLinha.set(indice, quantidade);
    });
    const itensCorrigidos = (pedido.itens || []).map(item => {
        const produtoAtual = obterProdutoParaPedidoFornecedor(item);
        if (!produtoAtual?.id) return item;
        const referenciaAtual = produtoAtual.referencia || item.referencia || "";
        const skuAtual = produtoAtual.sku || item.sku || "";
        const nomeAtual = produtoAtual.nome || item.nome;
        const precisaCorrigir = String(produtoAtual.id) !== String(item.id)
            || String(referenciaAtual || "") !== String(item.referencia || "")
            || String(skuAtual || "") !== String(item.sku || "")
            || String(nomeAtual || "") !== String(item.nome || "");
        if (!precisaCorrigir) return item;
        return {
            ...item,
            id: produtoAtual.id,
            nome: nomeAtual,
            sku: skuAtual,
            referencia: referenciaAtual,
            tema: produtoAtual.tema || item.tema || "",
            subtema: produtoAtual.subtema || item.subtema || "",
            imagens: produtoAtual.imagens || item.imagens || []
        };
    });
    const corrigiuItens = itensCorrigidos.some((item, indice) => {
        const anterior = (pedido.itens || [])[indice] || {};
        return String(item.id || "") !== String(anterior.id || "")
            || String(item.referencia || "") !== String(anterior.referencia || "")
            || String(item.sku || "") !== String(anterior.sku || "")
            || String(item.nome || "") !== String(anterior.nome || "");
    });
    if (corrigiuItens) {
        definirStatusFornecedor("A corrigir ligacao dos produtos antes de receber stock...");
        pedido = await atualizarPedidoFornecedor(idPedido, { itens: itensCorrigidos });
    }
    const rececoes = (pedido.itens || []).map((itemPedido, indice) => {
        const pendente = Math.max(0, Number(itemPedido?.quantidade || 0) - Number(itemPedido?.recebido || 0));
        const quantidade = Math.min(pendente, Math.max(0, Math.floor(Number(quantidadesPorLinha.get(indice) || 0))));
        const produtoAtual = obterProdutoParaPedidoFornecedor(itemPedido);
        return { produto_id: produtoAtual?.id || itemPedido.id, quantidade };
    }).filter(item => item.quantidade > 0);
    if (!rececoes.length) {
        await avisarProblemaReceberStockFornecedor('Indique pelo menos uma quantidade recebida dentro do pendente.');
        return;
    }
    const confirmouRececao = await mostrarConfirmacaoSite(
        `Atualizar stock de ${rececoes.length} produto(s) da encomenda ${obterTextoCodigoPedidoFornecedor(pedido)}?`,
        { titulo: "Receber stock", textoConfirmar: "Atualizar", textoCancelar: "Fechar" }
    );
    if (!confirmouRececao) return;

    receberStockFornecedorEmCurso.add(idPedido);
    try {
        definirStatusFornecedor('A atualizar stock...');
        const { data, error } = await fornecedoresClient.rpc('receber_stock_fornecedor_admin', {
            p_encomenda_id: idPedido,
            p_recebidos: rececoes
        });
        if (error) throw error;
        if (data?.sucesso === false) {
            throw new Error(data?.erro || 'Nao foi possivel receber stock.');
        }

        // Stock/ativo/novidade ficam só na RPC — sem reescritas absolutas depois (evita anular vendas).
        const aplicado = Array.isArray(data?.recebido_aplicado) ? data.recebido_aplicado : rececoes;
        let ativados = 0;
        const semStockAntes = [];
        aplicado.forEach(rececao => {
            const produtoId = rececao.produto_id || rececao.id;
            const qtd = Math.max(0, Number(rececao.quantidade || 0));
            const produto = fornecedorProdutos.find(item => String(item.id) === String(produtoId));
            if (!produto || qtd <= 0) return;
            const stockAntes = Number.isFinite(Number(rececao.stock_antes))
                ? Number(rececao.stock_antes)
                : Number(produto.stock || 0);
            const stockDepois = Number.isFinite(Number(rececao.stock_depois))
                ? Number(rececao.stock_depois)
                : stockAntes + qtd;
            const saiuDeZero = stockAntes <= 0 && stockDepois > 0;
            // Novidades ficam de fora (ainda não tinham stock por serem novas).
            if (stockAntes <= 0 && !obterBooleanoProdutoFornecedor(produto.novidade)) {
                semStockAntes.push({ nome: produto.nome || '', referencia: produto.referencia || '', stockAntes });
            }
            produto.stock = stockDepois;
            if (saiuDeZero || rececao.ativado) {
                produto.ativo = true;
                if (obterBooleanoProdutoFornecedor(produto.novidade)) produto.novidade = false;
                ativados += 1;
            } else if (produto.ativo === false && stockDepois > 0) {
                produto.ativo = true;
            }
        });

        const encomendaAtualizada = data?.encomenda || data;
        const atualizado = normalizarPedidoFornecedor(encomendaAtualizada);
        fornecedorPedidos = fornecedorPedidos.map(item => String(item.id) === idPedido ? atualizado : item);
        guardarPedidosFornecedores();
        await carregarCatalogoFornecedores();
        if (typeof fornecedorReceberRascunho !== "undefined") {
            Array.from(fornecedorReceberRascunho.keys())
                .filter(chave => chave.startsWith(`${idPedido}:`))
                .forEach(chave => fornecedorReceberRascunho.delete(chave));
        }

        renderizarResultadosFornecedor();
        renderizarPedidosFornecedores();
        const unidades = aplicado.reduce((soma, item) => soma + Math.max(0, Number(item.quantidade_stock ?? item.quantidade ?? 0)), 0);
        const avisoTeto = aplicado.some(item => Number(item.solicitada || 0) > Number(item.quantidade || 0))
            ? ' Quantidades acima do pendente foram ignoradas.'
            : '';
        const avisoAtivo = ativados
            ? ` ${ativados} produto(s) ativado(s) (stock saiu de zero/negativo).`
            : '';
        definirStatusFornecedor(`Stock atualizado (+${unidades} un.) para a encomenda ${atualizado.codigo || ''}.${avisoTeto}${avisoAtivo}`);
        await mostrarAvisosStockRecebidoFornecedor(aplicado);
        if (semStockAntes.length) exportarTxtSemStockAntesFornecedor(semStockAntes, atualizado.codigo || obterTextoCodigoPedidoFornecedor(pedido));
        if (typeof fecharModalPedidoFornecedor === "function") {
            fecharModalPedidoFornecedor();
        }
    } catch (error) {
        console.error(error);
        await avisarProblemaReceberStockFornecedor('Erro ao receber stock: ' + (error.message || 'erro desconhecido'));
    } finally {
        receberStockFornecedorEmCurso.delete(idPedido);
    }
}


window.FornecedoresPrintReceive = {
  imprimir: imprimirPedidoFornecedor,
  exportarTxt: exportarTxtPedidoFornecedor,
  exportarTxtItens: exportarTxtItensFornecedor,
  exportarTxtTexto: exportarTxtTextoFornecedor,
  receber: receberPedidoFornecedor
};
})();
