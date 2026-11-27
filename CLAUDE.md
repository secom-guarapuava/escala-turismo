# Escala do Turismo — Carrossel Aviões e Chapéu Mexicano

Site para a equipe do Turismo de Guarapuava escolher dia e horário de trabalho nos brinquedos (Carrossel e Chapéu Mexicano), ver quem está em cada turno, editar/cancelar com PIN e registrar presença com foto ("Estou no local"). Tudo em tempo real. Interface e mensagens sempre em português do Brasil.

## Onde está cada coisa

| | |
|---|---|
| Site no ar | https://secom-guarapuava.github.io/escala-turismo/ |
| Mural público das fotos | https://secom-guarapuava.github.io/escala-turismo/#no-local |
| Repositório | https://github.com/secom-guarapuava/escala-turismo (GitHub Pages: branch `main`, pasta `/`) |
| Banco | Supabase, projeto `escala-turismo`, ref `ynpcvauswsfavogkrmwj`, região São Paulo, plano grátis, org "secom-guarapuava's Org" |
| Painel do banco | https://supabase.com/dashboard/project/ynpcvauswsfavogkrmwj |

## Arquivos

```
index.html          estrutura (3 abas: Escala, Visão geral, No local)
style.css           visual
app.js              lógica; duas camadas de dados com as mesmas regras:
                    apiSupabase() (online) e apiLocal() (modo teste, localStorage)
config.js           período, dias, turnos, locais, vagas, chave do Supabase
supabase/setup.sql  tabelas, RLS, funções RPC, bucket de fotos, tempo real
README.md           guia de configuração e uso
```

Sem build, sem dependências: HTML/CSS/JS puros + `@supabase/supabase-js@2` via CDN (jsDelivr).

## Regras que não podem quebrar

- **Gravação só pelas funções RPC.** O site só lê `escalas` e `checkins`. Toda escrita passa por `reservar_turno`, `editar_turno`, `cancelar_turno`, `conferir_checkin` e `registrar_checkin` (SECURITY DEFINER), que conferem o PIN. Nunca crie policy de insert/update/delete para `anon` nessas tabelas.
- `escala_pins`, `pin_tentativas` e `app_config` ficam **sem policy de propósito** (fechadas ao público). Os avisos do Supabase Advisors sobre isso e sobre "security definer executável por anon" são esperados.
- **PIN da coordenação**: já definido; fica só como hash em `app_config`. Para trocar, o Bruno roda no SQL Editor `select public.definir_pin_admin('NUMERO');` (6 a 12 dígitos). Nunca peça esse número, nunca o coloque em arquivo nem em commit.
- No site vai só a chave **publishable** (`sb_publishable_...`). Nunca a secret/service_role.
- Qualquer mudança no banco: editar `supabase/setup.sql` (que precisa continuar podendo rodar de novo sem apagar dados) e aplicar no SQL Editor. Manter o arquivo igual ao que está aplicado.
- `checkinAntecedenciaMin` no `config.js` tem que bater com `v_antecedencia` em `_checa_checkin` no `setup.sql` (hoje: 60 min).
- `maxDiasPorMatricula` no `config.js` tem que bater com `v_max_dias` em `_limite_dias` no `setup.sql` (hoje: 2).
- A matrícula fica só em `escala_pins.matricula` (tabela fechada). Nunca mova para `escalas`, que é pública.
- Não mudar o `id` de um local em `config.js` depois que houver turnos salvos: é o que fica gravado no banco.
- Horários são do fuso `America/Sao_Paulo`; o "agora" que vale é o do servidor (`_agora_local()`).
- Fotos não podem ser apagadas por SQL (o Supabase bloqueia); apagar pelo painel em Storage → `checkins`.

## Regras de negócio (já implementadas no banco e no modo teste)

- Matrícula obrigatória ao escolher turno; cada matrícula escolhe turnos em no máximo 2 dias diferentes (dois turnos no mesmo dia contam como 1 dia). A coordenação pode passar do limite ao editar.
- PIN da pessoa: 4 números, por turno. 5 erros seguidos bloqueiam aquele turno por 10 min.
- Horário lotado não aceita mais ninguém (trava contra reserva simultânea).
- A mesma pessoa (nome igual, sem diferenciar maiúsculas, ou mesma matrícula) não pode ter dois turnos sobrepostos.
- Turnos podem passar da meia-noite (fim menor que início).
- "Estou no local" abre 60 min antes e vai até o fim do turno; uma foto por turno.
- Depois que o turno começa ou depois do registro de presença, só o PIN da coordenação troca ou cancela.

## Testar

- `python3 -m http.server` na pasta e abrir `http://localhost:8000`. Com as chaves preenchidas, isso mexe no **banco real**.
- Para testar sem tocar no banco real, deixe `supabaseUrl` e `supabaseKey` vazios **só localmente** (não commitar): o site entra em modo teste, com PIN da coordenação `00000000`.
- Depois de testar no banco real, apague os turnos de teste.

## Publicar

Commit e push em `main` → o GitHub Pages atualiza em 1 a 2 minutos. Commitar e dar push só quando o Bruno pedir.

## Visual

Fonte do sistema, modo claro, topo azul-escuro `#12324A`, ação azul `#1D4ED8`, destaque âmbar `#F59E0B`. Carrossel `#C2410C`, Chapéu Mexicano `#0F766E`. Pensado primeiro para celular.

## Estado (27/11/2026)

- Período 01/12 a 23/12/2026, turnos 14h–18h e 18h–22h, 2 vagas por brinquedo em cada turno (8 pessoas por dia; 4 em 01/12). Em 01/12 só há o turno 18h–22h (`turnosPorDia` no `config.js`).
- Matrícula obrigatória e limite de 2 dias por matrícula: `setup.sql` atualizado; precisa ser aplicado no SQL Editor antes de publicar o site novo.
