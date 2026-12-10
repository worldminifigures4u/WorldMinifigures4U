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