/* =====================================================================
   Escala Brinquedos Praça 9 de Dezembro · app.js
   Site estático (GitHub Pages) + Supabase (banco, fotos e tempo real).
   Sem Supabase configurado, roda em MODO TESTE salvando no navegador.
   ===================================================================== */
(function () {
  'use strict';

  const C = window.ESCALA_CONFIG || {};
  const TZ = C.fusoHorario || '-03:00';
  const TZ_MIN = (() => { const m = /^([+-])(\d{2}):(\d{2})$/.exec(TZ); return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : -180; })();
  const ANTEC = (C.checkinAntecedenciaMin ?? 60) * 60000;
  const KEY_NOME = 'escala-turismo:meu-nome';
  const KEY_MAT = 'escala-turismo:minha-matricula';
  const MAX_DIAS = Math.max(1, +C.maxDiasPorMatricula || 2);
  const PRAZO_H = Math.max(0, +(C.trocaAntecedenciaHoras ?? 24));
  const PRAZO_TROCA = PRAZO_H * 3600e3;
  const msgPrazo = (acao) => `${acao === 'cancelar' ? 'Cancelamento' : 'Troca'} só até ${PRAZO_H} horas antes do turno. Para ${acao} agora, fale com a coordenação.`;
  const KEY_TOKEN = 'escala-turismo:coordenacao';
  const KEY_JA_COORD = 'escala-turismo:aparelho-da-coordenacao';
  const LOCAL_EVENTO = C.localDoEvento || C.cidade || 'Guarapuava';
  const PONTO = C.coordenadasDoEvento && Number.isFinite(+C.coordenadasDoEvento.lat) && Number.isFinite(+C.coordenadasDoEvento.lng)
    ? { lat: +C.coordenadasDoEvento.lat, lng: +C.coordenadasDoEvento.lng } : null;
  const RAIO = Math.max(30, +C.raioDoEventoMetros || 150);

  /* ---------------- utilidades ---------------- */
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hm = (t) => String(t || '').slice(0, 5);
  const pad = (n) => String(n).padStart(2, '0');
  const normaliza = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
  const limpaNome = (s) => String(s || '').trim().replace(/\s+/g, ' ');
  const limpaMatricula = (s) => String(s || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  // Quem não tem matrícula da Prefeitura (SURG) usa a matrícula padrão SURG; o PIN separa as pessoas.
  const MATRICULA_SURG = 'SURG';
  // Matrícula válida: só números (3 a 20) ou exatamente a palavra SURG.
  const matriculaValida = (m) => m === MATRICULA_SURG || /^[0-9]{3,20}$/.test(m);
  const MSG_MATRICULA = 'Digite só os números da sua matrícula. Quem é da SURG digita SURG.';
  const nomeCmp = (s) => limpaNome(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  /* ---------------- localização (GPS) ---------------- */
  function distanciaM(lat1, lng1, lat2, lng2) {
    const r = Math.PI / 180, R = 6371000;
    const a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lng2 - lng1) * r / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  const fmtDist = (m) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);
  // Situação da foto em relação ao local da escala: { tem, dentro (true/false/null), dist }
  function situacaoLocal(lat, lng, prec) {
    if (lat == null || lng == null) return { tem: false, dentro: null, dist: null };
    if (!PONTO) return { tem: true, dentro: null, dist: null };
    const dist = distanciaM(PONTO.lat, PONTO.lng, lat, lng);
    return { tem: true, dentro: dist <= RAIO + Math.min(+prec || 0, 100), dist };
  }
  const textoSituacao = (s, curto) => (!s.tem ? 'Sem localização' : s.dentro == null ? 'Localização registrada' : s.dentro ? (curto ? 'No local' : 'No local da escala') : curto ? `Fora do local · ${fmtDist(s.dist)}` : `Fora do local da escala (a ${fmtDist(s.dist)})`);
  const linkMapa = (lat, lng) => `https://www.google.com/maps?q=${(+lat).toFixed(6)},${(+lng).toFixed(6)}`;
  // Endereço aproximado do ponto (OpenStreetMap). Se não responder em 4 s, fica sem endereço.
  async function enderecoDe(lat, lng) {
    if (C.buscarEndereco === false || !window.fetch) return null;
    const ctl = window.AbortController ? new AbortController() : null;
    const t = setTimeout(() => ctl && ctl.abort(), 4000);
    try {
      const u = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&accept-language=pt-BR&lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}`;
      const r = await fetch(u, ctl ? { signal: ctl.signal } : {});
      if (!r.ok) return null;
      const j = await r.json();
      const a = j.address || {};
      const rua = a.road || a.pedestrian || a.footway || a.square || a.place || '';
      const bairro = a.suburb || a.neighbourhood || a.quarter || a.city_district || '';
      const principal = j.name && j.name !== rua ? j.name : rua ? rua + (a.house_number ? ', ' + a.house_number : '') : '';
      const txt = [principal, bairro].filter(Boolean).join(' · ') || String(j.display_name || '').split(',').slice(0, 2).join(',').trim();
      return txt ? txt.slice(0, 70) : null;
    } catch (e) {
      return null;
    } finally {
      clearTimeout(t);
    }
  }

  const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const SEM_LONGO = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const MES_C = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  /* ---------------- datas e horários (sempre no fuso do evento) ---------------- */
  const dUTC = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const isoDe = (dt) => dt.toISOString().slice(0, 10);
  const noFuso = (ms) => new Date(ms + TZ_MIN * 60000); // campos UTC = horário local do evento
  const hojeIso = () => isoDe(noFuso(Date.now()));
  const instante = (iso, hora) => new Date(`${iso}T${hm(hora)}:00${TZ}`).getTime();
  function faixa(iso, ini, fim) {
    const a = instante(iso, ini);
    let b = instante(iso, fim);
    if (b <= a) b += 864e5; // passa da meia-noite
    return [a, b];
  }
  const horaDe = (ms) => noFuso(typeof ms === 'number' ? ms : Date.parse(ms)).toISOString().slice(11, 16);
  const isoDeTs = (ms) => isoDe(noFuso(typeof ms === 'number' ? ms : Date.parse(ms)));
  const dataCurta = (iso) => { const d = dUTC(iso); return `${SEM[d.getUTCDay()]} ${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}`; };
  const dataLonga = (iso) => { const d = dUTC(iso); return `${SEM_LONGO[d.getUTCDay()]}, ${d.getUTCDate()} de ${MES[d.getUTCMonth()]}`; };
  const ddmm = (iso) => { const d = dUTC(iso); return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}`; };
  const ddmmaaaa = (iso) => { const d = dUTC(iso); return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`; };

  function diasDoPeriodo() {
    const out = [];
    if (!C.periodo || !C.periodo.inicio || !C.periodo.fim) return out;
    const semana = Array.isArray(C.diasDaSemana) && C.diasDaSemana.length ? C.diasDaSemana : [0, 1, 2, 3, 4, 5, 6];
    const fechados = new Set(C.diasFechados || []);
    const fim = dUTC(C.periodo.fim);
    for (let d = dUTC(C.periodo.inicio), n = 0; d <= fim && n < 500; d = new Date(d.getTime() + 864e5), n++) {
      const iso = isoDe(d);
      if (semana.includes(d.getUTCDay()) && !fechados.has(iso)) out.push(iso);
    }
    return out;
  }

  /* ---------------- locais e turnos ---------------- */
  const LOCAIS = (C.locais || []).map((l) => ({ vagas: 1, cor: '#475569', ...l, vagas: Math.max(1, Math.min(10, +l.vagas || 1)) }));
  // Horários de um local; se o dia tiver horário próprio em turnosPorDia, vale o do dia.
  const turnosDe = (loc, iso) => {
    const doDia = iso && C.turnosPorDia && C.turnosPorDia[iso];
    const base = doDia && doDia.length ? doDia : loc.turnos && loc.turnos.length ? loc.turnos : C.turnos || [];
    return base.map((t) => ({ inicio: hm(t.inicio), fim: hm(t.fim) }));
  };
  const chave = (d, l, i, f) => `${d}|${l}|${hm(i)}|${hm(f)}`;
  function localPorId(id) {
    return LOCAIS.find((l) => l.id === id) || { id, nome: id, cor: '#64748B', vagas: 0, turnos: [], desconhecido: true };
  }
  const nomeLocal = (id) => localPorId(id).nome;

  const ICONES = {
    carrossel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9 12 3l9 6"/><path d="M3 9h18"/><path d="M6 9v10M12 9v10M18 9v10"/><path d="M4 19.5h16"/><circle cx="6" cy="14" r="1.4"/><circle cx="12" cy="12.6" r="1.4"/><circle cx="18" cy="15.2" r="1.4"/></svg>',
    chapeu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5c-1.9 0-2.9 3.2-3.3 7C5.2 10.8 2.5 11.9 2.5 13.3c0 1.4 4.3 2.4 9.5 2.4s9.5-1 9.5-2.4c0-1.4-2.7-2.5-6.2-2.8-.4-3.8-1.4-7-3.3-7z"/><path d="M8.7 10.5h6.6"/><path d="M5.5 15.4 4.5 20M18.5 15.4l1 4.6M12 15.7V21"/></svg>',
    padrao: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
  };
  const iconeDe = (loc) => ICONES[loc.icone] || ICONES.padrao;
  const ICO_CAMERA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/></svg>';
  const ICO_VIRAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/></svg>';
  const ICO_CADEADO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

  /* ---------------- dias e turnos fechados pela coordenação ----------------
     Um fechamento vale para um dia; local vazio = os dois brinquedos; horário vazio = o dia todo. */
  const bloqueioCobre = (b, iso, local, ini, fim) => b.data === iso && (!b.local || b.local === local)
    && (!b.hora_inicio || (hm(b.hora_inicio) === hm(ini) && hm(b.hora_fim) === hm(fim)));
  // o mais amplo primeiro (dia todo > brinquedo no dia > turno), como no banco
  const ordemBloqueio = (a, b) => (a.local ? 1 : 0) - (b.local ? 1 : 0) || (a.hora_inicio ? 1 : 0) - (b.hora_inicio ? 1 : 0)
    || String(a.criado_em || '').localeCompare(String(b.criado_em || ''));
  const msgFechado = (motivo) => `Esse horário foi fechado pela coordenação${motivo ? ` (${motivo})` : ''}. Escolha outro.`;

  /* =====================================================================
     BACK-END 1: Supabase (online, tempo real)
     ===================================================================== */
  function apiSupabase() {
    const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    function traduz(error) {
      const m = (error && error.message) || String(error || '');
      if ((error && (error.code === 'PGRST202' || error.code === 'PGRST205' || error.code === '42P01')) || /could not find the (function|table)/i.test(m)) {
        return 'O banco ainda não foi atualizado. Rode o arquivo supabase/setup.sql no SQL Editor do Supabase.';
      }
      if (/failed to fetch|networkerror|load failed|network request failed/i.test(m)) return 'Sem conexão. Verifique a internet e tente de novo.';
      if (/invalid api key|no api key|jwt/i.test(m)) return 'Chave do Supabase inválida. Confira supabaseKey no config.js.';
      return 'Erro no servidor: ' + m;
    }
    async function rpc(fn, args) {
      try {
        const { data, error } = await sb.rpc(fn, args);
        if (error) return { ok: false, erro: traduz(error) };
        return data || { ok: false, erro: 'Resposta vazia do servidor.' };
      } catch (e) {
        return { ok: false, erro: traduz(e) };
      }
    }

    return {
      modo: 'online',
      fotoMax: 1024,
      async carregar() {
        const [e, c, b] = await Promise.all([
          sb.from('escalas').select('id,data,local,hora_inicio,hora_fim,nome,criado_em,atualizado_em')
            .gte('data', C.periodo.inicio).lte('data', C.periodo.fim).order('data').range(0, 4999),
          sb.from('checkins').select('id,escala_id,criado_em')
            .order('criado_em', { ascending: false }).range(0, 4999),
          sb.from('bloqueios').select('id,data,local,hora_inicio,hora_fim,motivo,criado_em')
            .gte('data', C.periodo.inicio).lte('data', C.periodo.fim).order('data').range(0, 999),
        ]);
        if (e.error) throw new Error(traduz(e.error));
        if (c.error) throw new Error(traduz(c.error));
        // Se o banco ainda não tem a tabela de fechados (setup.sql antigo), a escala funciona igual.
        return { escalas: e.data, checkins: c.data, bloqueios: b.error ? [] : b.data };
      },
      // p_token só vai quando a coordenação inscreve alguém (o banco antigo não conhece esse campo)
      reservar: (p) => rpc('reservar_turno', { p_data: p.data, p_local: p.local, p_inicio: p.inicio, p_fim: p.fim, p_nome: p.nome, p_matricula: p.matricula, p_pin: p.pin, p_vagas: p.vagas, ...(p.token ? { p_token: p.token } : {}) }),
      editar: (id, pin, p) => rpc('editar_turno', { p_id: id, p_pin: pin, p_data: p.data, p_local: p.local, p_inicio: p.inicio, p_fim: p.fim, p_nome: p.nome, p_vagas: p.vagas }),
      cancelar: (id, pin) => rpc('cancelar_turno', { p_id: id, p_pin: pin }),
      conferirCheckin: (id, pin) => rpc('conferir_checkin', { p_id: id, p_pin: pin }),
      checkin: (id, pin, f) => rpc('registrar_checkin', { p_id: id, p_pin: pin, p_foto: f.foto, p_thumb: f.thumb, p_lat: f.lat ?? null, p_lng: f.lng ?? null, p_precisao: f.precisao ?? null, p_endereco: f.endereco || null }),
      fotoPresenca: (id, cred, mini) => rpc('foto_presenca', { p_escala: id, p_pin: cred.pin || null, p_token: cred.token || null, p_miniatura: !!mini }),
      entrarCoordenacao: (pin) => rpc('entrar_coordenacao', { p_pin: pin }),
      sairCoordenacao: (token) => rpc('sair_coordenacao', { p_token: token }),
      fotosDoDia: (token, data) => rpc('fotos_do_dia', { p_token: token, p_data: data }),
      listaCoordenacao: (token) => rpc('lista_coordenacao', { p_token: token }),
      fecharTurnos: (token, d) => rpc('fechar_turnos', { p_token: token, p_data: d.data, p_local: d.local || null, p_inicio: d.inicio || null, p_fim: d.fim || null, p_motivo: d.motivo || null }),
      reabrirTurnos: (token, id) => rpc('reabrir_turnos', { p_token: token, p_id: id }),
      redefinirPin: (token, id, pin) => rpc('redefinir_pin', { p_token: token, p_escala: id, p_pin: pin }),
      assinar(aoMudar, aoStatus) {
        sb.channel('escala-turismo')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'escalas' }, aoMudar)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'checkins' }, aoMudar)
          .subscribe((st) => aoStatus(st === 'SUBSCRIBED' ? 'on' : ['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(st) ? 'off' : 'conectando'));
        // canal separado: se o banco ainda não tiver a tabela, o "ao vivo" da escala não cai
        sb.channel('escala-fechados')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'bloqueios' }, aoMudar)
          .subscribe();
      },
    };
  }

  /* =====================================================================
     BACK-END 2: modo teste (localStorage) — mesmas regras do banco
     ===================================================================== */
  function apiLocal() {
    const K = 'escala-turismo:teste:v1';
    const ADMIN = '00000000';
    const vazio = () => ({ escalas: [], pins: {}, mats: {}, checkins: [], fotos: {}, sessoes: {}, bloqueios: [] });
    const ler = () => {
      let db; try { db = JSON.parse(localStorage.getItem(K)); } catch (e) { db = null; }
      db = db || vazio();
      for (const k of ['pins', 'mats', 'fotos', 'sessoes']) db[k] = db[k] || {};
      db.bloqueios = db.bloqueios || [];
      return db;
    };
    const gravar = (db) => { try { localStorage.setItem(K, JSON.stringify(db)); return true; } catch (e) { return false; } };
    const err = (m) => ({ ok: false, erro: m });
    const sessao = () => ({ ok: false, codigo: 'sessao', erro: 'O acesso da coordenação expirou. Entre de novo com o PIN da coordenação.' });
    // O PIN é da pessoa: vale o do turno ou o de outro turno da mesma matrícula (fora SURG).
    const papel = (db, id, pin) => {
      if (pin === ADMIN) return 'admin';
      if (!pin) return null;
      if (db.pins[id] === pin) return 'dono';
      const mat = db.mats[id];
      if (/^\d{4}$/.test(pin) && mat && mat !== MATRICULA_SURG && Object.keys(db.mats).some((k) => k !== id && db.mats[k] === mat && db.pins[k] === pin)) return 'dono';
      return null;
    };
    const pinErrado = (pin) => ({ ok: false, codigo: 'pin_errado', erro: /^\d{6,12}$/.test(pin || '') ? 'PIN incorreto.' : /^\d{4}$/.test(pin || '') ? 'PIN incorreto. Confira os 4 números e tente de novo. Esqueceu o PIN? Fale com a coordenação.' : 'O PIN tem 4 números. Confira e tente de novo.' });
    const coordOk = (db, token) => !!(token && db.sessoes[token] && db.sessoes[token] > Date.now());
    const fechadoEm = (db, d, l, i, f) => { const b = db.bloqueios.filter((x) => bloqueioCobre(x, d, l, i, f)).sort(ordemBloqueio)[0]; return b ? (b.motivo || '') : null; };
    const fechadoTurno = (db, e) => fechadoEm(db, e.data, e.local, e.hora_inicio, e.hora_fim);
    const novoId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));
    const sobrepoe = (a, b) => a[0] < b[1] && b[0] < a[1];
    const hashTexto = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16) + ':' + s.length; };
    const ouvintes = [];
    const avisar = () => ouvintes.forEach((f) => f());
    window.addEventListener('storage', (e) => { if (e.key === K) avisar(); });

    // identidade da pessoa de um turno (igual a _identidade no banco)
    const identDe = (mat, pin) => (mat === MATRICULA_SURG ? 'SURG#' + (pin || '?') : mat || null);
    const identTurno = (db, id) => identDe(db.mats[id], db.pins[id]);
    function conflito(db, nome, ident, d, i, f, ignorar) {
      const fx = faixa(d, i, f);
      const e = db.escalas.find((x) => x.id !== ignorar
        && (x.nome.toLowerCase() === nome.toLowerCase() || (ident && identTurno(db, x.id) === ident))
        && sobrepoe(faixa(x.data, x.hora_inicio, x.hora_fim), fx));
      return e ? { ok: false, codigo: 'conflito', erro: `${e.nome} já está escalado(a) nesse horário.`, nome: e.nome, local: e.local, data: e.data, inicio: hm(e.hora_inicio), fim: hm(e.hora_fim) } : null;
    }
    function limiteDias(db, ident, d, ignorar) {
      if (!ident) return null;
      // turno fechado pela coordenação não conta
      const dias = [...new Set(db.escalas.filter((x) => x.id !== ignorar && identTurno(db, x.id) === ident && fechadoTurno(db, x) == null).map((x) => x.data))].sort();
      if (dias.includes(d) || dias.length < MAX_DIAS) return null;
      return { ok: false, codigo: 'limite_dias', erro: `Você já tem turnos em ${dias.length} dias (${dias.map(ddmm).join(', ')}). O limite é de ${MAX_DIAS} dias por pessoa. Para escolher outro dia, cancele ou troque um dos seus turnos.` };
    }
    const ocupadas = (db, d, l, i, f, ign) => db.escalas.filter((x) => x.id !== ign && x.data === d && x.local === l && hm(x.hora_inicio) === i && hm(x.hora_fim) === f).length;
    function validaSlot(p) {
      const nome = limpaNome(p.nome);
      if (nome.length < 3 || nome.length > 80) return err('Digite o nome (pelo menos 3 letras).');
      if (!p.data || !p.local || !p.inicio || !p.fim || p.inicio === p.fim) return err('Horário inválido.');
      return null;
    }
    function checaCheckin(db, e, pp) {
      if (db.checkins.some((c) => c.escala_id === e.id)) return err('A presença deste turno já foi registrada.');
      if (pp === 'admin') return null;
      if (fechadoTurno(db, e) != null) return err('Este turno foi fechado pela coordenação. Não precisa registrar presença.');
      const [a, b] = faixa(e.data, e.hora_inicio, e.hora_fim);
      if (Date.now() < a - ANTEC) return err(`O registro abre às ${horaDe(a - ANTEC)} do dia ${ddmm(isoDeTs(a - ANTEC))}.`);
      if (Date.now() > b) return err('Esse turno já terminou. Para registrar agora, fale com a coordenação.');
      return null;
    }
    const fotoValida = (s, max) => typeof s === 'string' && s.startsWith('data:image/jpeg;base64,/9j/') && s.length <= max;
    const salvar = (db) => { if (!gravar(db)) return err('A memória do modo teste encheu. Use "apagar dados de teste" no aviso amarelo.'); avisar(); return null; };

    return {
      modo: 'teste',
      fotoMax: 720,
      ADMIN,
      limpar() { localStorage.removeItem(K); avisar(); },
      async carregar() {
        const db = ler();
        return { escalas: db.escalas, checkins: db.checkins.map((c) => ({ id: c.id, escala_id: c.escala_id, criado_em: c.criado_em })), bloqueios: db.bloqueios };
      },
      async reservar(p) {
        const db = ler();
        const v = validaSlot(p); if (v) return v;
        let mat = limpaMatricula(p.matricula);
        if (!matriculaValida(mat)) return err(MSG_MATRICULA);
        if (!/^\d{4}$/.test(p.pin || '')) return err('O PIN precisa ter exatamente 4 números.');
        if (faixa(p.data, p.inicio, p.fim)[1] <= Date.now()) return err('Esse horário já terminou.');
        const fech = fechadoEm(db, p.data, p.local, p.inicio, p.fim);
        if (fech != null) return { ok: false, codigo: 'fechado', erro: msgFechado(fech) };
        const nome = limpaNome(p.nome);
        const ids = Object.keys(db.pins);
        // mesmo PIN e mesmo nome com outra matrícula = mesma pessoa: fica na matrícula de antes
        let outra = null;
        if (!ids.some((k) => db.pins[k] === p.pin && db.mats[k] === mat)) {
          const cont = {};
          for (const x of db.escalas) if (db.pins[x.id] === p.pin && db.mats[x.id] && nomeCmp(x.nome) === nomeCmp(nome)) cont[db.mats[x.id]] = (cont[db.mats[x.id]] || 0) + 1;
          outra = Object.keys(cont).sort((a, b) => cont[b] - cont[a])[0] || null;
          if (outra) mat = outra;
        }
        if (ocupadas(db, p.data, p.local, p.inicio, p.fim) >= (p.vagas || 1)) return err('Esse horário acabou de ser preenchido por outra pessoa. Escolha outro.');
        if (mat === MATRICULA_SURG && db.escalas.some((x) => db.mats[x.id] === MATRICULA_SURG && db.pins[x.id] === p.pin && nomeCmp(x.nome) !== nomeCmp(nome))) {
          return { ok: false, codigo: 'pin_repetido', erro: 'Esse PIN já está em uso com outro nome. Se o PIN é seu, escreva o nome igual ao das suas outras inscrições. Se não é, escolha outros 4 números.' };
        }
        if (mat === MATRICULA_SURG && db.escalas.some((x) => db.mats[x.id] === MATRICULA_SURG && db.pins[x.id] !== p.pin && nomeCmp(x.nome) === nomeCmp(nome))) {
          return { ok: false, codigo: 'pin_outro', erro: 'Já existe inscrição da SURG com esse nome e outro PIN. Se é você, use o mesmo PIN da primeira inscrição (esqueceu? a coordenação pode trocar). Se é outra pessoa com o mesmo nome, acrescente um sobrenome.' };
        }
        if (!coordOk(db, p.token) && mat !== MATRICULA_SURG && ids.some((k) => db.mats[k] === mat) && !ids.some((k) => db.mats[k] === mat && db.pins[k] === p.pin)) {
          return { ok: false, codigo: 'pin_outro', erro: 'Essa matrícula já tem turno com outro PIN. Use o mesmo PIN que você criou na primeira inscrição. Esqueceu? A coordenação pode trocar o seu PIN.' };
        }
        const ident = identDe(mat, p.pin);
        const lim = limiteDias(db, ident, p.data); if (lim) return lim;
        const c = conflito(db, nome, ident, p.data, p.inicio, p.fim); if (c) return c;
        if (ids.some((k) => db.pins[k] === p.pin && db.mats[k] !== mat)) {
          return { ok: false, codigo: 'pin_repetido', erro: 'Esse PIN já é usado por outra pessoa. Escolha outros 4 números.' };
        }
        const id = novoId(); const agora = new Date().toISOString();
        db.escalas.push({ id, data: p.data, local: p.local, hora_inicio: p.inicio, hora_fim: p.fim, nome, criado_em: agora, atualizado_em: agora });
        db.pins[id] = p.pin;
        db.mats[id] = mat;
        return salvar(db) || { ok: true, id, matricula: outra };
      },
      async editar(id, pin, p) {
        const db = ler(); const e = db.escalas.find((x) => x.id === id);
        if (!e) return err('Esse turno não existe mais (pode ter sido cancelado).');
        const pp = papel(db, id, pin); if (!pp) return pinErrado(pin);
        if (pp !== 'admin' && db.checkins.some((c) => c.escala_id === id)) return err('Este turno já tem presença registrada. Só a coordenação pode alterar.');
        const v = validaSlot(p); if (v) return v;
        const mudou = p.data !== e.data || p.local !== e.local || p.inicio !== hm(e.hora_inicio) || p.fim !== hm(e.hora_fim);
        if (mudou) {
          const fech = fechadoEm(db, p.data, p.local, p.inicio, p.fim);
          if (fech != null) return { ok: false, codigo: 'fechado', erro: msgFechado(fech) };
          // turno fechado pela coordenação: pode sair dele mesmo perto do horário
          if (pp !== 'admin' && fechadoTurno(db, e) == null && faixa(e.data, e.hora_inicio, e.hora_fim)[0] - PRAZO_TROCA <= Date.now()) return err(msgPrazo('trocar'));
          if (pp !== 'admin' && faixa(p.data, p.inicio, p.fim)[1] <= Date.now()) return err('O novo horário já terminou.');
          if (ocupadas(db, p.data, p.local, p.inicio, p.fim, id) >= (p.vagas || 1)) return err('Esse horário já está preenchido. Escolha outro.');
          if (pp !== 'admin') { const lim = limiteDias(db, identTurno(db, id), p.data, id); if (lim) return lim; }
        }
        const nome = limpaNome(p.nome);
        const c = conflito(db, nome, identTurno(db, id), p.data, p.inicio, p.fim, id); if (c) return c;
        Object.assign(e, { data: p.data, local: p.local, hora_inicio: p.inicio, hora_fim: p.fim, nome, atualizado_em: new Date().toISOString() });
        return salvar(db) || { ok: true, id, papel: pp };
      },
      async cancelar(id, pin) {
        const db = ler(); const e = db.escalas.find((x) => x.id === id);
        if (!e) return err('Esse turno não existe mais.');
        const pp = papel(db, id, pin); if (!pp) return pinErrado(pin);
        if (pp !== 'admin') {
          if (db.checkins.some((c) => c.escala_id === id)) return err('Este turno já tem presença registrada. Só a coordenação pode cancelar.');
          if (fechadoTurno(db, e) == null && faixa(e.data, e.hora_inicio, e.hora_fim)[0] - PRAZO_TROCA <= Date.now()) return err(msgPrazo('cancelar'));
        }
        db.escalas = db.escalas.filter((x) => x.id !== id);
        db.checkins = db.checkins.filter((c) => c.escala_id !== id);
        delete db.pins[id];
        delete db.mats[id];
        delete db.fotos[id];
        return salvar(db) || { ok: true };
      },
      async conferirCheckin(id, pin) {
        const db = ler(); const e = db.escalas.find((x) => x.id === id);
        if (!e) return err('Esse turno não existe mais.');
        const pp = papel(db, id, pin); if (!pp) return pinErrado(pin);
        return checaCheckin(db, e, pp) || { ok: true, papel: pp, nome: e.nome, local: e.local, matricula: db.mats[id] || '', agora: Date.now() };
      },
      async checkin(id, pin, f) {
        const db = ler(); const e = db.escalas.find((x) => x.id === id);
        if (!e) return err('Esse turno não existe mais.');
        const pp = papel(db, id, pin); if (!pp) return pinErrado(pin);
        const ch = checaCheckin(db, e, pp); if (ch) return ch;
        if (!fotoValida(f.foto, 2000000) || !fotoValida(f.thumb, 300000)) return err('Foto inválida. Tire a foto de novo.');
        const h = hashTexto(f.foto);
        if (Object.values(db.fotos).some((x) => x.hash === h)) return err('Essa foto já foi enviada antes. Tire uma foto nova, agora.');
        const agora = new Date().toISOString();
        const ck = { id: novoId(), escala_id: id, criado_em: agora };
        db.checkins.unshift(ck);
        const temGeo = Number.isFinite(f.lat) && Number.isFinite(f.lng);
        db.fotos[id] = { foto: f.foto, thumb: f.thumb, hash: h, criado_em: agora, lat: temGeo ? f.lat : null, lng: temGeo ? f.lng : null, precisao_m: temGeo ? f.precisao ?? null : null, endereco: temGeo ? (f.endereco || null) : null };
        return salvar(db) || { ok: true, id: ck.id, criado_em: agora };
      },
      async fotoPresenca(id, cred, mini) {
        const db = ler(); const e = db.escalas.find((x) => x.id === id);
        if (!e) return err('Esse turno não existe mais.');
        if (!coordOk(db, cred.token)) {
          if (!cred.pin) return cred.token ? sessao() : err('Digite o PIN.');
          if (!papel(db, id, cred.pin)) return pinErrado(cred.pin);
        }
        const f = db.fotos[id];
        if (!f) return err('Esse turno não tem foto de presença.');
        return { ok: true, foto: mini ? f.thumb : f.foto, criado_em: f.criado_em, lat: f.lat ?? null, lng: f.lng ?? null, precisao_m: f.precisao_m ?? null, endereco: f.endereco || null };
      },
      async entrarCoordenacao(pin) {
        if (pin !== ADMIN) return err('PIN da coordenação incorreto.');
        const db = ler(); const token = novoId().replace(/-/g, ''); const expira = Date.now() + 12 * 3600e3;
        db.sessoes[token] = expira;
        return salvar(db) || { ok: true, token, expira_em: new Date(expira).toISOString() };
      },
      async sairCoordenacao(token) { const db = ler(); delete db.sessoes[token]; return salvar(db) || { ok: true }; },
      async fotosDoDia(token, data) {
        const db = ler(); if (!coordOk(db, token)) return sessao();
        const itens = db.escalas.filter((e) => e.data === data && db.fotos[e.id])
          .map((e) => { const f = db.fotos[e.id]; return { escala_id: e.id, thumb: f.thumb, criado_em: f.criado_em, lat: f.lat ?? null, lng: f.lng ?? null, precisao_m: f.precisao_m ?? null, endereco: f.endereco || null }; })
          .sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
        return { ok: true, itens };
      },
      async listaCoordenacao(token) {
        const db = ler(); if (!coordOk(db, token)) return sessao();
        const ck = new Map(db.checkins.map((c) => [c.escala_id, c.criado_em]));
        const linhas = [...db.escalas].sort((a, b) => (a.data + hm(a.hora_inicio) + a.local).localeCompare(b.data + hm(b.hora_inicio) + b.local))
          .map((e) => { const f = db.fotos[e.id] || {}; return { id: e.id, data: e.data, local: e.local, inicio: hm(e.hora_inicio), fim: hm(e.hora_fim), nome: e.nome, matricula: db.mats[e.id] || null, presenca_em: ck.get(e.id) || null, lat: f.lat ?? null, lng: f.lng ?? null, precisao_m: f.precisao_m ?? null, endereco: f.endereco || null }; });
        return { ok: true, linhas };
      },
      async fecharTurnos(token, d) {
        const db = ler(); if (!coordOk(db, token)) return sessao();
        if (!d.data) return err('Escolha o dia.');
        if (!d.inicio !== !d.fim || (d.inicio && d.inicio === d.fim)) return err('Horário inválido.');
        const local = d.local || null, ini = d.inicio || null, fim = d.fim || null;
        const motivo = limpaNome(d.motivo).slice(0, 80) || null;
        let b = db.bloqueios.find((x) => x.data === d.data && (x.local || null) === local && (x.hora_inicio || null) === ini && (x.hora_fim || null) === fim);
        if (b) b.motivo = motivo;
        else { b = { id: novoId(), data: d.data, local, hora_inicio: ini, hora_fim: fim, motivo, criado_em: new Date().toISOString() }; db.bloqueios.push(b); }
        const inscritos = db.escalas.filter((e) => e.data === d.data && (!local || e.local === local) && (!ini || (hm(e.hora_inicio) === ini && hm(e.hora_fim) === fim))).length;
        return salvar(db) || { ok: true, id: b.id, inscritos };
      },
      async reabrirTurnos(token, id) {
        const db = ler(); if (!coordOk(db, token)) return sessao();
        db.bloqueios = db.bloqueios.filter((b) => b.id !== id);
        return salvar(db) || { ok: true };
      },
      async redefinirPin(token, id, pin) {
        const db = ler(); if (!coordOk(db, token)) return sessao();
        if (!/^\d{4}$/.test(pin || '')) return err('O PIN precisa ter exatamente 4 números.');
        const e = db.escalas.find((x) => x.id === id); if (!e) return err('Esse turno não existe mais.');
        const mat = db.mats[id], antigo = db.pins[id];
        // turnos da mesma pessoa: mesma matrícula; na SURG, mesmo PIN ou mesmo nome
        const alvo = db.escalas.filter((x) => x.id === id || (mat && mat !== MATRICULA_SURG && db.mats[x.id] === mat)
          || (mat === MATRICULA_SURG && db.mats[x.id] === MATRICULA_SURG && (db.pins[x.id] === antigo || nomeCmp(x.nome) === nomeCmp(e.nome))));
        const ids = new Set(alvo.map((x) => x.id));
        if (Object.keys(db.pins).some((k) => !ids.has(k) && db.pins[k] === pin)) return { ok: false, codigo: 'pin_repetido', erro: 'Esse PIN já é usado por outra pessoa. Escolha outros 4 números.' };
        for (const k of ids) db.pins[k] = pin;
        const dias = [...new Set(alvo.map((x) => x.data))].sort().map(ddmm).join(', ');
        return salvar(db) || { ok: true, nome: e.nome, turnos: ids.size, dias };
      },
      assinar(aoMudar, aoStatus) { ouvintes.push(aoMudar); aoStatus('teste'); },
    };
  }

  const online = !!(C.supabaseUrl && C.supabaseKey);
  const api = online && window.supabase ? apiSupabase() : apiLocal();

  /* =====================================================================
     ESTADO
     ===================================================================== */
  function lerCoord() {
    try { const x = JSON.parse(localStorage.getItem(KEY_TOKEN)); return x && x.token && x.expira > Date.now() ? x : null; } catch (e) { return null; }
  }
  const ehCoord = () => !!(S.coord && S.coord.expira > Date.now());
  const S = {
    escalas: [], checkins: [], bloqueios: [],
    porId: new Map(), porSlot: new Map(), ckPorEscala: new Map(), bloqPorDia: new Map(),
    dias: diasDoPeriodo(), dia: null, aba: 'escala',
    busca: '',
    meuNome: (() => { try { return localStorage.getItem(KEY_NOME) || ''; } catch (e) { return ''; } })(),
    minhaMatricula: (() => { try { return localStorage.getItem(KEY_MAT) || ''; } catch (e) { return ''; } })(),
    carregado: false, modalId: null,
    coord: lerCoord(),            // { token, expira }: coordenação entrou neste aparelho
    fotosDia: null, fotosItens: [], fotosChave: '', fotosErro: '',
  };

  function indexar() {
    S.escalas = S.escalas.map((e) => ({ ...e, hora_inicio: hm(e.hora_inicio), hora_fim: hm(e.hora_fim) }));
    S.porId = new Map(S.escalas.map((e) => [e.id, e]));
    S.ckPorEscala = new Map(S.checkins.map((c) => [c.escala_id, c]));
    S.porSlot = new Map();
    for (const e of S.escalas) {
      const k = chave(e.data, e.local, e.hora_inicio, e.hora_fim);
      if (!S.porSlot.has(k)) S.porSlot.set(k, []);
      S.porSlot.get(k).push(e);
    }
    for (const lista of S.porSlot.values()) lista.sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)));
    S.bloqPorDia = new Map();
    for (const b of S.bloqueios) {
      if (!S.bloqPorDia.has(b.data)) S.bloqPorDia.set(b.data, []);
      S.bloqPorDia.get(b.data).push(b);
    }
    for (const lista of S.bloqPorDia.values()) lista.sort(ordemBloqueio);
  }

  // Fechamento da coordenação que vale para esse horário (ou null se está aberto)
  const fechamento = (iso, local, ini, fim) => (S.bloqPorDia.get(iso) || []).find((b) => bloqueioCobre(b, iso, local, ini, fim)) || null;
  const bloqueioDoTurno = (e) => fechamento(e.data, e.local, e.hora_inicio, e.hora_fim);
  // Fechamento do dia inteiro (os dois brinquedos, todos os horários), se houver
  const bloqueioDoDia = (iso) => (S.bloqPorDia.get(iso) || []).find((b) => !b.local && !b.hora_inicio) || null;
  const comMotivo = (b) => (b && b.motivo ? ` (${b.motivo})` : '');
  function descBloqueio(b) {
    const quem = b.local ? nomeLocal(b.local) : 'Os dois brinquedos';
    const quando = b.hora_inicio ? `${hm(b.hora_inicio)}–${hm(b.hora_fim)}` : 'o dia todo';
    return `${dataCurta(b.data)} · ${quem} · ${quando}`;
  }

  function locaisVisiveis() {
    const ids = new Set(LOCAIS.map((l) => l.id));
    const extras = [...new Set(S.escalas.map((e) => e.local))].filter((id) => !ids.has(id)).map(localPorId);
    return [...LOCAIS, ...extras];
  }

  function slotsDe(iso, loc) {
    const lista = (loc.desconhecido ? [] : turnosDe(loc, iso)).map((t) => ({
      data: iso, local: loc.id, inicio: t.inicio, fim: t.fim, vagas: loc.vagas,
      ocupantes: S.porSlot.get(chave(iso, loc.id, t.inicio, t.fim)) || [], extra: false,
      fechado: fechamento(iso, loc.id, t.inicio, t.fim),
    }));
    const conhecidas = new Set(lista.map((s) => chave(s.data, s.local, s.inicio, s.fim)));
    const extras = new Map();
    for (const e of S.escalas) {
      if (e.data !== iso || e.local !== loc.id) continue;
      const k = chave(e.data, e.local, e.hora_inicio, e.hora_fim);
      if (conhecidas.has(k)) continue;
      if (!extras.has(k)) extras.set(k, { data: iso, local: loc.id, inicio: e.hora_inicio, fim: e.hora_fim, vagas: 0, ocupantes: [], extra: true, fechado: fechamento(iso, loc.id, e.hora_inicio, e.hora_fim) });
      extras.get(k).ocupantes.push(e);
    }
    return [...lista, ...[...extras.values()].sort((a, b) => a.inicio.localeCompare(b.inicio))];
  }

  // Vagas do dia, sem contar os horários fechados pela coordenação.
  function resumoDia(iso) {
    let vagas = 0, ocupadas = 0, turnos = 0, fechados = 0;
    for (const loc of LOCAIS) for (const s of slotsDe(iso, loc)) {
      if (s.extra) continue;
      turnos++;
      if (s.fechado) { fechados++; continue; }
      vagas += s.vagas;
      ocupadas += Math.min(s.vagas, s.ocupantes.length);
    }
    return { vagas, ocupadas, livres: vagas - ocupadas, fechados, fechado: turnos > 0 && fechados === turnos };
  }

  function statusDe(e) {
    const ck = S.ckPorEscala.get(e.id);
    if (ck) return { cod: 'presente', txt: `No local · ${horaDe(ck.criado_em)}` };
    if (bloqueioDoTurno(e)) return { cod: 'fechado', txt: 'Turno fechado' };
    const [a, b] = faixa(e.data, e.hora_inicio, e.hora_fim);
    const agora = Date.now();
    if (agora < a - ANTEC) return { cod: 'agendado', txt: 'Agendado' };
    if (agora <= b) return { cod: 'aguardando', txt: agora < a ? 'Registro aberto' : 'Aguardando registro', podeRegistrar: true };
    return { cod: 'faltou', txt: 'Sem registro' };
  }
  const noPrazoFinal = (e) => faixa(e.data, e.hora_inicio, e.hora_fim)[0] - PRAZO_TROCA <= Date.now(); // menos de X horas para começar
  const terminou = (iso, ini, fim) => faixa(iso, ini, fim)[1] <= Date.now();
  const ehMeu = (e) => S.meuNome && normaliza(e.nome) === normaliza(S.meuNome);

  function msgErro(r) {
    if (r && r.codigo === 'conflito') {
      return `${r.nome} já está na escala nesse horário: ${nomeLocal(r.local)}, ${dataCurta(r.data)}, ${r.inicio}–${r.fim}.`;
    }
    return (r && r.erro) || 'Não deu certo. Tente de novo.';
  }

  /* =====================================================================
     RENDERIZAÇÃO
     ===================================================================== */
  function render() {
    if (S.aba === 'escala') renderEscala();
    if (S.aba === 'presenca') renderPresenca();
    if (S.aba === 'geral') renderGeral();
    renderAbas();
  }

  function renderAbas() {
    const abertos = S.carregado ? S.escalas.filter((e) => ehMeu(e) && statusDe(e).podeRegistrar).length : 0;
    $('#presenca-cont').textContent = abertos ? String(abertos) : '';
    $('#tab-geral').hidden = !ehCoord();
    const rod = ehCoord()
      ? '<span>Coordenação conectada neste aparelho</span> · <button type="button" class="btn-link" data-sair-coord>Sair</button>'
      : '<button type="button" class="btn-link" data-coord>Área restrita da coordenação</button>';
    const el = $('#rodape');
    if (el.dataset.html !== rod) { el.innerHTML = rod; el.dataset.html = rod; }
  }

  /* ---------- aba Escala ---------- */
  function renderEscala() {
    renderDias();
    renderMeus();
    const iso = S.dia;
    const cab = $('#dia-cab');
    const box = $('#locais');
    if (!iso) {
      cab.innerHTML = '';
      box.innerHTML = '<p class="vazio-msg">Nenhum dia configurado. Confira o período em config.js.</p>';
      return;
    }
    const r = resumoDia(iso);
    const bDia = bloqueioDoDia(iso);
    const situacao = r.fechado
      ? `<strong class="dia-fechado-txt">${ICO_CADEADO}Dia fechado pela coordenação${esc(comMotivo(bDia))}</strong>`
      : `${r.ocupadas} de ${r.vagas} vagas preenchidas${r.livres ? ` · <strong>${r.livres} livre${r.livres > 1 ? 's' : ''}</strong>` : ' · dia completo'}${r.fechados ? ` · ${r.fechados} turno${r.fechados > 1 ? 's fechados' : ' fechado'}` : ''}`;
    cab.innerHTML = `
      <div>
        <h2>${esc(dataLonga(iso))}${iso === hojeIso() ? ' · hoje' : ''}</h2>
        <p>${situacao}</p>
      </div>
      <div class="dia-cab-acoes">
        ${ehCoord() ? `<button type="button" class="btn btn-sec btn-sm" data-bloquear="${iso}">${ICO_CADEADO}<span>Fechar dia ou turno</span></button>` : ''}
        <button type="button" class="btn btn-sec btn-sm" data-compartilhar>Enviar escala do dia</button>
      </div>`;

    if (!S.carregado) { box.innerHTML = '<p class="vazio-msg">Carregando a escala…</p>'; return; }

    box.innerHTML = locaisVisiveis().map((loc) => {
      const slots = slotsDe(iso, loc);
      if (loc.desconhecido && !slots.length) return '';
      const abertos = slots.filter((s) => !s.extra && !s.fechado);
      const tot = abertos.reduce((n, s) => n + s.vagas, 0);
      const oc = abertos.reduce((n, s) => n + Math.min(s.vagas, s.ocupantes.length), 0);
      const todoFechado = slots.length > 0 && slots.every((s) => s.fechado);
      return `
        <article class="local${todoFechado ? ' local-fechado' : ''}" style="--cor:${esc(loc.cor)}">
          <header class="local-cab">
            <span class="local-ico">${iconeDe(loc)}</span>
            <h3>${esc(loc.nome)}</h3>
            ${todoFechado ? '<span class="local-cont">fechado</span>' : tot ? `<span class="local-cont">${oc}/${tot}</span>` : ''}
          </header>
          <ul class="turnos">${slots.map((s) => linhasDoSlot(s, loc)).join('')}</ul>
        </article>`;
    }).join('');
  }

  function linhasDoSlot(s, loc) {
    const out = [];
    const hora = `${s.inicio}–${s.fim}`;
    if (s.fechado) {
      // Horário fechado pela coordenação: sem vagas livres; quem já estava inscrito continua listado.
      out.push(`
        <li class="turno turno-fechado">
          <div class="turno-main">
            <span class="turno-hora">${hora}</span>
            <span class="turno-quem">
              <span class="turno-nome">Fechado pela coordenação</span>
              ${s.fechado.motivo ? `<span class="turno-motivo">${esc(s.fechado.motivo)}</span>` : ''}
            </span>
            <span class="turno-acao turno-cadeado">${ICO_CADEADO}</span>
          </div>
        </li>`);
    }
    for (const e of s.ocupantes) {
      const st = statusDe(e);
      out.push(`
        <li class="turno ocupado st-${st.cod}${ehMeu(e) ? ' meu' : ''}${s.extra ? ' turno-outro' : ''}">
          <button type="button" class="turno-main" data-abrir="${esc(e.id)}" aria-label="${esc(`${hora}, ${e.nome}, ${st.txt}. Ver detalhes`)}">
            <span class="turno-hora">${hora}</span>
            <span class="turno-quem">
              <span class="turno-nome">${esc(e.nome)}</span>
              <span class="chip chip-${st.cod}">${esc(st.txt)}</span>
            </span>
            <span class="turno-acao" aria-hidden="true">›</span>
          </button>
          ${st.podeRegistrar ? `<div class="turno-extra"><button type="button" class="btn btn-ok" data-checkin="${esc(e.id)}">${ICO_CAMERA}<span>Estou no local · tirar foto</span></button></div>` : ''}
        </li>`);
    }
    if (s.fechado) return out.join('');
    for (let i = s.ocupantes.length; i < s.vagas; i++) {
      const passou = terminou(s.data, s.inicio, s.fim);
      out.push(`
        <li class="turno livre">
          <button type="button" class="turno-main" data-reservar="${esc(chave(s.data, s.local, s.inicio, s.fim))}" ${passou ? 'disabled' : ''}
            aria-label="${esc(`${loc.nome}, ${hora}, ${passou ? 'encerrado' : 'livre. Escolher este horário'}`)}">
            <span class="turno-hora">${hora}</span>
            <span class="turno-quem"><span class="turno-nome">${passou ? 'Não preenchido' : 'Livre'}</span></span>
            <span class="turno-acao">${passou ? '' : 'Escolher'}</span>
          </button>
        </li>`);
    }
    return out.join('');
  }

  function renderDias() {
    const hoje = hojeIso();
    $('#dias').innerHTML = S.dias.map((iso) => {
      const d = dUTC(iso);
      const r = S.carregado ? resumoDia(iso) : null;
      const cls = !r ? '' : r.fechado ? 'bloq' : r.livres === 0 ? 'cheio' : r.ocupadas === 0 ? 'vazio' : 'parcial';
      const info = !r ? '…' : r.fechado ? 'fechado' : r.livres === 0 ? 'completo' : `${r.livres} livre${r.livres > 1 ? 's' : ''}`;
      const sel = iso === S.dia;
      return `
        <button type="button" class="dia ${cls}${sel ? ' sel' : ''}${iso === hoje ? ' hoje' : ''}${iso < hoje ? ' passado' : ''}"
          data-dia="${iso}" aria-pressed="${sel}" aria-label="${esc(`${dataLonga(iso)}, ${info}`)}">
          <span class="dia-sem">${iso === hoje ? 'hoje' : SEM[d.getUTCDay()]}</span>
          <span class="dia-num">${pad(d.getUTCDate())}</span>
          <span class="dia-mes">${MES_C[d.getUTCMonth()]}</span>
          <span class="dia-info">${info}</span>
        </button>`;
    }).join('');
  }

  function centralizarDia() {
    const cont = $('#dias');
    const el = cont.querySelector('.dia.sel');
    if (!el) return;
    const r = el.getBoundingClientRect(), cr = cont.getBoundingClientRect();
    cont.scrollLeft += (r.left + r.width / 2) - (cr.left + cr.width / 2);
  }

  function renderMeus() {
    const box = $('#meus');
    if (!S.meuNome || !S.carregado) { box.hidden = true; return; }
    const agora = Date.now();
    const meus = S.escalas
      .filter((e) => ehMeu(e) && faixa(e.data, e.hora_inicio, e.hora_fim)[1] > agora)
      .sort((a, b) => (a.data + a.hora_inicio).localeCompare(b.data + b.hora_inicio));
    box.hidden = false;
    box.innerHTML = `
      <div class="meus-cab">
        <h2>Seus próximos turnos · ${esc(S.meuNome)}</h2>
        <button type="button" class="btn-link" data-esquecer>não é você?</button>
      </div>
      ${meus.length ? `<ul>${meus.slice(0, 8).map((e) => {
        const loc = localPorId(e.local);
        const fech = bloqueioDoTurno(e);
        return `<li><button type="button" class="${fech ? 'meu-fechado' : ''}" style="--cor:${esc(loc.cor)}" data-ir-dia="${e.data}"><span>${esc(dataCurta(e.data))} · ${esc(loc.nome)} · ${e.hora_inicio}–${e.hora_fim}${fech ? ' · <strong>fechado</strong>' : ''}</span></button></li>`;
      }).join('')}</ul>${meus.length > 8 ? `<p class="nota">e mais ${meus.length - 8}.</p>` : ''}`
        : '<p class="nota">Nenhum turno futuro nesse nome. Escolha um horário livre abaixo.</p>'}`;
  }

  /* ---------- aba Visão geral ---------- */
  function renderGeral() {
    const tab = $('#tabela');
    if (!ehCoord()) { tab.innerHTML = ''; $('#geral-resumo').innerHTML = ''; $('#fotos-grade').innerHTML = ''; $('#fechamentos-lista').innerHTML = ''; fotosHtml = ''; return; }
    renderFechamentos();
    const locs = LOCAIS;
    const cols = locs.flatMap((loc) => turnosDe(loc).map((t) => ({ loc, t })));
    const busca = normaliza(S.busca);
    const hoje = hojeIso();
    let vagas = 0, preench = 0, presencas = 0, achados = 0;

    const linhas = S.dias.map((iso) => {
      const tds = cols.map(({ loc, t }) => {
        const ocup = S.porSlot.get(chave(iso, loc.id, t.inicio, t.fim)) || [];
        const abre = turnosDe(loc, iso).some((x) => x.inicio === t.inicio && x.fim === t.fim);
        if (!abre && !ocup.length) return '<td class="fechado"><span class="cel-fechado" title="Sem turno nesse horário">—</span></td>';
        const bloq = fechamento(iso, loc.id, t.inicio, t.fim);
        vagas += abre && !bloq ? loc.vagas : 0;
        preench += abre && !bloq ? Math.min(loc.vagas, ocup.length) : 0;
        const pessoas = ocup.map((e) => {
          const st = statusDe(e);
          if (st.cod === 'presente') presencas++;
          const achou = busca && normaliza(e.nome).includes(busca);
          if (achou) achados++;
          return `<button type="button" class="cel-pessoa st-${st.cod}${achou ? ' achado' : ''}" data-abrir="${esc(e.id)}" title="${esc(st.txt)}">${esc(e.nome)}</button>`;
        });
        if (bloq) {
          return `<td class="bloq"><span class="cel-bloq" title="${esc(`Fechado pela coordenação${comMotivo(bloq)}`)}">${ICO_CADEADO}fechado${bloq.motivo ? ` · ${esc(bloq.motivo)}` : ''}</span>${pessoas.join('')}</td>`;
        }
        const passou = terminou(iso, t.inicio, t.fim);
        for (let i = ocup.length; abre && i < loc.vagas; i++) {
          pessoas.push(`<button type="button" class="cel-livre" data-reservar="${esc(chave(iso, loc.id, t.inicio, t.fim))}" ${passou ? 'disabled' : ''}>${passou ? '—' : 'livre'}</button>`);
        }
        return `<td>${pessoas.join('')}</td>`;
      }).join('');
      return `<tr class="${iso === hoje ? 'hoje' : ''}"><th scope="row">${esc(dataCurta(iso))}</th>${tds}</tr>`;
    }).join('');

    tab.classList.toggle('filtrando', !!busca);
    tab.innerHTML = `
      <caption class="print-titulo">${esc(C.titulo || 'Escala')} · ${ddmmaaaa(C.periodo.inicio)} a ${ddmmaaaa(C.periodo.fim)}</caption>
      <thead>
        <tr><th rowspan="2">Dia</th>${locs.map((loc) => `<th class="loc" colspan="${turnosDe(loc).length}" style="--cor:${esc(loc.cor)}">${esc(loc.nome)}</th>`).join('')}</tr>
        <tr>${cols.map(({ t }) => `<th>${t.inicio}–${t.fim}</th>`).join('')}</tr>
      </thead>
      <tbody>${linhas}</tbody>`;

    $('#geral-resumo').innerHTML = `
      <span>Vagas no período: <strong>${vagas}</strong></span>
      <span>Preenchidas: <strong>${preench}</strong></span>
      <span>Livres: <strong>${vagas - preench}</strong></span>
      <span>Presenças registradas: <strong>${presencas}</strong></span>
      ${busca ? `<span>“${esc(S.busca.trim())}”: <strong>${achados}</strong> turno${achados === 1 ? '' : 's'}</span>` : ''}`;
    renderFotosCoord();
  }

  /* ---------- dias e turnos fechados (só coordenação) ---------- */
  function renderFechamentos() {
    const box = $('#fechamentos-lista');
    const lista = [...S.bloqueios].sort((a, b) => a.data.localeCompare(b.data) || ordemBloqueio(a, b)
      || String(a.local || '').localeCompare(String(b.local || '')) || String(a.hora_inicio || '').localeCompare(String(b.hora_inicio || '')));
    const html = !lista.length
      ? '<p class="nota fech-vazio">Nenhum dia ou turno fechado. Quando um brinquedo não for funcionar, toque em <strong>Fechar dia ou turno</strong>.</p>'
      : `<ul class="fech-lista">${lista.map((b) => {
          const n = S.escalas.filter((e) => bloqueioCobre(b, e.data, e.local, e.hora_inicio, e.hora_fim)).length;
          return `
            <li>
              <span class="fech-txt">
                <strong>${esc(descBloqueio(b))}</strong>
                <span class="fech-det">${b.motivo ? `${esc(b.motivo)} · ` : ''}${n ? `${n} pessoa${n > 1 ? 's' : ''} inscrita${n > 1 ? 's' : ''}` : 'ninguém inscrito'}</span>
              </span>
              <button type="button" class="btn btn-sec btn-sm" data-reabrir="${esc(b.id)}">Reabrir</button>
            </li>`;
        }).join('')}</ul>`;
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  }

  /* ---------- aba No local (registrar presença) ---------- */
  function turnosDePresenca() {
    const hoje = hojeIso(); const agora = Date.now();
    return S.escalas.filter((e) => {
      const [a, b] = faixa(e.data, e.hora_inicio, e.hora_fim);
      return e.data === hoje || (agora >= a - ANTEC && agora <= b);
    }).sort((x, y) => (ehMeu(y) ? 1 : 0) - (ehMeu(x) ? 1 : 0)
      || (x.data + x.hora_inicio).localeCompare(y.data + y.hora_inicio)
      || nomeLocal(x.local).localeCompare(nomeLocal(y.local))
      || x.nome.localeCompare(y.nome));
  }

  function renderPresenca() {
    const box = $('#presenca');
    const intro = `
      <div class="pres-intro">
        <span class="pres-ico" aria-hidden="true">${ICO_CAMERA}</span>
        <div>
          <h2>Registrar presença</h2>
          <p>Quando chegar no brinquedo, toque em <strong>Tirar foto</strong> ao lado do seu nome. A foto é tirada na hora, com seu nome, matrícula, local, data e hora. Só a coordenação vê.</p>
          <button type="button" class="btn btn-sec btn-sm pres-treino" data-treino>${ICO_CAMERA}<span>Testar a câmera agora</span></button>
          <p class="nota">O teste não envia nada. Bom para treinar antes do seu dia.</p>
        </div>
      </div>`;
    if (!S.carregado) { box.innerHTML = intro + '<p class="vazio-msg">Carregando…</p>'; return; }
    const hoje = hojeIso();
    const lista = turnosDePresenca();
    if (!lista.length) {
      const agora = Date.now();
      const prox = S.meuNome ? S.escalas.filter((e) => ehMeu(e) && faixa(e.data, e.hora_inicio, e.hora_fim)[1] > agora)
        .sort((a, b) => (a.data + a.hora_inicio).localeCompare(b.data + b.hora_inicio))[0] : null;
      box.innerHTML = `${intro}
        <div class="vazio-msg pres-vazio">
          <strong>Hoje não tem turno na escala.</strong>
          ${prox ? `<span>Seu próximo turno: <strong>${esc(dataCurta(prox.data))} · ${esc(nomeLocal(prox.local))} · ${prox.hora_inicio}–${prox.hora_fim}</strong>.</span>` : ''}
          <span>O botão para tirar a foto aparece aqui no dia do turno, 1 hora antes de começar.</span>
        </div>`;
      return;
    }
    box.innerHTML = `${intro}
      <h3 class="pres-dia">Hoje · ${esc(dataLonga(hoje))}</h3>
      <ul class="pres-lista">${lista.map((e) => {
        const loc = localPorId(e.local);
        const st = statusDe(e);
        const meu = ehMeu(e);
        let acao;
        if (st.cod === 'presente') acao = `<span class="chip chip-presente">${esc(st.txt)}</span>${meu ? `<button type="button" class="btn-link pres-ver" data-ver-foto="${esc(e.id)}">Ver minha foto</button>` : ''}`;
        else if (st.cod === 'fechado') acao = '<span class="chip chip-fechado">Turno fechado</span>';
        else if (st.podeRegistrar) acao = `<button type="button" class="btn btn-ok btn-camera" data-checkin="${esc(e.id)}" aria-label="${esc(`Tirar foto de presença: ${e.nome}, ${loc.nome}, ${e.hora_inicio} às ${e.hora_fim}`)}">${ICO_CAMERA}<span>Tirar foto</span></button>`;
        else if (st.cod === 'agendado') acao = `<span class="pres-abre">Abre às ${horaDe(faixa(e.data, e.hora_inicio, e.hora_fim)[0] - ANTEC)}</span>`;
        else acao = '<span class="chip chip-faltou">Sem registro</span>';
        return `
          <li class="pres-item${meu ? ' meu' : ''}" style="--cor:${esc(loc.cor)}">
            <div class="pres-info">
              <span class="pres-hora">${e.hora_inicio}–${e.hora_fim}${e.data !== hoje ? ` · ${esc(dataCurta(e.data))}` : ''}</span>
              <strong class="pres-nome">${esc(e.nome)}${meu ? ' <span class="voce">você</span>' : ''}</strong>
              <span class="tag" style="--cor:${esc(loc.cor)}">${esc(loc.nome)}</span>
            </div>
            <div class="pres-acao">${acao}</div>
          </li>`;
      }).join('')}</ul>
      <p class="nota">Seu nome não aparece? Confira na aba Escala se o seu turno está marcado para hoje.</p>`;
  }

  /* ---------- fotos de presença (só coordenação) ---------- */
  let fotosReq = 0;
  let fotosHtml = '';
  function idsComFotoNoDia(iso) {
    return S.escalas.filter((e) => e.data === iso && S.ckPorEscala.get(e.id)).map((e) => e.id).sort();
  }
  async function carregarFotosDia() {
    if (!ehCoord() || !S.fotosDia) return;
    const ids = idsComFotoNoDia(S.fotosDia);
    const chaveAtual = S.fotosDia + '|' + ids.join(',');
    if (S.fotosChave === chaveAtual) return;
    S.fotosChave = chaveAtual;
    if (!ids.length) { S.fotosItens = []; S.fotosErro = ''; return; }
    const req = ++fotosReq;
    const r = await api.fotosDoDia(S.coord.token, S.fotosDia);
    if (req !== fotosReq) return;
    if (!r || !r.ok) {
      if (r && r.codigo === 'sessao') return sairCoordenacao('expirou');
      S.fotosErro = msgErro(r); S.fotosChave = '';
    } else {
      S.fotosItens = r.itens || []; S.fotosErro = '';
    }
    renderFotosCoord();
  }
  function renderFotosCoord() {
    const sel = $('#fotos-dia');
    const hoje = hojeIso();
    if (!S.fotosDia) S.fotosDia = S.dias.includes(hoje) ? hoje : (S.dia || S.dias[0] || hoje);
    const opcoes = S.dias.map((d) => `<option value="${d}"${d === S.fotosDia ? ' selected' : ''}>${esc(dataCurta(d))}${d === hoje ? ' (hoje)' : ''}</option>`).join('');
    if (sel.dataset.html !== opcoes) { sel.innerHTML = opcoes; sel.dataset.html = opcoes; }
    const grade = $('#fotos-grade');
    const doDia = S.escalas.filter((e) => e.data === S.fotosDia && S.ckPorEscala.get(e.id))
      .sort((a, b) => String(S.ckPorEscala.get(b.id).criado_em).localeCompare(String(S.ckPorEscala.get(a.id).criado_em)));
    const thumbs = new Map((S.fotosItens || []).map((x) => [x.escala_id, x]));
    const html = !doDia.length ? '<p class="vazio-msg">Nenhuma presença registrada nesse dia ainda.</p>'
      : doDia.map((e) => {
        const loc = localPorId(e.local); const ck = S.ckPorEscala.get(e.id); const t = thumbs.get(e.id);
        return `
          <button type="button" class="foto-card" data-foto-coord="${esc(e.id)}">
            ${t ? `<img src="${esc(t.thumb)}" alt="${esc(`Foto de presença de ${e.nome}`)}" width="360" height="270">`
              : `<span class="foto-carregando">${S.fotosErro ? esc(S.fotosErro) : 'Carregando foto…'}</span>`}
            <span class="foto-info">
              <strong>${esc(e.nome)}</strong>
              <span class="tag" style="--cor:${esc(loc.cor)}">${esc(loc.nome)}</span>
              <span class="quando">Turno ${e.hora_inicio}–${e.hora_fim}</span>
              <span class="hora-reg">Registrado às ${horaDe(ck.criado_em)}</span>
              ${t ? (() => { const st = situacaoLocal(t.lat, t.lng, t.precisao_m); return `<span class="loc-status ${!st.tem ? 'sem' : st.dentro === false ? 'fora' : 'ok'}">${esc(textoSituacao(st, true))}</span>${t.endereco ? `<span class="loc-detalhe">${esc(t.endereco)}</span>` : ''}`; })() : ''}
            </span>
          </button>`;
      }).join('');
    if (html !== fotosHtml) { grade.innerHTML = html; fotosHtml = html; }
    carregarFotosDia();
  }

  /* =====================================================================
     MODAIS
     ===================================================================== */
  const modal = $('#modal');
  const corpo = $('#modal-corpo');
  let limparModal = null;

  function abrirModal(html, montar, id = null) {
    if (limparModal) { limparModal(); limparModal = null; }
    corpo.innerHTML = html;
    S.modalId = id;
    if (!modal.open) modal.showModal();
    if (montar) limparModal = montar(corpo) || null;
    if (window.matchMedia('(hover: hover)').matches) { // no celular não abre o teclado sozinho
      const foco = [...corpo.querySelectorAll('input:not([type=file])')].find((i) => !i.value) || corpo.querySelector('.btn-pri, .btn-ok');
      if (foco) foco.focus();
    }
  }
  function fecharModal() { if (modal.open) modal.close(); }
  modal.addEventListener('close', () => {
    if (modal.open) return; // outro conteúdo já foi aberto antes deste aviso chegar
    if (limparModal) { limparModal(); limparModal = null; }
    S.modalId = null; corpo.innerHTML = '';
  });
  modal.addEventListener('click', (ev) => {
    if (ev.target === modal) return fecharModal(); // clique fora
    const v = ev.target.closest('[data-ver-pin]');
    if (v) { // mostrar / esconder os números do PIN
      const inp = v.parentElement.querySelector('input');
      const mostrando = !inp.classList.toggle('pin-oculto');
      v.textContent = mostrando ? 'Esconder' : 'Mostrar';
      v.setAttribute('aria-pressed', String(mostrando));
      inp.focus();
      return;
    }
    const b = ev.target.closest('[data-fechar]');
    if (b) fecharModal();
  });
  // Campos de PIN: só números, até o tamanho do campo
  modal.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.name !== 'pin') return;
    const v = t.value.replace(/\D/g, '').slice(0, t.maxLength > 0 ? t.maxLength : 12);
    if (v !== t.value) t.value = v;
  });

  const resumoHtml = (loc, iso, ini, fim) =>
    `<p class="modal-resumo"><span class="tag" style="--cor:${esc(loc.cor)}">${esc(loc.nome)}</span><span>${esc(dataLonga(iso))} · <strong>${hm(ini)}–${hm(fim)}</strong></span></p>`;

  // Campo de PIN escondido (bolinhas), com botão para mostrar os números.
  // É um campo de texto (não de senha) para o celular não oferecer senha salva de outra pessoa.
  const campoPin = (rotulo, ajuda) => `
    <div class="campo campo-pin">
      <label for="campo-pin">${rotulo}</label>
      <div class="pin-linha">
        <input id="campo-pin" name="pin" type="text" class="pin-oculto" inputmode="numeric" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" maxlength="12" required placeholder="••••">
        <button type="button" class="pin-ver" data-ver-pin aria-pressed="false" aria-controls="campo-pin">Mostrar</button>
      </div>
      ${ajuda ? `<small>${ajuda}</small>` : ''}
    </div>`;

  // Mensagem de PIN errado com a conferência do turno (às vezes a pessoa tocou no nome de outra)
  function msgPin(r, e) {
    const m = msgErro(r);
    if (!r || r.codigo !== 'pin_errado' || !e) return m;
    const outro = S.meuNome && normaliza(S.meuNome) !== normaliza(e.nome)
      ? ` Neste celular está salvo o nome ${S.meuNome}: confira se tocou no turno certo.` : '';
    return `${m} Este turno é de ${e.nome}.${outro}`;
  }

  function erroNoForm(form, msg) {
    const el = form.querySelector('.erro-msg');
    el.textContent = msg; el.hidden = !msg;
    if (msg) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function ocupado(btn, texto) {
    if (!btn.dataset.txt) btn.dataset.txt = btn.innerHTML;
    if (texto) { btn.disabled = true; btn.innerHTML = `<span class="gira" aria-hidden="true"></span>${esc(texto)}`; }
    else { btn.disabled = false; btn.innerHTML = btn.dataset.txt; }
  }
  function lembrarNome(nome, matricula) {
    S.meuNome = limpaNome(nome);
    try { localStorage.setItem(KEY_NOME, S.meuNome); } catch (e) { /* sem armazenamento */ }
    if (matricula) {
      S.minhaMatricula = limpaMatricula(matricula);
      try { localStorage.setItem(KEY_MAT, S.minhaMatricula); } catch (e) { /* sem armazenamento */ }
    }
  }

  /* ---------- escolher horário ---------- */
  function modalReservar(k) {
    const [data, local, ini, fim] = k.split('|');
    const loc = localPorId(local);
    abrirModal(`
      <form novalidate>
        <h2 id="modal-titulo">Escolher este horário</h2>
        ${resumoHtml(loc, data, ini, fim)}
        <div class="erro-msg" hidden></div>
        <label class="campo">Seu nome
          <input name="nome" autocomplete="name" required minlength="3" maxlength="80" placeholder="Nome e sobrenome" value="${esc(S.meuNome)}">
        </label>
        <label class="campo">Número de matrícula
          <input name="matricula" autocomplete="off" autocapitalize="characters" required maxlength="24" placeholder="Só os números da matrícula" value="${esc(S.minhaMatricula)}">
          <small>Só os números. Quem é da SURG (sem matrícula da Prefeitura) digita <strong>SURG</strong>. Cada pessoa pode escolher turnos em até ${MAX_DIAS} dia${MAX_DIAS > 1 ? 's' : ''}.</small>
        </label>
        <p class="ajuda aviso-surg"${S.minhaMatricula === MATRICULA_SURG ? '' : ' hidden'}>SURG: use sempre o mesmo PIN e o mesmo nome. É o PIN que identifica você.</p>
        <label class="campo campo-pin">PIN de 4 números
          <input name="pin" type="text" inputmode="numeric" maxlength="4" autocomplete="off" autocorrect="off" spellcheck="false" required placeholder="0000">
          <small><strong>Já tem turno?</strong> Use o mesmo PIN de antes. <strong>Primeira vez?</strong> Crie 4 números fáceis de lembrar.</small>
        </label>
        <p class="ajuda">O PIN é pedido para registrar presença, trocar e cancelar. Cada pessoa tem um PIN só, diferente do das outras: se alguém já usa esses números, o site pede outros.${ehCoord() ? ' <strong>Coordenação:</strong> se a pessoa já tem PIN e você não sabe, pode criar outro; o antigo continua valendo.' : ''}</p>
        <p class="ajuda"><strong>Trocar ou cancelar: só até ${PRAZO_H} horas antes do turno.</strong> Depois disso, fale com a coordenação.</p>
        <div class="modal-acoes">
          <button type="button" class="btn btn-sec" data-fechar>Voltar</button>
          <button type="submit" class="btn btn-pri">Confirmar horário</button>
        </div>
      </form>`, (el) => {
      const form = el.querySelector('form');
      const avisoSurg = el.querySelector('.aviso-surg');
      form.matricula.addEventListener('input', () => { avisoSurg.hidden = limpaMatricula(form.matricula.value) !== MATRICULA_SURG; });
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const nome = limpaNome(form.nome.value);
        const pin = form.pin.value.trim();
        const matricula = limpaMatricula(form.matricula.value);
        if (nome.length < 3) return erroNoForm(form, 'Digite seu nome (pelo menos 3 letras).');
        if (!matriculaValida(matricula)) return erroNoForm(form, MSG_MATRICULA);
        if (!/^\d{4}$/.test(pin)) return erroNoForm(form, 'O PIN precisa ter exatamente 4 números.');
        erroNoForm(form, '');
        const btn = form.querySelector('[type=submit]');
        ocupado(btn, 'Salvando…');
        const coord = ehCoord();
        const r = await api.reservar({ data, local, inicio: ini, fim, nome, matricula, pin, vagas: loc.vagas, token: coord ? S.coord.token : null });
        ocupado(btn, null);
        if (!r || !r.ok) { erroNoForm(form, msgErro(r)); await recarregar(); return; }
        if (!coord) lembrarNome(nome, r.matricula || matricula); // a coordenação inscreve outras pessoas
        modalPronto({ loc, data, ini, fim, nome, pin, matricula: r.matricula, coord });
        await recarregar();
      });
    });
  }

  // Depois de escolher: mostra o PIN em destaque, para a pessoa anotar.
  function modalPronto(x) {
    abrirModal(`
      <div class="pronto">
        <h2 id="modal-titulo">${x.coord ? 'Pronto! Inscrição feita.' : 'Pronto! O horário é seu.'}</h2>
        ${resumoHtml(x.loc, x.data, x.ini, x.fim)}
        <p class="checkin-nome">${esc(x.nome)}</p>
        <div class="pin-grande" aria-label="${esc(`PIN ${x.pin.split('').join(' ')}`)}">
          <span>${x.coord ? 'PIN da pessoa' : 'Seu PIN'}</span>
          <strong>${x.pin.split('').map((d) => `<span>${esc(d)}</span>`).join('')}</strong>
        </div>
        <p class="ajuda">${x.coord ? 'Passe esse PIN para a pessoa. Ela usa o mesmo PIN em todos os turnos dela.'
          : '<strong>Anote ou tire um print desta tela.</strong> O PIN é pedido para registrar presença, trocar ou cancelar. Use o mesmo PIN em todos os seus turnos.'}</p>
        ${x.matricula ? `<p class="nota">Este turno ficou junto com os outros ${x.coord ? 'da pessoa' : 'seus'}, na matrícula ${esc(x.matricula)}, usada nas inscrições anteriores.</p>` : ''}
        <div class="modal-acoes"><button type="button" class="btn btn-pri" data-fechar>Entendi</button></div>
      </div>`);
  }

  /* ---------- detalhes do turno ---------- */
  function modalDetalhe(id) {
    const e = S.porId.get(id);
    if (!e) return toast('Esse turno não existe mais.', true);
    const loc = localPorId(e.local);
    const st = statusDe(e);
    const ck = S.ckPorEscala.get(id);
    const bloq = bloqueioDoTurno(e);
    const travado = ck || (noPrazoFinal(e) && !bloq);
    const nota = ck ? 'Presença já registrada: troca e cancelamento só com a coordenação.'
      : bloq ? 'Turno fechado: dá para trocar ou cancelar a qualquer momento.'
      : travado ? `Faltam menos de ${PRAZO_H} horas para este turno: troca e cancelamento só com a coordenação.`
      : `Dá para trocar ou cancelar até ${PRAZO_H} horas antes do turno.`;
    abrirModal(`<div class="detalhe">
      <h2 id="modal-titulo">${esc(e.nome)}</h2>
      ${resumoHtml(loc, e.data, e.hora_inicio, e.hora_fim)}
      <p><span class="chip chip-${st.cod}">${esc(st.txt)}</span></p>
      ${ck ? `<p class="registro-ok">Presença registrada às <strong>${horaDe(ck.criado_em)}</strong> de ${ddmm(isoDeTs(ck.criado_em))}, com foto.</p>` : ''}
      ${bloq && !ck ? `<p class="aviso-fechado">${ICO_CADEADO}<span>A coordenação fechou este turno${esc(comMotivo(bloq))}: o brinquedo não vai funcionar nesse horário. Você pode cancelar ou trocar por outro horário.</span></p>` : ''}
      <div class="acoes-col">
        ${st.podeRegistrar ? `<button type="button" class="btn btn-ok" data-ir="checkin">${ICO_CAMERA}<span>Estou no local · tirar foto</span></button>` : ''}
        ${ck ? '<button type="button" class="btn btn-sec" data-ir="foto">Ver foto de presença</button>' : ''}
        <div class="acoes-lin">
          <button type="button" class="btn btn-sec" data-ir="editar">${bloq ? 'Trocar' : 'Editar'}</button>
          <button type="button" class="btn btn-perigo" data-ir="cancelar">Cancelar turno</button>
        </div>
        <p class="nota">${nota}</p>
        ${ehCoord() ? '<button type="button" class="btn btn-sec" data-ir="pin">Trocar o PIN desta pessoa (coordenação)</button>' : ''}
        <button type="button" class="btn btn-sec" data-fechar>Fechar</button>
      </div></div>`, (el) => {
      el.querySelector('.detalhe').addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-ir]');
        if (!b) return;
        if (b.dataset.ir === 'checkin') modalCheckin(id);
        if (b.dataset.ir === 'foto') modalVerFoto(id);
        if (b.dataset.ir === 'editar') modalEditar(id);
        if (b.dataset.ir === 'cancelar') modalCancelar(id);
        if (b.dataset.ir === 'pin') modalTrocarPin(id);
      });
    }, id);
  }

  /* ---------- coordenação: trocar o PIN de quem esqueceu ---------- */
  function modalTrocarPin(id) {
    const e = S.porId.get(id);
    if (!e) return toast('Esse turno não existe mais.', true);
    if (!ehCoord()) return modalCoordenacao();
    const sorteia = () => String(Math.floor(Math.random() * 10000)).padStart(4, '0');
    abrirModal(`
      <form novalidate>
        <h2 id="modal-titulo">Trocar o PIN de ${esc(e.nome)}</h2>
        <p class="ajuda" style="margin-top:0">Para quem esqueceu o PIN. O PIN novo vale para <strong>todos os turnos</strong> dessa pessoa e o antigo deixa de valer.</p>
        <div class="erro-msg" hidden></div>
        <label class="campo campo-pin">PIN novo (4 números)
          <input name="pin" type="text" inputmode="numeric" maxlength="4" autocomplete="off" autocorrect="off" spellcheck="false" required value="${sorteia()}">
          <small>Já vem um número sorteado. Pode trocar por outro que a pessoa prefira.</small>
        </label>
        <div class="modal-acoes">
          <button type="button" class="btn btn-sec" data-voltar>Voltar</button>
          <button type="submit" class="btn btn-pri">Trocar o PIN</button>
        </div>
      </form>`, (el) => {
      const form = el.querySelector('form');
      form.querySelector('[data-voltar]').addEventListener('click', () => modalDetalhe(id));
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const pin = form.pin.value.trim();
        if (!/^\d{4}$/.test(pin)) return erroNoForm(form, 'O PIN precisa ter exatamente 4 números.');
        erroNoForm(form, '');
        const btn = form.querySelector('[type=submit]');
        ocupado(btn, 'Trocando…');
        const r = await api.redefinirPin(S.coord.token, id, pin);
        ocupado(btn, null);
        if (!r || !r.ok) {
          if (r && r.codigo === 'sessao') return sairCoordenacao('expirou');
          return erroNoForm(form, msgErro(r));
        }
        abrirModal(`
          <div class="pronto">
            <h2 id="modal-titulo">PIN trocado</h2>
            <p class="checkin-nome">${esc(r.nome || e.nome)}</p>
            <div class="pin-grande" aria-label="${esc(`PIN novo ${pin.split('').join(' ')}`)}"><span>PIN novo</span><strong>${pin.split('').map((d) => `<span>${d}</span>`).join('')}</strong></div>
            <p class="ajuda">Vale para ${r.turnos} turno${r.turnos > 1 ? 's' : ''}${r.dias ? ` (${esc(r.dias)})` : ''}. Passe o PIN novo para a pessoa.</p>
            <div class="modal-acoes"><button type="button" class="btn btn-pri" data-fechar>Pronto</button></div>
          </div>`);
      });
    }, id);
  }

  /* ---------- editar ---------- */
  function modalEditar(id) {
    const e = S.porId.get(id);
    if (!e) return toast('Esse turno não existe mais.', true);
    const dias = S.dias.includes(e.data) ? S.dias : [...S.dias, e.data].sort();
    const locs = locaisVisiveis();
    abrirModal(`
      <form novalidate>
        <h2 id="modal-titulo">Editar turno</h2>
        ${resumoHtml(localPorId(e.local), e.data, e.hora_inicio, e.hora_fim)}
        <div class="erro-msg" hidden></div>
        <label class="campo">Nome
          <input name="nome" required minlength="3" maxlength="80" value="${esc(e.nome)}">
        </label>
        <div class="linha-2">
          <label class="campo">Dia
            <select name="data">${dias.map((d) => `<option value="${d}"${d === e.data ? ' selected' : ''}>${esc(dataCurta(d))}</option>`).join('')}</select>
          </label>
          <label class="campo">Local
            <select name="local">${locs.map((l) => `<option value="${esc(l.id)}"${l.id === e.local ? ' selected' : ''}>${esc(l.nome)}</option>`).join('')}</select>
          </label>
        </div>
        <label class="campo">Horário
          <select name="turno"></select>
        </label>
        ${campoPin('Seu PIN', 'Os 4 números que você usa nos seus turnos.')}
        <div class="modal-acoes">
          <button type="button" class="btn btn-sec" data-voltar>Voltar</button>
          <button type="submit" class="btn btn-pri">Salvar alterações</button>
        </div>
      </form>`, (el) => {
      const form = el.querySelector('form');
      function preencherTurnos() {
        const d = form.data.value, l = form.local.value;
        const loc = localPorId(l);
        const opts = loc.desconhecido ? [] : turnosDe(loc, d);
        if (d === e.data && l === e.local && !opts.some((t) => t.inicio === e.hora_inicio && t.fim === e.hora_fim)) {
          opts.push({ inicio: e.hora_inicio, fim: e.hora_fim });
        }
        const atualSel = form.turno.value;
        form.turno.innerHTML = opts.map((t) => {
          const atual = d === e.data && l === e.local && t.inicio === e.hora_inicio && t.fim === e.hora_fim;
          const outros = (S.porSlot.get(chave(d, l, t.inicio, t.fim)) || []).filter((x) => x.id !== id);
          const cheio = outros.length >= (loc.vagas || 1);
          const passou = terminou(d, t.inicio, t.fim);
          const fech = fechamento(d, l, t.inicio, t.fim);
          const extra = atual ? (fech ? ' · atual (fechado)' : ' · atual') : fech ? ' · fechado' : cheio ? ` · ocupado (${outros.map((x) => x.nome.split(' ')[0]).join(', ')})` : passou ? ' · encerrado' : ' · livre';
          return `<option value="${t.inicio}|${t.fim}"${!atual && (fech || cheio || passou) ? ' disabled' : ''}>${t.inicio}–${t.fim}${esc(extra)}</option>`;
        }).join('') || '<option value="">Sem horários nesse local</option>';
        const atualFechado = !!bloqueioDoTurno(e) && d === e.data && l === e.local;
        const alvo = [...form.turno.options].find((o) => o.value === atualSel && !o.disabled)
          || (!atualFechado && [...form.turno.options].find((o) => o.value === `${e.hora_inicio}|${e.hora_fim}` && !o.disabled))
          || [...form.turno.options].find((o) => !o.disabled && !/fechado/.test(o.textContent))
          || [...form.turno.options].find((o) => !o.disabled);
        if (alvo) alvo.selected = true;
      }
      preencherTurnos();
      form.data.addEventListener('change', preencherTurnos);
      form.local.addEventListener('change', preencherTurnos);
      form.querySelector('[data-voltar]').addEventListener('click', () => modalDetalhe(id));
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const nome = limpaNome(form.nome.value);
        const pin = form.pin.value.trim();
        const [ini, fim] = (form.turno.value || '').split('|');
        if (nome.length < 3) return erroNoForm(form, 'Digite o nome (pelo menos 3 letras).');
        if (!ini || !fim) return erroNoForm(form, 'Escolha um horário disponível.');
        if (!pin) return erroNoForm(form, 'Digite o PIN.');
        erroNoForm(form, '');
        const btn = form.querySelector('[type=submit]');
        ocupado(btn, 'Salvando…');
        const loc = localPorId(form.local.value);
        const r = await api.editar(id, pin, { data: form.data.value, local: form.local.value, inicio: ini, fim, nome, vagas: loc.vagas || 1 });
        ocupado(btn, null);
        if (!r || !r.ok) { erroNoForm(form, msgPin(r, e)); return; }
        if (r.papel !== 'admin') lembrarNome(nome);
        fecharModal();
        toast('Turno atualizado.');
        await recarregar();
      });
    }, id);
  }

  /* ---------- cancelar ---------- */
  function modalCancelar(id) {
    const e = S.porId.get(id);
    if (!e) return toast('Esse turno não existe mais.', true);
    const loc = localPorId(e.local);
    abrirModal(`
      <form novalidate>
        <h2 id="modal-titulo">Cancelar turno de ${esc(e.nome)}?</h2>
        ${resumoHtml(loc, e.data, e.hora_inicio, e.hora_fim)}
        <p class="ajuda" style="margin-top:0">O horário volta a ficar livre para outra pessoa.</p>
        <div class="erro-msg" hidden></div>
        ${campoPin('Seu PIN', 'Os 4 números que você usa nos seus turnos.')}
        <div class="modal-acoes">
          <button type="button" class="btn btn-sec" data-voltar>Voltar</button>
          <button type="submit" class="btn btn-perigo">Cancelar turno</button>
        </div>
      </form>`, (el) => {
      const form = el.querySelector('form');
      form.querySelector('[data-voltar]').addEventListener('click', () => modalDetalhe(id));
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const pin = form.pin.value.trim();
        if (!pin) return erroNoForm(form, 'Digite o PIN.');
        const btn = form.querySelector('[type=submit]');
        ocupado(btn, 'Cancelando…');
        const r = await api.cancelar(id, pin);
        ocupado(btn, null);
        if (!r || !r.ok) { erroNoForm(form, msgPin(r, e)); return; }
        S.modalId = null;
        fecharModal();
        toast('Turno cancelado. O horário está livre de novo.');
        await recarregar();
      });
    }, id);
  }

  /* ---------- registrar presença: PIN → câmera ao vivo → conferir → enviar ----------
     treino = true: abre direto a câmera, mostra como a foto fica e não envia nada. */
  function modalCheckin(id, treino = false) {
    const e = treino ? null : S.porId.get(id);
    if (!treino && !e) return toast('Esse turno não existe mais.', true);
    const loc = treino ? { nome: 'Treino', cor: '#475569' } : localPorId(e.local);
    let pin = '', info = null, offset = 0, stream = null, frente = true, pronta = null, relogio = null;
    abrirModal(`
      <div class="checkin${treino ? ' treino' : ''}">
        <h2 id="modal-titulo">${treino ? 'Testar a câmera' : 'Registrar presença'}</h2>
        ${treino
          ? '<p class="treino-aviso">Treino: nada é enviado. Serve para testar a câmera e ver como a foto fica no dia.</p>'
          : `${resumoHtml(loc, e.data, e.hora_inicio, e.hora_fim)}<p class="checkin-nome">${esc(e.nome)}</p>`}
        <div class="erro-msg" hidden></div>

        <form class="passo" data-passo="pin" novalidate>
          ${campoPin('Seu PIN', 'Os 4 números que você usa nos seus turnos.')}
          <p class="ajuda">Depois, a câmera abre para você tirar a foto na hora. O celular pode perguntar sobre a <strong>câmera</strong> e a <strong>localização</strong>: toque em <strong>Permitir</strong> nas duas.</p>
          <div class="modal-acoes">
            <button type="button" class="btn btn-sec" data-fechar>Voltar</button>
            <button type="submit" class="btn btn-ok">${ICO_CAMERA}<span>Abrir a câmera</span></button>
          </div>
        </form>

        <div class="passo" data-passo="camera" hidden>
          <div class="camera frente">
            <video playsinline muted autoplay></video>
            <div class="camera-carimbo" aria-hidden="true"></div>
            <p class="camera-aviso" role="status" hidden></p>
            <p class="camera-espera">Abrindo a câmera…</p>
          </div>
          <div class="camera-acoes">
            <button type="button" class="btn-redondo" data-virar aria-label="Virar a câmera">${ICO_VIRAR}</button>
            <button type="button" class="btn-disparo" data-disparar aria-label="Tirar a foto" disabled>${ICO_CAMERA}</button>
            <span class="btn-redondo vazio" aria-hidden="true"></span>
          </div>
          <p class="ajuda camera-dica">Mostre você e o brinquedo. Toque no botão verde para tirar a foto.</p>
          <p class="nota camera-geo">A foto registra onde o celular está agora (GPS). Endereço aproximado: © OpenStreetMap.</p>
          <div class="camera-alternativa" hidden>
            <p class="ajuda">Se a câmera não abriu aqui, use a câmera do celular:</p>
            <label class="btn btn-pri">${ICO_CAMERA}<span>Abrir a câmera do celular</span><input type="file" accept="image/*" capture="user" hidden></label>
          </div>
        </div>

        <div class="passo" data-passo="conferir" hidden>
          <img class="foto-final" alt="${treino ? 'Foto de treino' : 'Foto que será enviada'}">
          ${treino ? '<p class="treino-aviso">Esta foto <strong>não foi salva nem enviada</strong>: é só um treino. No dia do seu turno, toque em <strong>Tirar foto</strong> ao lado do seu nome, na aba No local. Essa foto, sim, vai para a coordenação.</p>' : '<p class="ajuda">Confira se aparecem você e o brinquedo. Ao tocar em <strong>Enviar foto</strong>, ela vai para a coordenação.</p>'}
          <div class="modal-acoes">
            <button type="button" class="btn btn-sec" data-outra>Tirar outra</button>
            ${treino ? '<button type="button" class="btn btn-pri" data-fim-treino>Terminar treino</button>' : '<button type="button" class="btn btn-ok" data-enviar>Enviar foto</button>'}
          </div>
        </div>
      </div>`, (el) => {
      const box = el.querySelector('.checkin');
      const form = el.querySelector('[data-passo="pin"]');
      const cam = el.querySelector('.camera');
      const video = el.querySelector('video');
      const espera = el.querySelector('.camera-espera');
      const disparo = el.querySelector('[data-disparar]');
      const alternativa = el.querySelector('.camera-alternativa');
      const arquivo = alternativa.querySelector('input');
      const carimboAoVivo = el.querySelector('.camera-carimbo');
      const avisoCam = el.querySelector('.camera-aviso');
      const aviso = (txt) => { avisoCam.textContent = txt || ''; avisoCam.hidden = !txt; };
      const fotoFinal = el.querySelector('.foto-final');

      const passo = (nome) => { for (const p of el.querySelectorAll('[data-passo]')) p.hidden = p.dataset.passo !== nome; };
      // --- localização do celular (GPS) ---
      let pos = null, geoErro = null, geoId = null, endereco = null, enderecoReq = null;
      const geoEspera = [];
      const avisarGeo = () => geoEspera.splice(0).forEach((f) => f());
      function iniciarGeo() {
        if (geoId != null) return;
        if (!('geolocation' in navigator)) { geoErro = 'indisponivel'; mostrarCarimbo(); return avisarGeo(); }
        geoId = navigator.geolocation.watchPosition((p) => {
          const novo = { lat: p.coords.latitude, lng: p.coords.longitude, prec: p.coords.accuracy, t: Date.now() };
          if (!pos || novo.prec <= pos.prec || novo.t - pos.t > 20000) pos = novo;
          geoErro = null;
          if (!enderecoReq) enderecoReq = enderecoDe(pos.lat, pos.lng).then((txt) => { endereco = txt; mostrarCarimbo(); });
          mostrarCarimbo(); avisarGeo();
        }, (err) => {
          if (!pos) geoErro = err && err.code === 1 ? 'negada' : 'falhou';
          mostrarCarimbo(); avisarGeo();
        }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 });
      }
      function pararGeo() { if (geoId != null && navigator.geolocation) navigator.geolocation.clearWatch(geoId); geoId = null; }
      const esperar = (ms) => new Promise((res) => setTimeout(res, ms));
      async function esperarGeo() {
        if (!pos && !geoErro) await Promise.race([new Promise((res) => geoEspera.push(res)), esperar(8000)]);
        if (enderecoReq && !endereco) await Promise.race([enderecoReq, esperar(2500)]);
      }
      const linhasLocal = () => {
        if (pos) {
          const st = situacaoLocal(pos.lat, pos.lng, pos.prec);
          return [endereco || `GPS ${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}`,
            st.dentro == null ? `Precisão de ${Math.round(pos.prec)} m` : st.dentro ? `No local da escala · ${LOCAL_EVENTO}` : `Fora do local da escala (a ${fmtDist(st.dist)})`];
        }
        const escala = treino ? `Local da escala: ${LOCAL_EVENTO}` : `Escala: ${loc.nome} · ${LOCAL_EVENTO}`;
        if (geoErro === 'negada') return ['Localização não permitida', escala];
        if (geoErro) return ['Localização indisponível', escala];
        return ['Buscando a localização…', escala];
      };
      const linhas = () => {
        const t = Date.now() + offset;
        const quando = `${ddmmaaaa(isoDeTs(t))} às ${horaDe(t)}`;
        if (treino) return [...linhasLocal(), quando, S.meuNome || 'Seu nome aparece aqui', `Matrícula ${S.minhaMatricula || 'aparece aqui'}`];
        return [...linhasLocal(), quando, (info && info.nome) || e.nome, `Matrícula ${(info && info.matricula) || '—'} · ${loc.nome}`];
      };
      const mostrarCarimbo = () => {
        carimboAoVivo.innerHTML = linhas().map((l) => `<span>${esc(l)}</span>`).join('');
        if (geoErro && !pos) aviso(geoErro === 'negada' ? 'Localização não permitida: a foto vai sair sem o local.' : 'Não foi possível pegar a localização: a foto vai sair sem o local.');
        else if (avisoCam.dataset.fixo !== '1') aviso('');
      };
      function desligar() { pararCamera(stream); stream = null; video.srcObject = null; clearInterval(relogio); relogio = null; pararGeo(); }
      function semCamera(msg) {
        desligar();
        espera.hidden = false; espera.textContent = msg;
        disparo.disabled = true;
        alternativa.hidden = false;
      }
      async function ligar() {
        desligar();
        erroNoForm(box, '');
        espera.hidden = false; espera.textContent = 'Abrindo a câmera…';
        disparo.disabled = true; alternativa.hidden = true;
        cam.classList.toggle('frente', frente);
        iniciarGeo();
        mostrarCarimbo(); relogio = setInterval(mostrarCarimbo, 10000);
        if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) return semCamera('Este navegador não abre a câmera aqui dentro.');
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: frente ? 'user' : 'environment', width: { ideal: 1280 }, height: { ideal: 1280 } } });
          video.srcObject = stream;
          await video.play().catch(() => {});
          espera.hidden = true; disparo.disabled = false;
        } catch (err) {
          const negou = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
          semCamera(negou ? 'O celular não deixou usar a câmera. Toque em Permitir quando ele perguntar.' : 'Não foi possível abrir a câmera.');
        }
      }
      function prontaParaConferir(p) {
        if (pos) Object.assign(p, { lat: pos.lat, lng: pos.lng, precisao: Math.round(pos.prec), endereco });
        pronta = p;
        fotoFinal.src = p.foto;
        desligar();
        passo('conferir');
      }

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const v = form.pin.value.trim();
        if (!v) return erroNoForm(box, 'Digite seu PIN.');
        erroNoForm(box, '');
        const btn = form.querySelector('[type=submit]');
        ocupado(btn, 'Conferindo…');
        const r = await api.conferirCheckin(id, v);
        ocupado(btn, null);
        if (!r || !r.ok) return erroNoForm(box, msgPin(r, e));
        pin = v; info = r; offset = (Number(r.agora) || Date.now()) - Date.now();
        passo('camera');
        ligar();
      });
      el.querySelector('[data-virar]').addEventListener('click', () => { frente = !frente; ligar(); });
      disparo.addEventListener('click', async () => {
        if (!video.videoWidth) return;
        if ((!pos && !geoErro) || (enderecoReq && !endereco)) {
          disparo.disabled = true; avisoCam.dataset.fixo = '1'; aviso('Buscando a localização… só um instante.');
          await esperarGeo();
          avisoCam.dataset.fixo = ''; aviso(''); disparo.disabled = false;
          if (!video.videoWidth) return;
        }
        prontaParaConferir(montarFoto(video, video.videoWidth, video.videoHeight, linhas()));
      });
      arquivo.addEventListener('change', async () => {
        const f = arquivo.files && arquivo.files[0];
        arquivo.value = '';
        if (!f) return;
        if (!f.lastModified || Math.abs(Date.now() - f.lastModified) > 3 * 60000) {
          return erroNoForm(box, 'Essa foto não foi tirada agora. Tire uma foto nova com a câmera.');
        }
        try {
          iniciarGeo();
          await esperarGeo();
          const { img, url } = await carregarImagem(f);
          try { prontaParaConferir(montarFoto(img, img.naturalWidth, img.naturalHeight, linhas())); } finally { URL.revokeObjectURL(url); }
        } catch (err) {
          erroNoForm(box, 'Não consegui ler essa foto. Tente de novo.');
        }
      });
      el.querySelector('[data-outra]').addEventListener('click', () => { pronta = null; passo('camera'); ligar(); });
      if (treino) {
        el.querySelector('[data-fim-treino]').addEventListener('click', () => { fecharModal(); toast('Treino encerrado. Nenhuma foto foi enviada.'); });
        passo('camera'); ligar(); return desligar;
      }
      el.querySelector('[data-enviar]').addEventListener('click', async (ev) => {
        if (!pronta) return;
        const btn = ev.currentTarget;
        erroNoForm(box, '');
        ocupado(btn, 'Enviando…');
        const r = await api.checkin(id, pin, pronta);
        ocupado(btn, null);
        if (!r || !r.ok) return erroNoForm(box, msgPin(r, e));
        fecharModal();
        toast(`Presença registrada às ${horaDe(r.criado_em || Date.now() + offset)}. A foto foi enviada para a coordenação. Bom trabalho!`);
        await recarregar();
      });
      return desligar;
    }, id);
  }

  /* ---------- ver a foto de presença (dono com PIN, ou coordenação) ---------- */
  function modalVerFoto(id) {
    const e = S.porId.get(id);
    if (!e) return toast('Esse turno não existe mais.', true);
    const loc = localPorId(e.local);
    const coord = ehCoord();
    abrirModal(`
      <div class="ver-foto">
        <h2 id="modal-titulo">Foto de presença</h2>
        <p class="checkin-nome">${esc(e.nome)}</p>
        ${resumoHtml(loc, e.data, e.hora_inicio, e.hora_fim)}
        <div class="erro-msg" hidden></div>
        <form class="foto-pin" novalidate${coord ? ' hidden' : ''}>
          <p class="ajuda" style="margin-top:0">Só você e a coordenação veem esta foto.</p>
          ${campoPin('Seu PIN', 'Os 4 números que você usa nos seus turnos.')}
          <div class="modal-acoes"><button type="submit" class="btn btn-pri">Ver foto</button></div>
        </form>
        <p class="nota foto-espera"${coord ? '' : ' hidden'}>Abrindo a foto…</p>
        <figure class="registro" hidden>
          <img alt="${esc(`Foto de presença de ${e.nome}`)}">
          <figcaption></figcaption>
        </figure>
        <div class="modal-acoes"><button type="button" class="btn btn-sec" data-voltar>Voltar</button></div>
      </div>`, (el) => {
      const box = el.querySelector('.ver-foto');
      const form = el.querySelector('.foto-pin');
      const fig = el.querySelector('.registro');
      const espera = el.querySelector('.foto-espera');
      async function buscar(cred, btn) {
        erroNoForm(box, '');
        if (btn) ocupado(btn, 'Abrindo…');
        const r = await api.fotoPresenca(id, cred, false);
        if (btn) ocupado(btn, null);
        espera.hidden = true;
        if (!r || !r.ok) {
          if (r && r.codigo === 'sessao') { sairCoordenacao('expirou'); form.hidden = false; }
          return erroNoForm(box, msgPin(r, e));
        }
        fig.querySelector('img').src = r.foto;
        const st = situacaoLocal(r.lat, r.lng, r.precisao_m);
        fig.querySelector('figcaption').innerHTML = `Recebida às <strong>${horaDe(r.criado_em)}</strong> de ${ddmm(isoDeTs(r.criado_em))} (hora oficial do servidor).
          <span class="loc-status ${!st.tem ? 'sem' : st.dentro === false ? 'fora' : 'ok'}">${esc(textoSituacao(st))}</span>
          ${st.tem ? `<span class="loc-detalhe">${r.endereco ? esc(r.endereco) + ' · ' : ''}precisão de ${Math.round(+r.precisao_m || 0)} m · <a href="${linkMapa(r.lat, r.lng)}" target="_blank" rel="noopener">ver no mapa</a></span>` : ''}`;
        fig.hidden = false; form.hidden = true;
      }
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const v = form.pin.value.trim();
        if (!v) return erroNoForm(box, 'Digite o PIN.');
        buscar({ pin: v }, form.querySelector('[type=submit]'));
      });
      el.querySelector('[data-voltar]').addEventListener('click', () => modalDetalhe(id));
      if (coord) buscar({ token: S.coord.token });
    }, id);
  }

  /* ---------- acesso da coordenação ---------- */
  function modalCoordenacao() {
    abrirModal(`
      <form novalidate>
        <h2 id="modal-titulo">Acesso da coordenação</h2>
        <p class="ajuda" style="margin-top:0">Libera a Visão geral, as fotos de presença e a planilha neste aparelho por 12 horas.</p>
        <div class="erro-msg" hidden></div>
        ${campoPin('PIN da coordenação', '')}
        <div class="modal-acoes">
          <button type="button" class="btn btn-sec" data-fechar>Voltar</button>
          <button type="submit" class="btn btn-pri">Entrar</button>
        </div>
      </form>`, (el) => {
      const form = el.querySelector('form');
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const pin = form.pin.value.trim();
        if (!pin) return erroNoForm(form, 'Digite o PIN da coordenação.');
        const btn = form.querySelector('[type=submit]');
        ocupado(btn, 'Entrando…');
        const r = await api.entrarCoordenacao(pin);
        ocupado(btn, null);
        if (!r || !r.ok) return erroNoForm(form, msgErro(r));
        S.coord = { token: r.token, expira: Date.parse(r.expira_em) || Date.now() + 12 * 3600e3 };
        try { localStorage.setItem(KEY_TOKEN, JSON.stringify(S.coord)); localStorage.setItem(KEY_JA_COORD, '1'); } catch (e) { /* sem armazenamento */ }
        fecharModal();
        toast('Acesso da coordenação liberado neste aparelho.');
        trocarAba('geral');
      });
    });
  }
  function sairCoordenacao(motivo) {
    const token = S.coord && S.coord.token;
    S.coord = null; S.fotosItens = []; S.fotosChave = ''; S.fotosErro = ''; fotosHtml = '';
    try { localStorage.removeItem(KEY_TOKEN); } catch (e) { /* */ }
    if (token && motivo !== 'expirou') api.sairCoordenacao(token);
    if (S.aba === 'geral') trocarAba('escala'); else render();
    toast(motivo === 'expirou' ? 'O acesso da coordenação expirou. Entre de novo.' : 'Você saiu do acesso da coordenação.', motivo === 'expirou');
  }

  /* ---------- coordenação: fechar dia ou turno (brinquedo não vai funcionar) ---------- */
  function modalFechar(isoInicial) {
    if (!ehCoord()) return modalCoordenacao();
    const hoje = hojeIso();
    const diaPadrao = S.dias.includes(isoInicial) ? isoInicial : (S.dias.find((d) => d >= hoje) || S.dias[0]);
    abrirModal(`
      <form novalidate>
        <h2 id="modal-titulo">Fechar dia ou turno</h2>
        <p class="ajuda" style="margin-top:0">Para quando o brinquedo não vai funcionar. Ninguém consegue escolher o horário fechado. Quem já estava inscrito continua na escala, com o aviso, e pode cancelar ou trocar sem o prazo de ${PRAZO_H} horas.</p>
        <div class="erro-msg" hidden></div>
        <label class="campo">Dia
          <select name="data">${S.dias.map((d) => `<option value="${d}"${d === diaPadrao ? ' selected' : ''}>${esc(dataCurta(d))}${d === hoje ? ' (hoje)' : ''}</option>`).join('')}</select>
        </label>
        <div class="linha-2">
          <label class="campo">Brinquedo
            <select name="local"><option value="">Os dois</option>${LOCAIS.map((l) => `<option value="${esc(l.id)}">${esc(l.nome)}</option>`).join('')}</select>
          </label>
          <label class="campo">Horário
            <select name="turno"></select>
          </label>
        </div>
        <label class="campo">Motivo <small>(opcional, aparece para todos)</small>
          <input name="motivo" maxlength="80" autocomplete="off" placeholder="Ex.: manutenção, chuva">
        </label>
        <div class="fech-afetados" aria-live="polite"></div>
        <div class="modal-acoes">
          <button type="button" class="btn btn-sec" data-fechar>Voltar</button>
          <button type="submit" class="btn btn-perigo">${ICO_CADEADO}<span>Fechar</span></button>
        </div>
      </form>`, (el) => {
      const form = el.querySelector('form');
      const afetados = el.querySelector('.fech-afetados');
      const btn = form.querySelector('[type=submit]');
      const escolha = () => {
        const [ini, fim] = (form.turno.value || '').split('|');
        return { data: form.data.value, local: form.local.value || null, inicio: ini || null, fim: fim || null, motivo: limpaNome(form.motivo.value) };
      };
      function atualizar() {
        const x = escolha();
        const b = { data: x.data, local: x.local, hora_inicio: x.inicio, hora_fim: x.fim };
        const pessoas = S.escalas.filter((e) => bloqueioCobre(b, e.data, e.local, e.hora_inicio, e.hora_fim))
          .sort((p, q) => (p.hora_inicio + p.local).localeCompare(q.hora_inicio + q.local));
        const ja = (S.bloqPorDia.get(x.data) || []).find((y) => (y.local || null) === x.local && (y.hora_inicio ? hm(y.hora_inicio) : null) === x.inicio);
        afetados.innerHTML = (ja ? `<p class="nota">Isso já está fechado${esc(comMotivo(ja))}. Fechar de novo só troca o motivo.</p>` : '')
          + (pessoas.length
            ? `<p class="aviso-fechado">${ICO_CADEADO}<span><strong>${pessoas.length} pessoa${pessoas.length > 1 ? 's' : ''} já inscrita${pessoas.length > 1 ? 's' : ''}:</strong> ${pessoas.map((e) => esc(`${e.nome} (${nomeLocal(e.local)}, ${e.hora_inicio})`)).join('; ')}. Elas continuam na escala com o aviso de turno fechado. Avise essas pessoas.</span></p>`
            : '<p class="nota">Ninguém inscrito nesse horário.</p>');
        if (!btn.disabled) { delete btn.dataset.txt; btn.querySelector('span').textContent = pessoas.length ? 'Fechar mesmo assim' : 'Fechar'; }
      }
      function preencherTurnos() {
        const d = form.data.value;
        const locs = form.local.value ? [localPorId(form.local.value)] : LOCAIS;
        const vistos = new Map();
        for (const l of locs) for (const t of turnosDe(l, d)) vistos.set(`${t.inicio}|${t.fim}`, t);
        const atual = form.turno.value;
        form.turno.innerHTML = '<option value="">O dia todo</option>' + [...vistos.values()].sort((a, b) => a.inicio.localeCompare(b.inicio))
          .map((t) => `<option value="${t.inicio}|${t.fim}"${`${t.inicio}|${t.fim}` === atual ? ' selected' : ''}>${t.inicio}–${t.fim}</option>`).join('');
        atualizar();
      }
      preencherTurnos();
      form.data.addEventListener('change', preencherTurnos);
      form.local.addEventListener('change', preencherTurnos);
      form.turno.addEventListener('change', atualizar);
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const x = escolha();
        if (!x.data) return erroNoForm(form, 'Escolha o dia.');
        erroNoForm(form, '');
        ocupado(btn, 'Fechando…');
        const r = await api.fecharTurnos(S.coord.token, x);
        ocupado(btn, null);
        if (!r || !r.ok) {
          if (r && r.codigo === 'sessao') { fecharModal(); return sairCoordenacao('expirou'); }
          return erroNoForm(form, msgErro(r));
        }
        fecharModal();
        const n = +r.inscritos || 0;
        toast(`Fechado: ${descBloqueio({ data: x.data, local: x.local, hora_inicio: x.inicio, hora_fim: x.fim })}.${n ? ` Avise ${n === 1 ? 'a pessoa inscrita' : `as ${n} pessoas inscritas`}.` : ''}`);
        await recarregar();
      });
    });
  }
  async function reabrir(id, btn) {
    if (!ehCoord()) return modalCoordenacao();
    const b = S.bloqueios.find((x) => x.id === id);
    ocupado(btn, 'Reabrindo…');
    const r = await api.reabrirTurnos(S.coord.token, id);
    ocupado(btn, null);
    if (!r || !r.ok) {
      if (r && r.codigo === 'sessao') return sairCoordenacao('expirou');
      return toast(msgErro(r), true);
    }
    toast(b ? `Reaberto: ${descBloqueio(b)}.` : 'Reaberto.');
    await recarregar();
  }

  /* ---------- planilha (coordenação) ---------- */
  async function baixarPlanilha(btn) {
    if (!ehCoord()) return modalCoordenacao();
    ocupado(btn, 'Gerando…');
    const r = await api.listaCoordenacao(S.coord.token);
    ocupado(btn, null);
    if (!r || !r.ok) {
      if (r && r.codigo === 'sessao') return sairCoordenacao('expirou');
      return toast(msgErro(r), true);
    }
    const cel = (v) => { const t = String(v ?? ''); return /[";\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const linhas = [['Data', 'Dia', 'Brinquedo', 'Início', 'Fim', 'Nome', 'Matrícula', 'Presença', 'Local da foto', 'Situação do local', 'Distância do local da escala (m)', 'GPS', 'Mapa']];
    for (const x of r.linhas || []) {
      const fim = faixa(x.data, x.inicio, x.fim)[1];
      const pres = x.presenca_em ? `${ddmm(isoDeTs(x.presenca_em))} ${horaDe(x.presenca_em)}`
        : fechamento(x.data, x.local, x.inicio, x.fim) ? 'turno fechado' : fim <= Date.now() ? 'sem registro' : 'agendado';
      const st = x.presenca_em ? situacaoLocal(x.lat, x.lng, x.precisao_m) : null;
      linhas.push([ddmmaaaa(x.data), SEM_LONGO[dUTC(x.data).getUTCDay()], nomeLocal(x.local), x.inicio, x.fim, x.nome, x.matricula || '', pres,
        (st && st.tem && x.endereco) || '', st ? textoSituacao(st) : '', st && st.dist != null ? Math.round(st.dist) : '',
        st && st.tem ? `${(+x.lat).toFixed(6)}, ${(+x.lng).toFixed(6)}` : '', st && st.tem ? linkMapa(x.lat, x.lng) : '']);
    }
    const csv = '﻿' + linhas.map((l) => l.map(cel).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `escala-turismo-${hojeIso()}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('Planilha baixada.');
  }

  /* ---------- foto: câmera, marca d'água no canto e miniatura ---------- */
  function pararCamera(stream) { if (stream) stream.getTracks().forEach((t) => t.stop()); }
  function carregarImagem(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => res({ img, url });
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('imagem ilegível')); };
      img.src = url;
    });
  }
  function caminhoArredondado(cx, x, y, w, h, r) {
    cx.beginPath();
    cx.moveTo(x + r, y);
    cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r);
    cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r);
    cx.closePath();
  }
  // Desenha a foto e, se houver linhas, a marca d'água no canto inferior esquerdo.
  function carimbar(fonte, w0, h0, max, linhas) {
    const k = Math.min(1, max / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const cx = cv.getContext('2d');
    cx.drawImage(fonte, 0, 0, w, h);
    if (linhas && linhas.length) {
      const base = Math.min(w, h);
      const fs = Math.max(12, Math.round(base * 0.04));
      const tam = linhas.map((_, i) => (i === 0 ? fs : Math.round(fs * 0.88)));
      const peso = (i) => (i === 0 || i === linhas.length - 2 ? 700 : 500); // negrito: local (1ª linha) e nome (penúltima)
      const fonteDe = (i) => `${peso(i)} ${tam[i]}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
      const passo = tam.map((t) => Math.round(t * 1.32));
      const pad = Math.round(fs * 0.7), barra = Math.max(3, Math.round(fs * 0.24)), m = Math.round(base * 0.03);
      const larg = linhas.map((l, i) => { cx.font = fonteDe(i); return cx.measureText(l).width; });
      const bw = Math.min(w - m * 2, Math.ceil(Math.max(...larg)) + pad * 2 + barra);
      const bh = pad * 2 + passo.slice(0, -1).reduce((s, v) => s + v, 0) + tam[tam.length - 1];
      const x = m, y = h - m - bh, r = Math.round(fs * 0.45);
      cx.fillStyle = 'rgba(15, 23, 42, 0.64)';
      caminhoArredondado(cx, x, y, bw, bh, r); cx.fill();
      cx.fillStyle = '#F59E0B';
      cx.fillRect(x, y + r, barra, bh - r * 2);
      cx.fillStyle = '#FFFFFF'; cx.textBaseline = 'top';
      let ty = y + pad;
      linhas.forEach((l, i) => { cx.font = fonteDe(i); cx.fillText(l, x + pad + barra, ty, bw - pad * 2 - barra); ty += passo[i]; });
    }
    return cv;
  }
  function montarFoto(fonte, w0, h0, linhas) {
    const cv = carimbar(fonte, w0, h0, api.fotoMax, linhas);
    return { foto: cv.toDataURL('image/jpeg', 0.8), thumb: carimbar(cv, cv.width, cv.height, 360, null).toDataURL('image/jpeg', 0.7) };
  }

  /* =====================================================================
     COMPARTILHAR, TOAST, CONEXÃO
     ===================================================================== */
  function textoDoDia(iso) {
    const linhas = [`*${C.titulo || 'Escala'} · ${dataLonga(iso)}*`, ''];
    for (const loc of locaisVisiveis()) {
      const slots = slotsDe(iso, loc);
      if (!slots.length) continue;
      linhas.push(`*${loc.nome}*`);
      for (const s of slots) {
        if (s.fechado) {
          linhas.push(`${s.inicio}–${s.fim} · FECHADO${s.fechado.motivo ? ` (${s.fechado.motivo})` : ''}${s.ocupantes.length ? ` · ${s.ocupantes.map((e) => e.nome).join(', ')}` : ''}`);
          continue;
        }
        const nomes = s.ocupantes.map((e) => e.nome);
        for (let i = nomes.length; i < s.vagas; i++) nomes.push('(livre)');
        linhas.push(`${s.inicio}–${s.fim} · ${nomes.join(', ')}`);
      }
      linhas.push('');
    }
    linhas.push(location.href.split('#')[0]);
    return linhas.join('\n');
  }
  async function compartilharDia() {
    const texto = textoDoDia(S.dia);
    if (navigator.share) {
      try { await navigator.share({ text: texto }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank', 'noopener');
  }

  let toastTimer;
  function toast(msg, erro = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('erro', !!erro);
    t.classList.add('vis');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('vis'), 3800);
  }

  function setConexao(st) {
    const el = $('#conexao');
    const map = { on: ['on', 'ao vivo'], teste: ['teste', 'modo teste'], off: ['off', 'reconectando'], conectando: ['', 'conectando…'] };
    const [cls, txt] = map[st] || map.conectando;
    el.className = 'conexao ' + cls;
    el.textContent = txt;
  }

  function aviso(html, tipo) {
    const el = $('#aviso');
    if (!html) { el.hidden = true; el.innerHTML = ''; return; }
    el.className = 'aviso' + (tipo === 'erro' ? ' erro' : '');
    el.innerHTML = html;
    el.hidden = false;
  }

  /* =====================================================================
     CARGA DE DADOS
     ===================================================================== */
  let recarregando = null;
  async function recarregar() {
    if (recarregando) return recarregando;
    recarregando = (async () => {
      try {
        const d = await api.carregar();
        S.escalas = d.escalas || [];
        S.checkins = d.checkins || [];
        S.bloqueios = d.bloqueios || [];
        indexar();
        const primeira = !S.carregado;
        S.carregado = true;
        if (S.modalId && !S.porId.has(S.modalId)) {
          fecharModal();
          toast('Esse turno foi cancelado ou alterado por outra pessoa.', true);
        }
        render();
        if (primeira) centralizarDia();
        if (api.modo === 'online') aviso('');
      } catch (err) {
        aviso(esc(err.message || 'Não foi possível carregar a escala.'), 'erro');
        if (!S.carregado) { S.carregado = true; render(); }
      } finally {
        recarregando = null;
      }
    })();
    return recarregando;
  }
  let timerRecarga;
  const agendarRecarga = () => { clearTimeout(timerRecarga); timerRecarga = setTimeout(recarregar, 250); };

  /* =====================================================================
     NAVEGAÇÃO E EVENTOS
     ===================================================================== */
  const ABAS = { escala: '', presenca: '#no-local', geral: '#geral' };
  function trocarAba(aba, mexerHash = true) {
    if (!ABAS.hasOwnProperty(aba)) aba = 'escala';
    // Link com #geral num aparelho que nunca entrou como coordenação (ex.: link copiado
    // da tela de um coordenador): abre a escala normal, sem pedir PIN da coordenação.
    let jaFoiCoord = false; try { jaFoiCoord = localStorage.getItem(KEY_JA_COORD) === '1'; } catch (e) { /* */ }
    const pediuCoordenacao = aba === 'geral' && !ehCoord() && jaFoiCoord;
    if (aba === 'geral' && !ehCoord()) { aba = 'escala'; mexerHash = true; }
    S.aba = aba;
    for (const b of document.querySelectorAll('.abas [data-aba]')) b.setAttribute('aria-selected', String(b.dataset.aba === aba));
    for (const id of Object.keys(ABAS)) $('#aba-' + id).hidden = id !== aba;
    if (mexerHash) history.replaceState(null, '', ABAS[aba] || location.pathname + location.search);
    render();
    if (aba === 'escala') centralizarDia();
    if (pediuCoordenacao) modalCoordenacao();
  }
  function abaDoHash() {
    const h = location.hash;
    return h === '#geral' || h === '#coordenacao' ? 'geral' : h === '#no-local' || h === '#mural' || h === '#presenca' ? 'presenca' : 'escala';
  }

  function selecionarDia(iso) {
    S.dia = iso;
    renderEscala();
    centralizarDia();
  }

  document.querySelector('.abas').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-aba]');
    if (b) trocarAba(b.dataset.aba);
  });
  window.addEventListener('hashchange', () => trocarAba(abaDoHash(), false));

  document.addEventListener('click', (ev) => {
    if (ev.target.closest('#modal')) return;
    const t = ev.target;
    let b;
    if ((b = t.closest('[data-dia]'))) return selecionarDia(b.dataset.dia);
    if ((b = t.closest('[data-rolar]'))) return $('#dias').scrollBy({ left: +b.dataset.rolar * 300, behavior: 'smooth' });
    if ((b = t.closest('[data-reservar]'))) return modalReservar(b.dataset.reservar);
    if ((b = t.closest('[data-checkin]'))) return modalCheckin(b.dataset.checkin);
    if (t.closest('[data-treino]')) return modalCheckin(null, true);
    if ((b = t.closest('[data-abrir]'))) return modalDetalhe(b.dataset.abrir);
    if ((b = t.closest('[data-foto-coord]'))) return modalVerFoto(b.dataset.fotoCoord);
    if ((b = t.closest('[data-ver-foto]'))) return modalVerFoto(b.dataset.verFoto);
    if ((b = t.closest('[data-ir-dia]'))) return selecionarDia(b.dataset.irDia);
    if (t.closest('[data-coord]')) return modalCoordenacao();
    if (t.closest('[data-sair-coord]')) return sairCoordenacao();
    if ((b = t.closest('[data-csv]'))) return baixarPlanilha(b);
    if ((b = t.closest('[data-bloquear]'))) return modalFechar(b.dataset.bloquear || S.dia);
    if ((b = t.closest('[data-reabrir]'))) return reabrir(b.dataset.reabrir, b);
    if (t.closest('[data-compartilhar]')) return compartilharDia();
    if (t.closest('[data-esquecer]')) { S.meuNome = ''; S.minhaMatricula = ''; try { localStorage.removeItem(KEY_MAT); } catch (e) { /* */ } try { localStorage.removeItem(KEY_NOME); } catch (e) { /* */ } return renderEscala(); }
    if (t.closest('[data-limpar-teste]')) {
      if (api.limpar && window.confirm('Apagar todos os dados do modo teste neste navegador?')) { api.limpar(); recarregar(); }
    }
  });

  $('#busca').addEventListener('input', (ev) => { S.busca = ev.target.value; renderGeral(); });
  $('#fotos-dia').addEventListener('change', (ev) => { S.fotosDia = ev.target.value; S.fotosItens = []; S.fotosChave = ''; S.fotosErro = ''; renderFotosCoord(); });
  $('#btn-imprimir').addEventListener('click', () => window.print());

  document.addEventListener('visibilitychange', () => { if (!document.hidden) recarregar(); });

  /* =====================================================================
     INÍCIO
     ===================================================================== */
  function diaInicial() {
    const hoje = hojeIso();
    return S.dias.find((d) => d >= hoje) || S.dias[S.dias.length - 1] || null;
  }

  function iniciar() {
    document.title = C.titulo || 'Escala';
    $('#titulo').textContent = C.titulo || 'Escala';
    $('#subtitulo').textContent = C.subtitulo || '';
    S.dia = diaInicial();

    if (online && !window.supabase) {
      aviso('Não foi possível carregar a conexão com o banco (Supabase). Verifique a internet e recarregue a página.', 'erro');
    } else if (api.modo === 'teste') {
      aviso(`<strong>Modo teste:</strong> os dados ficam só neste navegador. Para usar com a equipe, preencha o Supabase no <code>config.js</code>.
        PIN da coordenação no teste: <strong>${api.ADMIN}</strong>. <button type="button" class="btn-link" data-limpar-teste>apagar dados de teste</button>`);
    }

    trocarAba(abaDoHash(), false);
    setConexao(api.modo === 'teste' ? 'teste' : 'conectando');
    recarregar().then(() => {
      api.assinar(agendarRecarga, setConexao);
    });

    setInterval(render, 30000);                                   // atualiza status (aguardando, sem registro…)
    if (api.modo === 'online') setInterval(recarregar, 60000);    // segurança extra além do tempo real
  }

  iniciar();
})();
