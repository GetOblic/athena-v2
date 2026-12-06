"use strict";
(() => {
  // prototype/monitor/chrome-companion/src/athenaOrigin.ts
  var PRODUCTION_ATHENA_ORIGIN = "https://athena-v2.getoblic.com";

  // prototype/monitor/chrome-companion/src/copy.ts
  var COMPANION_LANGUAGES = ["en", "fr", "es", "it", "de", "pt"];
  var copy = {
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
      notConnected: "Not connected"
    },
    fr: {
      name: "Compagnon d'intelligence Athena",
      connect: "Se connecter \xE0 Athena",
      disconnect: "D\xE9connecter",
      discover: "D\xE9couvrir les cat\xE9gories disponibles",
      collect: "Collecter l'intelligence de march\xE9",
      viewResults: "Voir les r\xE9sultats d'intelligence",
      openAthena: "Ouvrir Athena",
      unsupported: "Ce site ne fait pas encore partie de votre r\xE9seau d'intelligence Athena.",
      disconnected: "Connectez-vous \xE0 Athena.",
      idle: "Lancez une analyse d'intelligence dans Athena.",
      awaiting: "Ouvrez la cat\xE9gorie s\xE9lectionn\xE9e chez l'enseigne.",
      ready: "Collectez l'intelligence de march\xE9.",
      collecting: "Collecte de l'intelligence de march\xE9. Gardez cet onglet ouvert.",
      finalizing: "Pr\xE9paration de votre intelligence.",
      completed: "Votre intelligence est pr\xEAte. Consultez les r\xE9sultats dans Athena.",
      partial: "La collecte s'est termin\xE9e avec une couverture limit\xE9e. Consultez l'intelligence disponible dans Athena.",
      failed: "La collecte s'est arr\xEAt\xE9e avant la confirmation d'Athena. Ouvrez la cat\xE9gorie de l'enseigne et r\xE9essayez, ou consultez ce qui est d\xE9j\xE0 dans Athena.",
      updateRequired: "Ce compagnon doit \xEAtre mis \xE0 jour avant de collecter l'intelligence de march\xE9.",
      updateHow: "Rechargez le compagnon d\xE9compress\xE9 dans chrome://extensions, puis reconnectez-vous \xE0 Athena.",
      retailer: "Enseigne",
      analysis: "Analyse d'intelligence",
      scope: "P\xE9rim\xE8tre de march\xE9",
      collected: "Produits collect\xE9s",
      noRetailer: "Aucune page d'enseigne",
      connected: "Connect\xE9",
      notConnected: "Non connect\xE9"
    },
    es: {
      name: "Acompa\xF1ante de inteligencia de Athena",
      connect: "Conectar con Athena",
      disconnect: "Desconectar",
      discover: "Descubrir categor\xEDas disponibles",
      collect: "Recoger inteligencia de mercado",
      viewResults: "Ver resultados de inteligencia",
      openAthena: "Abrir Athena",
      unsupported: "Este sitio no forma parte actualmente de su red de inteligencia de Athena.",
      disconnected: "Conecte con Athena.",
      idle: "Inicie un an\xE1lisis de inteligencia en Athena.",
      awaiting: "Abra la categor\xEDa seleccionada del minorista.",
      ready: "Recoja inteligencia de mercado.",
      collecting: "Recogiendo inteligencia de mercado. Mantenga esta pesta\xF1a abierta.",
      finalizing: "Preparando su inteligencia.",
      completed: "Su inteligencia est\xE1 lista. Vea los resultados en Athena.",
      partial: "La recolecci\xF3n termin\xF3 con cobertura limitada. Vea la inteligencia disponible en Athena.",
      failed: "La recolecci\xF3n se detuvo antes de que Athena pudiera finalizarla. Abra la categor\xEDa del minorista e int\xE9ntelo de nuevo, o vea lo que ya est\xE1 en Athena.",
      updateRequired: "Este acompa\xF1ante necesita una actualizaci\xF3n antes de recoger inteligencia de mercado.",
      updateHow: "Vuelva a cargar el acompa\xF1ante sin empaquetar en chrome://extensions y con\xE9ctese de nuevo a Athena.",
      retailer: "Minorista",
      analysis: "An\xE1lisis de inteligencia",
      scope: "Alcance de mercado",
      collected: "Productos recogidos",
      noRetailer: "Ninguna p\xE1gina de minorista",
      connected: "Conectado",
      notConnected: "No conectado"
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
      completed: "La sua intelligence \xE8 pronta. Veda i risultati in Athena.",
      partial: "La raccolta \xE8 terminata con copertura limitata. Veda l'intelligence disponibile in Athena.",
      failed: "La raccolta si \xE8 interrotta prima della conferma di Athena. Apra la categoria del rivenditore e riprovi, oppure veda ci\xF2 che \xE8 gi\xE0 in Athena.",
      updateRequired: "Questo compagno deve essere aggiornato prima di raccogliere intelligence di mercato.",
      updateHow: "Ricarichi il compagno non compresso in chrome://extensions, poi si riconnetta ad Athena.",
      retailer: "Rivenditore",
      analysis: "Analisi di intelligence",
      scope: "Ambito di mercato",
      collected: "Prodotti raccolti",
      noRetailer: "Nessuna pagina del rivenditore",
      connected: "Connesso",
      notConnected: "Non connesso"
    },
    de: {
      name: "Athena Intelligence Companion",
      connect: "Mit Athena verbinden",
      disconnect: "Trennen",
      discover: "Verf\xFCgbare Kategorien entdecken",
      collect: "Marktintelligenz erfassen",
      viewResults: "Intelligenzergebnisse ansehen",
      openAthena: "Athena \xF6ffnen",
      unsupported: "Diese Website geh\xF6rt derzeit nicht zu Ihrem Athena Intelligence Netzwerk.",
      disconnected: "Verbinden Sie sich mit Athena.",
      idle: "Starten Sie eine Intelligenzanalyse in Athena.",
      awaiting: "\xD6ffnen Sie die ausgew\xE4hlte H\xE4ndlerkategorie.",
      ready: "Marktintelligenz erfassen.",
      collecting: "Marktintelligenz wird erfasst. Lassen Sie diesen Tab ge\xF6ffnet.",
      finalizing: "Ihre Intelligenz wird vorbereitet.",
      completed: "Ihre Intelligenz ist bereit. Ergebnisse in Athena ansehen.",
      partial: "Die Erfassung endete mit begrenzter Abdeckung. Verf\xFCgbare Intelligenz in Athena ansehen.",
      failed: "Die Erfassung wurde unterbrochen, bevor Athena sie abschlie\xDFen konnte. \xD6ffnen Sie die H\xE4ndlerkategorie und versuchen Sie es erneut, oder sehen Sie sich an, was bereits in Athena liegt.",
      updateRequired: "Dieser Companion muss aktualisiert werden, bevor Marktintelligenz erfasst werden kann.",
      updateHow: "Laden Sie den entpackten Companion unter chrome://extensions neu und verbinden Sie sich erneut mit Athena.",
      retailer: "H\xE4ndler",
      analysis: "Intelligenzanalyse",
      scope: "Marktumfang",
      collected: "Erfasste Produkte",
      noRetailer: "Keine H\xE4ndlerseite",
      connected: "Verbunden",
      notConnected: "Nicht verbunden"
    },
    pt: {
      name: "Companheiro de intelig\xEAncia Athena",
      connect: "Ligar \xE0 Athena",
      disconnect: "Desligar",
      discover: "Descobrir categorias dispon\xEDveis",
      collect: "Recolher intelig\xEAncia de mercado",
      viewResults: "Ver resultados de intelig\xEAncia",
      openAthena: "Abrir a Athena",
      unsupported: "Este website n\xE3o faz atualmente parte da sua rede de intelig\xEAncia Athena.",
      disconnected: "Ligue-se \xE0 Athena.",
      idle: "Inicie uma an\xE1lise de intelig\xEAncia na Athena.",
      awaiting: "Abra a categoria selecionada do retalhista.",
      ready: "Recolha intelig\xEAncia de mercado.",
      collecting: "A recolher intelig\xEAncia de mercado. Mantenha este separador aberto.",
      finalizing: "A preparar a sua intelig\xEAncia.",
      completed: "A sua intelig\xEAncia est\xE1 pronta. Veja os resultados na Athena.",
      partial: "A recolha terminou com cobertura limitada. Veja a intelig\xEAncia dispon\xEDvel na Athena.",
      failed: "A recolha parou antes de a Athena a concluir. Abra a categoria do retalhista e tente de novo, ou veja o que j\xE1 est\xE1 na Athena.",
      updateRequired: "Este companheiro precisa de uma atualiza\xE7\xE3o antes de recolher intelig\xEAncia de mercado.",
      updateHow: "Recarregue o companheiro descompactado em chrome://extensions e ligue-se novamente \xE0 Athena.",
      retailer: "Retalhista",
      analysis: "An\xE1lise de intelig\xEAncia",
      scope: "\xC2mbito de mercado",
      collected: "Produtos recolhidos",
      noRetailer: "Nenhuma p\xE1gina de retalhista",
      connected: "Ligado",
      notConnected: "N\xE3o ligado"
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
    return copy[language];
  }

  // prototype/monitor/chrome-companion/src/interaction.ts
  var COMPANION_ACQUISITION_CONTRACT = "m36";
  function companionContractDecision(contract) {
    if (contract == null || contract === "") return "compatible";
    if (contract === COMPANION_ACQUISITION_CONTRACT) return "compatible";
    return "update-required";
  }
  function collectionProgress(collected, expected) {
    const count = Number.isInteger(collected) && collected >= 0 ? collected : 0;
    if (expected != null && Number.isInteger(expected) && expected > 0 && count <= expected) {
      return { mode: "determinate", collected: count, expected };
    }
    return { mode: "indeterminate", collected: count, expected: null };
  }
  function confirmedOutcome(serverStatus) {
    if (serverStatus === "completed") return "completed";
    if (serverStatus === "partial") return "partial";
    if (serverStatus === "blocked" || serverStatus === "cancelled" || serverStatus === "failed") return "failed";
    return "finalizing";
  }
  function companionView(input) {
    if (!input.supportedRetailer) return "unsupported";
    if (!input.connected) return "disconnected";
    if (input.updateRequired || companionContractDecision(input.contract) === "update-required") {
      return "update-required";
    }
    if (input.phase === "collecting") return "collecting";
    if (input.phase === "finalizing") return "finalizing";
    if (input.phase === "settled" && !input.hasAssignment) return confirmedOutcome(input.serverStatus);
    if (!input.hasAssignment) return "idle";
    if (!input.onSelectedCategory) return "awaiting-category";
    return "ready";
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
  var PROGRESS_KEY = "athenaCompanionLive";
  var LANGUAGE_KEY = "athenaCompanionLanguage";
  var SAMPLE_FAMILY_TARGET = MONITOR_LIMITS.maxFamilies;

  // prototype/monitor/chrome-companion/src/retailers.ts
  var RETAILERS = [
    {
      id: "bonoboplanet.com",
      label: "Bonobo",
      exportFilename: "bonobo-product-families.json"
    },
    {
      id: "breal.net",
      label: "Br\xE9al",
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
    const response = await extensionChrome().runtime.sendMessage({ type: "connection-status" });
    const record = response && typeof response === "object" ? response : {};
    return {
      connected: record.connected === true,
      origin: typeof record.athenaOrigin === "string" ? record.athenaOrigin : null,
      language: record.language
    };
  }
  async function liveProgress() {
    const stored = await extensionChrome().storage.local.get(PROGRESS_KEY);
    const value = stored[PROGRESS_KEY];
    if (!value || typeof value !== "object") return { phase: "idle", collected: 0, serverStatus: null };
    const record = value;
    const phase = record.phase === "collecting" || record.phase === "finalizing" || record.phase === "settled" ? record.phase : "idle";
    return {
      phase,
      collected: typeof record.collected === "number" ? record.collected : 0,
      serverStatus: typeof record.serverStatus === "string" ? record.serverStatus : null
    };
  }
  async function readAssignment() {
    const response = await extensionChrome().runtime.sendMessage({
      type: "companion-api",
      path: "/api/monitor/companion/session",
      method: "GET"
    });
    const record = response && typeof response === "object" ? response : {};
    if (record.error?.code === "COMPANION_UPDATE_REQUIRED") return { assignment: null, updateRequired: true };
    const assignment = record.assignment && typeof record.assignment === "object" ? record.assignment : null;
    if (!assignment?.jobId || !Array.isArray(assignment.categoryUrls)) return { assignment: null, updateRequired: false };
    return { assignment, updateRequired: false };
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
  function paint(input) {
    document.documentElement.lang = document.documentElement.lang || "en";
    element("title").textContent = input.copy.name;
    element("connection").textContent = input.connected ? input.copy.connected : input.copy.notConnected;
    element("retailer-label").textContent = input.copy.retailer;
    element("analysis-label").textContent = input.copy.analysis;
    element("scope-label").textContent = input.copy.scope;
    element("retailer").textContent = input.retailer || input.copy.noRetailer;
    element("analysis").textContent = input.analysis || "\u2014";
    element("scope").textContent = input.scope || "\u2014";
    const statement = {
      unsupported: input.copy.unsupported,
      disconnected: input.copy.disconnected,
      "update-required": input.copy.updateRequired,
      idle: input.copy.idle,
      "awaiting-category": input.copy.awaiting,
      ready: input.copy.ready,
      collecting: input.copy.collecting,
      finalizing: input.copy.finalizing,
      completed: input.copy.completed,
      partial: input.copy.partial,
      failed: input.copy.failed
    };
    element("action").textContent = statement[input.view];
    element("count").textContent = `${input.copy.collected}: ${input.collected}`;
    const progress = element("progress");
    const moving = input.view === "collecting" || input.view === "finalizing";
    progress.hidden = !moving;
    progress.dataset.mode = input.progressMode;
    if (input.progressMode === "determinate" && input.expected) {
      progress.style.setProperty("--progress", String(input.collected / input.expected));
    }
    const primary = element("primary");
    const primaryLabel = input.view === "disconnected" ? input.copy.connect : input.view === "ready" ? input.copy.collect : input.view === "completed" || input.view === "partial" ? input.copy.viewResults : input.copy.openAthena;
    primary.textContent = primaryLabel;
    primary.hidden = input.view === "awaiting-category";
    primary.disabled = input.busy || input.view === "collecting" || input.view === "finalizing" || input.view === "awaiting-category";
    const discover = element("discover");
    discover.textContent = input.copy.discover;
    discover.hidden = !input.connected || input.view === "unsupported" || input.view === "collecting" || input.view === "finalizing";
    discover.disabled = input.busy;
    element("open").textContent = input.copy.openAthena;
    const disconnect = element("disconnect");
    disconnect.textContent = input.copy.disconnect;
    disconnect.hidden = !input.connected;
    const note = element("error");
    if (input.view === "update-required") {
      note.hidden = false;
      note.textContent = input.copy.updateHow;
    } else {
      note.hidden = true;
      note.textContent = "";
    }
  }
  async function send(tabId, message) {
    await extensionChrome().scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    return extensionChrome().tabs.sendMessage(tabId, message);
  }
  async function main() {
    const link = await connection();
    let connected = link.connected;
    const storedLanguage = await extensionChrome().storage.local.get(LANGUAGE_KEY);
    const language = companionLanguage(link.language ?? storedLanguage[LANGUAGE_KEY], browserLanguages());
    const copy2 = companionCopy(language);
    document.documentElement.lang = language;
    const [tab] = await extensionChrome().tabs.query({ active: true, currentWindow: true });
    const active = supportedTab(tab);
    const origin = link.origin ?? PRODUCTION_ATHENA_ORIGIN;
    let assignment = null;
    let updateRequired = false;
    let live = await liveProgress();
    if (connected && active) {
      try {
        const session = await readAssignment();
        assignment = session.assignment;
        updateRequired = session.updateRequired;
      } catch {
        assignment = null;
      }
    }
    const onSelected = Boolean(active && assignment?.categoryUrls && sameCategory(active.url, assignment.categoryUrls)) && (!assignment?.sourceId || SOURCE_HOST[assignment.sourceId] === active?.retailer.id);
    const render = (busy) => {
      const progress = collectionProgress(live.collected, null);
      paint({
        copy: copy2,
        view: companionView({
          supportedRetailer: Boolean(active),
          connected,
          contract: assignment?.contract,
          updateRequired,
          hasAssignment: Boolean(assignment?.jobId),
          onSelectedCategory: onSelected,
          phase: live.phase,
          serverStatus: live.serverStatus
        }),
        retailer: active?.retailer.label ?? "",
        analysis: assignment?.retailer ?? "",
        scope: assignment?.categoryUrls?.length ? scopeLabel(assignment.categoryUrls) : "",
        collected: progress.collected,
        progressMode: progress.mode,
        expected: progress.expected,
        connected,
        busy
      });
    };
    render(false);
    element("primary").addEventListener("click", () => {
      const view = companionView({
        supportedRetailer: Boolean(active),
        connected,
        contract: assignment?.contract,
        updateRequired,
        hasAssignment: Boolean(assignment?.jobId),
        onSelectedCategory: onSelected,
        phase: live.phase,
        serverStatus: live.serverStatus
      });
      if (view === "disconnected" || view === "update-required" || view === "completed" || view === "partial" || view === "idle" || view === "failed" || view === "unsupported") {
        void extensionChrome().tabs.create({ url: `${origin}/monitor` });
        return;
      }
      if (view !== "ready" || !active) return;
      void (async () => {
        live = { phase: "collecting", collected: live.collected, serverStatus: null };
        render(true);
        const timer = window.setInterval(() => {
          void liveProgress().then((next) => {
            live = next.phase === "idle" ? { phase: "collecting", collected: next.collected, serverStatus: null } : next;
            render(true);
          });
        }, 800);
        try {
          const response = await send(active.id, { type: "collect-assigned" });
          const record = response && typeof response === "object" ? response : {};
          live = await liveProgress();
          if (record.ok !== true) {
            live = { phase: "settled", collected: live.collected, serverStatus: live.serverStatus ?? "failed" };
            element("error").hidden = false;
            element("error").textContent = record.error ?? copy2.failed;
          }
        } catch {
          live = { phase: "settled", collected: live.collected, serverStatus: "failed" };
          element("error").hidden = false;
          element("error").textContent = copy2.failed;
        } finally {
          window.clearInterval(timer);
          render(false);
        }
      })();
    });
    element("discover").addEventListener("click", () => {
      if (!active) return;
      void (async () => {
        render(true);
        try {
          const response = await send(active.id, { type: "discover-categories" });
          const record = response;
          if (!record.ok) {
            element("error").hidden = false;
            element("error").textContent = record.error ?? copy2.failed;
          }
        } catch {
          element("error").hidden = false;
          element("error").textContent = copy2.failed;
        } finally {
          render(false);
        }
      })();
    });
    element("open").addEventListener("click", () => {
      void extensionChrome().tabs.create({ url: `${origin}/monitor` });
    });
    element("disconnect").addEventListener("click", () => {
      void extensionChrome().runtime.sendMessage({ type: "revoke-local" }).then(() => {
        connected = false;
        assignment = null;
        live = { phase: "idle", collected: 0, serverStatus: null };
        render(false);
      });
    });
  }
  void main();
})();
