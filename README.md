# Escala Brinquedos Praça 9 de Dezembro (Carrossel Aviões e Chapéu Mexicano)

Site para a equipe escolher dia e horário de trabalho, ver o que está livre e quem está em cada turno, e registrar presença com uma foto tirada na hora. Tudo atualiza em tempo real para quem estiver com o site aberto.

- **Escala** (todos): dias em faixa no topo (com quantas vagas faltam), turnos de cada brinquedo, botão *Escolher* nos horários livres.
- **No local** (todos): turnos de hoje com o botão **Tirar foto**. A câmera abre dentro do site e a foto sai com marca d'água (local, data e hora, nome e matrícula). Link direto: `.../#no-local`.
- **Visão geral** (só coordenação): tabela do período inteiro, fotos de presença do dia, busca, planilha com matrícula e impressão. Abre pelo link *Área restrita da coordenação*, no fim da página. O endereço `.../#geral` só pede o PIN em aparelho que já entrou como coordenação; em qualquer outro, abre a escala normal.

Hospedagem: **GitHub Pages** (site) + **Supabase** (banco, fotos e tempo real), os dois no plano gratuito.

---

## 1. Testar antes de configurar

Abra o `index.html` no navegador. Sem Supabase configurado ele entra em **modo teste**: funciona igual, mas os dados ficam só naquele navegador. O PIN da coordenação no teste é `00000000`.

## 2. Criar o banco no Supabase

> **Já feito neste repositório:** projeto `escala-turismo` (São Paulo) criado, `setup.sql` aplicado e `config.js` preenchido. Falta só o passo 3 (PIN da coordenação).

> **Avisos no painel do Supabase (Advisors):** "security definer executável por anon" nas funções do site e "RLS sem policy" em `app_config`, `escala_pins` e `pin_tentativas` são intencionais: as funções conferem o PIN antes de gravar, e essas 3 tabelas ficam fechadas para o público de propósito.

1. Entre em <https://supabase.com> com a conta do GitHub e crie um projeto (região **South America — São Paulo**).
2. No menu lateral, abra **SQL Editor → New query**, cole todo o arquivo `supabase/setup.sql` e clique em **Run**.
3. Ainda no SQL Editor, numa query nova, defina o PIN da coordenação (6 a 12 números):
   ```sql
   select public.definir_pin_admin('SEU_PIN_AQUI');
   ```
   **Não coloque esse PIN em nenhum arquivo do GitHub.** Para trocar, é só rodar de novo com outro número.
4. Em **Project Settings → API Keys** (ou **API**), copie:
   - a **Project URL** (`https://xxxx.supabase.co`)
   - a chave **publishable** (`sb_publishable_...`) ou, em projetos mais antigos, a **anon public**

   Nunca use a chave *secret* / *service_role* no site.

## 3. Configurar o site

Edite o `config.js`:

| Campo | O que é |
|---|---|
| `supabaseUrl`, `supabaseKey` | o que você copiou no passo anterior |
| `periodo` | primeiro e último dia da escala |
| `diasDaSemana` / `diasFechados` | dias que funcionam e datas sem expediente |
| `turnos` | horários padrão (pode passar da meia-noite, ex.: `22:00`–`02:00`) |
| `turnosPorDia` | dias com horário diferente do padrão (ex.: só `18:00`–`22:00` em 01/12) |
| `maxDiasPorMatricula` | em quantos dias diferentes cada matrícula pode ter turno (se mudar, mude também `v_max_dias` no `setup.sql` e rode o SQL de novo) |
| `locais` | nome, cor, vagas por horário e, se quiser, turnos próprios de cada brinquedo |
| `trocaAntecedenciaHoras` | até quantas horas antes do turno a pessoa pode trocar ou cancelar (se mudar, mude também `_prazo_troca` no `setup.sql` e rode o SQL de novo) |
| `localDoEvento`, `coordenadasDoEvento`, `raioDoEventoMetros` | nome e ponto no mapa de onde ficam os brinquedos; a foto compara o GPS do celular com esse ponto (para ajustar, segure o dedo no lugar exato no Google Maps e copie latitude e longitude) |
| `checkinAntecedenciaMin` | quanto tempo antes do turno o "Estou no local" libera (se mudar, mude também `v_antecedencia` no `setup.sql` e rode o SQL de novo) |

> Não troque o `id` de um local depois que a escala começar: é ele que fica salvo no banco.

## 4. Publicar no GitHub Pages

1. Crie um repositório **público** no GitHub (ex.: `escala-turismo`).
2. **Add file → Upload files** e arraste todos os arquivos desta pasta (incluindo a pasta `supabase`). Commit.
3. **Settings → Pages → Build and deployment**: *Deploy from a branch*, branch `main`, pasta `/ (root)`. Salve.
4. Em um ou dois minutos o site fica em `https://SEU-USUARIO.github.io/escala-turismo/`.

A chave publishable fica visível no `config.js`, e isso é esperado: ela só permite ler a escala e chamar as funções do banco, que conferem o PIN antes de gravar qualquer coisa.

---

## Como a equipe usa

