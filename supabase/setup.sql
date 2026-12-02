-- =====================================================================
--  ESCALA BRINQUEDOS PRAÇA 9 DE DEZEMBRO — configuração do banco no Supabase
--
--  Como usar:
--    Supabase > SQL Editor > New query > cole TODO este arquivo > Run
--
--  Pode rodar de novo quando quiser: o script não apaga dados.
--
--  Depois, defina o PIN da coordenação (só números, 6 a 12 dígitos)
--  rodando, numa query separada e SEM salvar no GitHub:
--      select public.definir_pin_admin('SEU_PIN_AQUI');
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;


-- ---------------------------------------------------------------------
--  1. Tabelas
-- ---------------------------------------------------------------------

-- Cada linha = uma pessoa escalada num local, num dia, num horário.
create table if not exists public.escalas (
  id            uuid primary key default gen_random_uuid(),
  data          date not null,
  local         text not null,             -- id do local no config.js (ex.: carrossel)
  hora_inicio   time not null,
  hora_fim      time not null,
  nome          text not null,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists escalas_slot_idx on public.escalas (data, local, hora_inicio, hora_fim);
create index if not exists escalas_nome_idx on public.escalas (lower(nome), data);

-- PIN de cada turno (guardado só como hash, nunca exposto ao site).
create table if not exists public.escala_pins (
  escala_id uuid primary key references public.escalas(id) on delete cascade,
  pin_hash  text not null
);

-- Matrícula de quem escolheu o turno. Fica aqui (tabela fechada) para não
-- aparecer no site, que é público.
alter table public.escala_pins add column if not exists matricula text;
create index if not exists escala_pins_matricula_idx on public.escala_pins (matricula);

-- Impressão digital do PIN (HMAC com segredo do banco), para impedir que duas
-- pessoas diferentes escolham o mesmo PIN. O PIN em si continua só como hash.
alter table public.escala_pins add column if not exists pin_chave text;
create index if not exists escala_pins_pin_chave_idx on public.escala_pins (pin_chave);

-- Controle de tentativas erradas de PIN (5 erros = 10 min bloqueado).
create table if not exists public.pin_tentativas (
  escala_id     uuid primary key references public.escalas(id) on delete cascade,
  falhas        int not null default 0,
  bloqueado_ate timestamptz
);

-- Registro "Estou no local": um por turno, horário do servidor.
-- Esta tabela só diz SE e QUANDO a pessoa registrou. A foto fica em checkin_fotos.
-- (foto_path e thumb_path são da versão antiga, que usava o Storage; ficam vazias.)
create table if not exists public.checkins (
  id          uuid primary key default gen_random_uuid(),
  escala_id   uuid not null unique references public.escalas(id) on delete cascade,
  foto_path   text,
  thumb_path  text,
  observacao  text,
  criado_em   timestamptz not null default now()
);
create index if not exists checkins_criado_idx on public.checkins (criado_em desc);
alter table public.checkins alter column foto_path drop not null;
alter table public.checkins alter column thumb_path drop not null;

-- Foto de presença, guardada no próprio banco numa tabela FECHADA.
-- Só sai pelas funções: para a própria pessoa (com o PIN) e para a coordenação.
create table if not exists public.checkin_fotos (
  checkin_id uuid primary key references public.checkins(id) on delete cascade,
  escala_id  uuid not null unique references public.escalas(id) on delete cascade,
  foto       text not null,              -- JPG em base64 (data URL), com a marca d'água
  thumb      text not null,              -- miniatura para a galeria da coordenação
  hash       text not null unique,       -- impede mandar a mesma foto duas vezes
  criado_em  timestamptz not null default now()
);
-- Onde o celular estava na hora da foto (GPS). Fica só aqui, na tabela fechada.
alter table public.checkin_fotos add column if not exists lat        double precision;
alter table public.checkin_fotos add column if not exists lng        double precision;
alter table public.checkin_fotos add column if not exists precisao_m real;
alter table public.checkin_fotos add column if not exists endereco   text;

-- Sessões da coordenação: entrar com o PIN da coordenação libera a Visão geral por 12 horas.
create table if not exists public.sessoes_coordenacao (
  token_hash text primary key,
  criado_em  timestamptz not null default now(),
  expira_em  timestamptz not null
);

-- Tentativas erradas do PIN da coordenação (10 erros em 15 min = 15 min bloqueado).
create table if not exists public.admin_tentativas (
  id            int primary key default 1 check (id = 1),
  falhas        int not null default 0,
  ultima_falha  timestamptz,
  bloqueado_ate timestamptz
);

-- Dias e turnos fechados pela coordenação (brinquedo parado, chuva, manutenção…).
-- local vazio = os dois brinquedos; horário vazio = o dia todo.
-- Fechar não apaga ninguém: quem já estava inscrito continua na escala, com o aviso.
create table if not exists public.bloqueios (
  id          uuid primary key default gen_random_uuid(),
  data        date not null,
  local       text,
  hora_inicio time,
  hora_fim    time,
  motivo      text,
  criado_em   timestamptz not null default now(),
  constraint bloqueios_horario_ck check ((hora_inicio is null) = (hora_fim is null))
);
create index if not exists bloqueios_data_idx on public.bloqueios (data);

-- Configurações internas (PIN da coordenação). Ninguém lê pelo site.
create table if not exists public.app_config (
  chave text primary key,
  valor text not null
);
-- Segredo usado em pin_chave (gerado uma vez; nunca mostre nem copie para o site)
insert into public.app_config (chave, valor)
values ('pin_segredo', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (chave) do nothing;


-- ---------------------------------------------------------------------
--  2. Segurança: o site só LÊ escalas e check-ins.
--     Toda gravação passa pelas funções abaixo, que conferem o PIN.
-- ---------------------------------------------------------------------

alter table public.escalas        enable row level security;
alter table public.escala_pins    enable row level security;
alter table public.pin_tentativas enable row level security;
alter table public.checkins       enable row level security;
alter table public.app_config     enable row level security;
alter table public.checkin_fotos  enable row level security;
alter table public.sessoes_coordenacao enable row level security;
alter table public.admin_tentativas    enable row level security;
alter table public.bloqueios           enable row level security;

drop policy if exists "escalas_leitura_publica" on public.escalas;
create policy "escalas_leitura_publica" on public.escalas
  for select to anon, authenticated using (true);

drop policy if exists "checkins_leitura_publica" on public.checkins;
create policy "checkins_leitura_publica" on public.checkins
  for select to anon, authenticated using (true);

-- Dias e turnos fechados: todo mundo vê (o site mostra "fechado"); só a coordenação fecha.
drop policy if exists "bloqueios_leitura_publica" on public.bloqueios;
create policy "bloqueios_leitura_publica" on public.bloqueios
  for select to anon, authenticated using (true);

revoke insert, update, delete, truncate on public.escalas, public.checkins, public.bloqueios from anon, authenticated;
grant select on public.escalas, public.checkins, public.bloqueios to anon, authenticated;
revoke all on public.escala_pins, public.pin_tentativas, public.app_config from anon, authenticated;
revoke all on public.checkin_fotos, public.sessoes_coordenacao, public.admin_tentativas from anon, authenticated;


-- ---------------------------------------------------------------------
--  3. Funções auxiliares (internas, o site não chama)
-- ---------------------------------------------------------------------

-- Intervalo do turno; se o fim for menor que o início, passa da meia-noite.
create or replace function public._faixa(p_data date, p_ini time, p_fim time)
returns tsrange language sql immutable as $$
  select tsrange(
    p_data + p_ini,
    case when p_fim <= p_ini then (p_data + 1) + p_fim else p_data + p_fim end,
    '[)')
$$;

-- "Agora" no horário de Guarapuava.
create or replace function public._agora_local()
returns timestamp language sql stable as $$
  select (now() at time zone 'America/Sao_Paulo')
$$;

create or replace function public._erro(p_msg text)
returns jsonb language sql immutable as $$
  select jsonb_build_object('ok', false, 'erro', p_msg)
$$;

create or replace function public._limpa_nome(p_nome text)
returns text language sql immutable as $$
  select btrim(regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g'))
$$;

-- Matrícula só com letras e números, em maiúsculas (ignora pontos, traços e espaços).
create or replace function public._limpa_matricula(p_mat text)
returns text language sql immutable as $$
  select upper(regexp_replace(coalesce(p_mat, ''), '[^0-9A-Za-z]', '', 'g'))
$$;

-- Confere o PIN. Devolve 'admin', 'dono', 'bloqueado' ou null (errado).
-- PIN da pessoa tem 4 números; o da coordenação, de 6 a 12. Cada um tem seu limite de erros.
-- O PIN é da PESSOA, não do turno: o PIN de qualquer turno da mesma matrícula vale para
-- todos os turnos dela (quem criou um PIN diferente em cada turno não fica travado).
create or replace function public._verificar(p_escala uuid, p_pin text)
returns text language plpgsql
set search_path = public, extensions as $$
declare
  v_hash  text;
  v_bloq  timestamptz;
  v_pin   text := coalesce(p_pin, '');
  v_mat   text;
  v_chave text;
begin
  -- PIN da coordenação: vale para qualquer turno
  if v_pin ~ '^[0-9]{6,12}$' then
    select bloqueado_ate into v_bloq from admin_tentativas where id = 1;
    if v_bloq is not null and v_bloq > now() then
      return 'bloqueado';
    end if;
    select valor into v_hash from app_config where chave = 'admin_pin_hash';
    if v_hash is not null and crypt(v_pin, v_hash) = v_hash then
      update admin_tentativas set falhas = 0, bloqueado_ate = null where id = 1;
      return 'admin';
    end if;
    insert into admin_tentativas as t (id, falhas, ultima_falha) values (1, 1, now())
    on conflict (id) do update set
      falhas        = case when t.ultima_falha < now() - interval '15 minutes' then 1 else t.falhas + 1 end,
      ultima_falha  = now(),
      bloqueado_ate = case when t.ultima_falha >= now() - interval '15 minutes' and t.falhas + 1 >= 10
                           then now() + interval '15 minutes' else null end;
    return null;
  end if;

  if p_escala is null then return null; end if;

  select bloqueado_ate into v_bloq from pin_tentativas where escala_id = p_escala;
  if v_bloq is not null and v_bloq > now() then
    return 'bloqueado';
  end if;

  select pin_hash, matricula into v_hash, v_mat from escala_pins where escala_id = p_escala;
  if v_pin <> '' and v_hash is not null and crypt(v_pin, v_hash) = v_hash then
    delete from pin_tentativas where escala_id = p_escala;
    return 'dono';
  end if;

  -- PIN de outro turno da mesma pessoa (mesma matrícula). Na SURG o próprio PIN já
  -- identifica a pessoa, então não precisa.
  if v_pin ~ '^[0-9]{4}$' and v_mat is not null and v_mat <> 'SURG' then
    v_chave := _chave_pin(v_pin);
    if exists (select 1 from escala_pins
                where matricula = v_mat and escala_id <> p_escala
                  and (pin_chave = v_chave
                       or (pin_chave is null and crypt(v_pin, pin_hash) = pin_hash))) then
      delete from pin_tentativas where escala_id = p_escala;
      return 'dono';
    end if;
  end if;

  insert into pin_tentativas as t (escala_id, falhas) values (p_escala, 1)
  on conflict (escala_id) do update set
    falhas        = case when t.falhas + 1 >= 5 then 0 else t.falhas + 1 end,
    bloqueado_ate = case when t.falhas + 1 >= 5 then now() + interval '10 minutes' else null end;
  return null;
end $$;

-- Impressão digital do PIN (mesmo PIN = mesma chave), sem guardar o PIN.
create or replace function public._chave_pin(p_pin text)
returns text language sql stable
set search_path = public, extensions as $$
  select encode(hmac(coalesce(p_pin, ''), (select valor from public.app_config where chave = 'pin_segredo'), 'sha256'), 'hex')
$$;

-- A sessão da coordenação (token devolvido por entrar_coordenacao) ainda vale?
create or replace function public._coordenador(p_token text)
returns boolean language sql stable
set search_path = public, extensions as $$
  select coalesce(p_token, '') <> '' and exists (
    select 1 from public.sessoes_coordenacao
     where token_hash = encode(digest(p_token, 'sha256'), 'hex') and expira_em > now())
$$;

create or replace function public._sessao_expirada()
returns jsonb language sql immutable as $$
  select jsonb_build_object('ok', false, 'codigo', 'sessao',
    'erro', 'O acesso da coordenação expirou. Entre de novo com o PIN da coordenação.')
$$;

create or replace function public._msg_pin(p_papel text)
returns jsonb language sql immutable as $$
  select case
    when p_papel = 'bloqueado' then public._erro('Muitas tentativas com PIN errado. Aguarde alguns minutos ou fale com a coordenação.')
    else public._erro('PIN incorreto.')
  end
$$;

-- PIN errado num turno: explica o que fazer e avisa antes de bloquear (5 erros = 10 min).
create or replace function public._msg_pin_turno(p_papel text, p_escala uuid, p_pin text)
returns jsonb language plpgsql as $$
declare
  v_falhas int;
  v_bloq   timestamptz;
  v_resta  int;
begin
  if p_papel = 'bloqueado' then
    return public._erro('Muitas tentativas com PIN errado. Aguarde 10 minutos e tente de novo, ou fale com a coordenação.');
  end if;
  if coalesce(p_pin, '') ~ '^[0-9]{6,12}$' then
    return jsonb_build_object('ok', false, 'codigo', 'pin_errado', 'erro', 'PIN incorreto.');
  end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'codigo', 'pin_errado',
      'erro', 'O PIN tem 4 números. Confira e tente de novo.');
  end if;
  select falhas, bloqueado_ate into v_falhas, v_bloq from public.pin_tentativas where escala_id = p_escala;
  if v_bloq is not null and v_bloq > now() then
    return public._erro('PIN incorreto. Depois de 5 erros seguidos, este turno ficou bloqueado por 10 minutos. Esqueceu o PIN? Fale com a coordenação.');
  end if;
  v_resta := 5 - coalesce(v_falhas, 0);
  return jsonb_build_object('ok', false, 'codigo', 'pin_errado', 'erro',
    case when v_resta <= 2
      then format('PIN incorreto. Confira os 4 números. Atenção: mais %s erro%s e este turno fica bloqueado por 10 minutos. Esqueceu o PIN? Fale com a coordenação.',
                  v_resta, case when v_resta > 1 then 's' else '' end)
      else 'PIN incorreto. Confira os 4 números e tente de novo. Esqueceu o PIN? Fale com a coordenação.'
    end);
end $$;

-- O horário está fechado pela coordenação? Devolve o motivo ('' se não tiver) ou null (aberto).
create or replace function public._fechado(p_data date, p_local text, p_ini time, p_fim time)
returns text language sql stable as $$
  select coalesce(b.motivo, '')
    from public.bloqueios b
   where b.data = p_data
     and (b.local is null or b.local = p_local)
     and (b.hora_inicio is null or (b.hora_inicio = p_ini and b.hora_fim = p_fim))
   order by (b.local is null) desc, (b.hora_inicio is null) desc, b.criado_em
   limit 1
$$;

create or replace function public._msg_fechado(p_motivo text)
returns jsonb language sql immutable as $$
  select jsonb_build_object('ok', false, 'codigo', 'fechado',
    'erro', 'Esse horário foi fechado pela coordenação'
            || case when coalesce(p_motivo, '') <> '' then ' (' || p_motivo || ')' else '' end
            || '. Escolha outro.')
$$;

-- Ainda tem vaga nesse local/dia/horário?
create or replace function public._tem_vaga(p_data date, p_local text, p_ini time, p_fim time,
                                            p_vagas int, p_ignorar uuid)
returns boolean language sql stable as $$
  select count(*) < greatest(1, least(coalesce(p_vagas, 1), 10))
  from public.escalas
  where data = p_data and local = p_local and hora_inicio = p_ini and hora_fim = p_fim
    and id is distinct from p_ignorar
$$;

-- Quem é a pessoa por trás de um turno.
-- Servidor da Prefeitura: a própria matrícula.
-- Pessoal da SURG (não tem matrícula da Prefeitura): todos usam a matrícula padrão SURG,
-- e o PIN, que é único por pessoa, separa uma pessoa da outra.
create or replace function public._identidade(p_matricula text, p_pin_chave text)
returns text language sql immutable as $$
  select case when p_matricula = 'SURG' then 'SURG#' || coalesce(p_pin_chave, '?') else p_matricula end
$$;

-- Nome sem acento, minúsculo e sem espaços sobrando (para comparar nomes)
create or replace function public._nome_cmp(p text)
returns text language sql immutable as $$
  select translate(lower(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'))),
                   'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
$$;

-- A mesma pessoa (mesmo nome ou mesma identidade) já está em outro lugar no mesmo horário?
drop function if exists public._conflito(text, date, time, time, uuid);
drop function if exists public._conflito(text, text, date, time, time, uuid);
create or replace function public._conflito(p_nome text, p_ident text, p_data date, p_ini time, p_fim time,
                                            p_ignorar uuid)
returns jsonb language sql stable as $$
  select jsonb_build_object(
           'ok', false, 'codigo', 'conflito',
           'erro', format('%s já está escalado(a) das %s às %s nesse dia.',
                          e.nome, to_char(e.hora_inicio, 'HH24:MI'), to_char(e.hora_fim, 'HH24:MI')),
           'nome', e.nome, 'local', e.local, 'data', e.data,
           'inicio', to_char(e.hora_inicio, 'HH24:MI'), 'fim', to_char(e.hora_fim, 'HH24:MI'))
  from public.escalas e
  left join public.escala_pins p on p.escala_id = e.id
  where (lower(e.nome) = lower(p_nome)
         or (p_ident is not null and public._identidade(p.matricula, p.pin_chave) = p_ident))
    and e.id is distinct from p_ignorar
    and e.data between p_data - 1 and p_data + 1
    and public._faixa(e.data, e.hora_inicio, e.hora_fim) && public._faixa(p_data, p_ini, p_fim)
  limit 1
$$;

-- A pessoa já escolheu o máximo de dias? Devolve null (pode) ou o erro.
-- Outro turno num dia que a pessoa já tem não conta como dia novo.
-- Turno fechado pela coordenação não conta (a pessoa pode escolher outro dia no lugar).
drop function if exists public._limite_dias(text, date, uuid);
create or replace function public._limite_dias(p_ident text, p_data date, p_ignorar uuid)
returns jsonb language plpgsql stable as $$
declare
  -- Mesmo valor de "maxDiasPorMatricula" no config.js
  v_max_dias int := 4;
  v_dias date[];
begin
  if p_ident is null then return null; end if;
  select array_agg(distinct e.data order by e.data) into v_dias
    from public.escalas e join public.escala_pins p on p.escala_id = e.id
   where public._identidade(p.matricula, p.pin_chave) = p_ident and e.id is distinct from p_ignorar
     and public._fechado(e.data, e.local, e.hora_inicio, e.hora_fim) is null;
  if v_dias is null or p_data = any(v_dias) or cardinality(v_dias) < v_max_dias then
    return null;
  end if;
  return jsonb_build_object('ok', false, 'codigo', 'limite_dias',
    'erro', format('Você já tem turnos em %s dias (%s). O limite é de %s dias por pessoa. Para escolher outro dia, cancele ou troque um dos seus turnos.',
                   cardinality(v_dias),
                   (select string_agg(to_char(d, 'DD/MM'), ', ') from unnest(v_dias) d),
                   v_max_dias));
end $$;

-- Prazo mínimo para a PESSOA trocar ou cancelar o turno: até X horas antes do início.
-- Dentro do prazo, só a coordenação troca ou cancela.
-- Mesmo valor de "trocaAntecedenciaHoras" no config.js
create or replace function public._prazo_troca()
returns interval language sql immutable as $$
  select interval '24 hours'
$$;

create or replace function public._msg_prazo(p_acao text)
returns jsonb language sql immutable as $$
  select public._erro(format('%s só até %s horas antes do turno. Para %s agora, fale com a coordenação.',
    case when p_acao = 'cancelar' then 'Cancelamento' else 'Troca' end,
    (extract(epoch from public._prazo_troca()) / 3600)::int,
    p_acao))
$$;

-- Pode registrar presença agora? Devolve null (pode) ou o erro.
create or replace function public._checa_checkin(p_id uuid, p_papel text)
returns jsonb language plpgsql stable as $$
declare
  -- Mesmo valor de "checkinAntecedenciaMin" no config.js
  v_antecedencia interval := interval '60 minutes';
  v public.escalas%rowtype;
  v_faixa tsrange;
  v_agora timestamp := public._agora_local();
begin
  select * into v from public.escalas where id = p_id;
  if not found then return public._erro('Esse turno não existe mais.'); end if;
  if exists (select 1 from public.checkins where escala_id = p_id) then
    return public._erro('A presença deste turno já foi registrada.');
  end if;
  if p_papel = 'admin' then return null; end if;
  if public._fechado(v.data, v.local, v.hora_inicio, v.hora_fim) is not null then
    return public._erro('Este turno foi fechado pela coordenação. Não precisa registrar presença.');
  end if;

  v_faixa := public._faixa(v.data, v.hora_inicio, v.hora_fim);
  if v_agora < lower(v_faixa) - v_antecedencia then
    return public._erro(format('O registro abre às %s do dia %s.',
      to_char(lower(v_faixa) - v_antecedencia, 'HH24:MI'),
      to_char(lower(v_faixa) - v_antecedencia, 'DD/MM')));
  end if;
  if v_agora > upper(v_faixa) then
    return public._erro('Esse turno já terminou. Para registrar agora, fale com a coordenação.');
  end if;
  return null;
end $$;


-- ---------------------------------------------------------------------
--  4. Funções que o site chama
-- ---------------------------------------------------------------------

-- Escolher um horário livre
-- (as versões antigas são removidas para ninguém conseguir pular as regras)
-- p_token: acesso da coordenação (opcional). A coordenação pode inscrever alguém
-- com um PIN diferente do que a pessoa já usa.
drop function if exists public.reservar_turno(date, text, time, time, text, text, int);
drop function if exists public.reservar_turno(date, text, time, time, text, text, text, int);
create or replace function public.reservar_turno(
  p_data date, p_local text, p_inicio time, p_fim time,
  p_nome text, p_matricula text, p_pin text, p_vagas int default 1, p_token text default null)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare
  v_nome  text := _limpa_nome(p_nome);
  v_mat   text := _limpa_matricula(p_matricula);
  v_local text := btrim(coalesce(p_local, ''));
  v_conf  jsonb;
  v_id    uuid;
  v_chave text;
  v_ident text;
  v_outra text;
  v_fech  text;
  v_coord boolean := _coordenador(p_token);
begin
  if char_length(v_nome) < 3 or char_length(v_nome) > 80 then
    return _erro('Digite seu nome (pelo menos 3 letras).');
  end if;
  -- Matrícula: só números (pontos, traços e espaços são ignorados).
  -- Única exceção: a palavra SURG, para quem é da SURG e não tem matrícula da Prefeitura.
  if v_mat <> 'SURG' and v_mat !~ '^[0-9]{3,20}$' then
    return _erro('Digite só os números da sua matrícula. Quem é da SURG digita SURG.');
  end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4}$' then
    return _erro('O PIN precisa ter exatamente 4 números.');
  end if;
  if coalesce(btrim(p_local), '') = '' or char_length(p_local) > 60
     or p_data is null or p_inicio is null or p_fim is null or p_inicio = p_fim then
    return _erro('Horário inválido.');
  end if;
  if upper(_faixa(p_data, p_inicio, p_fim)) <= _agora_local() then
    return _erro('Esse horário já terminou.');
  end if;
  v_fech := _fechado(p_data, v_local, p_inicio, p_fim);
  if v_fech is not null then return _msg_fechado(v_fech); end if;

  v_chave := _chave_pin(p_pin);
  -- trava por PIN (PIN único), por pessoa (limite de dias) e por horário (vagas), nessa ordem
  perform pg_advisory_xact_lock(hashtext('pin|' || v_chave));

  -- Mesmo PIN e mesmo nome, mas outra matrícula: é a mesma pessoa, que digitou a matrícula
  -- de outro jeito (erro de digitação, ou SURG antes da regra nova). O turno novo fica na
  -- matrícula das inscrições anteriores, para o PIN e o limite de dias valerem juntos.
  if not exists (select 1 from escala_pins where pin_chave = v_chave and matricula = v_mat) then
    select p.matricula into v_outra
      from escala_pins p join escalas e on e.id = p.escala_id
     where p.pin_chave = v_chave and p.matricula is not null
       and _nome_cmp(e.nome) = _nome_cmp(v_nome)
     group by p.matricula
     order by count(*) desc, max(e.criado_em) desc
     limit 1;
    if v_outra is not null then v_mat := v_outra; end if;
  end if;

  v_ident := _identidade(v_mat, v_chave);
  perform pg_advisory_xact_lock(hashtext('pessoa|' || v_ident));
  perform pg_advisory_xact_lock(hashtext(concat_ws('|', p_data, v_local, p_inicio, p_fim)));

  if not _tem_vaga(p_data, v_local, p_inicio, p_fim, p_vagas, null) then
    return _erro('Esse horário acabou de ser preenchido por outra pessoa. Escolha outro.');
  end if;

  -- Primeiro: o PIN é mesmo desta pessoa? (Antes do limite de dias e do conflito de horário,
  -- para ninguém ver os dias ou o nome de outra pessoa digitando a matrícula ou o PIN dela.)

  -- SURG: o PIN identifica a pessoa. Se o mesmo PIN já está numa inscrição SURG com outro nome,
  -- é outra pessoa (ou a mesma digitando o nome diferente).
  if v_mat = 'SURG' and exists (
      select 1 from escala_pins p join escalas e on e.id = p.escala_id
       where p.matricula = 'SURG' and p.pin_chave = v_chave and _nome_cmp(e.nome) <> _nome_cmp(v_nome)) then
    return jsonb_build_object('ok', false, 'codigo', 'pin_repetido',
      'erro', 'Esse PIN já está em uso com outro nome. Se o PIN é seu, escreva o nome igual ao das suas outras inscrições. Se não é, escolha outros 4 números.');
  end if;

  -- SURG: o mesmo nome com outro PIN viraria uma segunda pessoa, com PIN diferente.
  if v_mat = 'SURG' and exists (
      select 1 from escala_pins p join escalas e on e.id = p.escala_id
       where p.matricula = 'SURG' and p.pin_chave is distinct from v_chave and _nome_cmp(e.nome) = _nome_cmp(v_nome)) then
    return jsonb_build_object('ok', false, 'codigo', 'pin_outro',
      'erro', 'Já existe inscrição da SURG com esse nome e outro PIN. Se é você, use o mesmo PIN da primeira inscrição (esqueceu? a coordenação pode trocar). Se é outra pessoa com o mesmo nome, acrescente um sobrenome.');
  end if;

  -- Um PIN por pessoa: se a matrícula já tem turnos, o PIN precisa ser o mesmo.
  -- Assim ninguém cria um PIN novo com a matrícula de outra pessoa para mexer nos turnos dela.
  -- A coordenação pode inscrever com outro PIN (os dois passam a valer para a pessoa).
  if not v_coord and v_mat <> 'SURG'
     and exists (select 1 from escala_pins where matricula = v_mat)
     and not exists (select 1 from escala_pins
                      where matricula = v_mat
                        and (pin_chave = v_chave
                             or (pin_chave is null and crypt(p_pin, pin_hash) = pin_hash))) then
    return jsonb_build_object('ok', false, 'codigo', 'pin_outro',
      'erro', 'Essa matrícula já tem turno com outro PIN. Use o mesmo PIN que você criou na primeira inscrição. Esqueceu? A coordenação pode trocar o seu PIN.');
  end if;

  v_conf := _limite_dias(v_ident, p_data, null);
  if v_conf is not null then return v_conf; end if;

  v_conf := _conflito(v_nome, v_ident, p_data, p_inicio, p_fim, null);
  if v_conf is not null then return v_conf; end if;

  -- PIN único fica por último de propósito: só chega aqui quem realmente vai ocupar a vaga.
  -- Cada pessoa tem seu PIN: o mesmo PIN não pode ser de duas matrículas diferentes.
  if exists (select 1 from escala_pins where pin_chave = v_chave and matricula is distinct from v_mat) then
    return jsonb_build_object('ok', false, 'codigo', 'pin_repetido',
      'erro', 'Esse PIN já é usado por outra pessoa. Escolha outros 4 números.');
  end if;

  insert into escalas (data, local, hora_inicio, hora_fim, nome)
  values (p_data, v_local, p_inicio, p_fim, v_nome)
  returning id into v_id;

  insert into escala_pins (escala_id, pin_hash, matricula, pin_chave)
  values (v_id, crypt(p_pin, gen_salt('bf')), v_mat, v_chave);

  return jsonb_build_object('ok', true, 'id', v_id,
    'matricula', case when v_outra is not null then v_mat end);
end $$;

-- Editar nome, dia, local ou horário
create or replace function public.editar_turno(
  p_id uuid, p_pin text, p_data date, p_local text, p_inicio time, p_fim time,
  p_nome text, p_vagas int default 1)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare
  v_nome  text := _limpa_nome(p_nome);
  v_atual escalas%rowtype;
  v_papel text;
  v_conf  jsonb;
  v_mudou boolean;
  v_mat   text;
  v_chave text;
  v_ident text;
  v_fech  text;
  v_fechado_atual boolean;
begin
  select * into v_atual from escalas where id = p_id;
  if not found then return _erro('Esse turno não existe mais (pode ter sido cancelado).'); end if;

  v_papel := _verificar(p_id, p_pin);
  if v_papel is null or v_papel = 'bloqueado' then return _msg_pin_turno(v_papel, p_id, p_pin); end if;

  if v_papel <> 'admin' and exists (select 1 from checkins where escala_id = p_id) then
    return _erro('Este turno já tem presença registrada. Só a coordenação pode alterar.');
  end if;
  if char_length(v_nome) < 3 or char_length(v_nome) > 80 then
    return _erro('Digite o nome (pelo menos 3 letras).');
  end if;
  if coalesce(btrim(p_local), '') = '' or char_length(p_local) > 60
     or p_data is null or p_inicio is null or p_fim is null or p_inicio = p_fim then
    return _erro('Horário inválido.');
  end if;

  v_mudou := (p_data, btrim(p_local), p_inicio, p_fim)
             is distinct from (v_atual.data, v_atual.local, v_atual.hora_inicio, v_atual.hora_fim);
  -- turno fechado pela coordenação: a pessoa pode sair dele mesmo perto do horário
  v_fechado_atual := _fechado(v_atual.data, v_atual.local, v_atual.hora_inicio, v_atual.hora_fim) is not null;

  if v_mudou then
    v_fech := _fechado(p_data, btrim(p_local), p_inicio, p_fim);
    if v_fech is not null then return _msg_fechado(v_fech); end if;
    if v_papel <> 'admin' then
      if not v_fechado_atual
         and lower(_faixa(v_atual.data, v_atual.hora_inicio, v_atual.hora_fim)) - _prazo_troca() <= _agora_local() then
        return _msg_prazo('trocar');
      end if;
      if upper(_faixa(p_data, p_inicio, p_fim)) <= _agora_local() then
        return _erro('O novo horário já terminou.');
      end if;
    end if;
    select matricula, pin_chave into v_mat, v_chave from escala_pins where escala_id = p_id;
    v_ident := _identidade(v_mat, v_chave);
    if v_ident is not null then
      perform pg_advisory_xact_lock(hashtext('pessoa|' || v_ident));
    end if;
    perform pg_advisory_xact_lock(hashtext(concat_ws('|', p_data, btrim(p_local), p_inicio, p_fim)));
    if not _tem_vaga(p_data, btrim(p_local), p_inicio, p_fim, p_vagas, p_id) then
      return _erro('Esse horário já está preenchido. Escolha outro.');
    end if;
    -- a coordenação pode passar do limite de dias
    if v_papel <> 'admin' then
      v_conf := _limite_dias(v_ident, p_data, p_id);
      if v_conf is not null then return v_conf; end if;
    end if;
  end if;

  if v_ident is null then
    select matricula, pin_chave into v_mat, v_chave from escala_pins where escala_id = p_id;
    v_ident := _identidade(v_mat, v_chave);
  end if;
  v_conf := _conflito(v_nome, v_ident, p_data, p_inicio, p_fim, p_id);
  if v_conf is not null then return v_conf; end if;

  update escalas
     set data = p_data, local = btrim(p_local), hora_inicio = p_inicio, hora_fim = p_fim,
         nome = v_nome, atualizado_em = now()
   where id = p_id;

  return jsonb_build_object('ok', true, 'id', p_id, 'papel', v_papel);
end $$;

-- Cancelar (liberar o horário)
create or replace function public.cancelar_turno(p_id uuid, p_pin text)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare
  v_atual escalas%rowtype;
  v_papel text;
begin
  select * into v_atual from escalas where id = p_id;
  if not found then return _erro('Esse turno não existe mais.'); end if;

  v_papel := _verificar(p_id, p_pin);
  if v_papel is null or v_papel = 'bloqueado' then return _msg_pin_turno(v_papel, p_id, p_pin); end if;

  if v_papel <> 'admin' then
    if exists (select 1 from checkins where escala_id = p_id) then
      return _erro('Este turno já tem presença registrada. Só a coordenação pode cancelar.');
    end if;
    -- turno fechado pela coordenação: pode cancelar mesmo perto do horário
    if _fechado(v_atual.data, v_atual.local, v_atual.hora_inicio, v_atual.hora_fim) is null
       and lower(_faixa(v_atual.data, v_atual.hora_inicio, v_atual.hora_fim)) - _prazo_troca() <= _agora_local() then
      return _msg_prazo('cancelar');
    end if;
  end if;

  delete from escalas where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- Antes de abrir a câmera: confere o PIN e se o registro está aberto.
-- Devolve nome, local, matrícula e a hora do servidor para a marca d'água da foto.
create or replace function public.conferir_checkin(p_id uuid, p_pin text)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare
  v       escalas%rowtype;
  v_papel text;
  v_err   jsonb;
begin
  select * into v from escalas where id = p_id;
  if not found then return _erro('Esse turno não existe mais.'); end if;
  v_papel := _verificar(p_id, p_pin);
  if v_papel is null or v_papel = 'bloqueado' then return _msg_pin_turno(v_papel, p_id, p_pin); end if;
  v_err := _checa_checkin(p_id, v_papel);
  if v_err is not null then return v_err; end if;
  return jsonb_build_object('ok', true, 'papel', v_papel, 'nome', v.nome, 'local', v.local,
    'matricula', (select matricula from escala_pins where escala_id = p_id),
    'agora', floor(extract(epoch from now()) * 1000)::bigint);
end $$;

-- Registrar presença com a foto tirada na hora (JPG em base64, já com a marca d'água)
-- e a localização do celular (GPS), quando a pessoa permitir.
-- As versões antigas (Storage; sem localização) são removidas.
drop function if exists public.registrar_checkin(uuid, text, text, text, text);
drop function if exists public.registrar_checkin(uuid, text, text, text);
create or replace function public.registrar_checkin(p_id uuid, p_pin text, p_foto text, p_thumb text,
                                                    p_lat double precision default null, p_lng double precision default null,
                                                    p_precisao real default null, p_endereco text default null)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare
  v_papel text;
  v_err   jsonb;
  v_id    uuid;
  v_hash  text;
  v_lat   double precision := p_lat;
  v_lng   double precision := p_lng;
begin
  if not exists (select 1 from escalas where id = p_id) then
    return _erro('Esse turno não existe mais.');
  end if;
  v_papel := _verificar(p_id, p_pin);
  if v_papel is null or v_papel = 'bloqueado' then return _msg_pin_turno(v_papel, p_id, p_pin); end if;
  v_err := _checa_checkin(p_id, v_papel);
  if v_err is not null then return v_err; end if;

  -- só JPG (começa com /9j/ em base64), foto até ~1,4 MB e miniatura até ~220 KB
  if left(coalesce(p_foto, ''), 27) <> 'data:image/jpeg;base64,/9j/'
     or char_length(p_foto) > 2000000 or p_foto !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$'
     or left(coalesce(p_thumb, ''), 27) <> 'data:image/jpeg;base64,/9j/'
     or char_length(p_thumb) > 300000 or p_thumb !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$' then
    return _erro('Foto inválida. Tire a foto de novo.');
  end if;

  v_hash := encode(digest(p_foto, 'sha256'), 'hex');
  if exists (select 1 from checkin_fotos where hash = v_hash) then
    return _erro('Essa foto já foi enviada antes. Tire uma foto nova, agora.');
  end if;

  insert into checkins (escala_id) values (p_id)
  on conflict (escala_id) do nothing
  returning id into v_id;
  if v_id is null then return _erro('A presença deste turno já foi registrada.'); end if;

  if v_lat is null or v_lng is null or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
    v_lat := null; v_lng := null;
  end if;

  insert into checkin_fotos (checkin_id, escala_id, foto, thumb, hash, lat, lng, precisao_m, endereco)
  values (v_id, p_id, p_foto, p_thumb, v_hash, v_lat, v_lng,
          case when v_lat is null then null else greatest(0, least(coalesce(p_precisao, 0), 100000)) end,
          case when v_lat is null then null else nullif(left(btrim(coalesce(p_endereco, '')), 120), '') end);

  return jsonb_build_object('ok', true, 'id', v_id, 'criado_em', now());
end $$;

-- Ver a foto de presença: só a própria pessoa (PIN do turno) ou a coordenação (PIN ou acesso).
create or replace function public.foto_presenca(p_escala uuid, p_pin text default null,
                                                p_token text default null, p_miniatura boolean default false)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare
  v_papel text;
  v_f     checkin_fotos%rowtype;
begin
  if not exists (select 1 from escalas where id = p_escala) then
    return _erro('Esse turno não existe mais.');
  end if;
  if not _coordenador(p_token) then
    if coalesce(p_pin, '') = '' then
      return case when coalesce(p_token, '') <> '' then _sessao_expirada() else _erro('Digite o PIN.') end;
    end if;
    v_papel := _verificar(p_escala, p_pin);
    if v_papel is null or v_papel = 'bloqueado' then return _msg_pin_turno(v_papel, p_escala, p_pin); end if;
  end if;
  select * into v_f from checkin_fotos where escala_id = p_escala;
  if not found then return _erro('Esse turno não tem foto de presença.'); end if;
  return jsonb_build_object('ok', true, 'criado_em', v_f.criado_em,
    'foto', case when p_miniatura then v_f.thumb else v_f.foto end,
    'lat', v_f.lat, 'lng', v_f.lng, 'precisao_m', v_f.precisao_m, 'endereco', v_f.endereco);
end $$;

-- Coordenação: entrar com o PIN da coordenação. Devolve um acesso que vale 12 horas.
create or replace function public.entrar_coordenacao(p_pin text)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare
  v_papel  text;
  v_token  text;
  v_expira timestamptz := now() + interval '12 hours';
begin
  if coalesce(p_pin, '') !~ '^[0-9]{6,12}$' then
    return _erro('PIN da coordenação incorreto.');
  end if;
  v_papel := _verificar(null, p_pin);
  if v_papel = 'bloqueado' then return _msg_pin(v_papel); end if;
  if v_papel is distinct from 'admin' then return _erro('PIN da coordenação incorreto.'); end if;
  delete from sessoes_coordenacao where expira_em < now();
  v_token := encode(gen_random_bytes(24), 'hex');
  insert into sessoes_coordenacao (token_hash, expira_em)
  values (encode(digest(v_token, 'sha256'), 'hex'), v_expira);
  return jsonb_build_object('ok', true, 'token', v_token, 'expira_em', v_expira);
end $$;

create or replace function public.sair_coordenacao(p_token text)
returns jsonb language sql security definer
set search_path = public, extensions as $$
  with x as (delete from public.sessoes_coordenacao
              where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') returning 1)
  select jsonb_build_object('ok', true)
$$;

-- Coordenação: miniaturas das fotos de presença de um dia.
create or replace function public.fotos_do_dia(p_token text, p_data date)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
begin
  if not _coordenador(p_token) then return _sessao_expirada(); end if;
  return jsonb_build_object('ok', true, 'itens', coalesce((
    select jsonb_agg(jsonb_build_object('escala_id', f.escala_id, 'thumb', f.thumb, 'criado_em', f.criado_em,
                                        'lat', f.lat, 'lng', f.lng, 'precisao_m', f.precisao_m, 'endereco', f.endereco)
                     order by f.criado_em desc)
      from checkin_fotos f join escalas e on e.id = f.escala_id
     where e.data = p_data), '[]'::jsonb));
end $$;

-- Coordenação: lista completa com matrícula e horário da presença (para a planilha).
create or replace function public.lista_coordenacao(p_token text)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
begin
  if not _coordenador(p_token) then return _sessao_expirada(); end if;
  return jsonb_build_object('ok', true, 'linhas', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', e.id, 'data', e.data, 'local', e.local,
             'inicio', to_char(e.hora_inicio, 'HH24:MI'), 'fim', to_char(e.hora_fim, 'HH24:MI'),
             'nome', e.nome, 'matricula', p.matricula, 'presenca_em', c.criado_em,
             'lat', f.lat, 'lng', f.lng, 'precisao_m', f.precisao_m, 'endereco', f.endereco)
           order by e.data, e.hora_inicio, e.local, e.criado_em)
      from escalas e
      left join escala_pins p on p.escala_id = e.id
      left join checkins c on c.escala_id = e.id
      left join checkin_fotos f on f.escala_id = e.id), '[]'::jsonb));
end $$;

-- Coordenação: fechar um dia inteiro, um brinquedo no dia ou um turno (brinquedo não vai rodar).
-- p_local vazio = os dois brinquedos; p_inicio/p_fim vazios = o dia todo.
-- Ninguém é apagado: quem já estava inscrito continua na escala, com o aviso de turno
-- fechado, e pode cancelar ou trocar sem o prazo de 24 horas.
create or replace function public.fechar_turnos(p_token text, p_data date, p_local text default null,
                                                p_inicio time default null, p_fim time default null,
                                                p_motivo text default null)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare
  v_local  text := nullif(btrim(coalesce(p_local, '')), '');
  v_motivo text := nullif(left(_limpa_nome(p_motivo), 80), '');
  v_id     uuid;
  v_n      int;
begin
  if not _coordenador(p_token) then return _sessao_expirada(); end if;
  if p_data is null then return _erro('Escolha o dia.'); end if;
  if (p_inicio is null) <> (p_fim is null) or (p_inicio is not null and p_inicio = p_fim) then
    return _erro('Horário inválido.');
  end if;
  if char_length(coalesce(v_local, '')) > 60 then return _erro('Brinquedo inválido.'); end if;

  select id into v_id from bloqueios
   where data = p_data and local is not distinct from v_local
     and hora_inicio is not distinct from p_inicio and hora_fim is not distinct from p_fim
   limit 1;
  if v_id is null then
    insert into bloqueios (data, local, hora_inicio, hora_fim, motivo)
    values (p_data, v_local, p_inicio, p_fim, v_motivo)
    returning id into v_id;
  else
    update bloqueios set motivo = v_motivo where id = v_id;
  end if;

  select count(*) into v_n from escalas e
   where e.data = p_data and (v_local is null or e.local = v_local)
     and (p_inicio is null or (e.hora_inicio = p_inicio and e.hora_fim = p_fim));
  return jsonb_build_object('ok', true, 'id', v_id, 'inscritos', v_n);
end $$;

-- Coordenação: reabrir o que foi fechado.
create or replace function public.reabrir_turnos(p_token text, p_id uuid)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
begin
  if not _coordenador(p_token) then return _sessao_expirada(); end if;
  delete from bloqueios where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- Coordenação: trocar o PIN de quem esqueceu. Vale para todos os turnos da pessoa
-- (mesma matrícula; na SURG, mesmo PIN ou mesmo nome) e tira o bloqueio por erros.
-- O PIN novo não pode ser de outra pessoa.
create or replace function public.redefinir_pin(p_token text, p_escala uuid, p_pin text)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare
  v_nome  text;
  v_mat   text;
  v_chave text;
  v_nova  text;
  v_ids   uuid[];
  v_dias  text;
begin
  if not _coordenador(p_token) then return _sessao_expirada(); end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4}$' then return _erro('O PIN precisa ter exatamente 4 números.'); end if;
  select nome into v_nome from escalas where id = p_escala;
  if not found then return _erro('Esse turno não existe mais.'); end if;
  select matricula, pin_chave into v_mat, v_chave from escala_pins where escala_id = p_escala;

  v_nova := _chave_pin(p_pin);
  perform pg_advisory_xact_lock(hashtext('pin|' || v_nova));
  perform pg_advisory_xact_lock(hashtext('pessoa|' || coalesce(_identidade(v_mat, v_chave), p_escala::text)));

  select array_agg(e.id) into v_ids
    from escalas e left join escala_pins p on p.escala_id = e.id
   where e.id = p_escala
      or (v_mat is not null and v_mat <> 'SURG' and p.matricula = v_mat)
      or (v_mat = 'SURG' and p.matricula = 'SURG'
          and ((v_chave is not null and p.pin_chave = v_chave) or _nome_cmp(e.nome) = _nome_cmp(v_nome)));

  if exists (select 1 from escala_pins where pin_chave = v_nova and not (escala_id = any(v_ids))) then
    return jsonb_build_object('ok', false, 'codigo', 'pin_repetido',
      'erro', 'Esse PIN já é usado por outra pessoa. Escolha outros 4 números.');
  end if;

  update escala_pins set pin_hash = crypt(p_pin, gen_salt('bf')), pin_chave = v_nova
   where escala_id = any(v_ids);
  -- turno que entrou direto pelo banco, sem PIN: passa a ter
  insert into escala_pins (escala_id, pin_hash, matricula, pin_chave)
  select x, crypt(p_pin, gen_salt('bf')), null, v_nova
    from unnest(v_ids) x
   where not exists (select 1 from escala_pins where escala_id = x);
  delete from pin_tentativas where escala_id = any(v_ids);

  select string_agg(to_char(d, 'DD/MM'), ', ' order by d) into v_dias
    from (select distinct data as d from escalas where id = any(v_ids)) x;
  return jsonb_build_object('ok', true, 'nome', v_nome, 'turnos', cardinality(v_ids), 'dias', v_dias);
