# Escala Brinquedos Praça 9 de Dezembro (Carrossel Aviões e Chapéu Mexicano)

Site "Escala Brinquedos Praça 9 de Dezembro" (o repositório e o link continuam `escala-turismo`), para a equipe do Turismo de Guarapuava escolher dia e horário de trabalho nos brinquedos (Carrossel Aviões e Chapéu Mexicano), ver quem está em cada turno, editar/cancelar com PIN e registrar presença com foto tirada na hora (aba "No local"). A coordenação acompanha tudo em tempo real na "Visão geral", que só abre com o PIN da coordenação. Interface e mensagens sempre em português do Brasil. Público da equipe: muita gente leiga e de idade; botões grandes e texto simples.

## Onde está cada coisa

| | |
|---|---|
| Site no ar | https://secom-guarapuava.github.io/escala-turismo/ |
| Registrar presença (aba No local) | https://secom-guarapuava.github.io/escala-turismo/#no-local |
| Visão geral (pede o PIN da coordenação) | https://secom-guarapuava.github.io/escala-turismo/#geral |
| Repositório | https://github.com/secom-guarapuava/escala-turismo (GitHub Pages: branch `main`, pasta `/`) |
| Banco | Supabase, projeto `escala-turismo`, ref `ynpcvauswsfavogkrmwj`, região São Paulo, plano grátis, org "secom-guarapuava's Org" |
| Painel do banco | https://supabase.com/dashboard/project/ynpcvauswsfavogkrmwj |

## Arquivos

```
index.html          estrutura (abas Escala e No local; Visão geral só aparece com o acesso da coordenação)
style.css           visual
app.js              lógica; duas camadas de dados com as mesmas regras:
                    apiSupabase() (online) e apiLocal() (modo teste, localStorage)
config.js           período, dias, turnos, locais, vagas, chave do Supabase
supabase/setup.sql  tabelas, RLS, funções RPC, fotos privadas, sessões da coordenação, dias/turnos fechados, tempo real
supabase/diagnostico-pin.sql  consulta só de leitura: quem pode estar com problema de PIN
README.md           guia de configuração e uso
```

Sem build, sem dependências: HTML/CSS/JS puros + `@supabase/supabase-js@2` via CDN (jsDelivr).

## Regras que não podem quebrar

