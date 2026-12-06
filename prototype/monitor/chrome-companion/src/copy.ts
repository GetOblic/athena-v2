export const COMPANION_LANGUAGES = ["en", "fr", "es", "it", "de", "pt"] as const;

export type CompanionLanguage = (typeof COMPANION_LANGUAGES)[number];

export type CompanionCopy = {
  name: string;
  connect: string;
  disconnect: string;
  discover: string;
  collect: string;
  viewResults: string;
  openAthena: string;
  unsupported: string;
  disconnected: string;
  idle: string;
  awaiting: string;
  ready: string;
  collecting: string;
  finalizing: string;
  completed: string;
  partial: string;
  failed: string;
  updateRequired: string;
  updateHow: string;
  retailer: string;
  analysis: string;
  scope: string;
  collected: string;
  noRetailer: string;
  connected: string;
  notConnected: string;
};

const copy: Record<CompanionLanguage, CompanionCopy> = {
  en: {
    name: "Athena Intelligence Companion",
    connect: "Connect to Athena",
    disconnect: "Disconnect",
    discover: "Discover available categories",
    collect: "Collect market intelligence",
    viewResults: "View intelligence results",
    openAthena: "Open Athena",
    unsupported: "This website is not currently part of your Athena Intelligence Network.",
    disconnected: "Connect to Athena.",
    idle: "Start an intelligence analysis in Athena.",
    awaiting: "Open the selected retailer category.",
    ready: "Collect market intelligence.",
    collecting: "Collecting market intelligence. Keep this tab open.",
    finalizing: "Preparing your intelligence.",
    completed: "Your intelligence is ready. View results in Athena.",
    partial: "Collection finished with limited coverage. View available intelligence in Athena.",
    failed: "Collection stopped before Athena could finish it. Open the retailer category and try again, or view what is already in Athena.",
    updateRequired: "This companion needs an update before it can collect market intelligence.",
    updateHow: "Reload the unpacked companion in chrome://extensions, then connect to Athena again.",
    retailer: "Retailer",
    analysis: "Intelligence analysis",
    scope: "Market scope",
    collected: "Products collected",
    noRetailer: "No retailer page",
    connected: "Connected",
    notConnected: "Not connected",
  },
  fr: {
    name: "Compagnon d'intelligence Athena",
    connect: "Se connecter à Athena",
    disconnect: "Déconnecter",
    discover: "Découvrir les catégories disponibles",
    collect: "Collecter l'intelligence de marché",
    viewResults: "Voir les résultats d'intelligence",
    openAthena: "Ouvrir Athena",
    unsupported: "Ce site ne fait pas encore partie de votre réseau d'intelligence Athena.",
    disconnected: "Connectez-vous à Athena.",
    idle: "Lancez une analyse d'intelligence dans Athena.",
    awaiting: "Ouvrez la catégorie sélectionnée chez l'enseigne.",
    ready: "Collectez l'intelligence de marché.",
    collecting: "Collecte de l'intelligence de marché. Gardez cet onglet ouvert.",
    finalizing: "Préparation de votre intelligence.",
    completed: "Votre intelligence est prête. Consultez les résultats dans Athena.",
    partial: "La collecte s'est terminée avec une couverture limitée. Consultez l'intelligence disponible dans Athena.",
    failed: "La collecte s'est arrêtée avant la confirmation d'Athena. Ouvrez la catégorie de l'enseigne et réessayez, ou consultez ce qui est déjà dans Athena.",
    updateRequired: "Ce compagnon doit être mis à jour avant de collecter l'intelligence de marché.",
    updateHow: "Rechargez le compagnon décompressé dans chrome://extensions, puis reconnectez-vous à Athena.",
    retailer: "Enseigne",
    analysis: "Analyse d'intelligence",
    scope: "Périmètre de marché",
    collected: "Produits collectés",
    noRetailer: "Aucune page d'enseigne",
    connected: "Connecté",
    notConnected: "Non connecté",
  },
  es: {
    name: "Acompañante de inteligencia de Athena",
    connect: "Conectar con Athena",
    disconnect: "Desconectar",
    discover: "Descubrir categorías disponibles",
    collect: "Recoger inteligencia de mercado",
    viewResults: "Ver resultados de inteligencia",
    openAthena: "Abrir Athena",
    unsupported: "Este sitio no forma parte actualmente de su red de inteligencia de Athena.",
    disconnected: "Conecte con Athena.",
    idle: "Inicie un análisis de inteligencia en Athena.",
    awaiting: "Abra la categoría seleccionada del minorista.",
    ready: "Recoja inteligencia de mercado.",
    collecting: "Recogiendo inteligencia de mercado. Mantenga esta pestaña abierta.",
    finalizing: "Preparando su inteligencia.",
    completed: "Su inteligencia está lista. Vea los resultados en Athena.",
    partial: "La recolección terminó con cobertura limitada. Vea la inteligencia disponible en Athena.",
    failed: "La recolección se detuvo antes de que Athena pudiera finalizarla. Abra la categoría del minorista e inténtelo de nuevo, o vea lo que ya está en Athena.",
    updateRequired: "Este acompañante necesita una actualización antes de recoger inteligencia de mercado.",
    updateHow: "Vuelva a cargar el acompañante sin empaquetar en chrome://extensions y conéctese de nuevo a Athena.",
    retailer: "Minorista",
    analysis: "Análisis de inteligencia",
    scope: "Alcance de mercado",
    collected: "Productos recogidos",
    noRetailer: "Ninguna página de minorista",
    connected: "Conectado",
    notConnected: "No conectado",
  },
  it: {
    name: "Compagno di intelligence Athena",
    connect: "Connettersi ad Athena",
    disconnect: "Disconnettere",
    discover: "Scoprire le categorie disponibili",
    collect: "Raccogliere intelligence di mercato",
    viewResults: "Vedere i risultati di intelligence",
    openAthena: "Aprire Athena",
    unsupported: "Questo sito non fa attualmente parte della sua rete di intelligence Athena.",
    disconnected: "Si connetta ad Athena.",
    idle: "Avvii un'analisi di intelligence in Athena.",
    awaiting: "Apra la categoria selezionata del rivenditore.",
    ready: "Raccogli intelligence di mercato.",
    collecting: "Raccolta dell'intelligence di mercato. Tenga aperta questa scheda.",
    finalizing: "Preparazione della sua intelligence.",
    completed: "La sua intelligence è pronta. Veda i risultati in Athena.",
    partial: "La raccolta è terminata con copertura limitata. Veda l'intelligence disponibile in Athena.",
    failed: "La raccolta si è interrotta prima della conferma di Athena. Apra la categoria del rivenditore e riprovi, oppure veda ciò che è già in Athena.",
    updateRequired: "Questo compagno deve essere aggiornato prima di raccogliere intelligence di mercato.",
    updateHow: "Ricarichi il compagno non compresso in chrome://extensions, poi si riconnetta ad Athena.",
    retailer: "Rivenditore",
    analysis: "Analisi di intelligence",
    scope: "Ambito di mercato",
    collected: "Prodotti raccolti",
    noRetailer: "Nessuna pagina del rivenditore",
    connected: "Connesso",
    notConnected: "Non connesso",
  },
  de: {
    name: "Athena Intelligence Companion",
    connect: "Mit Athena verbinden",
    disconnect: "Trennen",
    discover: "Verfügbare Kategorien entdecken",
    collect: "Marktintelligenz erfassen",
    viewResults: "Intelligenzergebnisse ansehen",
    openAthena: "Athena öffnen",
    unsupported: "Diese Website gehört derzeit nicht zu Ihrem Athena Intelligence Netzwerk.",
    disconnected: "Verbinden Sie sich mit Athena.",
    idle: "Starten Sie eine Intelligenzanalyse in Athena.",
    awaiting: "Öffnen Sie die ausgewählte Händlerkategorie.",
    ready: "Marktintelligenz erfassen.",
    collecting: "Marktintelligenz wird erfasst. Lassen Sie diesen Tab geöffnet.",
    finalizing: "Ihre Intelligenz wird vorbereitet.",
    completed: "Ihre Intelligenz ist bereit. Ergebnisse in Athena ansehen.",
    partial: "Die Erfassung endete mit begrenzter Abdeckung. Verfügbare Intelligenz in Athena ansehen.",
    failed: "Die Erfassung wurde unterbrochen, bevor Athena sie abschließen konnte. Öffnen Sie die Händlerkategorie und versuchen Sie es erneut, oder sehen Sie sich an, was bereits in Athena liegt.",
    updateRequired: "Dieser Companion muss aktualisiert werden, bevor Marktintelligenz erfasst werden kann.",
    updateHow: "Laden Sie den entpackten Companion unter chrome://extensions neu und verbinden Sie sich erneut mit Athena.",
    retailer: "Händler",
    analysis: "Intelligenzanalyse",
    scope: "Marktumfang",
    collected: "Erfasste Produkte",
    noRetailer: "Keine Händlerseite",
    connected: "Verbunden",
    notConnected: "Nicht verbunden",
  },
  pt: {
    name: "Companheiro de inteligência Athena",
    connect: "Ligar à Athena",
    disconnect: "Desligar",
    discover: "Descobrir categorias disponíveis",
    collect: "Recolher inteligência de mercado",
    viewResults: "Ver resultados de inteligência",
    openAthena: "Abrir a Athena",
    unsupported: "Este website não faz atualmente parte da sua rede de inteligência Athena.",
    disconnected: "Ligue-se à Athena.",
    idle: "Inicie uma análise de inteligência na Athena.",
    awaiting: "Abra a categoria selecionada do retalhista.",
    ready: "Recolha inteligência de mercado.",
    collecting: "A recolher inteligência de mercado. Mantenha este separador aberto.",
    finalizing: "A preparar a sua inteligência.",
    completed: "A sua inteligência está pronta. Veja os resultados na Athena.",
    partial: "A recolha terminou com cobertura limitada. Veja a inteligência disponível na Athena.",
    failed: "A recolha parou antes de a Athena a concluir. Abra a categoria do retalhista e tente de novo, ou veja o que já está na Athena.",
    updateRequired: "Este companheiro precisa de uma atualização antes de recolher inteligência de mercado.",
    updateHow: "Recarregue o companheiro descompactado em chrome://extensions e ligue-se novamente à Athena.",
    retailer: "Retalhista",
    analysis: "Análise de inteligência",
    scope: "Âmbito de mercado",
    collected: "Produtos recolhidos",
    noRetailer: "Nenhuma página de retalhista",
    connected: "Ligado",
    notConnected: "Não ligado",
  },
};

const LANGUAGE_SET = new Set<string>(COMPANION_LANGUAGES);

export function acceptedCompanionLanguage(value: unknown): CompanionLanguage | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toLowerCase().split("-")[0] ?? "";
  return LANGUAGE_SET.has(code) ? (code as CompanionLanguage) : null;
}

export function companionLanguage(preference: unknown, browserLanguages: readonly string[]): CompanionLanguage {
  const preferred = acceptedCompanionLanguage(preference);
  if (preferred) return preferred;
  for (const tag of browserLanguages) {
    const accepted = acceptedCompanionLanguage(tag);
    if (accepted) return accepted;
  }
  return "en";
}

export function companionCopy(language: CompanionLanguage): CompanionCopy {
  return copy[language];
}