end $$;

-- Definir/trocar o PIN da coordenação (só pelo SQL Editor)
create or replace function public.definir_pin_admin(p_pin text)
returns text language plpgsql security definer
set search_path = public, extensions as $$
begin
  if coalesce(p_pin, '') !~ '^[0-9]{6,12}$' then
    raise exception 'O PIN da coordenação precisa ter de 6 a 12 números.';
  end if;
  insert into app_config (chave, valor) values ('admin_pin_hash', crypt(p_pin, gen_salt('bf')))
  on conflict (chave) do update set valor = excluded.valor;
  return 'PIN da coordenação definido.';
end $$;


-- ---------------------------------------------------------------------
--  5. Quem pode chamar o quê
-- ---------------------------------------------------------------------

alter function public._faixa(date, time, time)                     set search_path = public;
alter function public._agora_local()                               set search_path = public;
alter function public._erro(text)                                  set search_path = public;
alter function public._limpa_nome(text)                            set search_path = public;
alter function public._limpa_matricula(text)                       set search_path = public;
alter function public._limite_dias(text, date, uuid)               set search_path = public;
alter function public._msg_pin(text)                               set search_path = public;
alter function public._tem_vaga(date, text, time, time, int, uuid) set search_path = public;
alter function public._conflito(text, text, date, time, time, uuid) set search_path = public;
alter function public._checa_checkin(uuid, text)                   set search_path = public;
alter function public._sessao_expirada()                           set search_path = public;
alter function public._identidade(text, text)                      set search_path = public;
alter function public._nome_cmp(text)                              set search_path = public;
alter function public._prazo_troca()                               set search_path = public;
alter function public._msg_prazo(text)                             set search_path = public;
alter function public._msg_pin_turno(text, uuid, text)             set search_path = public;
alter function public._fechado(date, text, time, time)             set search_path = public;
alter function public._msg_fechado(text)                           set search_path = public;

