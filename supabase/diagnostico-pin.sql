-- =====================================================================
--  DIAGNÓSTICO DOS PINs: SÓ LEITURA (não muda nada no banco)
--
--  Supabase > SQL Editor > New query > cole este arquivo > Run
--
--  Mostra quem pode estar recebendo "PIN incorreto" e por quê.
--  Nenhum PIN aparece: eles ficam guardados só como código embaralhado.
--  Se aparecer "No rows returned", não há nenhum caso.
-- =====================================================================

with t as (
  select e.id, e.data, e.local, e.hora_inicio, e.nome,
         translate(lower(btrim(regexp_replace(e.nome, '\s+', ' ', 'g'))),
                   'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc') as nome_cmp,
         p.escala_id is not null as tem_pin, p.matricula, p.pin_chave,
         x.falhas, x.bloqueado_ate
    from public.escalas e
    left join public.escala_pins p on p.escala_id = e.id
    left join public.pin_tentativas x on x.escala_id = e.id
   where e.data >= current_date - 1
),
casos as (
  -- 1) A mesma pessoa criou um PIN diferente em cada turno.
  --    (Com a versão nova do site, qualquer um desses PINs passa a valer nos turnos dela.)
  select 1 as ordem, 'Mesma matrícula com PINs diferentes' as situacao,
         string_agg(distinct nome, ' / ') as pessoa, matricula,
         count(*)::int as turnos,
         format('%s PINs diferentes nos turnos', count(distinct coalesce(pin_chave, id::text))) as detalhe
    from t
   where matricula is not null and matricula <> 'SURG'
   group by matricula
  having count(distinct coalesce(pin_chave, id::text)) > 1

  union all
  -- 2) O mesmo nome com matrículas diferentes (erro de digitação, ou SURG antes da regra nova).
  select 2, 'Mesmo nome com matrículas diferentes', min(nome), string_agg(distinct matricula, ' / '),
         count(*)::int, 'confira se é a mesma pessoa'
    from t
   where matricula is not null
   group by nome_cmp
  having count(distinct matricula) > 1

  union all
  -- 2b) A mesma matrícula com nomes diferentes: pode ser a mesma pessoa escrevendo o nome
  --     de outro jeito, ou alguém que digitou a matrícula de outra pessoa.
  select 2, 'Mesma matrícula com nomes diferentes', string_agg(distinct nome, ' / '), matricula,
         count(*)::int, 'confira se é a mesma pessoa'
    from t
   where matricula is not null and matricula <> 'SURG'
   group by matricula
  having count(distinct nome_cmp) > 1

  union all
  -- 3) SURG: o mesmo nome com PINs diferentes (vira duas "pessoas").
  select 3, 'SURG com o mesmo nome e PINs diferentes', min(nome), 'SURG', count(*)::int,
         format('%s PINs diferentes', count(distinct pin_chave))
    from t
   where matricula = 'SURG'
   group by nome_cmp
  having count(distinct pin_chave) > 1

  union all
  -- 4) Turno sem PIN (entrou direto pelo banco): ninguém consegue usar o PIN nele.
  select 4, 'Turno sem PIN', nome, matricula, 1,
         to_char(data, 'DD/MM') || ' ' || to_char(hora_inicio, 'HH24:MI') || ' · ' || local
    from t
   where not tem_pin

  union all
  -- 5) Errou o PIN e ainda não acertou depois disso.
  select 5,
         case when bloqueado_ate > now() then 'Bloqueado agora por erros de PIN'
              else 'Errou o PIN e ainda não acertou' end,
         nome, matricula, 1,
         to_char(data, 'DD/MM') || ' ' || to_char(hora_inicio, 'HH24:MI') || ' · ' || local
         || case when bloqueado_ate > now()
                 then ' · libera às ' || to_char(bloqueado_ate at time zone 'America/Sao_Paulo', 'HH24:MI')
                 when bloqueado_ate is not null then ' · chegou a ficar bloqueado (5 erros)'
                 else format(' · %s erro(s)', falhas) end
    from t
   where falhas > 0 or bloqueado_ate is not null
)
select situacao as "Situação", pessoa as "Pessoa", matricula as "Matrícula",
       turnos as "Turnos", detalhe as "Detalhe"
  from casos
 order by ordem, pessoa;
