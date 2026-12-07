export const COMPANION_LANGUAGES = ["en", "fr", "es", "it", "de", "pt"] as const;

export type CompanionLanguage = (typeof COMPANION_LANGUAGES)[number];

export type CompanionCopy = {
  name: string;
  connect: string;
  disconnect: string;
  discover: string;
  collect: string;
  viewResults: string;
  viewAvailable: string;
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
  nextRetailer: string;
  continueNext: string;
  retailer: string;
  analysis: string;
  scope: string;
  collected: string;
  position: string;
  retailerCollected: string;
  totalCollected: string;
  retailerComplete: string;
  retailerLimited: string;
  retailerFailed: string;
  refreshPage: string;
  noRetailer: string;
  connected: string;
  notConnected: string;
  working: string;
  pairingRefresh: string;
  terminalRetailers: string;
  terminalProducts: string;
  terminalOutcome: string;
};

export function fillCompanion(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => (key in values ? String(values[key]) : ""));
}

const copy: Record<CompanionLanguage, CompanionCopy> = {
  en: {
    name: "Athena Intelligence Companion",
    connect: "Open Athena to connect",
    disconnect: "Disconnect",
    discover: "Discover available categories",
    collect: "Collect market intelligence",
    viewResults: "View intelligence results",
    viewAvailable: "View available intelligence",
    openAthena: "Open Athena",
    unsupported: "This website is not currently part of your Athena Intelligence Network.",
    disconnected: "Pairing is completed within Athena.",
    idle: "Start an intelligence analysis in Athena.",
    awaiting: "Open the selected retailer category.",
    ready: "Collect market intelligence.",
    collecting: "Collecting market intelligence. Keep this tab open.",
    finalizing: "Preparing your intelligence.",
    completed: "Your intelligence is ready. View results in Athena.",
    partial: "Analysis ended with limited coverage.",
    failed: "Collection stopped before Athena could finish it. Open the retailer category and try again, or view what is already in Athena.",
    updateRequired: "This companion needs an update before it can collect market intelligence.",
    updateHow: "Reload the unpacked companion in chrome://extensions, then connect to Athena again.",
    nextRetailer: "Open the next retailer, then start collection there.",
    continueNext: "Open next retailer",
    retailer: "Retailer",
    analysis: "Intelligence analysis",
    scope: "Market scope",
    collected: "Products collected",
    position: "Retailer {position} of {total}",
    retailerCollected: "Products collected from {retailer}",
    totalCollected: "Total products collected",
    retailerComplete: "This retailer collection is complete. Open the next retailer, then start collection there.",
    retailerLimited: "This retailer collection ended with limited coverage. Open the next retailer, then start collection there.",
    retailerFailed: "This retailer collection failed. Open the next retailer, then start collection there.",
    refreshPage: "Refresh this page to reconnect Athena Intelligence Companion.",
    noRetailer: "No retailer page",
    connected: "Connected",
    notConnected: "Not connected",
    working: "Working…",
    pairingRefresh: "If Athena was already open, refresh that page after installing or reloading the companion.",
    terminalRetailers: "Retailers analyzed",
    terminalProducts: "Accepted products",
    terminalOutcome: "Execution outcome",
  },
  fr: {
    name: "Compagnon d'intelligence Athena",
    connect: "Ouvrir Athena pour se connecter",
    disconnect: "Déconnecter",
    discover: "Découvrir les catégories disponibles",
    collect: "Collecter l'intelligence de marché",
    viewResults: "Voir les résultats d'intelligence",
    viewAvailable: "Voir l'intelligence disponible",
    openAthena: "Ouvrir Athena",
    unsupported: "Ce site ne fait pas encore partie de votre réseau d'intelligence Athena.",
    disconnected: "L'appairage se termine dans Athena.",
    idle: "Lancez une analyse d'intelligence dans Athena.",
    awaiting: "Ouvrez la catégorie sélectionnée chez l'enseigne.",
    ready: "Collectez l'intelligence de marché.",
    collecting: "Collecte de l'intelligence de marché. Gardez cet onglet ouvert.",
    finalizing: "Préparation de votre intelligence.",
    completed: "Votre intelligence est prête. Consultez les résultats dans Athena.",
    partial: "L'analyse s'est terminée avec une couverture limitée.",
    failed: "La collecte s'est arrêtée avant la confirmation d'Athena. Ouvrez la catégorie de l'enseigne et réessayez, ou consultez ce qui est déjà dans Athena.",
    updateRequired: "Ce compagnon doit être mis à jour avant de collecter l'intelligence de marché.",
    updateHow: "Rechargez le compagnon décompressé dans chrome://extensions, puis reconnectez-vous à Athena.",
    nextRetailer: "Ouvrez l'enseigne suivante, puis lancez la collecte.",
    continueNext: "Ouvrir l'enseigne suivante",
    retailer: "Enseigne",
    analysis: "Analyse d'intelligence",
    scope: "Périmètre de marché",
    collected: "Produits collectés",
    position: "Enseigne {position} sur {total}",
    retailerCollected: "Produits collectés chez {retailer}",
    totalCollected: "Total des produits collectés",
    retailerComplete: "La collecte de cette enseigne est complète. Ouvrez l'enseigne suivante, puis lancez la collecte.",
    retailerLimited: "La collecte de cette enseigne s'est terminée avec une couverture limitée. Ouvrez l'enseigne suivante, puis lancez la collecte.",
    retailerFailed: "La collecte de cette enseigne a échoué. Ouvrez l'enseigne suivante, puis lancez la collecte.",
    refreshPage: "Actualisez cette page pour reconnecter le compagnon d'intelligence Athena.",
    noRetailer: "Aucune page d'enseigne",
    connected: "Connecté",
    notConnected: "Non connecté",
    working: "En cours…",
    pairingRefresh: "Si Athena était déjà ouverte, actualisez cette page après l'installation ou le rechargement du compagnon.",
    terminalRetailers: "Enseignes analysées",
    terminalProducts: "Produits acceptés",
    terminalOutcome: "Résultat de l'exécution",
  },
  es: {
    name: "Acompañante de inteligencia de Athena",
    connect: "Abrir Athena para conectar",
    disconnect: "Desconectar",
    discover: "Descubrir categorías disponibles",
    collect: "Recoger inteligencia de mercado",
    viewResults: "Ver resultados de inteligencia",
    viewAvailable: "Ver la inteligencia disponible",
    openAthena: "Abrir Athena",
    unsupported: "Este sitio no forma parte actualmente de su red de inteligencia de Athena.",
    disconnected: "El emparejamiento se completa dentro de Athena.",
    idle: "Inicie un análisis de inteligencia en Athena.",
    awaiting: "Abra la categoría seleccionada del minorista.",
    ready: "Recoja inteligencia de mercado.",
    collecting: "Recogiendo inteligencia de mercado. Mantenga esta pestaña abierta.",
    finalizing: "Preparando su inteligencia.",
    completed: "Su inteligencia está lista. Vea los resultados en Athena.",
    partial: "El análisis terminó con cobertura limitada.",
    failed: "La recolección se detuvo antes de que Athena pudiera finalizarla. Abra la categoría del minorista e inténtelo de nuevo, o vea lo que ya está en Athena.",
    updateRequired: "Este acompañante necesita una actualización antes de recoger inteligencia de mercado.",
    updateHow: "Vuelva a cargar el acompañante sin empaquetar en chrome://extensions y conéctese de nuevo a Athena.",
    nextRetailer: "Abra el siguiente minorista y empiece la recolección allí.",
    continueNext: "Abrir el siguiente minorista",
    retailer: "Minorista",
    analysis: "Análisis de inteligencia",
    scope: "Alcance de mercado",
    collected: "Productos recogidos",
    position: "Minorista {position} de {total}",
    retailerCollected: "Productos recogidos de {retailer}",
    totalCollected: "Total de productos recogidos",
    retailerComplete: "La recolección de este minorista está completa. Abra el siguiente minorista y empiece la recolección allí.",
    retailerLimited: "La recolección de este minorista terminó con cobertura limitada. Abra el siguiente minorista y empiece la recolección allí.",
    retailerFailed: "La recolección de este minorista falló. Abra el siguiente minorista y empiece la recolección allí.",
    refreshPage: "Actualice esta página para volver a conectar el acompañante de inteligencia de Athena.",
    noRetailer: "Ninguna página de minorista",
    connected: "Conectado",
    notConnected: "No conectado",
    working: "En curso…",
    pairingRefresh: "Si Athena ya estaba abierta, actualice esa página después de instalar o recargar el acompañante.",
    terminalRetailers: "Minoristas analizados",
    terminalProducts: "Productos aceptados",
    terminalOutcome: "Resultado de la ejecución",
  },
  it: {
    name: "Compagno di intelligence Athena",
    connect: "Aprire Athena per connettersi",
    disconnect: "Disconnettere",
    discover: "Scoprire le categorie disponibili",
    collect: "Raccogliere intelligence di mercato",
    viewResults: "Vedere i risultati di intelligence",
    viewAvailable: "Vedi l'intelligence disponibile",
    openAthena: "Aprire Athena",
    unsupported: "Questo sito non fa attualmente parte della sua rete di intelligence Athena.",
    disconnected: "L'associazione si completa in Athena.",
    idle: "Avvii un'analisi di intelligence in Athena.",
    awaiting: "Apra la categoria selezionata del rivenditore.",
    ready: "Raccogli intelligence di mercato.",
    collecting: "Raccolta dell'intelligence di mercato. Tenga aperta questa scheda.",
    finalizing: "Preparazione della sua intelligence.",
    completed: "La sua intelligence è pronta. Veda i risultati in Athena.",
    partial: "L'analisi si è conclusa con una copertura limitata.",
    failed: "La raccolta si è interrotta prima della conferma di Athena. Apra la categoria del rivenditore e riprovi, oppure veda ciò che è già in Athena.",
    updateRequired: "Questo compagno deve essere aggiornato prima di raccogliere intelligence di mercato.",
    updateHow: "Ricarichi il compagno non compresso in chrome://extensions, poi si riconnetta ad Athena.",
    nextRetailer: "Apra il rivenditore successivo, poi avvii la raccolta.",
    continueNext: "Aprire il rivenditore successivo",
    retailer: "Rivenditore",
    analysis: "Analisi di intelligence",
    scope: "Ambito di mercato",
    collected: "Prodotti raccolti",
    position: "Rivenditore {position} di {total}",
    retailerCollected: "Prodotti raccolti da {retailer}",
    totalCollected: "Totale dei prodotti raccolti",
    retailerComplete: "La raccolta di questo rivenditore è completa. Apra il rivenditore successivo, poi avvii la raccolta.",
    retailerLimited: "La raccolta di questo rivenditore è terminata con copertura limitata. Apra il rivenditore successivo, poi avvii la raccolta.",
    retailerFailed: "La raccolta di questo rivenditore non è riuscita. Apra il rivenditore successivo, poi avvii la raccolta.",
    refreshPage: "Aggiorni questa pagina per riconnettere il compagno di intelligence Athena.",
    noRetailer: "Nessuna pagina del rivenditore",
    connected: "Connesso",
    notConnected: "Non connesso",
    working: "In corso…",
    pairingRefresh: "Se Athena era già aperta, aggiorni quella pagina dopo l'installazione o il ricaricamento del compagno.",
    terminalRetailers: "Rivenditori analizzati",
    terminalProducts: "Prodotti accettati",
    terminalOutcome: "Esito dell'esecuzione",
  },
  de: {
    name: "Athena Intelligence Companion",
    connect: "Athena öffnen, um sich zu verbinden",
    disconnect: "Trennen",
    discover: "Verfügbare Kategorien entdecken",
    collect: "Marktintelligenz erfassen",
    viewResults: "Intelligenzergebnisse ansehen",
    viewAvailable: "Verfügbare Intelligence ansehen",
    openAthena: "Athena öffnen",
    unsupported: "Diese Website gehört derzeit nicht zu Ihrem Athena Intelligence Netzwerk.",
    disconnected: "Die Kopplung wird in Athena abgeschlossen.",
    idle: "Starten Sie eine Intelligenzanalyse in Athena.",
    awaiting: "Öffnen Sie die ausgewählte Händlerkategorie.",
    ready: "Marktintelligenz erfassen.",
    collecting: "Marktintelligenz wird erfasst. Lassen Sie diesen Tab geöffnet.",
    finalizing: "Ihre Intelligenz wird vorbereitet.",
    completed: "Ihre Intelligenz ist bereit. Ergebnisse in Athena ansehen.",
    partial: "Die Analyse endete mit begrenzter Abdeckung.",
    failed: "Die Erfassung wurde unterbrochen, bevor Athena sie abschließen konnte. Öffnen Sie die Händlerkategorie und versuchen Sie es erneut, oder sehen Sie sich an, was bereits in Athena liegt.",
    updateRequired: "Dieser Companion muss aktualisiert werden, bevor Marktintelligenz erfasst werden kann.",
    updateHow: "Laden Sie den entpackten Companion unter chrome://extensions neu und verbinden Sie sich erneut mit Athena.",
    nextRetailer: "Öffnen Sie den nächsten Händler und starten Sie die Erfassung dort.",
    continueNext: "Nächsten Händler öffnen",
    retailer: "Händler",
    analysis: "Intelligenzanalyse",
    scope: "Marktumfang",
    collected: "Erfasste Produkte",
    position: "Händler {position} von {total}",
    retailerCollected: "Produkte erfasst bei {retailer}",
    totalCollected: "Erfasste Produkte insgesamt",
    retailerComplete: "Die Erfassung dieses Händlers ist vollständig. Öffnen Sie den nächsten Händler und starten Sie die Erfassung dort.",
    retailerLimited: "Die Erfassung dieses Händlers endete mit begrenzter Abdeckung. Öffnen Sie den nächsten Händler und starten Sie die Erfassung dort.",
    retailerFailed: "Die Erfassung dieses Händlers ist fehlgeschlagen. Öffnen Sie den nächsten Händler und starten Sie die Erfassung dort.",
    refreshPage: "Aktualisieren Sie diese Seite, um den Athena Intelligence Companion erneut zu verbinden.",
    noRetailer: "Keine Händlerseite",
    connected: "Verbunden",
    notConnected: "Nicht verbunden",
    working: "Wird ausgeführt…",
    pairingRefresh: "Wenn Athena bereits geöffnet war, aktualisieren Sie diese Seite nach der Installation oder dem Neuladen des Companions.",
    terminalRetailers: "Analysierte Händler",
    terminalProducts: "Akzeptierte Produkte",
    terminalOutcome: "Ausführungsergebnis",
  },
  pt: {
    name: "Companheiro de inteligência Athena",
    connect: "Abrir a Athena para ligar",
    disconnect: "Desligar",
    discover: "Descobrir categorias disponíveis",
    collect: "Recolher inteligência de mercado",
    viewResults: "Ver resultados de inteligência",
    viewAvailable: "Ver a inteligência disponível",
    openAthena: "Abrir a Athena",
    unsupported: "Este website não faz atualmente parte da sua rede de inteligência Athena.",
    disconnected: "O emparelhamento é concluído na Athena.",
    idle: "Inicie uma análise de inteligência na Athena.",
    awaiting: "Abra a categoria selecionada do retalhista.",
    ready: "Recolha inteligência de mercado.",
    collecting: "A recolher inteligência de mercado. Mantenha este separador aberto.",
    finalizing: "A preparar a sua inteligência.",
    completed: "A sua inteligência está pronta. Veja os resultados na Athena.",
    partial: "A análise terminou com cobertura limitada.",
    failed: "A recolha parou antes de a Athena a concluir. Abra a categoria do retalhista e tente de novo, ou veja o que já está na Athena.",
    updateRequired: "Este companheiro precisa de uma atualização antes de recolher inteligência de mercado.",
    updateHow: "Recarregue o companheiro descompactado em chrome://extensions e ligue-se novamente à Athena.",
    nextRetailer: "Abra o retalhista seguinte e inicie a recolha aí.",
    continueNext: "Abrir o retalhista seguinte",
    retailer: "Retalhista",
    analysis: "Análise de inteligência",
    scope: "Âmbito de mercado",
    collected: "Produtos recolhidos",
    position: "Retalhista {position} de {total}",
    retailerCollected: "Produtos recolhidos de {retailer}",
    totalCollected: "Total de produtos recolhidos",
    retailerComplete: "A recolha deste retalhista está completa. Abra o retalhista seguinte e inicie a recolha aí.",
    retailerLimited: "A recolha deste retalhista terminou com cobertura limitada. Abra o retalhista seguinte e inicie a recolha aí.",
    retailerFailed: "A recolha deste retalhista falhou. Abra o retalhista seguinte e inicie a recolha aí.",
    refreshPage: "Atualize esta página para voltar a ligar o companheiro de inteligência Athena.",
    noRetailer: "Nenhuma página de retalhista",
    connected: "Ligado",
    notConnected: "Não ligado",
    working: "Em curso…",
    pairingRefresh: "Se a Athena já estava aberta, atualize essa página depois de instalar ou recarregar o companheiro.",
    terminalRetailers: "Retalhistas analisados",
    terminalProducts: "Produtos aceites",
    terminalOutcome: "Resultado da execução",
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