revoke all on function public._faixa(date, time, time)                         from public, anon, authenticated;
revoke all on function public._agora_local()                                   from public, anon, authenticated;
revoke all on function public._erro(text)                                      from public, anon, authenticated;
revoke all on function public._limpa_nome(text)                                from public, anon, authenticated;
revoke all on function public._limpa_matricula(text)                           from public, anon, authenticated;
revoke all on function public._limite_dias(text, date, uuid)                   from public, anon, authenticated;
revoke all on function public._verificar(uuid, text)                           from public, anon, authenticated;
revoke all on function public._msg_pin(text)                                   from public, anon, authenticated;
revoke all on function public._tem_vaga(date, text, time, time, int, uuid)     from public, anon, authenticated;
revoke all on function public._conflito(text, text, date, time, time, uuid)    from public, anon, authenticated;
revoke all on function public._checa_checkin(uuid, text)                       from public, anon, authenticated;
revoke all on function public._coordenador(text)                               from public, anon, authenticated;
revoke all on function public._chave_pin(text)                                 from public, anon, authenticated;
revoke all on function public._sessao_expirada()                               from public, anon, authenticated;
revoke all on function public._identidade(text, text)                          from public, anon, authenticated;
revoke all on function public._nome_cmp(text)                                  from public, anon, authenticated;
revoke all on function public._prazo_troca()                                   from public, anon, authenticated;
revoke all on function public._msg_prazo(text)                                 from public, anon, authenticated;
revoke all on function public._msg_pin_turno(text, uuid, text)                 from public, anon, authenticated;
revoke all on function public._fechado(date, text, time, time)                 from public, anon, authenticated;
revoke all on function public._msg_fechado(text)                               from public, anon, authenticated;
revoke all on function public.definir_pin_admin(text)                          from public, anon, authenticated;

