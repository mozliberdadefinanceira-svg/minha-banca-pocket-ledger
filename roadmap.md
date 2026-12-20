# Minha Banca migration
- [x] Instalar aplicativo: opção permanente após cadastro/login; conta real, telemóvel, reabertura e instruções verificados; pedido de instalação testado com evento simulado
- [x] Revisão manual: três ações por conta, titular visível, texto completo e imagem com zoom verificados no computador e telemóvel; visualizador PDF implementado
- [x] Verificar aprovação e rejeição reais, notificações e fim do acesso temporário — conta de teste isolada
- [x] App screens and visual running on Lovable Cloud
- [x] Login by phone + PIN kept (no email login)
- [x] Backup data and 27 accounts imported
- [x] Server endpoints ported
- [ ] Fresh Firestore export (backup in repo is from Sept 2026) — waits on user
- [ ] Push notification keys (VAPID) — waits on user
- [ ] Existing profile photos from Firebase Storage — waits on user export
- [x] Página de vendas: usar apenas a marca Minha Banca e o logótipo do app
- [x] Landing: planos Trimestral/Semestral com benefícios oficiais (MT e R$)
- [x] Comprovativos: envio manual com titular obrigatório e acesso temporário de 24 horas — envio e novo login verificados
- [x] Aprovação/rejeição: início do plano na aprovação, motivo e preservação dos dados
- [x] Parceiros: comissão só após aprovação e retenção de 24 horas
- [x] Administração: destaque dos pendentes e validação protegida
- [x] Teste completo de aprovação/rejeição no painel admin — ambas responderam com sucesso; motivo visível no cliente e plano aprovado ativo
- [x] Sair/entrar noutra conta abre a conta certa, sem misturar dados entre contas
- [x] Comprovativo: acesso de 24h ativado na hora e comprovativo visível ao administrador

- [x] PDV Rápido: troco automático, cédulas MT/R$, leitura contínua de código de barras
- [x] Investigar lentidão e abas não clicáveis em algumas contas

## Em curso
- [x] Corrigir travamento e contabilização atrasada ao finalizar vendas: venda, estoque, histórico e métricas gravados na mesma transação; recálculo duplicado removido; fluxo medido no computador (~0,4s) e telemóvel (~0,5s), com histórico atualizado.
- [x] Otimizar desempenho global e transições entre abas: estado da banca partilhado, modais pesados montados só ao abrir, consultas reativas sem atualizações globais duplicadas e sincronização incremental com reconciliação completa a cada 5 minutos.
- [x] Corrigir botões bloqueados nos formulários de venda, estoque e dívidas: atalhos de venda já não abrem ecrã vazio; janelas usam altura dinâmica e área segura; venda, produto e dívida testados no telemóvel.
- [x] Publicar e verificar produto, venda e dívida no endereço público https://minha-banca-app.lovable.app — fluxos concluídos no telemóvel.
- [x] Domínio externo identificado: minhabanca.ducma.online (Cloudflare Pages)
- [x] Offline total: app abre do zero sem internet (modo voo) e sincroniza ao voltar
- [x] IA confere comprovativo (nome do destinatário, número de transferência, valor do plano); se bater, acesso total aguardando confirmação do admin
- [x] Comissão de conta aprovada pela IA fica pendente (não sacável) até o admin confirmar; rejeição cancela
- [x] Rejeição: cliente vê motivo + botão WhatsApp; parceiro recebe aviso de comissão cancelada com motivo

## Correção definitiva offline e login
- [x] Cache local real e limites em todas as chamadas de rede
- [x] Atualizações offline consistentes, atalhos e página de reserva
- [x] Sessão local imediata e identidade canônica sem fallback inseguro
- [x] Preservar dados não sincronizados na troca de conta
- [x] Proteger PIN local com hash e migrar utilizadores atuais
- [x] Testes: 18 passaram (cache local, PIN, limites de rede, preservação e venda imediata)
- [ ] Verificação final de reabertura e atualização offline no aplicativo publicado e no domínio Cloudflare — teste publicado confirmou worker descartado por clients.claim durante ativação; clientsClaim foi desativado no código, mas a correção ainda precisa ser publicada e retestada

## Login sem bloqueio por pendências
- [x] Aceitar sempre a troca de conta; ignorar registos antigos/Lilás sem marca e demonstração na deteção de pendências
- [x] Tentar enviar pendências online e arquivar/restaurar por telefone sem apagar nem misturar dados
- [x] Permitir dados locais após PIN confirmado quando a leitura da nuvem falhar
- [x] Testar troca com/sem internet, pendências, falhas permanentes e demonstração; build OK, 71 testes e fluxo móvel offline A→B→A→demonstração→A verificados

