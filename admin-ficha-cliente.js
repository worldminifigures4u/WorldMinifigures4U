(function (global) {
    'use strict';

    let fichaClient = null;
    let formatarEuro = (valor) => String(Number(valor || 0).toFixed(2)).replace('.', ',');
    let formatarData = (valor) => String(valor || '\u2014');
    let eventosConfigurados = false;
    let aoCriarCliente = null;

    function obterNomeUtilizadorCliente(cliente = {}) {
        return String(cliente.nome_utilizador || cliente.nome || '').trim();
    }

    function obterNomePessoaCliente(cliente = {}) {
        return String(cliente.nome || '').trim();
    }

    function normalizarEstadoFichaCliente(valor) {
        return String(valor || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
    }

    function formatarDataSemHoraFichaCliente(valor) {
        if (!valor) return '\u2014';
        const data = new Date(valor);
        if (Number.isNaN(data.getTime())) return String(valor);
        return new Intl.DateTimeFormat('pt-PT', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
        }).format(data);
    }

    function estadoMostraHoraUltimaCompra(estado) {
        return ['pago', 'em preparacao', 'enviado', 'concluido', 'devolvido']
            .includes(normalizarEstadoFichaCliente(estado));
    }

    function obterUltimaEncomendaHistorico(historico = []) {
        return [...historico]
            .filter(item => item?.data)
            .sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime())[0] || null;
    }

    function formatarUltimaCompraFichaCliente(resumo = {}, historico = []) {
        if (!resumo.ultima_compra) return '\u2014';
        const ultima = obterUltimaEncomendaHistorico(historico);
        return estadoMostraHoraUltimaCompra(ultima?.estado)
            ? formatarData(resumo.ultima_compra)
            : formatarDataSemHoraFichaCliente(resumo.ultima_compra);
    }

    function criarElemento(tag, classe, texto) {
        const elemento = document.createElement(tag);
        if (classe) elemento.className = classe;
        if (texto !== undefined) elemento.textContent = texto;
        return elemento;
    }

    function obterUrlExternoSeguro(valor) {
        const texto = String(valor || '').trim();
        if (!texto) return '';
        try {
            const url = new URL(texto);
            return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
        } catch (_) {
            return '';
        }
    }

    function definirStatusFichaCliente(texto, erro = false) {
        const status = document.getElementById('admin-cliente-status');
        if (!status) return;
        status.textContent = texto || '';
        status.classList.toggle('msg-erro', erro);
        status.classList.toggle('msg-sucesso', Boolean(texto) && !erro);
    }

    function definirFecharTopoFichaCliente(visivel) {
        const fechar = document.getElementById('admin-cliente-fechar');
        if (fechar) fechar.hidden = !visivel;
    }

    function obterAcoesTopoFichaCliente() {
        const dialogo = document.querySelector('#admin-cliente-modal .admin-cliente-dialogo');
        if (!dialogo) return null;
        let acoes = dialogo.querySelector('.admin-cliente-acoes-topo');
        if (!acoes) {
            acoes = criarElemento('div', 'admin-cliente-acoes-topo');
            const titulo = document.getElementById('admin-cliente-titulo');
            if (titulo?.parentNode) titulo.parentNode.insertBefore(acoes, titulo.nextSibling);
            else dialogo.prepend(acoes);
        }
        return acoes;
    }

    function definirAcoesTopoFichaCliente(botoes = []) {
        const acoes = obterAcoesTopoFichaCliente();
        if (!acoes) return;
        acoes.replaceChildren(...botoes.filter(Boolean));
        acoes.hidden = !acoes.children.length;
    }

    async function chamarRpcFichaClienteComFallback(nomeFuncao, parametros) {
        const resposta = await fichaClient.rpc(nomeFuncao, parametros);
        const erro = resposta.error;
        const mensagem = String(erro?.message || erro?.details || '');
        if (!erro || !('p_nome_utilizador' in parametros) || !/p_nome_utilizador|function|schema cache/i.test(mensagem)) {
            return resposta;
        }
        const antigos = { ...parametros, p_nome: parametros.p_nome_utilizador || parametros.p_nome };
        delete antigos.p_nome_utilizador;
        return fichaClient.rpc(nomeFuncao, antigos);
    }

    function fecharFichaClienteAdmin() {
        const modal = document.getElementById('admin-cliente-modal');
        if (!modal) return;
        modal.hidden = true;
        definirAcoesTopoFichaCliente();
        document.getElementById('admin-cliente-conteudo')?.replaceChildren();
        definirStatusFichaCliente('');
        document.body.classList.remove('admin-cliente-modal-aberto');
        const titulo = document.getElementById('admin-cliente-titulo');
        if (titulo) titulo.textContent = 'Ficha de cliente';
        aoCriarCliente = null;
    }

    function avisarClienteAtualizado(dados = {}) {
        const clienteId = dados?.cliente?.id || dados?.cliente_id || null;
        const modal = document.getElementById('admin-cliente-modal');
        const encomendaId = modal?.dataset?.encomendaId || '';
        window.dispatchEvent(new CustomEvent('admin-cliente-atualizado', {
            detail: {
                clienteId: clienteId ? String(clienteId) : '',
                encomendaId: encomendaId ? String(encomendaId) : '',
                ficha: dados || null
            }
        }));
    }

    function criarCampoFichaCliente(rotulo, valor, classeExtra = '') {
        const linha = criarElemento('div', classeExtra ? `admin-cliente-campo ${classeExtra}` : 'admin-cliente-campo');
        linha.append(
            criarElemento('strong', '', rotulo),
            criarElemento('span', '', valor || '\u2014')
        );
        return linha;
    }

    function criarCampoFichaMorada(cliente) {
        const linha = criarElemento('div', 'admin-cliente-campo admin-cliente-campo-morada-bloco');
        linha.appendChild(criarElemento('strong', '', 'Morada'));
        const formatar = global.MoradaFormato;
        if (formatar?.criarBlocoMorada) {
            linha.appendChild(formatar.criarBlocoMorada(formatar.formatarLinhasMorada(cliente), criarElemento));
        } else {
            linha.appendChild(criarElemento(
                'span',
                '',
                [cliente.morada, cliente.cp, cliente.cidade, cliente.pais].filter(Boolean).join(', ') || '\u2014'
            ));
        }
        return linha;
    }

    function criarCampoEdicaoCliente(rotulo, nome, valor, tipo = 'text', obrigatorio = false) {
        const campo = document.createElement('label');
        campo.className = 'admin-cliente-formulario-campo';
        campo.classList.add(`admin-cliente-campo-${nome}`);
        campo.appendChild(criarElemento('span', '', rotulo));
        const input = document.createElement('input');
        input.type = tipo;
        input.name = nome;
        input.value = valor || '';
        input.required = obrigatorio;
        input.autocomplete = 'off';
        campo.appendChild(input);
        return campo;
    }

    function criarCampoNotasCliente(valor = '', linhas = 8) {
        const campo = document.createElement('label');
        campo.className = 'admin-cliente-formulario-campo admin-cliente-formulario-notas';
        campo.appendChild(criarElemento('span', '', 'Notas internas'));
        const notas = document.createElement('textarea');
        notas.className = 'admin-cliente-notas';
        notas.name = 'notas';
        notas.rows = linhas;
        notas.maxLength = 5000;
        notas.value = valor || '';
        notas.placeholder = 'Notas internas visiveis apenas ao administrador.';
        campo.appendChild(notas);
        return campo;
    }

    function obterPerfisFormularioCliente(formulario) {
        return Array.from(formulario.querySelectorAll('[name^="perfil_url_"]'))
            .map((input) => ({ url: input.value.trim() }))
            .filter((perfil) => perfil.url);
    }

    function criarCamposPerfisCliente(perfis = [], comNotas = false, notasValor = '') {
        const fragmento = document.createDocumentFragment();
        for (let indice = 0; indice < 5; indice += 1) {
            const perfil = perfis[indice] || {};
            fragmento.appendChild(criarCampoEdicaoCliente(
                indice === 0 ? 'Link principal' : `Link externo ${indice + 1}`,
                `perfil_url_${indice + 1}`,
                perfil.url || '',
                'url'
            ));
            if (comNotas && indice === 0) {
                fragmento.appendChild(criarCampoNotasCliente(notasValor));
            }
        }
        return fragmento;
    }

    function criarCheckboxClienteModal(rotulo, nome, marcado = false) {
        const campo = document.createElement('label');
        campo.className = 'admin-cliente-formulario-campo admin-cliente-formulario-checkbox';
        campo.classList.add(`admin-cliente-campo-${nome}`);
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.name = nome;
        input.checked = Boolean(marcado);
        campo.append(input, criarElemento('span', '', rotulo));
        return campo;
    }

    function criarSecaoRestricoesFormularioModal(cliente = {}) {
        const secao = criarElemento('div', 'clientes-restricoes-formulario');
        secao.appendChild(criarElemento('h3', 'admin-cliente-formulario-subtitulo', 'Restricoes do site'));
        secao.appendChild(criarElemento(
            'p',
            'clientes-restricoes-ajuda',
            'Bloquear compras: o cliente mantem login, mas nao finaliza encomendas. Bloquear login: a conta deixa de entrar no site.'
        ));
        secao.append(
            criarCheckboxClienteModal('Bloquear compras no site', 'bloquear_compras', cliente.bloquear_compras),
            criarCheckboxClienteModal('Bloquear login no site', 'bloquear_conta', cliente.bloquear_conta),
            criarCheckboxClienteModal('Cliente com aviso a ler', 'tem_aviso', cliente.tem_aviso)
        );
        return secao;
    }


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

    // Ficha nova: ao colar o link principal (ou se já vier preenchido), pede ao site o nome público e o país do perfil
    // (função "wallapop", ação pais_perfil) e preenche o "Nome de utilizador" e o "País" que ainda não tenham sido escritos à mão.
    function ligarPreenchimentoPeloPerfil(formulario) {
        const campoNome = formulario.querySelector('input[name="nome_utilizador"]');
        const selectPais = formulario.querySelector('select[name="pais"]');
        if (!campoNome && !selectPais) return;
        let nomeAutomatico = '';
        let paisEscolhidoAMao = false;
        let ultimoLink = '';
        let temporizador = null;
        selectPais?.addEventListener('change', (evento) => { if (evento.isTrusted) paisEscolhidoAMao = true; });

        const pedir = async (link) => {
            if (!link || link === ultimoLink || !fichaClient?.functions) return;
            ultimoLink = link;
            definirStatusFichaCliente('A obter o nome e o país do perfil...');
            try {
                const { data, error } = await fichaClient.functions.invoke('wallapop', { body: { pais_perfil: link } });
                const linkAtual = String(formulario.querySelector('[name="perfil_url_1"]')?.value || '').trim();
                if (linkAtual !== link || !formulario.isConnected) return;
                if (error || !data?.ok) { definirStatusFichaCliente(''); return; }
                const preenchidos = [];
                const nome = String(data.nome || '').trim();
                if (nome && campoNome && (!campoNome.value.trim() || campoNome.value.trim() === nomeAutomatico)) {
                    campoNome.value = nome;
                    nomeAutomatico = nome;
                    preenchidos.push('nome');
                }
                const pais = global.PaisesCliente?.normalizarPaisParaOpcao?.(data.pais || data.codigo || '') || '';
                if (pais && selectPais && !paisEscolhidoAMao && [...selectPais.options].some((o) => o.value === pais)) {
                    selectPais.value = pais;
                    selectPais.dataset.paisPorDefeito = '0';
                    preenchidos.push('país');
                }
                definirStatusFichaCliente(preenchidos.length
                    ? `Preenchido a partir do perfil: ${preenchidos.join(' e ')}.`
                    : (pais || nome ? '' : 'O perfil não indica o país: confirma com o comprador.'));
            } catch (_) {
                definirStatusFichaCliente('');
            }
        };

        const aoAlterar = (evento) => {
            if (evento.target?.name !== 'perfil_url_1') return;
            clearTimeout(temporizador);
            const link = String(evento.target.value || '').trim();
            temporizador = setTimeout(() => pedir(link), evento.type === 'input' ? 600 : 0);
        };
        formulario.addEventListener('input', aoAlterar);
        formulario.addEventListener('change', aoAlterar);
        const inicial = String(formulario.querySelector('[name="perfil_url_1"]')?.value || '').trim();
        if (inicial) setTimeout(() => pedir(inicial), 0);
    }

    function montarFormularioClienteModal(opcoes = {}) {
        const {
            cliente = {},
            perfis = [],
            modoCriacao = false,
            onCancelar = null,
            onSubmit = null
        } = opcoes;

        const formulario = document.createElement('form');
        ligarLimpezaEspacosFormularioCliente(formulario);
        formulario.className = 'admin-cliente-formulario clientes-formulario';
        formulario.id = `admin-cliente-formulario-${cliente.id || 'novo'}`;
        // Escrever nas notas marca logo "Cliente com aviso a ler".
        formulario.addEventListener('input', (evento) => {
            const alvo = evento.target;
            if (alvo?.name !== 'notas' || !String(alvo.value || '').trim()) return;
            const aviso = formulario.elements.namedItem('tem_aviso');
            if (aviso && !aviso.checked) aviso.checked = true;
        });
        definirFecharTopoFichaCliente(false);
        definirAcoesTopoFichaCliente();

        const fechar = criarElemento('button', 'wallapop-botao', 'Fechar');
        fechar.type = 'button';
        if (typeof onCancelar === 'function') {
            fechar.addEventListener('click', onCancelar);
        }

        const guardar = criarElemento(
            'button',
            'wallapop-botao wallapop-botao-destaque wallapop-botao-guardar',
            'Gravar'
        );
        guardar.type = 'submit';

        const acoesTopo = criarElemento('div', 'clientes-formulario-acoes-topo admin-cliente-formulario-acoes');
        acoesTopo.append(guardar, fechar);
        formulario.appendChild(acoesTopo);

        const dadosCliente = criarElemento('div', 'clientes-formulario-dados');
        if (!modoCriacao && cliente.auth_user_id) {
            dadosCliente.appendChild(criarElemento(
                'p',
                'admin-cliente-aviso-conta clientes-aviso-edicao-site',
                'Este cliente tem conta no site. As alterações feitas aqui atualizam a ficha administrativa e o perfil da conta.'
            ));
        }
        dadosCliente.append(
            criarCampoEdicaoCliente('Nome de utilizador', 'nome_utilizador', obterNomeUtilizadorCliente(cliente), 'text', true),
            criarCampoEdicaoCliente('Nome', 'nome', obterNomePessoaCliente(cliente), 'text'),
            global.MoradaFormato?.criarCampoMoradaEdicao(
                criarElemento,
                global.MoradaFormato.obterMoradaEdicao(cliente.morada)
            ) || criarCampoEdicaoCliente('Morada', 'morada', cliente.morada || ''),
            criarCampoEdicaoCliente('C\u00f3digo postal', 'cp', cliente.cp || ''),
            criarCampoEdicaoCliente('Cidade', 'cidade', cliente.cidade || ''),
            global.PaisesCliente?.criarSelectPaisCliente(
                criarElemento,
                cliente.pais || ''
            ) || criarCampoEdicaoCliente('Pa\u00eds', 'pais', cliente.pais || (modoCriacao ? 'Portugal' : '')),
            criarCampoEdicaoCliente('Telem\u00f3vel', 'telefone', cliente.telefone || ''),
            criarCampoEdicaoCliente('E-mail', 'email', cliente.email || '', 'email')
        );
        if (!modoCriacao) {
            dadosCliente.appendChild(criarSecaoRestricoesFormularioModal(cliente));
        }
        formulario.appendChild(dadosCliente);

        const linksExternos = criarElemento('div', 'clientes-formulario-links');
        linksExternos.appendChild(criarCamposPerfisCliente(perfis, true, cliente.notas || ''));
        formulario.appendChild(linksExternos);
        global.PaisesCliente?.ligarPerfisAoPaisCliente(formulario);
        if (modoCriacao) ligarPreenchimentoPeloPerfil(formulario);

        formulario.addEventListener('submit', async (evento) => {
            evento.preventDefault();
            if (typeof onSubmit !== 'function') return;
            guardar.disabled = true;
            fechar.disabled = true;
            try {
                await onSubmit({ formulario, guardar, cancelar: fechar, campos: new FormData(formulario) });
            } finally {
                guardar.disabled = false;
                fechar.disabled = false;
            }
        });

        return { formulario, cancelar: fechar, guardar };
    }

    function renderizarFormularioClienteExterno(dados) {
        const conteudo = document.getElementById('admin-cliente-conteudo');
        if (!conteudo) return;
        const cliente = dados.cliente || {};
        const perfis = Array.isArray(dados.perfis) ? dados.perfis : [];
        const { formulario } = montarFormularioClienteModal({
            cliente,
            perfis,
            modoCriacao: false,
            onCancelar: () => renderizarFichaClienteAdmin(dados),
            onSubmit: async ({ formulario: form, campos }) => {
                definirStatusFichaCliente('A gravar dados do cliente...');
                const { data, error } = await chamarRpcFichaClienteComFallback('atualizar_cliente_externo_admin', {
                    p_cliente_id: cliente.id,
                    p_nome: String(campos.get('nome') || ''),
                    p_nome_utilizador: String(campos.get('nome_utilizador') || ''),
                    p_email: String(campos.get('email') || ''),
                    p_telefone: String(campos.get('telefone') || ''),
                    p_morada: global.MoradaFormato?.obterMoradaFormulario(form) || String(campos.get('morada') || ''),
                    p_cp: String(campos.get('cp') || ''),
                    p_cidade: String(campos.get('cidade') || ''),
                    p_pais: String(campos.get('pais') || '')
                });
                if (error || data?.sucesso === false) {
                    definirStatusFichaCliente('Erro ao gravar dados: ' + (error?.message || data?.erro || 'sem detalhe'), true);
                    return;
                }
                const resultadoPerfis = await fichaClient.rpc('guardar_perfis_cliente_admin', {
                    p_cliente_id: cliente.id,
                    p_perfis: obterPerfisFormularioCliente(form)
                });
                if (resultadoPerfis.error || resultadoPerfis.data?.sucesso === false) {
                    definirStatusFichaCliente('Dados gravados, mas erro nos links: ' + (resultadoPerfis.error?.message || resultadoPerfis.data?.erro || 'sem detalhe'), true);
                    return;
                }
                const resultadoNotas = await fichaClient.rpc('guardar_notas_cliente_admin', {
                    p_cliente_id: cliente.id,
                    p_notas: String(campos.get('notas') || '')
                });
                if (resultadoNotas.error || resultadoNotas.data?.sucesso === false) {
                    definirStatusFichaCliente('Dados gravados, mas erro nas notas: ' + (resultadoNotas.error?.message || resultadoNotas.data?.erro || 'sem detalhe'), true);
                    return;
                }
                const resultadoRestricoes = await fichaClient.rpc('guardar_restricoes_cliente_admin', {
                    p_cliente_id: cliente.id,
                    p_bloquear_compras: campos.get('bloquear_compras') === 'on',
                    p_bloquear_conta: campos.get('bloquear_conta') === 'on'
                });
                if (resultadoRestricoes.error || resultadoRestricoes.data?.sucesso === false) {
                    definirStatusFichaCliente('Dados gravados, mas erro nas restricoes: ' + (resultadoRestricoes.error?.message || resultadoRestricoes.data?.erro || 'sem detalhe'), true);
                    return;
                }
                const resultadoAviso = await fichaClient.rpc('guardar_aviso_cliente_admin', {
                    p_cliente_id: cliente.id,
                    p_tem_aviso: campos.get('tem_aviso') === 'on'
                });
                if (resultadoAviso.error || resultadoAviso.data?.sucesso === false) {
                    definirStatusFichaCliente('Dados gravados, mas erro no aviso: ' + (resultadoAviso.error?.message || resultadoAviso.data?.erro || 'sem detalhe'), true);
                    return;
                }
                dados.cliente = {
                    ...(data.cliente || cliente),
                    notas: String(campos.get('notas') || ''),
                    bloquear_compras: campos.get('bloquear_compras') === 'on',
                    bloquear_conta: campos.get('bloquear_conta') === 'on',
                    tem_aviso: campos.get('tem_aviso') === 'on'
                };
                const fichaAtualizada = await fichaClient.rpc('obter_ficha_cliente_por_id_admin', {
                    p_cliente_id: cliente.id
                });
                const dadosAtualizados = fichaAtualizada.data?.sucesso ? fichaAtualizada.data : dados;
                renderizarFichaClienteAdmin(dadosAtualizados);
                avisarClienteAtualizado(dadosAtualizados);
                definirStatusFichaCliente('Dados do cliente atualizados.');
            }
        });

        conteudo.replaceChildren(formulario);
        formulario.querySelector('input[name="nome_utilizador"]')?.focus();
    }

    function renderizarFormularioCriacaoCliente(opcoes = {}) {
        const conteudo = document.getElementById('admin-cliente-conteudo');
        if (!conteudo) return;

        const urlInicial = obterUrlExternoSeguro(opcoes.url || '');
        const nomeInicial = String(opcoes.nome || '').trim();  // o nome público vem do perfil (ligarPreenchimentoPeloPerfil)
        const plataformaInicial = global.PaisesCliente?.detetarPlataformaUrl(urlInicial);
        const paisInicial = (opcoes.pais && (global.PaisesCliente?.normalizarPaisParaOpcao(opcoes.pais) || opcoes.pais))
            || global.PaisesCliente?.paisPredefinidoPlataforma(plataformaInicial) || 'Portugal';
        const { formulario } = montarFormularioClienteModal({
            cliente: { nome: '', nome_utilizador: nomeInicial, pais: paisInicial },
            perfis: urlInicial ? [{ url: urlInicial }] : [],
            modoCriacao: true,
            onCancelar: fecharFichaClienteAdmin,
            onSubmit: async ({ formulario: form, campos }) => {
                if (!fichaClient) {
                    definirStatusFichaCliente('Sess\u00e3o indispon\u00edvel para criar a ficha.', true);
                    return;
                }
                definirStatusFichaCliente('A criar ficha de cliente...');
                const { data, error } = await chamarRpcFichaClienteComFallback('criar_cliente_externo_admin', {
                    p_nome: String(campos.get('nome') || ''),
                    p_nome_utilizador: String(campos.get('nome_utilizador') || ''),
                    p_email: String(campos.get('email') || ''),
                    p_telefone: String(campos.get('telefone') || ''),
                    p_morada: global.MoradaFormato?.obterMoradaFormulario(form) || String(campos.get('morada') || ''),
                    p_cp: String(campos.get('cp') || ''),
                    p_cidade: String(campos.get('cidade') || ''),
                    p_pais: String(campos.get('pais') || '')
                });
                if (error || data?.sucesso === false) {
                    definirStatusFichaCliente('Erro ao criar ficha: ' + (error?.message || data?.erro || 'sem detalhe'), true);
                    return;
                }
                const clienteId = data?.cliente?.id;
                if (!clienteId) {
                    definirStatusFichaCliente('Cliente criado sem identificador. Atualize a p\u00e1gina.', true);
                    return;
                }
                const resultadoPerfis = await fichaClient.rpc('guardar_perfis_cliente_admin', {
                    p_cliente_id: clienteId,
                    p_perfis: obterPerfisFormularioCliente(form)
                });
                if (resultadoPerfis.error || resultadoPerfis.data?.sucesso === false) {
                    definirStatusFichaCliente('Cliente criado, mas erro nos links: ' + (resultadoPerfis.error?.message || resultadoPerfis.data?.erro || 'sem detalhe'), true);
                    return;
                }
                const notasTexto = String(campos.get('notas') || '').trim();
                if (notasTexto) {
                    await fichaClient.rpc('guardar_notas_cliente_admin', {
                        p_cliente_id: clienteId,
                        p_notas: notasTexto
                    });
                }
                definirStatusFichaCliente('Ficha criada.');
                const callback = aoCriarCliente;
                aoCriarCliente = null;
                fecharFichaClienteAdmin();
                if (typeof callback === 'function') {
                    try {
                        await callback(clienteId, data.cliente);
                    } catch (erroCallback) {
                        console.error('Callback apos criar ficha falhou:', erroCallback);
                    }
                }
            }
        });

        // País vindo do perfil (ex.: página Plataformas): prevalece sobre o país por defeito da plataforma.
        if (opcoes.pais) {
            const selectPais = formulario.querySelector('select[name="pais"]');
            if (selectPais && [...selectPais.options].some((opcao) => opcao.value === paisInicial)) selectPais.value = paisInicial;
        }
        conteudo.replaceChildren(formulario);
        formulario.querySelector('input[name="nome_utilizador"]')?.focus();
    }

    function abrirCriacao(opcoes = {}) {
        const modal = document.getElementById('admin-cliente-modal');
        if (!modal || !fichaClient) return false;
        aoCriarCliente = typeof opcoes.onCriado === 'function' ? opcoes.onCriado : null;
        const titulo = document.getElementById('admin-cliente-titulo');
        if (titulo) titulo.textContent = 'Criar ficha de cliente';
        modal.hidden = false;
        document.body.classList.add('admin-cliente-modal-aberto');
        definirStatusFichaCliente('');
        renderizarFormularioCriacaoCliente(opcoes);
        return true;
    }

    // Clicar no código abre a encomenda numa janela rápida (como na página Clientes), quando a página tem essa janela.
    function criarCodigoHistoricoEncomenda(item, indice = 0, historico = []) {
        const codigo = item.codigo || item.codigo_encomenda || `#${item.id}`;
        const abrir = typeof window.abrirModalEncomendaClienteLazy === 'function'
            ? window.abrirModalEncomendaClienteLazy
            : (typeof window.abrirModalEncomendaCliente === 'function' ? window.abrirModalEncomendaCliente : null);
        if (!item.id || !abrir || !document.getElementById('clientes-encomenda-modal')) {
            return criarElemento('strong', '', codigo);
        }
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.className = 'clientes-historico-codigo';
        botao.textContent = codigo;
        botao.title = 'Abrir encomenda';
        botao.addEventListener('click', () => {
            const historicoComId = historico.filter(entrada => entrada?.id);
            const posicao = Math.max(0, historicoComId.indexOf(item));
            try {
                abrir(historicoComId, posicao)?.catch?.(console.error);
            } catch (erro) {
                console.error(erro);
            }
        });
        return botao;
    }

    function formatarDataAvisoStock(valor) {
        return formatarData(valor).replace(',', '');
    }

    function criarLinhaAvisoStockClienteModal(aviso, clienteId) {
        const linha = criarElemento('div', 'clientes-aviso-stock-linha');
        const principal = criarElemento('div', 'clientes-aviso-stock-principal');
        principal.append(
            criarElemento('strong', '', aviso.produto_nome || 'Figura'),
            criarElemento('span', '', [
                aviso.produto_referencia ? `Ref. ${aviso.produto_referencia}` : '',
                aviso.produto_sku ? `SKU ${aviso.produto_sku}` : '',
                aviso.plataforma || '',
                aviso.created_at ? formatarDataAvisoStock(aviso.created_at) : ''
            ].filter(Boolean).join(' · '))
        );
        const estadoAtual = aviso.estado || 'Por avisar';
        const meta = criarElemento('div', 'clientes-aviso-stock-meta');
        meta.appendChild(criarElemento(
            'span',
            `clientes-aviso-stock-estado estado-${String(estadoAtual).toLowerCase().replace(/\s+/g, '-')}`,
            estadoAtual
        ));
        linha.append(principal, meta);
        if (String(estadoAtual).toLowerCase() === 'por avisar') {
            const avisado = criarElemento('button', 'wallapop-botao clientes-aviso-stock-acao', 'Avisado');
            avisado.type = 'button';
            avisado.addEventListener('click', async () => {
                avisado.disabled = true;
                await global.AvisosStockAdmin?.apagarAviso(aviso.id);
                await abrirPorId(clienteId);
            });
            meta.appendChild(avisado);
        }
        return linha;
    }

    async function carregarAvisosStockClienteModal(clienteId, lista) {
        if (!lista) return;
        if (!clienteId || !global.AvisosStockAdmin) {
            lista.replaceChildren(criarElemento('p', 'admin-cliente-vazio', 'Sem avisos de stock.'));
            return;
        }
        try {
            const avisos = await global.AvisosStockAdmin.listarPorCliente(clienteId);
            const pendentes = avisos.filter(aviso => String(aviso.estado || '').toLowerCase() === 'por avisar');
            lista.replaceChildren();
            if (!pendentes.length) {
                lista.appendChild(criarElemento('p', 'admin-cliente-vazio', 'Sem avisos de stock.'));
                return;
            }
            pendentes.forEach(aviso => lista.appendChild(criarLinhaAvisoStockClienteModal(aviso, clienteId)));
        } catch (error) {
            console.error(error);
            lista.replaceChildren(criarElemento('p', 'admin-cliente-vazio', 'Erro ao carregar avisos de stock.'));
        }
    }

    function criarSecaoAvisosStockClienteModal(clienteId) {
        const secao = criarElemento('section', 'admin-cliente-secao clientes-aviso-stock-secao');
        secao.appendChild(criarElemento('h3', '', 'Avisos de stock'));
        const lista = criarElemento('div', 'clientes-aviso-stock-lista');
        lista.appendChild(criarElemento('p', 'admin-cliente-vazio', 'A carregar avisos de stock...'));
        secao.appendChild(lista);
        setTimeout(() => carregarAvisosStockClienteModal(clienteId, lista), 0);
        return secao;
    }

    function renderizarFichaClienteAdmin(dados) {
        definirFecharTopoFichaCliente(true);
        const conteudo = document.getElementById('admin-cliente-conteudo');
        if (!conteudo) return;
        const cliente = dados.cliente || {};
        const resumo = dados.resumo || {};
        const perfis = Array.isArray(dados.perfis) ? dados.perfis : [];
        const historico = Array.isArray(dados.historico) ? dados.historico : [];
        conteudo.replaceChildren();

        const consulta = criarElemento('div', 'clientes-ficha-consulta');
        const linhaPrincipal = criarElemento('div', 'clientes-ficha-consulta-principal');
        const colunaEsquerda = criarElemento('div', 'clientes-ficha-consulta-esquerda');

        const dadosPessoais = criarElemento('section', 'admin-cliente-secao clientes-ficha-consulta-dados');
        const cabecalhoDados = criarElemento('div', 'admin-cliente-secao-cabecalho');
        const editar = criarElemento('button', 'wallapop-botao wallapop-botao-destaque admin-cliente-editar', 'Editar');
        editar.type = 'button';
        editar.addEventListener('click', () => renderizarFormularioClienteExterno(dados));
        definirAcoesTopoFichaCliente([editar]);
        if (cabecalhoDados.childNodes.length) dadosPessoais.appendChild(cabecalhoDados);
        const grelha = criarElemento('div', 'admin-cliente-grelha');
        grelha.append(
            criarCampoFichaCliente('Nome de utilizador', obterNomeUtilizadorCliente(cliente), 'admin-cliente-campo-ver-utilizador'),
            criarCampoFichaCliente('Nome', obterNomePessoaCliente(cliente), 'admin-cliente-campo-ver-nome'),
            criarCampoFichaCliente('E-mail', cliente.email, 'admin-cliente-campo-ver-email'),
            criarCampoFichaCliente('Telem\u00f3vel', cliente.telefone, 'admin-cliente-campo-ver-telefone'),
            criarCampoFichaMorada(cliente)
        );
        dadosPessoais.appendChild(grelha);
        const restricoes = [];
        if (cliente.bloquear_conta) restricoes.push('Login bloqueado no site');
        if (cliente.bloquear_compras) restricoes.push('Compras bloqueadas no site');
        if (restricoes.length) {
            dadosPessoais.appendChild(criarElemento('p', 'admin-cliente-restricoes', restricoes.join(' \u2022 ')));
        }
        if (cliente.tem_aviso) {
            dadosPessoais.appendChild(criarElemento(
                'p',
                'admin-cliente-aviso-conta',
                '\u26a0\ufe0f Cliente com aviso a ler.'
            ));
        }
        if (cliente.auth_user_id) {
            dadosPessoais.appendChild(criarElemento(
                'p',
                'admin-cliente-aviso-conta',
                'Os dados desta conta s\u00e3o geridos pelo pr\u00f3prio cliente no site.'
            ));
        }

        const indicadores = criarElemento('section', 'admin-cliente-resumo clientes-resumo-secao');
        indicadores.append(
            criarCampoFichaCliente('Encomendas', String(resumo.encomendas || 0)),
            criarCampoFichaCliente('Total comprado', `${formatarEuro(resumo.total)} \u20ac`),
            criarCampoFichaCliente('\u00daltima compra', formatarUltimaCompraFichaCliente(resumo, historico))
        );

        const perfisSecao = criarElemento('section', 'admin-cliente-secao');
        perfisSecao.appendChild(criarElemento('h3', '', 'Perfis externos'));
        const listaPerfis = criarElemento('div', 'admin-cliente-perfis');
        if (!perfis.length) {
            listaPerfis.appendChild(criarElemento('p', 'admin-cliente-vazio', 'Nenhum perfil externo associado.'));
        } else {
            perfis.forEach((perfil) => {
                const link = criarElemento('a', 'admin-cliente-perfil', `${perfil.plataforma}: ${perfil.utilizador}`);
                link.href = obterUrlExternoSeguro(perfil.url) || '#';
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                listaPerfis.appendChild(link);
            });
        }
        perfisSecao.appendChild(listaPerfis);

        const historicoSecao = criarElemento('section', 'admin-cliente-secao');
        historicoSecao.appendChild(criarElemento('h3', '', 'Hist\u00f3rico de encomendas'));
        const listaHistorico = criarElemento('div', 'admin-cliente-historico');
        historico.forEach((item, indice) => {
            const cancelada = String(item.estado || '').trim().toLowerCase() === 'cancelado';
            const linha = criarElemento('div', 'admin-cliente-historico-linha');
            if (cancelada) linha.classList.add('clientes-historico-cancelada');
            const estado = criarElemento('span', cancelada ? 'clientes-historico-estado-cancelada' : '', item.estado || '');
            linha.append(
                criarCodigoHistoricoEncomenda(item, indice, historico),
                criarElemento('span', 'clientes-historico-origem', item.origem || 'Site'),
                estado,
                criarElemento('span', 'clientes-historico-data', formatarData(item.data)),
                criarElemento('strong', 'clientes-historico-total', `${formatarEuro(item.total)} \u20ac`)
            );
            listaHistorico.appendChild(linha);
        });
        if (!historico.length) listaHistorico.appendChild(criarElemento('p', 'admin-cliente-vazio', 'Sem encomendas associadas.'));
        historicoSecao.appendChild(listaHistorico);

        const avisosSecao = criarSecaoAvisosStockClienteModal(String(cliente.id || dados.cliente_id || '').trim());

        const notasSecao = criarElemento('section', 'admin-cliente-secao clientes-ficha-consulta-notas');
        const notasTexto = String(cliente.notas || '').trim();
        notasSecao.appendChild(criarElemento('h3', 'admin-cliente-notas-titulo', 'Notas internas'));
        if (notasTexto) {
            notasSecao.appendChild(criarElemento('div', 'admin-cliente-notas admin-cliente-notas-consulta', notasTexto));
        } else {
            notasSecao.classList.add('admin-cliente-notas-vazias');
        }

        colunaEsquerda.append(indicadores, dadosPessoais);
        linhaPrincipal.append(colunaEsquerda, notasSecao);
        consulta.append(linhaPrincipal, perfisSecao, avisosSecao, historicoSecao);
        conteudo.appendChild(consulta);
    }

    async function abrirPorId(clienteId) {
        const modal = document.getElementById('admin-cliente-modal');
        if (!modal || !fichaClient || !clienteId) return false;
        modal.dataset.encomendaId = '';
        modal.hidden = false;
        document.body.classList.add('admin-cliente-modal-aberto');
        document.getElementById('admin-cliente-conteudo')?.replaceChildren(
            criarElemento('p', 'admin-cliente-carregar', 'A carregar ficha do cliente...')
        );
        definirStatusFichaCliente('');
        const { data, error } = await fichaClient.rpc('obter_ficha_cliente_por_id_admin', {
            p_cliente_id: String(clienteId)
        });
        if (error || data?.sucesso === false) {
            document.getElementById('admin-cliente-conteudo')?.replaceChildren();
            definirStatusFichaCliente('Erro ao carregar ficha: ' + (error?.message || data?.erro || 'sem detalhe'), true);
            return false;
        }
        renderizarFichaClienteAdmin(data);
        return true;
    }

    async function abrirPorEncomenda(encomendaId) {
        const modal = document.getElementById('admin-cliente-modal');
        if (!modal || !fichaClient || !encomendaId) return false;
        modal.dataset.encomendaId = String(encomendaId);
        modal.hidden = false;
        document.body.classList.add('admin-cliente-modal-aberto');
        document.getElementById('admin-cliente-conteudo')?.replaceChildren(
            criarElemento('p', 'admin-cliente-carregar', 'A carregar ficha do cliente...')
        );
        definirStatusFichaCliente('');
        const { data, error } = await fichaClient.rpc('obter_ficha_cliente_admin', {
            p_encomenda_id: String(encomendaId)
        });
        if (error || data?.sucesso === false) {
            document.getElementById('admin-cliente-conteudo')?.replaceChildren();
            definirStatusFichaCliente('Erro ao carregar ficha: ' + (error?.message || data?.erro || 'sem detalhe'), true);
            return false;
        }
        renderizarFichaClienteAdmin(data);
        return true;
    }

    function configurar(opcoes = {}) {
        fichaClient = opcoes.client || fichaClient;
        if (typeof opcoes.formatarEuro === 'function') formatarEuro = opcoes.formatarEuro;
        if (typeof opcoes.formatarData === 'function') formatarData = opcoes.formatarData;
    }

    function ligarFechoPorFundoModal(modal, fechar) {
        ligarFechoModalPorFundo(modal, fechar);
        const dialogo = modal.querySelector('.admin-cliente-dialogo');
        dialogo?.addEventListener('click', (evento) => evento.stopPropagation());
    }

    function initEventos() {
        if (eventosConfigurados) return;
        const modal = document.getElementById('admin-cliente-modal');
        const fechar = document.getElementById('admin-cliente-fechar');
        if (!modal || !fechar) return;
        fechar.addEventListener('click', fecharFichaClienteAdmin);
        ligarFechoPorFundoModal(modal, fecharFichaClienteAdmin);
        document.addEventListener('keydown', (evento) => {
            if (evento.key !== 'Escape' || modal.hidden || evento.defaultPrevented) return;
            // Se a janela da encomenda estiver aberta por cima da ficha, o Escape fecha só essa janela.
            const encomendaModal = document.getElementById('clientes-encomenda-modal');
            if (encomendaModal && !encomendaModal.hidden
                && (Number(getComputedStyle(encomendaModal).zIndex) || 0) > (Number(getComputedStyle(modal).zIndex) || 0)) return;
            fecharFichaClienteAdmin();
        });
        eventosConfigurados = true;
    }

    global.AdminFichaCliente = {
        configurar,
        initEventos,
        abrirPorId,
        abrirPorEncomenda,
        abrirCriacao,
        renderizar: renderizarFichaClienteAdmin,
        fechar: fecharFichaClienteAdmin
    };
})(typeof window !== 'undefined' ? window : globalThis);