revoke all on function public.reservar_turno(date, text, time, time, text, text, text, int, text) from public;
revoke all on function public.editar_turno(uuid, text, date, text, time, time, text, int)    from public;
revoke all on function public.cancelar_turno(uuid, text)                                     from public;
revoke all on function public.conferir_checkin(uuid, text)                                   from public;
revoke all on function public.registrar_checkin(uuid, text, text, text, double precision, double precision, real, text) from public;
revoke all on function public.foto_presenca(uuid, text, text, boolean)                        from public;
revoke all on function public.entrar_coordenacao(text)                                         from public;
revoke all on function public.sair_coordenacao(text)                                           from public;
revoke all on function public.fotos_do_dia(text, date)                                         from public;
revoke all on function public.lista_coordenacao(text)                                          from public;
revoke all on function public.fechar_turnos(text, date, text, time, time, text)               from public;
revoke all on function public.reabrir_turnos(text, uuid)                                       from public;
revoke all on function public.redefinir_pin(text, uuid, text)                                  from public;

grant execute on function public.reservar_turno(date, text, time, time, text, text, text, int, text) to anon, authenticated;
grant execute on function public.editar_turno(uuid, text, date, text, time, time, text, int) to anon, authenticated;
grant execute on function public.cancelar_turno(uuid, text)                                  to anon, authenticated;
grant execute on function public.conferir_checkin(uuid, text)                                to anon, authenticated;
grant execute on function public.registrar_checkin(uuid, text, text, text, double precision, double precision, real, text) to anon, authenticated;
grant execute on function public.foto_presenca(uuid, text, text, boolean)                     to anon, authenticated;
grant execute on function public.entrar_coordenacao(text)                                      to anon, authenticated;
grant execute on function public.sair_coordenacao(text)                                        to anon, authenticated;
grant execute on function public.fotos_do_dia(text, date)                                      to anon, authenticated;
grant execute on function public.lista_coordenacao(text)                                       to anon, authenticated;
grant execute on function public.fechar_turnos(text, date, text, time, time, text)            to anon, authenticated;
grant execute on function public.reabrir_turnos(text, uuid)                                    to anon, authenticated;
grant execute on function public.redefinir_pin(text, uuid, text)                               to anon, authenticated;


-- ---------------------------------------------------------------------
--  6. Storage: a versão antiga guardava as fotos num bucket público.
--     Agora as fotos ficam no banco (checkin_fotos). O bucket antigo, se
--     existir, fica FECHADO e o site não envia mais nada para lá.
-- ---------------------------------------------------------------------

update storage.buckets set public = false where id = 'checkins';
drop policy if exists "checkins_envio_fotos" on storage.objects;


-- ---------------------------------------------------------------------
--  7. Tempo real: avisar o site quando algo mudar
-- ---------------------------------------------------------------------

do $$
begin
  begin
    alter publication supabase_realtime add table public.escalas;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.checkins;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.bloqueios;
  exception when duplicate_object then null;
  end;
end $$;

-- Pronto. Agora rode, numa query separada:
--   select public.definir_pin_admin('SEU_PIN_AQUI');