## Limpeza e simplificação
- [ ] Testar no app publicado: reabertura offline, atalhos Nova Venda/Estoque, atualização sem tela branca e persistência do login; corrigir falhas
- [x] Remover código e acessos da janela Android, diagnósticos de sincronização, suporte interno, marca antiga e ação duplicada do painel financeiro
- [x] Apagar componentes órfãos: navegação móvel antiga, lixeira e teste de auditoria de assinaturas sem referência
- [x] Unificar Perfil em Configurações e simplificar/os mesmos blocos no computador e telemóvel, com Zona de perigo no fim
- [x] Lilás para utilizadores: apenas Em breve e mensagem ao tocar; manter implementação interna
- [x] Manter vídeo de apresentação, modo demonstração, página de vendas e contactos WhatsApp de pagamento recusado/conta bloqueada
- [ ] Validar testes, navegação desktop/móvel e offline após a limpeza — build OK; validação visual/publicada interrompida por falta de créditos

## Offline no app instalado (15/12)
- [x] sw.js gerado sem clientsClaim/skipWaiting automático + teste que lê dist/client/sw.js
- [x] Teste real da versão final (build de produção local, telemóvel): abrir, atalhos Nova Venda/Estoque, sessão e dados locais, recarregar, aviso de atualização e abertura após atualizar — tudo sem internet
- [x] Domínio próprio (Cloudflare): sw.js/workbox seguem a pasta pública real do build (.output/public fora da Lovable), tela de reserva embutida no worker, cabeçalhos sem cache longo; teste cobre as duas pastas finais
- [x] Substituído pela secção "Offline no domínio próprio e atalhos"

## Offline no domínio próprio e atalhos (15/12, tarde)
- [x] Precache sem `_worker.js` nem ficheiros de controlo do Cloudflare Pages; teste falha se voltarem ou se algum ficheiro listado não existir na pasta pública
- [x] Atalhos Nova Venda e Estoque abrem o ecrã certo (com sessão, ou logo após entrar); vídeo de apresentação não cobre o atalho
- [x] Cópia de reserva da página inicial guardada com a mesma chave que o worker lê
- [x] sw.js/workbox/offline.html com `no-store` e registo sem cache HTTP
- [x] Fontes servidas pelo próprio app
- [x] Demonstrações embutidas na página de vendas deixaram de desinstalar o worker offline
- [x] Teste real da versão Cloudflare Pages (wrangler, telemóvel): instalar, entrar com telefone+PIN sem internet, Estoque e Nova Venda com dados locais, fontes offline
- [ ] Publicar na Lovable e refazer o deploy do domínio; abrir uma vez com internet em cada endereço e confirmar em modo voo; confirmar o cabeçalho de cache real do sw.js no domínio — depende do utilizador

## Sincronização, versão e suporte (16/12)
- [x] Cartão de sincronização testado numa conta de teste (+258 84 111 7306): pendentes reais, data, "Sincronizar agora" e "Verificar" com e sem internet; corrigida a mensagem "Nem tudo foi enviado" e o indicador do topo preso em "A ligar..."
- [x] Lilás retirado dos ecrãs e menus dos utilizadores — conferido em Configurações
- [x] WhatsApp flutuante sem número visível (Configurações e ecrã de planos) — conferido no computador
- [x] Versão automática e "Procurar atualização": testado entre duas versões de produção locais (encontra a nova, "Atualizar agora" troca sem tela branca, sessão mantida, reabre offline na versão nova)
- [x] Testes corridos: 103 verdes (17 ficheiros), incluindo sync-status e offline-worker-build
- [x] WhatsApp flutuante conferido em ecrã de telemóvel (390x844)
- [ ] Publicar na Lovable e reenviar o domínio — só quando o utilizador pedir
- [x] Ciclo de reenvio (pendentes falsos a subir e descer): marcador da nuvem deixou de ser guardado; teste `cloud-echo-loop.test.ts`; conferido na conta de teste com dados antigos simulados
- [x] Conferido no ecrã de telemóvel (conta de teste, 19/12): título "Sobre o Minha Banca" inteiro, Zona de perigo → Terminar sessão por último, aba "Planos" no menu Opções e fora das Configurações; selo estável em "Tudo enviado" durante 10 s; "Sincronizar agora" e "Verificar" a responder; versão de produção e testes corridos
- [x] Aviso de senhas vazadas retirado da lista por decisão do dono (login por telefone + PIN não muda)
- [ ] Confirmar os pendentes numa conta antiga real — depende do dono (só ele tem o PIN)

## Equipa e várias bancas
- [x] Convites por banca, aceitar/rejeitar, expiração, WhatsApp, cancelamento e reenvio
- [x] Adesões ativas, permissões e isolamento de identidades antigas
- [x] Criar várias bancas dentro do plano e identificar operadores
- [ ] Testes com dono/membro: venda inversa, suspensão/remoção e conflito de estoque
- [ ] Conferir identidade visual por banca e revisão final
- [ ] Testes automáticos e revisão independente
- [ ] Não publicar nem enviar ao Cloudflare — instrução do dono