- **Gravação só pelas funções RPC.** O site só lê `escalas` e `checkins` (este só com `id`, `escala_id`, `criado_em`). Toda escrita e toda leitura sensível passam pelas funções SECURITY DEFINER (`reservar_turno`, `editar_turno`, `cancelar_turno`, `conferir_checkin`, `registrar_checkin`, `foto_presenca`, `entrar_coordenacao`, `sair_coordenacao`, `fotos_do_dia`, `lista_coordenacao`, `fechar_turnos`, `reabrir_turnos`, `redefinir_pin`), que conferem PIN ou acesso da coordenação. Nunca crie policy de insert/update/delete para `anon`. `bloqueios` (dias e turnos fechados) é público só para leitura.
- `escala_pins`, `pin_tentativas`, `app_config`, `checkin_fotos`, `sessoes_coordenacao` e `admin_tentativas` ficam **sem policy de propósito** (fechadas ao público). Os avisos do Supabase Advisors sobre isso e sobre "security definer executável por anon" são esperados.
- **Fotos de presença são privadas.** Ficam em `checkin_fotos` (JPG em base64, já com a marca d'água), nunca no Storage e nunca na publicação de tempo real. Só a própria pessoa (PIN do turno) e a coordenação veem. O bucket antigo `checkins` do Storage fica privado e sem upload.
- **Para onde vai a foto**: `registrar_checkin` grava em `checkin_fotos`; a coordenação vê em Visão geral → Fotos de presença (agrupadas pelo DIA DO TURNO); a pessoa vê em No local → Ver minha foto (com o PIN). O "Testar a câmera agora" não grava nada.
- Textos de PIN para a equipe nunca falam em "PIN da coordenação" (confundia). O link `#geral` só abre o login da coordenação em aparelho que já entrou como coordenação (`localStorage` `escala-turismo:aparelho-da-coordenacao`).
- **Visão geral só para a coordenação**: `entrar_coordenacao(PIN)` devolve um acesso de 12 h (só o hash fica em `sessoes_coordenacao`). Os nomes da escala continuam visíveis a todos na aba Escala; o restrito é foto, matrícula e planilha.
- **PIN único por pessoa**: o mesmo PIN não pode ser de duas matrículas diferentes (`escala_pins.pin_chave` = HMAC com `app_config.pin_segredo`). Nunca exponha `pin_segredo`.
- **PIN da coordenação**: já definido; fica só como hash em `app_config`. Para trocar, o Bruno roda no SQL Editor `select public.definir_pin_admin('NUMERO');` (6 a 12 dígitos). Nunca peça esse número, nunca o coloque em arquivo nem em commit.
- No site vai só a chave **publishable** (`sb_publishable_...`). Nunca a secret/service_role.
- Qualquer mudança no banco: editar `supabase/setup.sql` (que precisa continuar podendo rodar de novo sem apagar dados) e aplicar no SQL Editor. Manter o arquivo igual ao que está aplicado.
- `checkinAntecedenciaMin` no `config.js` tem que bater com `v_antecedencia` em `_checa_checkin` no `setup.sql` (hoje: 60 min).
- `maxDiasPorMatricula` no `config.js` tem que bater com `v_max_dias` em `_limite_dias` no `setup.sql` (hoje: 4).
- `trocaAntecedenciaHoras` no `config.js` tem que bater com `_prazo_troca()` no `setup.sql` (hoje: 24 h).
- A matrícula fica só em `escala_pins.matricula` (tabela fechada). Nunca mova para `escalas`, que é pública.
- Não mudar o `id` de um local em `config.js` depois que houver turnos salvos: é o que fica gravado no banco.
- Horários são do fuso `America/Sao_Paulo`; o "agora" que vale é o do servidor (`_agora_local()`).
- Para apagar uma foto: `delete from public.checkin_fotos where escala_id = '<id do turno>';` no SQL Editor (o registro de presença continua). Fotos antigas no Storage (versão anterior) só pelo painel, em Storage → `checkins`.

## Regras de negócio (já implementadas no banco e no modo teste)

- Matrícula obrigatória ao escolher turno; cada pessoa escolhe turnos em no máximo 4 dias diferentes (dois turnos no mesmo dia contam como 1 dia). A coordenação pode passar do limite ao editar.
- **Matrícula**: só números (3 a 20; pontos, traços e espaços são ignorados). Única exceção: a palavra `SURG`, para quem é da SURG (sem matrícula da Prefeitura). Regra no banco (`reservar_turno`) e no site (`matriculaValida`).
- **SURG**: todos usam a matrícula padrão `SURG`, digitada no próprio campo. A pessoa é identificada por `_identidade(matricula, pin_chave)`: servidor = matrícula; SURG = `SURG#` + chave do PIN. Limite de dias, conflito de horário e PIN único usam essa identidade, então duas pessoas da SURG podem estar no mesmo horário. Mesmo PIN SURG com nome diferente (sem acento/maiúsculas) é recusado. Nada disso altera dados já gravados.
- PIN da pessoa: 4 números. **O PIN é da pessoa, não do turno**: `_verificar` aceita o PIN do turno ou o de outro turno da mesma matrícula (fora SURG). Matrícula que já tem turno só aceita um PIN dela em nova inscrição (`pin_outro`), senão qualquer um com a matrícula de outra pessoa criaria um PIN para mexer nos turnos dela; a coordenação (com `p_token`) pode inscrever com PIN novo. Mesmo PIN + mesmo nome (`_nome_cmp`) com outra matrícula = mesma pessoa: o turno novo fica na matrícula das inscrições anteriores (resolvia o "PIN já é usado por outra pessoa" para quem digitou a matrícula diferente). SURG com o mesmo nome e outro PIN é recusado. As checagens de dono do PIN vêm antes do limite de dias e do conflito, para não mostrar dias ou nome de outra pessoa. Outra matrícula não pode escolher um PIN já usado (fica por último). 5 erros seguidos bloqueiam aquele turno por 10 min; a mensagem (`_msg_pin_turno`, código `pin_errado`) avisa quantas tentativas faltam.
- O campo do PIN é `type="text"` com `-webkit-text-security: disc` e botão Mostrar (não é campo de senha, para o celular não preencher senha salva de outra pessoa). Depois de escolher, o site mostra o PIN em destaque. PIN errado mostra de quem é o turno.
- **Coordenação troca o PIN** de quem esqueceu (`redefinir_pin`): vale para todos os turnos da pessoa (mesma matrícula; SURG: mesmo PIN ou mesmo nome) e limpa o bloqueio.
- **Fechar dia ou turno** (`bloqueios`, `fechar_turnos`/`reabrir_turnos`, só coordenação): `local` nulo = os dois brinquedos; horário nulo = o dia todo. Horário fechado não aceita inscrição nem troca para ele. Quem já estava inscrito continua (nada é apagado), aparece como "Turno fechado", pode cancelar ou trocar sem o prazo de 24 h, o turno não conta no limite de dias (`_limite_dias`) e não pede presença (a coordenação ainda pode registrar). Mesma regra no modo teste.
- Diagnóstico só de leitura dos PINs: `supabase/diagnostico-pin.sql`.
- PIN da coordenação: 6 a 12 números; 10 erros em 15 min bloqueiam o PIN da coordenação por 15 min (`admin_tentativas`).
- Horário lotado não aceita mais ninguém (trava contra reserva simultânea).
- A mesma pessoa (nome igual, sem diferenciar maiúsculas, ou mesma matrícula) não pode ter dois turnos sobrepostos.
- Turnos podem passar da meia-noite (fim menor que início).
- Registro de presença (aba No local ou botão "Estou no local") abre 60 min antes e vai até o fim do turno; um registro por turno. Ordem: PIN → câmera ao vivo do site (`getUserMedia`, sem galeria) → conferir → enviar. Se a câmera não abrir, usa a câmera do celular (`capture`) e recusa arquivo com mais de 3 min.
- Marca d'água no canto inferior esquerdo da foto: local REAL do celular (endereço aproximado via OpenStreetMap/Nominatim, ou coordenadas se o endereço não vier), situação em relação ao local da escala ("No local da escala" ou "Fora do local da escala (a X m)"), data e hora do servidor, nome, matrícula e brinquedo. A mesma foto não pode ser enviada duas vezes (hash).
- Localização: GPS do celular (`watchPosition`) comparado com `coordenadasDoEvento` e `raioDoEventoMetros` do `config.js` (hoje: Praça 9 de Dezembro, -25.39306, -51.46500, raio 150 m + até 100 m de margem pela precisão). Se a pessoa não permitir, a foto sai com "Localização não permitida" e o registro fica "Sem localização"; não bloqueia o registro. lat, lng, precisão e endereço ficam só em `checkin_fotos` (só coordenação e a própria pessoa veem).
- A pessoa troca (dia, horário, brinquedo) ou cancela só até 24 h antes do início do turno; depois disso, ou se já houver presença registrada, só a coordenação. Corrigir só o nome continua liberado.
- Aba No local tem "Testar a câmera agora": abre a câmera e a marca d'água sem enviar nada (treino, também serve para o celular já pedir a permissão da câmera).

## Testar

- `python3 -m http.server` na pasta e abrir `http://localhost:8000`. Com as chaves preenchidas, isso mexe no **banco real**.
- Para testar sem tocar no banco real, deixe `supabaseUrl` e `supabaseKey` vazios **só localmente** (não commitar): o site entra em modo teste, com PIN da coordenação `00000000`.
- Depois de testar no banco real, apague os turnos de teste.

## Publicar

Commit e push em `main` → o GitHub Pages atualiza em 1 a 2 minutos. Commitar e dar push só quando o Bruno pedir.

## Visual

Fonte do sistema, modo claro, topo azul-escuro `#12324A`, ação azul `#1D4ED8`, destaque âmbar `#F59E0B`. Carrossel `#C2410C`, Chapéu Mexicano `#0F766E`. Pensado primeiro para celular.

## Estado (02/12/2026)

- Período 01/12 a 23/12/2026, turnos 14h–18h e 18h–22h, 4 vagas por brinquedo em cada turno (16 pessoas por dia; 8 em 01/12). Em 01/12 só há o turno 18h–22h (`turnosPorDia` no `config.js`).
- Versão com fotos privadas, câmera ao vivo, Visão geral só da coordenação e PIN único: `setup.sql` precisa ser aplicado no SQL Editor antes de publicar o site novo.
- v10 (02/12): PIN da pessoa, um PIN por matrícula, troca de PIN pela coordenação e dias/turnos fechados. Aplicar `setup.sql` antes de subir os arquivos. O site novo continua funcionando com o banco antigo (sem fechados) e o banco novo aceita o site antigo.
