export const COMPANION_LANGUAGES = ["en", "fr", "es", "it", "de", "pt"] as const;

export type CompanionLanguage = (typeof COMPANION_LANGUAGES)[number];

export type CompanionCopy = {
  name: string;
  connect: string;
  disconnect: string;
  disconnectInAthena: string;
  discover: string;
  discoverEmpty: string;
  discoverFailed: string;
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
    name: "Athena Browser Assistant",
    connect: "Open Athena to connect",
    disconnect: "Disconnect",
    disconnectInAthena: "Disconnect in Athena. This browser stays connected until Athena confirms it.",
    discover: "Discover available categories",
    discoverEmpty: "No categories found.",
    discoverFailed: "Categories could not be discovered. Try again.",
    collect: "Collect market intelligence",
    viewResults: "View intelligence results",
    viewAvailable: "View available intelligence",
    openAthena: "Open Athena",
    unsupported: "This website is not currently part of your Athena Intelligence Network.",
    disconnected: "Pairing is completed within Athena.",
    idle: "Start an intelligence analysis in Athena.",
    awaiting: "Athena is preparing the selected category.",
    ready: "Collect market intelligence.",
    collecting: "Collecting market intelligence. Keep this tab open.",
    finalizing: "Preparing your intelligence.",
    completed: "Your intelligence is ready. View results in Athena.",
    partial: "Analysis ended with limited coverage.",
    failed: "Collection stopped before Athena could finish it. Resume from Athena, or view what is already available.",
    updateRequired: "Athena Browser Assistant needs an update before it can collect market intelligence.",
    updateHow: "Reload the unpacked companion in chrome://extensions, then connect to Athena again.",
    nextRetailer: "Athena continues with the next retailer.",
    continueNext: "Open next retailer",
    retailer: "Retailer",
    analysis: "Intelligence analysis",
    scope: "Market scope",
    collected: "Products collected",
    position: "Retailer {position} of {total}",
    retailerCollected: "Products collected from {retailer}",
    totalCollected: "Total products collected",
    retailerComplete: "This retailer is complete. Athena continues with the next retailer.",
    retailerLimited: "This retailer ended with limited coverage. Athena continues with the next retailer.",
    retailerFailed: "This retailer could not be completed. Athena continues with the next retailer.",
    refreshPage: "Refresh this page to reconnect Athena Browser Assistant.",
    noRetailer: "No retailer page",
    connected: "Connected",
    notConnected: "Not connected",
    working: "Working…",
    pairingRefresh: "If Athena was already open, refresh that page after installing or reloading Athena Browser Assistant.",
    terminalRetailers: "Retailers analyzed",
    terminalProducts: "Accepted products",
    terminalOutcome: "Execution outcome",
  },
  fr: {
    name: "Assistant navigateur Athena",
    connect: "Ouvrir Athena pour se connecter",
    disconnect: "Déconnecter",
    disconnectInAthena: "Déconnectez-vous dans Athena. Ce navigateur reste connecté tant qu'Athena ne l'a pas confirmé.",
    discover: "Découvrir les catégories disponibles",
    discoverEmpty: "Aucune catégorie trouvée.",
    discoverFailed: "Les catégories n'ont pas pu être découvertes. Réessayez.",
    collect: "Collecter l'intelligence de marché",
    viewResults: "Voir les résultats d'intelligence",
    viewAvailable: "Voir l'intelligence disponible",
    openAthena: "Ouvrir Athena",
    unsupported: "Ce site ne fait pas encore partie de votre réseau d'intelligence Athena.",
    disconnected: "L'appairage se termine dans Athena.",
    idle: "Lancez une analyse d'intelligence dans Athena.",
    awaiting: "Athena prépare la catégorie sélectionnée.",
    ready: "Collectez l'intelligence de marché.",
    collecting: "Collecte de l'intelligence de marché. Gardez cet onglet ouvert.",
    finalizing: "Préparation de votre intelligence.",
    completed: "Votre intelligence est prête. Consultez les résultats dans Athena.",
    partial: "L'analyse s'est terminée avec une couverture limitée.",
    failed: "La collecte s'est arrêtée avant la confirmation d'Athena. Reprenez depuis Athena, ou consultez ce qui est déjà disponible.",
    updateRequired: "L'assistant navigateur Athena doit être mis à jour avant de collecter l'intelligence de marché.",
    updateHow: "Rechargez le compagnon décompressé dans chrome://extensions, puis reconnectez-vous à Athena.",
    nextRetailer: "Athena continue avec l'enseigne suivante.",
    continueNext: "Ouvrir l'enseigne suivante",
    retailer: "Enseigne",
    analysis: "Analyse d'intelligence",
    scope: "Périmètre de marché",
    collected: "Produits collectés",
    position: "Enseigne {position} sur {total}",
    retailerCollected: "Produits collectés chez {retailer}",
    totalCollected: "Total des produits collectés",
    retailerComplete: "Cette enseigne est complète. Athena continue avec l'enseigne suivante.",
    retailerLimited: "Cette enseigne s'est terminée avec une couverture limitée. Athena continue avec l'enseigne suivante.",
    retailerFailed: "Cette enseigne n'a pas pu être terminée. Athena continue avec l'enseigne suivante.",
    refreshPage: "Actualisez cette page pour reconnecter l'assistant navigateur Athena.",
    noRetailer: "Aucune page d'enseigne",
    connected: "Connecté",
    notConnected: "Non connecté",
    working: "En cours…",
    pairingRefresh: "Si Athena était déjà ouverte, actualisez cette page après l'installation ou le rechargement de l'assistant navigateur Athena.",
    terminalRetailers: "Enseignes analysées",
    terminalProducts: "Produits acceptés",
    terminalOutcome: "Résultat de l'exécution",
  },
  es: {
    name: "Asistente de navegador Athena",
    connect: "Abrir Athena para conectar",
    disconnect: "Desconectar",
    disconnectInAthena: "Desconecte en Athena. Este navegador sigue conectado hasta que Athena lo confirme.",
    discover: "Descubrir categorías disponibles",
    discoverEmpty: "No se encontraron categorías.",
    discoverFailed: "No se pudieron descubrir las categorías. Inténtelo de nuevo.",
    collect: "Recoger inteligencia de mercado",
    viewResults: "Ver resultados de inteligencia",
    viewAvailable: "Ver la inteligencia disponible",
    openAthena: "Abrir Athena",
    unsupported: "Este sitio no forma parte actualmente de su red de inteligencia de Athena.",
    disconnected: "El emparejamiento se completa dentro de Athena.",
    idle: "Inicie un análisis de inteligencia en Athena.",
    awaiting: "Athena está preparando la categoría seleccionada.",
    ready: "Recoja inteligencia de mercado.",
    collecting: "Recogiendo inteligencia de mercado. Mantenga esta pestaña abierta.",
    finalizing: "Preparando su inteligencia.",
    completed: "Su inteligencia está lista. Vea los resultados en Athena.",
    partial: "El análisis terminó con cobertura limitada.",
    failed: "La recolección se detuvo antes de que Athena pudiera finalizarla. Reanúdela desde Athena, o vea lo que ya está disponible.",
    updateRequired: "El asistente de navegador Athena necesita una actualización antes de recoger inteligencia de mercado.",
    updateHow: "Vuelva a cargar el acompañante sin empaquetar en chrome://extensions y conéctese de nuevo a Athena.",
    nextRetailer: "Athena continúa con el siguiente minorista.",
    continueNext: "Abrir el siguiente minorista",
    retailer: "Minorista",
    analysis: "Análisis de inteligencia",
    scope: "Alcance de mercado",
    collected: "Productos recogidos",
    position: "Minorista {position} de {total}",
    retailerCollected: "Productos recogidos de {retailer}",
    totalCollected: "Total de productos recogidos",
    retailerComplete: "Este minorista está completo. Athena continúa con el siguiente minorista.",
    retailerLimited: "Este minorista terminó con cobertura limitada. Athena continúa con el siguiente minorista.",
    retailerFailed: "Este minorista no pudo completarse. Athena continúa con el siguiente minorista.",
    refreshPage: "Actualice esta página para volver a conectar el asistente de navegador Athena.",
    noRetailer: "Ninguna página de minorista",
    connected: "Conectado",
    notConnected: "No conectado",
    working: "En curso…",
    pairingRefresh: "Si Athena ya estaba abierta, actualice esa página después de instalar o recargar el asistente de navegador Athena.",
    terminalRetailers: "Minoristas analizados",
    terminalProducts: "Productos aceptados",
    terminalOutcome: "Resultado de la ejecución",
  },
  it: {
    name: "Assistente browser Athena",
    connect: "Aprire Athena per connettersi",
    disconnect: "Disconnettere",
    disconnectInAthena: "Disconnetti in Athena. Questo browser resta connesso finché Athena non lo conferma.",
    discover: "Scoprire le categorie disponibili",
    discoverEmpty: "Nessuna categoria trovata.",
    discoverFailed: "Non è stato possibile scoprire le categorie. Riprova.",
    collect: "Raccogliere intelligence di mercato",
    viewResults: "Vedere i risultati di intelligence",
    viewAvailable: "Vedi l'intelligence disponibile",
    openAthena: "Aprire Athena",
    unsupported: "Questo sito non fa attualmente parte della sua rete di intelligence Athena.",
    disconnected: "L'associazione si completa in Athena.",
    idle: "Avvii un'analisi di intelligence in Athena.",
    awaiting: "Athena sta preparando la categoria selezionata.",
    ready: "Raccogli intelligence di mercato.",
    collecting: "Raccolta dell'intelligence di mercato. Tenga aperta questa scheda.",
    finalizing: "Preparazione della sua intelligence.",
    completed: "La sua intelligence è pronta. Veda i risultati in Athena.",
    partial: "L'analisi si è conclusa con una copertura limitata.",
    failed: "La raccolta si è interrotta prima della conferma di Athena. La riprenda da Athena, oppure veda ciò che è già disponibile.",
    updateRequired: "L'assistente browser Athena deve essere aggiornato prima di raccogliere intelligence di mercato.",
    updateHow: "Ricarichi il compagno non compresso in chrome://extensions, poi si riconnetta ad Athena.",
    nextRetailer: "Athena continua con il rivenditore successivo.",
    continueNext: "Aprire il rivenditore successivo",
    retailer: "Rivenditore",
    analysis: "Analisi di intelligence",
    scope: "Ambito di mercato",
    collected: "Prodotti raccolti",
    position: "Rivenditore {position} di {total}",
    retailerCollected: "Prodotti raccolti da {retailer}",
    totalCollected: "Totale dei prodotti raccolti",
    retailerComplete: "Questo rivenditore è completo. Athena continua con il rivenditore successivo.",
    retailerLimited: "Questo rivenditore è terminato con copertura limitata. Athena continua con il rivenditore successivo.",
    retailerFailed: "Questo rivenditore non ha potuto essere completato. Athena continua con il rivenditore successivo.",
    refreshPage: "Aggiorni questa pagina per riconnettere l'assistente browser Athena.",
    noRetailer: "Nessuna pagina del rivenditore",
    connected: "Connesso",
    notConnected: "Non connesso",
    working: "In corso…",
    pairingRefresh: "Se Athena era già aperta, aggiorni quella pagina dopo l'installazione o il ricaricamento dell'assistente browser Athena.",
    terminalRetailers: "Rivenditori analizzati",
    terminalProducts: "Prodotti accettati",
    terminalOutcome: "Esito dell'esecuzione",
  },
  de: {
    name: "Athena Browser-Assistent",
    connect: "Athena öffnen, um sich zu verbinden",
    disconnect: "Trennen",
    disconnectInAthena: "Trennen Sie die Verbindung in Athena. Dieser Browser bleibt verbunden, bis Athena dies bestätigt.",
    discover: "Verfügbare Kategorien entdecken",
    discoverEmpty: "Keine Kategorien gefunden.",
    discoverFailed: "Kategorien konnten nicht ermittelt werden. Versuchen Sie es erneut.",
    collect: "Marktintelligenz erfassen",
    viewResults: "Intelligenzergebnisse ansehen",
    viewAvailable: "Verfügbare Intelligence ansehen",
    openAthena: "Athena öffnen",
    unsupported: "Diese Website gehört derzeit nicht zu Ihrem Athena Intelligence Netzwerk.",
    disconnected: "Die Kopplung wird in Athena abgeschlossen.",
    idle: "Starten Sie eine Intelligenzanalyse in Athena.",
    awaiting: "Athena bereitet die ausgewählte Kategorie vor.",
    ready: "Marktintelligenz erfassen.",
    collecting: "Marktintelligenz wird erfasst. Lassen Sie diesen Tab geöffnet.",
    finalizing: "Ihre Intelligenz wird vorbereitet.",
    completed: "Ihre Intelligenz ist bereit. Ergebnisse in Athena ansehen.",
    partial: "Die Analyse endete mit begrenzter Abdeckung.",
    failed: "Die Erfassung wurde unterbrochen, bevor Athena sie abschließen konnte. Setzen Sie sie in Athena fort, oder sehen Sie sich an, was bereits verfügbar ist.",
    updateRequired: "Der Athena Browser-Assistent muss aktualisiert werden, bevor Marktintelligenz erfasst werden kann.",
    updateHow: "Laden Sie den entpackten Companion unter chrome://extensions neu und verbinden Sie sich erneut mit Athena.",
    nextRetailer: "Athena fährt mit dem nächsten Händler fort.",
    continueNext: "Nächsten Händler öffnen",
    retailer: "Händler",
    analysis: "Intelligenzanalyse",
    scope: "Marktumfang",
    collected: "Erfasste Produkte",
    position: "Händler {position} von {total}",
    retailerCollected: "Produkte erfasst bei {retailer}",
    totalCollected: "Erfasste Produkte insgesamt",
    retailerComplete: "Dieser Händler ist vollständig. Athena fährt mit dem nächsten Händler fort.",
    retailerLimited: "Dieser Händler endete mit begrenzter Abdeckung. Athena fährt mit dem nächsten Händler fort.",
    retailerFailed: "Dieser Händler konnte nicht abgeschlossen werden. Athena fährt mit dem nächsten Händler fort.",
    refreshPage: "Aktualisieren Sie diese Seite, um den Athena Browser-Assistenten erneut zu verbinden.",
    noRetailer: "Keine Händlerseite",
    connected: "Verbunden",
    notConnected: "Nicht verbunden",
    working: "Wird ausgeführt…",
    pairingRefresh: "Wenn Athena bereits geöffnet war, aktualisieren Sie diese Seite nach der Installation oder dem Neuladen des Athena Browser-Assistenten.",
    terminalRetailers: "Analysierte Händler",
    terminalProducts: "Akzeptierte Produkte",
    terminalOutcome: "Ausführungsergebnis",
  },
  pt: {
    name: "Assistente de navegador Athena",
    connect: "Abrir a Athena para ligar",
    disconnect: "Desligar",
    disconnectInAthena: "Desligue na Athena. Este navegador permanece ligado até a Athena confirmar.",
    discover: "Descobrir categorias disponíveis",
    discoverEmpty: "Nenhuma categoria encontrada.",
    discoverFailed: "Não foi possível descobrir as categorias. Tente novamente.",
    collect: "Recolher inteligência de mercado",
    viewResults: "Ver resultados de inteligência",
    viewAvailable: "Ver a inteligência disponível",
    openAthena: "Abrir a Athena",
    unsupported: "Este website não faz atualmente parte da sua rede de inteligência Athena.",
    disconnected: "O emparelhamento é concluído na Athena.",
    idle: "Inicie uma análise de inteligência na Athena.",
    awaiting: "A Athena está a preparar a categoria selecionada.",
    ready: "Recolha inteligência de mercado.",
    collecting: "A recolher inteligência de mercado. Mantenha este separador aberto.",
    finalizing: "A preparar a sua inteligência.",
    completed: "A sua inteligência está pronta. Veja os resultados na Athena.",
    partial: "A análise terminou com cobertura limitada.",
    failed: "A recolha parou antes de a Athena a concluir. Retome-a na Athena, ou veja o que já está disponível.",
    updateRequired: "O assistente de navegador Athena precisa de uma atualização antes de recolher inteligência de mercado.",
    updateHow: "Recarregue o companheiro descompactado em chrome://extensions e ligue-se novamente à Athena.",
    nextRetailer: "A Athena continua com o retalhista seguinte.",
    continueNext: "Abrir o retalhista seguinte",
    retailer: "Retalhista",
    analysis: "Análise de inteligência",
    scope: "Âmbito de mercado",
    collected: "Produtos recolhidos",
    position: "Retalhista {position} de {total}",
    retailerCollected: "Produtos recolhidos de {retailer}",
    totalCollected: "Total de produtos recolhidos",
    retailerComplete: "Este retalhista está completo. A Athena continua com o retalhista seguinte.",
    retailerLimited: "Este retalhista terminou com cobertura limitada. A Athena continua com o retalhista seguinte.",
    retailerFailed: "Este retalhista não pôde ser concluído. A Athena continua com o retalhista seguinte.",
    refreshPage: "Atualize esta página para voltar a ligar o assistente de navegador Athena.",
    noRetailer: "Nenhuma página de retalhista",
    connected: "Ligado",
    notConnected: "Não ligado",
    working: "Em curso…",
    pairingRefresh: "Se a Athena já estava aberta, atualize essa página depois de instalar ou recarregar o assistente de navegador Athena.",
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
