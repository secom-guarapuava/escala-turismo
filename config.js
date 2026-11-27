/* =====================================================================
   CONFIGURAÇÃO DA ESCALA — é só este arquivo que você precisa editar.
   ===================================================================== */
window.ESCALA_CONFIG = {

  /* Textos do topo */
  titulo: "Escala Brinquedos Praça 9 de Dezembro",
  subtitulo: "Carrossel Aviões e Chapéu Mexicano · Guarapuava",

  /* Supabase (Project Settings > API).
     Enquanto estiver vazio, o site abre em MODO TESTE: os dados ficam só
     no navegador de quem está usando. Preencha para ficar online. */
  supabaseUrl: "https://ynpcvauswsfavogkrmwj.supabase.co",
  supabaseKey: "sb_publishable_TP02xk6cXnWu7spL8BLIuQ_3qLDAIt4",   // chave publishable (pública por natureza; nunca use a secret)

  /* Período da escala (AAAA-MM-DD) */
  periodo: { inicio: "2026-12-01", fim: "2026-12-23" },

  /* Dias da semana que funcionam: 0 = domingo, 1 = segunda ... 6 = sábado */
  diasDaSemana: [0, 1, 2, 3, 4, 5, 6],

  /* Datas sem funcionamento dentro do período */
  diasFechados: [
    // "2026-12-25",
  ],

  /* Horários padrão (valem para todos os locais) */
  turnos: [
    { inicio: "14:00", fim: "18:00" },
    { inicio: "18:00", fim: "22:00" },
  ],

  /* Dias com horário diferente do padrão (vale para todos os locais).
     Use os mesmos horários de "turnos" para o dia aparecer na Visão geral. */
  turnosPorDia: {
    "2026-12-01": [{ inicio: "18:00", fim: "22:00" }],
  },

  /* Locais / brinquedos.
     - id: nunca mude depois que a escala começar (é o que fica salvo no banco)
     - vagas: quantas pessoas por horário nesse local
     - turnos: opcional; se colocar, substitui os horários padrão só nesse local */
  locais: [
    { id: "carrossel",       nome: "Carrossel Aviões", cor: "#C2410C", vagas: 2, icone: "carrossel" },
    { id: "chapeu-mexicano", nome: "Chapéu Mexicano",  cor: "#0F766E", vagas: 2, icone: "chapeu" },
  ],

  /* "Estou no local" libera quantos minutos antes do turno começar.
     Se mudar aqui, mude também v_antecedencia no supabase/setup.sql. */
  checkinAntecedenciaMin: 60,

  /* Até quantas horas antes do turno a pessoa ainda pode trocar ou cancelar.
     Depois disso, só a coordenação. Se mudar aqui, mude também _prazo_troca no supabase/setup.sql. */
  trocaAntecedenciaHoras: 24,

  /* Quantos dias diferentes cada matrícula pode escolher.
     Se mudar aqui, mude também v_max_dias no supabase/setup.sql. */
  maxDiasPorMatricula: 2,

  /* Onde ficam os brinquedos. Na foto de presença, o site compara a localização
     do celular (GPS) com este ponto e escreve na marca d'água se a pessoa está
     no local da escala ou a quantos metros dele.
     Para ajustar o ponto: no Google Maps, segure o dedo sobre o lugar exato dos
     brinquedos e copie os dois números (latitude, longitude). */
  localDoEvento: "Praça 9 de Dezembro",
  coordenadasDoEvento: { lat: -25.39306, lng: -51.46500 },
  raioDoEventoMetros: 150,

  /* Fuso de Guarapuava */
  fusoHorario: "-03:00",
};
