"use strict";
(() => {
  // lib/monitor/monitorNavigation.ts
  function workspaceLocation(monitorId, section = "latest", jobId = null) {
    return { surface: "workspace", monitorId, section, jobId };
  }
  function serializeMonitorLocation(location) {
    const params = new URLSearchParams();
    if (location.surface === "network") {
      params.set("surface", "network");
      if (location.request) params.set("request", "1");
    } else if (location.surface === "create") {
      params.set("surface", "create");
      if (location.editId) params.set("edit", location.editId);
      if (location.origin === "network") params.set("from", "network");
      if (location.industryId) params.set("industry", location.industryId);
      if (location.capabilityId) params.set("capability", location.capabilityId);
      if (location.sourceId) params.set("source", location.sourceId);
    } else if (location.surface === "workspace") {
      params.set("surface", "workspace");
      params.set("monitor", location.monitorId);
      if (location.section !== "latest") params.set("section", location.section);
      if (location.jobId) params.set("job", location.jobId);
    }
    const value = params.toString();
    return value ? `?${value}` : "";
  }

  // prototype/monitor/chrome-companion/src/distributionProfile.ts
  var COMMERCIAL = false;
  var DEVELOPMENT_ATHENA_MATCHES = COMMERCIAL ? [] : ["http://localhost/*", "http://127.0.0.1/*"];
  var DEVELOPMENT_UPDATE_HOW = {
    en: "Reload the unpacked companion in chrome://extensions, then connect to Athena again.",
    fr: "Rechargez le compagnon décompressé dans chrome://extensions, puis reconnectez-vous à Athena.",
    es: "Vuelva a cargar el acompañante sin empaquetar en chrome://extensions y conéctese de nuevo a Athena.",
    it: "Ricarichi il compagno non compresso in chrome://extensions, poi si riconnetta ad Athena.",
    de: "Laden Sie den entpackten Companion unter chrome://extensions neu und verbinden Sie sich erneut mit Athena.",
    pt: "Recarregue o companheiro descompactado em chrome://extensions e ligue-se novamente à Athena."
  };
  var COMMERCIAL_UPDATE_HOW = {
    en: "Update Athena Browser Assistant in the Chrome Web Store, then connect to Athena again.",
    fr: "Mettez à jour l'assistant navigateur Athena dans le Chrome Web Store, puis reconnectez-vous à Athena.",
    es: "Actualice el asistente de navegador Athena en Chrome Web Store y vuelva a conectarse a Athena.",
    it: "Aggiorni l'assistente browser Athena nel Chrome Web Store, quindi si riconnetta ad Athena.",
    de: "Aktualisieren Sie den Athena Browser-Assistent im Chrome Web Store und verbinden Sie sich erneut mit Athena.",
    pt: "Atualize o assistente de navegador Athena na Chrome Web Store e ligue-se novamente à Athena."
  };
  var DISTRIBUTION_UPDATE_HOW = COMMERCIAL ? COMMERCIAL_UPDATE_HOW : DEVELOPMENT_UPDATE_HOW;

  // prototype/monitor/chrome-companion/src/athenaOrigin.ts
  var PRODUCTION_ATHENA_ORIGIN = "https://athena-v2.getoblic.com";

  // prototype/monitor/chrome-companion/src/assignmentState.ts
  function assignmentStorageKey(jobId, sourceId) {
    return `athenaCompanionLive:${jobId}:${sourceId}`;
  }
  function emptyAssignmentProgress(input) {
    return {
      jobId: input.jobId,
      sourceId: input.sourceId,
      generation: 0,
      phase: "idle",
      collected: 0,
      executionCollected: input.executionCollected ?? 0,
      serverStatus: null,
      nextUrl: null,
      nextRetailer: null,
      priorOutcome: null,
      monitorName: input.monitorName ?? null
    };
  }
  function text(value) {
    return typeof value === "string" && value.trim() ? value : null;
  }
  function count(value) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
  }
  function parseAssignmentProgress(value) {
    if (!value || typeof value !== "object") return null;
    const record = value;
    if (typeof record.jobId !== "string" || !record.jobId) return null;
    if (typeof record.sourceId !== "string" || !record.sourceId) return null;
    const phase = record.phase === "collecting" || record.phase === "finalizing" || record.phase === "settled" ? record.phase : "idle";
    const prior = record.priorOutcome === "complete" || record.priorOutcome === "limited" || record.priorOutcome === "failed" ? record.priorOutcome : null;
    return {
      jobId: record.jobId,
      sourceId: record.sourceId,
      generation: typeof record.generation === "number" && Number.isFinite(record.generation) ? record.generation : 0,
      phase,
      collected: count(record.collected),
      executionCollected: count(record.executionCollected),
      serverStatus: text(record.serverStatus),
      nextUrl: text(record.nextUrl),
      nextRetailer: text(record.nextRetailer),
      priorOutcome: prior,
      monitorName: text(record.monitorName)
    };
  }
  function resolveAssignmentLive(input) {
    const parsed = parseAssignmentProgress(input.stored);
    if (!parsed || parsed.jobId !== input.jobId || parsed.sourceId !== input.sourceId) {
      return emptyAssignmentProgress({
        jobId: input.jobId,
        sourceId: input.sourceId,
        monitorName: input.monitorName,
        executionCollected: input.executionCollected
      });
    }
    return parsed;
  }
  function presentCollectionCounts(input) {
    const serverTotal = count(input.serverAcceptedTotal);
    const serverRetailer = count(input.serverRetailerAccepted);
    const prior = Math.max(0, serverTotal - serverRetailer);
    const local = input.localCollected == null ? serverRetailer : count(input.localCollected);
    const retailer = Math.max(serverRetailer, local);
    return { retailer, total: prior + retailer };
  }
  function presentMonitorName(monitorName) {
    return typeof monitorName === "string" ? monitorName.trim() : "";
  }

  // prototype/monitor/chrome-companion/src/copy.ts
  var COMPANION_LANGUAGES = ["en", "fr", "es", "it", "de", "pt"];
  function fillCompanion(template, values) {
    return template.replace(/\{(\w+)\}/g, (_, key) => key in values ? String(values[key]) : "");
  }
  var copy = {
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
      terminalOutcome: "Execution outcome"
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
      terminalOutcome: "Résultat de l'exécution"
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
      terminalOutcome: "Resultado de la ejecución"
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
      terminalOutcome: "Esito dell'esecuzione"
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
      terminalOutcome: "Ausführungsergebnis"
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
      terminalOutcome: "Resultado da execução"
    }
  };
  var LANGUAGE_SET = new Set(COMPANION_LANGUAGES);
  function acceptedCompanionLanguage(value) {
    if (typeof value !== "string") return null;
    const code = value.trim().toLowerCase().split("-")[0] ?? "";
    return LANGUAGE_SET.has(code) ? code : null;
  }
  function companionLanguage(preference, browserLanguages2) {
    const preferred = acceptedCompanionLanguage(preference);
    if (preferred) return preferred;
    for (const tag of browserLanguages2) {
      const accepted = acceptedCompanionLanguage(tag);
      if (accepted) return accepted;
    }
    return "en";
  }
  function companionCopy(language) {
    return { ...copy[language], updateHow: DISTRIBUTION_UPDATE_HOW[language] };
  }

  // prototype/monitor/chrome-companion/src/extensionContext.ts
  function extensionContextMessage(error) {
    if (error instanceof Error) return error.message;
    if (typeof error === "string") return error;
    return "";
  }
  function isExtensionContextInvalidated(error) {
    return /extension context invalidated/i.test(extensionContextMessage(error));
  }

  // prototype/monitor/chrome-companion/src/interaction.ts
  var COMPANION_ACQUISITION_CONTRACT = "m36";
  var COMPANION_SEQUENTIAL_CONTRACT = "m38j";
  function companionContractDecision(contract) {
    if (contract == null || contract === "") return "compatible";
    if (contract === COMPANION_ACQUISITION_CONTRACT || contract === COMPANION_SEQUENTIAL_CONTRACT) return "compatible";
    return "update-required";
  }
  function collectionProgress(collected, expected) {
    const count2 = Number.isInteger(collected) && collected >= 0 ? collected : 0;
    if (expected != null && Number.isInteger(expected) && expected > 0 && count2 <= expected) {
      return { mode: "determinate", collected: count2, expected };
    }
    return { mode: "indeterminate", collected: count2, expected: null };
  }
  function confirmedOutcome(serverStatus) {
    if (serverStatus === "completed") return "completed";
    if (serverStatus === "partial") return "partial";
    if (serverStatus === "blocked" || serverStatus === "cancelled" || serverStatus === "failed") return "failed";
    return "finalizing";
  }
  function companionView(input) {
    if (input.confirmedTerminal && !input.hasAssignment) return confirmedOutcome(input.serverStatus);
    if (!input.supportedRetailer) return "unsupported";
    if (!input.connected) return "disconnected";
    if (input.updateRequired || companionContractDecision(input.contract) === "update-required") {
      return "update-required";
    }
    const phase = input.liveApplies === false ? "idle" : input.phase;
    const serverStatus = input.liveApplies === false ? null : input.serverStatus;
    if (phase === "collecting") return "collecting";
    if (phase === "finalizing") return "finalizing";
    if (input.hasAssignment && input.onSelectedCategory) return "ready";
    if (phase === "settled" && serverStatus === "next_retailer") return "next-retailer";
    if (phase === "settled" && !input.hasAssignment) return confirmedOutcome(serverStatus);
    if (!input.hasAssignment) return "idle";
    return "awaiting-category";
  }
  function showsTerminalSummary(input) {
    return input.confirmedTerminal && !input.hasAssignment;
  }
  function companionChromeActions(view) {
    if (view === "collecting" || view === "finalizing" || view === "awaiting-category") {
      return { primary: false, openAthena: true };
    }
    if (view === "ready" || view === "next-retailer") return { primary: true, openAthena: true };
    return { primary: true, openAthena: false };
  }
  function companionStatusCopy(view, copy2, priorOutcome) {
    if (view === "next-retailer") {
      if (priorOutcome === "complete") return copy2.retailerComplete;
      if (priorOutcome === "limited") return copy2.retailerLimited;
      if (priorOutcome === "failed") return copy2.retailerFailed;
      return copy2.nextRetailer;
    }
    const statement = {
      unsupported: copy2.unsupported,
      disconnected: copy2.disconnected,
      "update-required": copy2.updateRequired,
      idle: copy2.idle,
      "awaiting-category": copy2.awaiting,
      ready: copy2.ready,
      collecting: copy2.collecting,
      finalizing: copy2.finalizing,
      completed: copy2.completed,
      partial: copy2.partial,
      failed: copy2.failed,
      "next-retailer": copy2.nextRetailer
    };
    return statement[view];
  }
  function scopeLabel(categoryUrls) {
    return categoryUrls.map((url) => {
      try {
        const leaf = decodeURIComponent(new URL(url).pathname).split("/").filter(Boolean).pop() ?? url;
        const cleaned = leaf.replace(/\.html?$/i, "").replace(/-(?:sc|tp|cl|c)[_-][0-9a-z]+$/i, "").replace(/[_-]+/g, " ").trim();
        return cleaned || url;
      } catch {
        return url;
      }
    }).filter(Boolean).join(", ");
  }
  function sameCategory(pageUrl, categoryUrls) {
    let page;
    try {
      page = canonical(pageUrl);
    } catch {
      return false;
    }
    return categoryUrls.some((url) => {
      try {
        return canonical(url) === page;
      } catch {
        return false;
      }
    });
  }
  function canonical(rawUrl) {
    const parsed = new URL(rawUrl);
    parsed.hash = "";
    parsed.search = "";
    return `${parsed.origin}${decodeURIComponent(parsed.pathname).replace(/\/$/, "")}`.toLowerCase();
  }

  // prototype/monitor/limits.ts
  var MONITOR_LIMITS = {
    maxFamilies: 20,
    maxListingPages: 2,
    maxProductUrls: 80,
    maxRequests: 40,
    maxConcurrency: 1,
    delayMs: 400,
    pageTimeoutMs: 2e4,
    siteDeadlineMs: 8 * 6e4,
    maxHtmlBytes: 4e6,
    maxTextLength: 300
  };

  // prototype/monitor/chrome-companion/src/model.ts
  var LANGUAGE_KEY = "athenaCompanionLanguage";
  var SAMPLE_FAMILY_TARGET = MONITOR_LIMITS.maxFamilies;

  // prototype/monitor/chrome-companion/src/supervision.ts
  var TERMINAL_WATCH_KEY = "athenaCompanionTerminalWatch";
  var DIAGNOSTIC_TEXT = 300;
  function text2(value) {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    return trimmed.slice(0, DIAGNOSTIC_TEXT);
  }
  function parseTerminalWatch(value) {
    if (!value || typeof value !== "object") return null;
    const record = value;
    if (typeof record.jobId !== "string" || !record.jobId) return null;
    if (typeof record.sourceId !== "string" || !record.sourceId) return null;
    return { jobId: record.jobId, monitorId: text2(record.monitorId), sourceId: record.sourceId };
  }

  // prototype/monitor/chrome-companion/src/commandProtocol.ts
  var ATHENA_BRIDGE_MATCH_PATTERNS = [
    ...DEVELOPMENT_ATHENA_MATCHES,
    `${PRODUCTION_ATHENA_ORIGIN}/*`
  ];
  var IMPLEMENTED_COMMANDS = [
    "status",
    "pair",
    "revoke",
    "open-registered-retailer",
    "discover-registered-retailer",
    "collect-assigned",
    "continue-assigned",
    "cancel-assigned",
    "focus-owned-retailer",
    "release-connection"
  ];
  var RESERVED_COMMANDS = [];
  var BRIDGE_COMMANDS = [...IMPLEMENTED_COMMANDS, ...RESERVED_COMMANDS];
  var REGISTERED_RETAILERS = [
    { sourceId: "bonobo", hosts: ["bonoboplanet.com", "www.bonoboplanet.com"] },
    { sourceId: "breal", hosts: ["breal.net", "www.breal.net"] },
    { sourceId: "cache-cache", hosts: ["cache-cache.fr", "www.cache-cache.fr"] }
  ];
  var HOST_TO_SOURCE = new Map(
    REGISTERED_RETAILERS.flatMap((retailer) => retailer.hosts.map((host) => [host, retailer.sourceId]))
  );
  var RETAILER_HOST_PERMISSIONS = REGISTERED_RETAILERS.flatMap(
    (retailer) => retailer.hosts.map((host) => `https://${host}/*`)
  );
  function registeredRetailerIdForHost(hostname) {
    const host = hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
    const retailer = REGISTERED_RETAILERS.find((item) => item.hosts.some((candidate) => candidate.replace(/^www\./, "") === host));
    return retailer?.sourceId ?? null;
  }

  // prototype/monitor/chrome-companion/src/retailers.ts
  var RETAILERS = [
    {
      id: "bonoboplanet.com",
      label: "Bonobo",
      exportFilename: "bonobo-product-families.json"
    },
    {
      id: "breal.net",
      label: "Bréal",
      exportFilename: "breal-product-families.json"
    },
    {
      id: "cache-cache.fr",
      label: "Cache Cache",
      exportFilename: "cache-cache-product-families.json"
    }
  ];
  function detectSfraRetailer(hostname) {
    const host = hostname.toLowerCase().replace(/^www\./, "");
    return RETAILERS.find((retailer) => retailer.id === host) ?? null;
  }

  // prototype/monitor/chrome-companion/src/popup.ts
  var SOURCE_HOST = {
    bonobo: "bonoboplanet.com",
    breal: "breal.net",
    "cache-cache": "cache-cache.fr"
  };
  function extensionChrome() {
    return globalThis.chrome;
  }
  function element(id) {
    const node = document.querySelector(`#${id}`);
    if (!node) throw new Error(`MISSING_${id}`);
    return node;
  }
  function browserLanguages() {
    const languages = navigator.languages?.length ? [...navigator.languages] : [];
    if (navigator.language) languages.push(navigator.language);
    return languages;
  }
  async function connection() {
    try {
      const response = await extensionChrome().runtime.sendMessage({ type: "connection-status" });
      const record = response && typeof response === "object" ? response : {};
      return {
        connected: record.connected === true,
        origin: typeof record.athenaOrigin === "string" ? record.athenaOrigin : null,
        language: record.language,
        invalidated: false
      };
    } catch (error) {
      return { connected: false, origin: null, language: null, invalidated: isExtensionContextInvalidated(error) };
    }
  }
  async function liveForAssignment(assignment) {
    if (!assignment?.jobId || !assignment.sourceId) return null;
    const key = assignmentStorageKey(assignment.jobId, assignment.sourceId);
    const stored = await extensionChrome().storage.local.get(key);
    return resolveAssignmentLive({
      stored: stored[key],
      jobId: assignment.jobId,
      sourceId: assignment.sourceId,
      monitorName: typeof assignment.monitorName === "string" ? assignment.monitorName : null,
      executionCollected: typeof assignment.acceptedTotal === "number" ? assignment.acceptedTotal : 0
    });
  }
  function parseTerminalOutcome(value) {
    if (!value || typeof value !== "object") return null;
    const record = value;
    if (typeof record.jobId !== "string" || typeof record.monitorId !== "string" || typeof record.status !== "string") return null;
    if (record.status !== "completed" && record.status !== "partial" && record.status !== "failed" && record.status !== "blocked" && record.status !== "cancelled") {
      return null;
    }
    const acceptedTotal = typeof record.acceptedTotal === "number" && record.acceptedTotal >= 0 ? Math.floor(record.acceptedTotal) : 0;
    const analyzedRetailers = Array.isArray(record.analyzedRetailers) ? record.analyzedRetailers.filter((item) => typeof item === "string" && item.trim().length > 0).map((item) => item.trim()) : [];
    return {
      jobId: record.jobId,
      monitorId: record.monitorId,
      monitorName: typeof record.monitorName === "string" ? record.monitorName : "",
      status: record.status,
      acceptedTotal,
      analyzedRetailers
    };
  }
  async function readSession(watch) {
    const path = watch?.jobId ? `/api/monitor/companion/session?jobId=${encodeURIComponent(watch.jobId)}` : "/api/monitor/companion/session";
    const response = await extensionChrome().runtime.sendMessage({
      type: "companion-api",
      path,
      method: "GET"
    });
    const record = response && typeof response === "object" ? response : {};
    if (record.error?.code === "COMPANION_UPDATE_REQUIRED") return { assignment: null, terminal: null, updateRequired: true };
    const assignment = record.assignment && typeof record.assignment === "object" ? record.assignment : null;
    if (assignment?.jobId && Array.isArray(assignment.categoryUrls)) {
      return { assignment, terminal: null, updateRequired: false };
    }
    if (record.error) return { assignment: null, terminal: null, updateRequired: false };
    return { assignment: null, terminal: parseTerminalOutcome(record.terminal), updateRequired: false };
  }
  function supportedTab(tab) {
    if (!tab?.id || !tab.url) return null;
    try {
      const url = new URL(tab.url);
      if (url.protocol !== "https:") return null;
      const retailer = detectSfraRetailer(url.hostname);
      if (!retailer) return null;
      return { id: tab.id, url: tab.url, retailer };
    } catch {
      return null;
    }
  }
  function visibleLive(assignment, live, onSelected) {
    const phase = live?.phase ?? "idle";
    const prior = assignment?.priorOutcome === "complete" || assignment?.priorOutcome === "limited" || assignment?.priorOutcome === "failed" ? assignment.priorOutcome : live?.priorOutcome ?? null;
    if (assignment?.jobId && !onSelected && phase === "idle" && prior) {
      return { phase: "settled", serverStatus: "next_retailer", priorOutcome: prior };
    }
    return { phase, serverStatus: live?.serverStatus ?? null, priorOutcome: live?.priorOutcome ?? null };
  }
  function countValue(value) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
  }
  function paint(input) {
    element("title").textContent = input.copy.name;
    element("connection").textContent = input.connected ? input.copy.connected : input.copy.notConnected;
    const terminalLayout = input.terminal != null;
    element("assignment").hidden = terminalLayout;
    element("terminal").hidden = !terminalLayout;
    element("retailer-label").textContent = input.copy.retailer;
    element("analysis-label").textContent = input.copy.analysis;
    element("scope-label").textContent = input.copy.scope;
    element("retailer").textContent = input.retailer || input.copy.noRetailer;
    element("analysis").textContent = input.analysis || "—";
    element("scope").textContent = input.scope || "—";
    const positionRow = element("position-row");
    positionRow.hidden = terminalLayout || !input.position;
    element("position").textContent = input.position;
    element("terminal-monitor-label").textContent = input.copy.analysis;
    element("terminal-retailers-label").textContent = input.copy.terminalRetailers;
    element("terminal-outcome-label").textContent = input.copy.terminalOutcome;
    element("terminal-monitor").textContent = input.terminal?.monitorName || "—";
    element("terminal-retailers").textContent = input.terminal?.retailers || "—";
    element("terminal-outcome").textContent = input.terminal?.outcome || "—";
    element("terminal-count").textContent = input.terminal ? `${input.copy.terminalProducts}: ${input.terminal.acceptedTotal}` : "";
    element("action").textContent = companionStatusCopy(input.view, input.copy, input.priorOutcome);
    element("count").textContent = terminalLayout ? "" : input.retailer ? `${fillCompanion(input.copy.retailerCollected, { retailer: input.retailer })}: ${input.retailerCollected}` : `${input.copy.collected}: ${input.retailerCollected}`;
    element("total").textContent = terminalLayout ? "" : `${input.copy.totalCollected}: ${input.totalCollected}`;
    const progress = element("progress");
    const moving = input.view === "collecting" || input.view === "finalizing";
    progress.hidden = !moving;
    progress.dataset.mode = input.progressMode;
    if (input.progressMode === "determinate" && input.expected) {
      progress.style.setProperty("--progress", String(input.retailerCollected / input.expected));
    }
    const actions = companionChromeActions(input.view);
    const primary = element("primary");
    const primaryLabel = input.view === "disconnected" ? input.copy.connect : input.view === "ready" ? input.copy.collect : input.view === "next-retailer" ? input.copy.continueNext : input.view === "partial" ? input.copy.viewAvailable : input.view === "completed" ? input.copy.viewResults : input.copy.openAthena;
    primary.textContent = input.busy && actions.primary ? input.copy.working : primaryLabel;
    primary.hidden = !actions.primary;
    primary.disabled = input.busy;
    primary.setAttribute("aria-busy", input.busy && actions.primary ? "true" : "false");
    const discover = element("discover");
    discover.hidden = !input.connected || input.terminal != null || input.view === "unsupported" || input.view === "collecting" || input.view === "finalizing";
    discover.textContent = input.busy && !discover.hidden ? input.copy.working : input.copy.discover;
    discover.disabled = input.busy;
    discover.setAttribute("aria-busy", input.busy && !discover.hidden ? "true" : "false");
    const open = element("open");
    open.textContent = input.copy.openAthena;
    open.hidden = !actions.openAthena;
    const disconnect = element("disconnect");
    disconnect.textContent = input.copy.disconnect;
    disconnect.hidden = !input.connected;
    const note = element("error");
    if (input.invalidated) {
      note.hidden = false;
      note.textContent = input.copy.refreshPage;
    } else if (input.view === "update-required") {
      note.hidden = false;
      note.textContent = input.copy.updateHow;
    } else if (input.view === "disconnected") {
      note.hidden = false;
      note.textContent = input.copy.pairingRefresh;
    } else if (input.disconnectNotice && input.connected) {
      note.hidden = false;
      note.textContent = input.copy.disconnectInAthena;
    } else {
      note.hidden = true;
      note.textContent = "";
    }
  }
  async function main() {
    const link = await connection();
    let connected = link.connected;
    let invalidated = link.invalidated;
    let disconnectNotice = false;
    const storedLanguage = await extensionChrome().storage.local.get(LANGUAGE_KEY);
    const language = companionLanguage(link.language ?? storedLanguage[LANGUAGE_KEY], browserLanguages());
    const copy2 = companionCopy(language);
    document.documentElement.lang = language;
    const [tab] = await extensionChrome().tabs.query({ active: true, currentWindow: true });
    const active = supportedTab(tab);
    const origin = link.origin ?? PRODUCTION_ATHENA_ORIGIN;
    let assignment = null;
    let terminal = null;
    let updateRequired = false;
    let live = await liveForAssignment(null);
    if (connected) {
      try {
        const storedWatch = await extensionChrome().storage.local.get(TERMINAL_WATCH_KEY);
        const session = await readSession(parseTerminalWatch(storedWatch[TERMINAL_WATCH_KEY]));
        assignment = session.assignment;
        terminal = assignment ? null : session.terminal;
        updateRequired = session.updateRequired;
        live = await liveForAssignment(assignment);
      } catch (error) {
        assignment = null;
        terminal = null;
        if (isExtensionContextInvalidated(error)) invalidated = true;
      }
    }
    const resultUrl = terminal ? `${origin}/monitor${serializeMonitorLocation(workspaceLocation(terminal.monitorId, "latest", terminal.jobId))}` : null;
    const onSelected = Boolean(active && assignment?.categoryUrls && sameCategory(active.url, assignment.categoryUrls)) && (!assignment?.sourceId || SOURCE_HOST[assignment.sourceId] === active?.retailer.id);
    const counts = () => {
      if (assignment) {
        return presentCollectionCounts({
          serverAcceptedTotal: countValue(assignment.acceptedTotal),
          serverRetailerAccepted: countValue(assignment.retailerAccepted),
          localCollected: live ? live.collected : null
        });
      }
      if (terminal) return { retailer: terminal.acceptedTotal, total: terminal.acceptedTotal };
      return { retailer: 0, total: 0 };
    };
    const currentView = () => {
      const visible = visibleLive(assignment, live, onSelected);
      return companionView({
        supportedRetailer: Boolean(active),
        connected,
        contract: assignment?.contract,
        updateRequired,
        hasAssignment: Boolean(assignment?.jobId),
        onSelectedCategory: onSelected,
        phase: terminal && !assignment ? "settled" : visible.phase,
        serverStatus: terminal && !assignment ? terminal.status : visible.serverStatus,
        liveApplies: !terminal || Boolean(assignment),
        confirmedTerminal: Boolean(terminal) && !assignment
      });
    };
    const render = (busy) => {
      const shown = counts();
      const progress = collectionProgress(shown.retailer, null);
      const visible = visibleLive(assignment, live, onSelected);
      const view = currentView();
      const position = assignment?.retailerPosition && assignment.requiredRetailers ? fillCompanion(copy2.position, { position: assignment.retailerPosition, total: assignment.requiredRetailers }) : "";
      const terminalSummary = showsTerminalSummary({
        confirmedTerminal: Boolean(terminal) && !assignment,
        hasAssignment: Boolean(assignment?.jobId)
      }) && terminal ? {
        monitorName: presentMonitorName(terminal.monitorName),
        retailers: terminal.analyzedRetailers.join(", "),
        outcome: companionStatusCopy(view, copy2, null),
        acceptedTotal: terminal.acceptedTotal
      } : null;
      paint({
        copy: copy2,
        view,
        retailer: assignment ? assignment.retailer || active?.retailer.label || "" : terminalSummary ? "" : active?.retailer.label || "",
        analysis: presentMonitorName(assignment?.monitorName || (terminal ? terminal.monitorName : live?.monitorName)),
        scope: assignment?.categoryUrls?.length ? scopeLabel(assignment.categoryUrls) : "",
        position,
        retailerCollected: shown.retailer,
        totalCollected: shown.total,
        progressMode: progress.mode,
        expected: progress.expected,
        connected,
        busy,
        priorOutcome: assignment ? visible.priorOutcome : null,
        invalidated,
        disconnectNotice,
        terminal: terminalSummary
      });
    };
    render(false);
    const runPopupCollection = (command) => {
      void (async () => {
        render(true);
        try {
          const response = await extensionChrome().runtime.sendMessage({
            type: "popup-collection",
            command,
            requestId: `p${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`,
            tabId: active?.id ?? null
          });
          const record = response && typeof response === "object" ? response : {};
          live = await liveForAssignment(assignment) ?? live;
          if (record.ok !== true) {
            element("error").hidden = false;
            element("error").textContent = copy2.failed;
          }
        } catch (error) {
          element("error").hidden = false;
          element("error").textContent = isExtensionContextInvalidated(error) ? copy2.refreshPage : copy2.failed;
        } finally {
          render(false);
        }
      })();
    };
    element("primary").addEventListener("click", () => {
      const view = currentView();
      if (resultUrl && (view === "completed" || view === "partial" || view === "failed")) {
        void extensionChrome().tabs.create({ url: resultUrl });
        return;
      }
      if (view === "next-retailer") {
        void runPopupCollection("continue-assigned");
        return;
      }
      if (view === "disconnected" || view === "update-required" || view === "completed" || view === "partial" || view === "idle" || view === "failed" || view === "unsupported") {
        void extensionChrome().tabs.create({ url: `${origin}/monitor` });
        return;
      }
      if (view !== "ready" || !active) return;
      void (async () => {
        const baseline = live ?? {
          jobId: assignment?.jobId ?? "",
          sourceId: assignment?.sourceId ?? "",
          generation: 0,
          phase: "collecting",
          collected: countValue(assignment?.retailerAccepted),
          executionCollected: countValue(assignment?.acceptedTotal),
          serverStatus: null,
          nextUrl: null,
          nextRetailer: null,
          priorOutcome: null,
          monitorName: presentMonitorName(assignment?.monitorName) || null
        };
        live = { ...baseline, phase: "collecting", serverStatus: null, nextUrl: null, nextRetailer: null, priorOutcome: null };
        render(true);
        const timer = window.setInterval(() => {
          void liveForAssignment(assignment).then((next) => {
            if (!next) return;
            live = next.phase === "idle" ? { ...next, phase: "collecting", serverStatus: null } : next;
            render(true);
          });
        }, 800);
        try {
          const response = await extensionChrome().runtime.sendMessage({
            type: "popup-collection",
            command: "collect-assigned",
            requestId: `p${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`,
            tabId: active.id
          });
          const record = response && typeof response === "object" ? response : {};
          live = await liveForAssignment(assignment) ?? live;
          if (record.ok !== true) {
            live = { ...live, phase: "settled", serverStatus: live.serverStatus ?? "failed" };
            element("error").hidden = false;
            element("error").textContent = copy2.failed;
          }
        } catch (error) {
          live = live ? { ...live, phase: "settled", serverStatus: "failed" } : live;
          element("error").hidden = false;
          element("error").textContent = isExtensionContextInvalidated(error) ? copy2.refreshPage : copy2.failed;
        } finally {
          window.clearInterval(timer);
          render(false);
        }
      })();
    });
    element("discover").addEventListener("click", () => {
      const sourceId = active ? registeredRetailerIdForHost(active.retailer.id) : null;
      if (!sourceId) return;
      void (async () => {
        render(true);
        try {
          const requestId = `p${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
          const response = await extensionChrome().runtime.sendMessage({ type: "popup-discover", sourceId, requestId });
          const record = response && typeof response === "object" ? response : {};
          if (record.ok === true && record.synchronized !== true && record.categoryCount === 0) {
            element("error").hidden = false;
            element("error").textContent = copy2.discoverEmpty;
          } else if (record.ok !== true || record.synchronized !== true) {
            element("error").hidden = false;
            element("error").textContent = copy2.discoverFailed;
          }
        } catch (error) {
          element("error").hidden = false;
          element("error").textContent = isExtensionContextInvalidated(error) ? copy2.refreshPage : copy2.discoverFailed;
        } finally {
          render(false);
        }
      })();
    });
    element("open").addEventListener("click", () => {
      void extensionChrome().tabs.create({ url: `${origin}/monitor` });
    });
    element("disconnect").addEventListener("click", () => {
      disconnectNotice = true;
      void extensionChrome().tabs.create({ url: `${origin}/monitor` });
      render(false);
    });
  }
  void main();
})();