1. Abre o site, escolhe o dia e toca em **Escolher** num horário livre.
2. Digita o nome, o **número de matrícula** e o **PIN de 4 números**: na primeira vez cria um; nos outros turnos usa o mesmo (a matrícula que já tem turno só aceita o PIN dela). Depois de confirmar, o site mostra o PIN em destaque para anotar. Cada pessoa tem um PIN diferente: se outra pessoa já usa aqueles números, o site pede outros. Cada pessoa pode escolher turnos em até **4 dias**; dois turnos no mesmo dia contam como um dia só. A matrícula aceita só números. A única exceção é quem é da **SURG** (não tem matrícula da Prefeitura): digita **SURG** no campo da matrícula. Para a SURG, o PIN identifica cada pessoa, então ela precisa usar sempre o mesmo PIN e o mesmo nome.
3. Para trocar ou cancelar: toca no próprio nome → **Editar** ou **Cancelar turno** → PIN. Só até **24 horas antes** do turno; depois disso, só a coordenação. Se a coordenação fechou o turno, dá para trocar ou cancelar a qualquer momento.
4. No dia, a partir de 1 hora antes do turno até o fim dele, abre a aba **No local** e toca em **Tirar foto** ao lado do próprio nome. Digita o PIN, permite a câmera, tira a foto e toca em **Enviar foto**. A foto vai direto para a coordenação (aba Visão geral → Fotos de presença, no dia do turno) e a pessoa pode conferir em **Ver minha foto**. Ela sai com marca d'água no canto: onde o celular está de verdade (GPS), se está no local da escala ou a quantos metros dele, data e hora, nome e matrícula. O horário oficial é o do servidor. Não dá para escolher foto da galeria, e a mesma foto não pode ser enviada duas vezes. Antes do dia, dá para treinar em **No local → Testar a câmera agora** (não envia nada).

### Regras automáticas

- Horário lotado não aceita mais ninguém (mesmo se duas pessoas tentarem ao mesmo tempo).
- A mesma pessoa não pode estar em dois lugares no mesmo horário.
- O PIN é da **pessoa**: o PIN de qualquer turno dela vale em todos os turnos da mesma matrícula. Quem digitar a matrícula de outro jeito (erro de digitação, ou SURG que antes usava outra coisa) com o mesmo PIN e o mesmo nome continua sendo a mesma pessoa: o turno novo fica junto com os outros.
- O campo do PIN mostra bolinhas e tem o botão **Mostrar**. Ele não é campo de senha, para o celular não oferecer a senha salva de outra pessoa.
- PIN errado avisa quantas tentativas faltam; 5 PINs errados seguidos bloqueiam aquele turno por 10 minutos.
- A foto de presença só aparece para a própria pessoa (com o PIN) e para a coordenação.
- Faltando menos de 24 horas para o turno, ou depois do registro de presença, só a **coordenação** troca ou cancela.

### Coordenação

No fim da página, **Área restrita da coordenação** pede o PIN da coordenação e libera a aba **Visão geral** naquele aparelho por 12 horas: tabela do período, fotos de presença de cada dia (toque para ampliar), **Baixar planilha** (com matrícula e horário da presença) e **Imprimir**. Para sair antes, toque em *Sair* no fim da página. Dez PINs da coordenação errados em 15 minutos bloqueiam esse PIN por 15 minutos.

O PIN da coordenação também funciona em qualquer campo de PIN: edita e cancela qualquer turno a qualquer momento, e registra presença fora do horário (ex.: celular da pessoa sem bateria).

**Fechar dia ou turno** (brinquedo que não vai funcionar): na Visão geral, em *Dias e turnos fechados*, ou na aba Escala, no dia, com a coordenação conectada. Escolha o dia, o brinquedo (ou os dois) e o horário (ou o dia todo); o motivo é opcional e aparece para todos. Antes de fechar, o site mostra quem já está inscrito. Ninguém é apagado: essas pessoas continuam na escala com o aviso **Turno fechado**, podem cancelar ou trocar sem o prazo de 24 horas, o turno fechado não conta no limite de dias e não pede foto de presença. Para desfazer, **Reabrir** na lista.

**Esqueceu o PIN?** Com a coordenação conectada, toque no nome da pessoa → **Trocar o PIN desta pessoa**. O PIN novo vale em todos os turnos dela e tira o bloqueio por erros. A coordenação também pode inscrever alguém com um PIN novo; o antigo continua valendo.

**Diagnóstico dos PINs:** rode `supabase/diagnostico-pin.sql` no SQL Editor. Ele só lê: mostra quem tem PINs diferentes, matrícula digitada de jeitos diferentes, turno sem PIN e quem errou o PIN e ainda não acertou.

Para apagar uma foto: Supabase → **SQL Editor** → `delete from public.checkin_fotos where escala_id = 'ID_DO_TURNO';` (o registro de presença continua).

## Bom saber

- **Plano grátis do Supabase**: 500 MB de banco (cada foto usa cerca de 0,3 MB, então cabem mais de mil) e 5 GB de tráfego por mês. O projeto **pausa depois de 1 semana sem nenhum acesso**. Se acontecer, entre no painel do Supabase e clique em *Resume project*.
- **Quem tem o link vê os nomes na escala.** Fotos, matrículas, localização das fotos e a planilha ficam só com a coordenação.
- **Localização**: o celular pede permissão de localização junto com a câmera. Sem permissão, a foto sai com "Localização não permitida" e a coordenação vê "Sem localização". O endereço aproximado vem do OpenStreetMap (© colaboradores do OpenStreetMap); o site manda para lá só as coordenadas, sem nome nem matrícula.
- O nome digitado fica guardado no aparelho para destacar "Seus próximos turnos". O link *não é você?* limpa.

## Arquivos

```
index.html          estrutura da página
style.css           visual
app.js              funcionamento (Supabase + modo teste)
config.js           ← o que você edita
supabase/setup.sql  banco, regras e permissões (rodar no Supabase)
supabase/diagnostico-pin.sql  consulta só de leitura dos problemas de PIN
```
