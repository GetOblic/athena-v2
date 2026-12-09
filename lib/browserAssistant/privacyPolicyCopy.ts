import {
  DEFAULT_ORGANIZATION_LANGUAGE,
  ORGANIZATION_LANGUAGES,
  type OrganizationLanguage,
} from "@/services/organizationLanguage";

export type PrivacySection = {
  id: string;
  heading: string;
  paragraphs: string[];
};

export type PrivacyPolicyCopy = {
  language: OrganizationLanguage;
  eyebrow: string;
  title: string;
  summary: string;
  updatedLabel: string;
  languagesLabel: string;
  sections: PrivacySection[];
  operatorHeading: string;
  operatorParagraphs: string[];
  relatedLabel: string;
  relatedHref: string;
};

const UPDATED = "9 December 2026";

const en: PrivacyPolicyCopy = {
  language: "en",
  eyebrow: "Athena Browser Assistant",
  title: "Privacy policy",
  summary:
    "This policy describes Athena Browser Assistant 0.4.0, the commercial Chrome extension that collects market intelligence for a connected Athena workspace. It does not replace the GetOblic privacy policy, which covers the wider GetOblic service.",
  updatedLabel: `Published ${UPDATED}`,
  languagesLabel: "Language",
  sections: [
    {
      id: "purpose",
      heading: "Single purpose",
      paragraphs: [
        "Athena Browser Assistant has one purpose: collect market intelligence for the Athena workspace it is connected to, and keep the assigned retailer tab open while that collection runs.",
        "The commercial extension does this on category and product pages of Bonobo Planet, Bréal, and Cache Cache. It is not a general-purpose browsing tool, and the commercial build connects only to https://athena-v2.getoblic.com.",
      ],
    },
    {
      id: "accessed",
      heading: "Data accessed and collected",
      paragraphs: [
        "On an assigned retailer page, the assistant reads product and category information published on that page: product name, product URL, category URL, category, price, currency, image URL, brand, color, pattern, and size information.",
        "It reads the browser’s interface language only to choose the assistant’s own text. It does not read Chrome’s browsing-history list, saved passwords, payment cards, precise location, the contents of email, or personal messages. It does not use the Chrome history, cookies, or geolocation APIs.",
      ],
    },
    {
      id: "authentication",
      heading: "Authentication and workspace binding",
      paragraphs: [
        "Connecting the assistant stores a workspace credential issued by Athena. The assistant sends that credential to Athena as a bearer token, together with the Athena session cookie the browser already holds for athena-v2.getoblic.com.",
        "The credential is not sent to retailer websites. The retailer page does not receive the token. The extension does not read the contents of the session cookie. Athena accepts the credential only for the organization it was issued to.",
        "Athena stores that connection with the authenticated user’s account identifier and the organization’s workspace identifier. The assistant stores the credential identifier locally after Athena accepts the connection. The assistant does not collect the person’s name, email address, postal address, telephone number, or age.",
      ],
    },
    {
      id: "local",
      heading: "Local Chrome storage",
      paragraphs: [
        "The assistant uses chrome.storage.local on this browser. That storage holds the workspace credential, the Athena origin it belongs to, the credential identifier after Athena accepts the binding, the chosen interface language, collection progress, and product observations before they are sent.",
        "It does not use Chrome sync storage. The credential is not written into the retailer page.",
      ],
    },
    {
      id: "retailer",
      heading: "Retailer product and category information",
      paragraphs: [
        "Product and category information is collected only from Bonobo Planet, Bréal, and Cache Cache, and only for a collection started from the connected Athena workspace.",
        "The assistant records the address of each assigned retailer page it opens, the time of that observation, and the observed product or category fields. That record is limited to the category and product pages of the collection. It does not read Chrome’s browsing-history list and does not record other websites the person visits.",
      ],
    },
    {
      id: "transmission",
      heading: "Transmission and server-side processing",
      paragraphs: [
        "Connection checks, category discovery, and product observations are sent only to https://athena-v2.getoblic.com. Athena stores accepted observations with the monitor job for that organization.",
        "The commercial extension rejects any other Athena host. A page on a retailer site cannot supply the workspace credential.",
      ],
    },
    {
      id: "retention",
      heading: "Retention and deletion",
      paragraphs: [
        "The application does not define a fixed number of days after which market-intelligence records are deleted. Accepted observations remain with the organization’s monitor.",
        "Removing the Full Athena plan does not delete saved monitors, jobs, or observations. Disconnecting the assistant removes the local credential and asks Athena to release the connection. Uninstalling the extension removes the extension’s local Chrome storage. Uninstalling does not, by itself, delete market intelligence already stored in the workspace.",
      ],
    },
    {
      id: "isolation",
      heading: "Organization-level isolation",
      paragraphs: [
        "A companion credential is bound to one organization. Athena rejects a collection job that belongs to a different organization.",
        "The extension does not send an organization identifier to the retailer page.",
      ],
    },
    {
      id: "sharing",
      heading: "Infrastructure and sharing",
      paragraphs: [
        "GetOblic does not sell data received through the assistant and does not use it for advertising. The assistant sends observations only to the connected Athena origin.",
        "The application that receives these requests is hosted on Cloudways at athena-v2.getoblic.com. Athena sign-in and stored workspace data are processed by Supabase. Account information for the wider GetOblic service is described in the GetOblic privacy policy.",
      ],
    },
    {
      id: "limited-use",
      heading: "Chrome Web Store Limited Use",
      paragraphs: [
        "Data received through Athena Browser Assistant is used to provide market intelligence inside the connected workspace, to keep that connection secure, and to comply with law.",
        "Human access to that data is limited to necessary, authorized purposes consistent with the Chrome Web Store Limited Use requirements. This use adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements.",
      ],
    },
    {
      id: "disconnect",
      heading: "Disconnecting and uninstalling",
      paragraphs: [
        "Disconnect in the assistant, or disconnect from Athena. That removes the local credential and releases the workspace connection.",
        "Remove the extension in Chrome to delete the extension’s local storage. Market intelligence already accepted into the workspace remains there until the workspace removes it.",
      ],
    },
    {
      id: "contact",
      heading: "Privacy contact",
      paragraphs: [
        "Questions about this assistant can be sent to support@getoblic.com.",
      ],
    },
  ],
  operatorHeading: "Operator",
  operatorParagraphs: [
    "Athena is published by GetOblic. The operator details published in the GetOblic privacy policy are: GetOblic Inc., a Delaware incorporated company, with its principal place of business at 4790 N Powerline Rd, Pompano Beach, Florida 33073, USA.",
    "Email: support@getoblic.com.",
  ],
  relatedLabel: "GetOblic privacy policy",
  relatedHref: "https://getoblic.com/privacy-policy/",
};

const fr: PrivacyPolicyCopy = {
  ...en,
  language: "fr",
  eyebrow: "Assistant navigateur Athena",
  title: "Politique de confidentialité",
  summary:
    "Cette politique décrit l’assistant navigateur Athena 0.4.0, l’extension Chrome commerciale qui collecte l’intelligence de marché pour un espace Athena connecté. Elle ne remplace pas la politique de confidentialité de GetOblic, qui couvre le service GetOblic plus large.",
  updatedLabel: "Publiée le 9 décembre 2026",
  languagesLabel: "Langue",
  sections: [
    {
      id: "purpose",
      heading: "Finalité unique",
      paragraphs: [
        "L’assistant navigateur Athena a une seule finalité : collecter l’intelligence de marché pour l’espace Athena auquel il est connecté, et garder ouvert l’onglet de l’enseigne assignée pendant cette collecte.",
        "L’extension commerciale le fait sur les pages de catégorie et de produit de Bonobo Planet, Bréal et Cache Cache. Ce n’est pas un outil de navigation général. La version commerciale se connecte uniquement à https://athena-v2.getoblic.com.",
      ],
    },
    {
      id: "accessed",
      heading: "Données consultées et collectées",
      paragraphs: [
        "Sur une page d’enseigne assignée, l’assistant lit les informations de produit et de catégorie publiées sur cette page : nom du produit, URL du produit, URL de la catégorie, catégorie, prix, devise, URL de l’image, marque, couleur, motif et informations de taille.",
        "Il lit la langue d’interface du navigateur uniquement pour choisir son propre texte. Il ne lit pas la liste d’historique de Chrome, les mots de passe enregistrés, les cartes de paiement, la localisation précise, le contenu des e-mails ni les messages personnels. Il n’utilise pas les API Chrome d’historique, de cookies ou de géolocalisation.",
      ],
    },
    {
      id: "authentication",
      heading: "Authentification et liaison à l’espace",
      paragraphs: [
        "La connexion de l’assistant enregistre un identifiant d’espace délivré par Athena. L’assistant l’envoie à Athena comme jeton porteur, avec le cookie de session Athena que le navigateur détient déjà pour athena-v2.getoblic.com.",
        "Cet identifiant n’est pas envoyé aux sites des enseignes. La page de l’enseigne ne reçoit pas le jeton. L’extension ne lit pas le contenu du cookie de session. Athena n’accepte l’identifiant que pour l’organisation à laquelle il a été délivré.",
        "Athena enregistre cette connexion avec l’identifiant de compte de l’utilisateur authentifié et l’identifiant d’espace de l’organisation. L’assistant enregistre localement l’identifiant de liaison une fois qu’Athena accepte la connexion. L’assistant ne collecte pas le nom, l’adresse e-mail, l’adresse postale, le numéro de téléphone ni l’âge de la personne.",
      ],
    },
    {
      id: "local",
      heading: "Stockage local Chrome",
      paragraphs: [
        "L’assistant utilise chrome.storage.local sur ce navigateur. Ce stockage contient l’identifiant d’espace, l’origine Athena à laquelle il appartient, l’identifiant de liaison une fois qu’Athena accepte la connexion, la langue d’interface choisie, la progression de la collecte et les observations de produits avant leur envoi.",
        "Il n’utilise pas le stockage synchronisé de Chrome. L’identifiant n’est pas écrit dans la page de l’enseigne.",
      ],
    },
    {
      id: "retailer",
      heading: "Informations de produit et de catégorie",
      paragraphs: [
        "Les informations de produit et de catégorie sont collectées uniquement sur Bonobo Planet, Bréal et Cache Cache, et uniquement pour une collecte lancée depuis l’espace Athena connecté.",
        "L’assistant enregistre l’adresse de chaque page d’enseigne assignée qu’il ouvre, l’heure de cette observation et les champs de produit ou de catégorie observés. Cet enregistrement est limité aux pages de catégorie et de produit de la collecte. Il ne lit pas la liste d’historique de navigation de Chrome et n’enregistre pas les autres sites que la personne visite.",
      ],
    },
    {
      id: "transmission",
      heading: "Transmission et traitement sur le serveur",
      paragraphs: [
        "Les vérifications de connexion, la découverte de catégories et les observations de produits sont envoyées uniquement à https://athena-v2.getoblic.com. Athena conserve les observations acceptées avec la tâche de veille de cette organisation.",
        "L’extension commerciale refuse tout autre hôte Athena. Une page d’enseigne ne peut pas fournir l’identifiant d’espace.",
      ],
    },
    {
      id: "retention",
      heading: "Conservation et suppression",
      paragraphs: [
        "L’application ne définit pas un nombre fixe de jours au bout duquel les enregistrements d’intelligence de marché sont supprimés. Les observations acceptées restent avec la veille de l’organisation.",
        "Retirer le plan Athena Full ne supprime pas les veilles, les tâches ni les observations enregistrées. Déconnecter l’assistant retire l’identifiant local et demande à Athena de libérer la connexion. Désinstaller l’extension supprime le stockage local de l’extension. La désinstallation ne supprime pas, à elle seule, l’intelligence de marché déjà enregistrée dans l’espace.",
      ],
    },
    {
      id: "isolation",
      heading: "Isolement par organisation",
      paragraphs: [
        "Un identifiant d’assistant est lié à une seule organisation. Athena refuse une tâche de collecte qui appartient à une autre organisation.",
        "L’extension n’envoie pas d’identifiant d’organisation à la page de l’enseigne.",
      ],
    },
    {
      id: "sharing",
      heading: "Infrastructure et partage",
      paragraphs: [
        "GetOblic ne vend pas les données reçues par l’assistant et ne les utilise pas pour la publicité. L’assistant envoie les observations uniquement à l’origine Athena connectée.",
        "L’application qui reçoit ces demandes est hébergée sur Cloudways à athena-v2.getoblic.com. La connexion à Athena et les données d’espace enregistrées sont traitées par Supabase. Les informations de compte du service GetOblic plus large sont décrites dans la politique de confidentialité de GetOblic.",
      ],
    },
    {
      id: "limited-use",
      heading: "Usage limité du Chrome Web Store",
      paragraphs: [
        "Les données reçues par l’assistant navigateur Athena servent à fournir l’intelligence de marché dans l’espace connecté, à maintenir la sécurité de cette connexion et à respecter la loi.",
        "L’accès humain à ces données est limité aux finalités nécessaires et autorisées, conformément aux exigences d’usage limité du Chrome Web Store. Cet usage respecte la politique relative aux données utilisateur du Chrome Web Store, y compris les exigences d’usage limité.",
      ],
    },
    {
      id: "disconnect",
      heading: "Déconnexion et désinstallation",
      paragraphs: [
        "Déconnectez-vous dans l’assistant, ou depuis Athena. Cela retire l’identifiant local et libère la connexion à l’espace.",
        "Retirez l’extension dans Chrome pour supprimer son stockage local. L’intelligence de marché déjà acceptée dans l’espace y reste jusqu’à ce que l’espace la retire.",
      ],
    },
    {
      id: "contact",
      heading: "Contact confidentialité",
      paragraphs: [
        "Les questions sur cet assistant peuvent être envoyées à support@getoblic.com.",
      ],
    },
  ],
  operatorHeading: "Exploitant",
  operatorParagraphs: [
    "Athena est publié par GetOblic. Les informations d’exploitant publiées dans la politique de confidentialité de GetOblic sont : GetOblic Inc., société constituée au Delaware, dont le principal établissement est situé au 4790 N Powerline Rd, Pompano Beach, Florida 33073, USA.",
    "E-mail : support@getoblic.com.",
  ],
  relatedLabel: "Politique de confidentialité GetOblic",
};

const es: PrivacyPolicyCopy = {
  ...en,
  language: "es",
  eyebrow: "Asistente de navegador Athena",
  title: "Política de privacidad",
  summary:
    "Esta política describe Athena Browser Assistant 0.4.0, la extensión comercial de Chrome que recoge inteligencia de mercado para un espacio de Athena conectado. No sustituye la política de privacidad de GetOblic, que cubre el servicio más amplio de GetOblic.",
  updatedLabel: "Publicada el 9 de diciembre de 2026",
  languagesLabel: "Idioma",
  sections: [
    {
      id: "purpose",
      heading: "Finalidad única",
      paragraphs: [
        "El asistente de navegador Athena tiene una sola finalidad: recoger inteligencia de mercado para el espacio de Athena al que está conectado y mantener abierta la pestaña del comercio asignado mientras dura esa recogida.",
        "La extensión comercial lo hace en las páginas de categoría y de producto de Bonobo Planet, Bréal y Cache Cache. No es una herramienta de navegación general. La versión comercial se conecta solo a https://athena-v2.getoblic.com.",
      ],
    },
    {
      id: "accessed",
      heading: "Datos consultados y recogidos",
      paragraphs: [
        "En una página de comercio asignada, el asistente lee la información de producto y de categoría publicada en esa página: nombre del producto, URL del producto, URL de la categoría, categoría, precio, moneda, URL de la imagen, marca, color, estampado e información de talla.",
        "Lee el idioma de la interfaz del navegador solo para elegir su propio texto. No lee la lista del historial de Chrome, las contraseñas guardadas, las tarjetas de pago, la ubicación precisa, el contenido del correo ni los mensajes personales. No usa las API de historial, cookies o geolocalización de Chrome.",
      ],
    },
    {
      id: "authentication",
      heading: "Autenticación y vínculo con el espacio",
      paragraphs: [
        "Al conectar el asistente se guarda una credencial de espacio emitida por Athena. El asistente la envía a Athena como token de portador, junto con la cookie de sesión de Athena que el navegador ya tiene para athena-v2.getoblic.com.",
        "Esa credencial no se envía a los sitios de los comercios. La página del comercio no recibe el token. La extensión no lee el contenido de la cookie de sesión. Athena acepta la credencial solo para la organización a la que se emitió.",
        "Athena guarda esa conexión con el identificador de cuenta del usuario autenticado y el identificador de espacio de la organización. El asistente guarda localmente el identificador de vinculación cuando Athena acepta la conexión. El asistente no recoge el nombre, la dirección de correo, la dirección postal, el número de teléfono ni la edad de la persona.",
      ],
    },
    {
      id: "local",
      heading: "Almacenamiento local de Chrome",
      paragraphs: [
        "El asistente usa chrome.storage.local en este navegador. Ese almacenamiento guarda la credencial del espacio, el origen de Athena al que pertenece, el identificador de la credencial después de que Athena acepte el vínculo, el idioma de la interfaz, el progreso de la recogida y las observaciones de productos antes de enviarlas.",
        "No usa el almacenamiento sincronizado de Chrome. La credencial no se escribe en la página del comercio.",
      ],
    },
    {
      id: "retailer",
      heading: "Información de producto y de categoría",
      paragraphs: [
        "La información de producto y de categoría se recoge solo en Bonobo Planet, Bréal y Cache Cache, y solo para una recogida iniciada desde el espacio de Athena conectado.",
        "El asistente registra la dirección de cada página de comercio asignada que abre, la hora de esa observación y los campos de producto o de categoría observados. Ese registro se limita a las páginas de categoría y de producto de la recogida. No lee la lista del historial de navegación de Chrome y no registra otros sitios que la persona visita.",
      ],
    },
    {
      id: "transmission",
      heading: "Transmisión y tratamiento en el servidor",
      paragraphs: [
        "Las comprobaciones de conexión, el descubrimiento de categorías y las observaciones de productos se envían solo a https://athena-v2.getoblic.com. Athena guarda las observaciones aceptadas con el trabajo de vigilancia de esa organización.",
        "La extensión comercial rechaza cualquier otro host de Athena. Una página de comercio no puede aportar la credencial del espacio.",
      ],
    },
    {
      id: "retention",
      heading: "Conservación y supresión",
      paragraphs: [
        "La aplicación no define un número fijo de días tras el cual se borran los registros de inteligencia de mercado. Las observaciones aceptadas permanecen con la vigilancia de la organización.",
        "Quitar el plan Athena Full no borra las vigilancias, los trabajos ni las observaciones guardadas. Desconectar el asistente elimina la credencial local y pide a Athena que libere la conexión. Desinstalar la extensión elimina el almacenamiento local de la extensión. Desinstalar no borra, por sí solo, la inteligencia de mercado ya guardada en el espacio.",
      ],
    },
    {
      id: "isolation",
      heading: "Aislamiento por organización",
      paragraphs: [
        "Una credencial del asistente está vinculada a una sola organización. Athena rechaza un trabajo de recogida que pertenezca a otra organización.",
        "La extensión no envía un identificador de organización a la página del comercio.",
      ],
    },
    {
      id: "sharing",
      heading: "Infraestructura y comunicación",
      paragraphs: [
        "GetOblic no vende los datos recibidos a través del asistente y no los usa para publicidad. El asistente envía las observaciones solo al origen de Athena conectado.",
        "La aplicación que recibe estas solicitudes está alojada en Cloudways en athena-v2.getoblic.com. El acceso a Athena y los datos de espacio almacenados los procesa Supabase. La información de cuenta del servicio más amplio de GetOblic se describe en la política de privacidad de GetOblic.",
      ],
    },
    {
      id: "limited-use",
      heading: "Uso limitado de Chrome Web Store",
      paragraphs: [
        "Los datos recibidos a través del asistente de navegador Athena se usan para ofrecer inteligencia de mercado dentro del espacio conectado, para mantener segura esa conexión y para cumplir la ley.",
        "El acceso humano a esos datos se limita a fines necesarios y autorizados, de forma coherente con los requisitos de uso limitado de Chrome Web Store. Este uso se ajusta a la política de datos de usuario de Chrome Web Store, incluidos los requisitos de uso limitado.",
      ],
    },
    {
      id: "disconnect",
      heading: "Desconexión y desinstalación",
      paragraphs: [
        "Desconecte el asistente, o desconéctelo desde Athena. Eso elimina la credencial local y libera la conexión con el espacio.",
        "Quite la extensión en Chrome para borrar su almacenamiento local. La inteligencia de mercado ya aceptada en el espacio permanece allí hasta que el espacio la elimine.",
      ],
    },
    {
      id: "contact",
      heading: "Contacto de privacidad",
      paragraphs: ["Las preguntas sobre este asistente pueden enviarse a support@getoblic.com."],
    },
  ],
  operatorHeading: "Operador",
  operatorParagraphs: [
    "Athena lo publica GetOblic. Los datos del operador publicados en la política de privacidad de GetOblic son: GetOblic Inc., sociedad constituida en Delaware, con su establecimiento principal en 4790 N Powerline Rd, Pompano Beach, Florida 33073, USA.",
    "Correo: support@getoblic.com.",
  ],
  relatedLabel: "Política de privacidad de GetOblic",
};

const it: PrivacyPolicyCopy = {
  ...en,
  language: "it",
  eyebrow: "Assistente browser Athena",
  title: "Informativa sulla privacy",
  summary:
    "Questa informativa descrive Athena Browser Assistant 0.4.0, l’estensione commerciale di Chrome che raccoglie intelligence di mercato per uno spazio Athena collegato. Non sostituisce l’informativa sulla privacy di GetOblic, che riguarda il servizio GetOblic più ampio.",
  updatedLabel: "Pubblicata il 9 dicembre 2026",
  languagesLabel: "Lingua",
  sections: [
    {
      id: "purpose",
      heading: "Finalità unica",
      paragraphs: [
        "L’assistente browser Athena ha una sola finalità: raccogliere intelligence di mercato per lo spazio Athena a cui è collegato e tenere aperta la scheda del rivenditore assegnato durante la raccolta.",
        "L’estensione commerciale lo fa sulle pagine di categoria e di prodotto di Bonobo Planet, Bréal e Cache Cache. Non è uno strumento di navigazione generale. La versione commerciale si collega solo a https://athena-v2.getoblic.com.",
      ],
    },
    {
      id: "accessed",
      heading: "Dati consultati e raccolti",
      paragraphs: [
        "Su una pagina di rivenditore assegnata, l’assistente legge le informazioni di prodotto e di categoria pubblicate in quella pagina: nome del prodotto, URL del prodotto, URL della categoria, categoria, prezzo, valuta, URL dell’immagine, marca, colore, fantasia e informazioni sulla taglia.",
        "Legge la lingua dell’interfaccia del browser solo per scegliere il proprio testo. Non legge l’elenco della cronologia di Chrome, le password salvate, le carte di pagamento, la posizione precisa, il contenuto delle email o i messaggi personali. Non usa le API di Chrome per cronologia, cookie o geolocalizzazione.",
      ],
    },
    {
      id: "authentication",
      heading: "Autenticazione e collegamento allo spazio",
      paragraphs: [
        "Collegare l’assistente memorizza una credenziale di spazio rilasciata da Athena. L’assistente la invia ad Athena come token bearer, insieme al cookie di sessione Athena che il browser ha già per athena-v2.getoblic.com.",
        "La credenziale non viene inviata ai siti dei rivenditori. La pagina del rivenditore non riceve il token. L’estensione non legge il contenuto del cookie di sessione. Athena accetta la credenziale solo per l’organizzazione a cui è stata rilasciata.",
        "Athena memorizza quella connessione con l’identificativo dell’account dell’utente autenticato e l’identificativo dello spazio dell’organizzazione. L’assistente memorizza in locale l’identificativo di collegamento dopo che Athena accetta la connessione. L’assistente non raccoglie il nome, l’indirizzo e-mail, l’indirizzo postale, il numero di telefono o l’età della persona.",
      ],
    },
    {
      id: "local",
      heading: "Archiviazione locale di Chrome",
      paragraphs: [
        "L’assistente usa chrome.storage.local su questo browser. Quello spazio contiene la credenziale dello spazio, l’origine Athena a cui appartiene, l’identificativo della credenziale dopo l’accettazione di Athena, la lingua dell’interfaccia, l’avanzamento della raccolta e le osservazioni sui prodotti prima dell’invio.",
        "Non usa l’archiviazione sincronizzata di Chrome. La credenziale non viene scritta nella pagina del rivenditore.",
      ],
    },
    {
      id: "retailer",
      heading: "Informazioni di prodotto e di categoria",
      paragraphs: [
        "Le informazioni di prodotto e di categoria sono raccolte solo su Bonobo Planet, Bréal e Cache Cache, e solo per una raccolta avviata dallo spazio Athena collegato.",
        "L’assistente registra l’indirizzo di ogni pagina del rivenditore assegnata che apre, l’ora di quell’osservazione e i campi di prodotto o di categoria osservati. Tale registrazione è limitata alle pagine di categoria e di prodotto della raccolta. Non legge l’elenco della cronologia di navigazione di Chrome e non registra gli altri siti che la persona visita.",
      ],
    },
    {
      id: "transmission",
      heading: "Trasmissione e trattamento sul server",
      paragraphs: [
        "I controlli di connessione, la scoperta delle categorie e le osservazioni sui prodotti sono inviati solo a https://athena-v2.getoblic.com. Athena conserva le osservazioni accettate con il lavoro di monitoraggio di quell’organizzazione.",
        "L’estensione commerciale rifiuta qualsiasi altro host Athena. Una pagina del rivenditore non può fornire la credenziale dello spazio.",
      ],
    },
    {
      id: "retention",
      heading: "Conservazione e cancellazione",
      paragraphs: [
        "L’applicazione non definisce un numero fisso di giorni dopo il quale i record di intelligence di mercato vengono cancellati. Le osservazioni accettate restano con il monitoraggio dell’organizzazione.",
        "Rimuovere il piano Athena Full non cancella monitor, lavori o osservazioni salvati. Disconnettere l’assistente rimuove la credenziale locale e chiede ad Athena di rilasciare la connessione. Disinstallare l’estensione rimuove l’archiviazione locale dell’estensione. La disinstallazione non cancella, da sola, l’intelligence di mercato già salvata nello spazio.",
      ],
    },
    {
      id: "isolation",
      heading: "Isolamento per organizzazione",
      paragraphs: [
        "Una credenziale dell’assistente è collegata a una sola organizzazione. Athena rifiuta un lavoro di raccolta che appartiene a un’altra organizzazione.",
        "L’estensione non invia un identificativo di organizzazione alla pagina del rivenditore.",
      ],
    },
    {
      id: "sharing",
      heading: "Infrastruttura e condivisione",
      paragraphs: [
        "GetOblic non vende i dati ricevuti tramite l’assistente e non li usa per la pubblicità. L’assistente invia le osservazioni solo all’origine Athena collegata.",
        "L’applicazione che riceve queste richieste è ospitata su Cloudways all’indirizzo athena-v2.getoblic.com. L’accesso ad Athena e i dati di spazio memorizzati sono trattati da Supabase. Le informazioni sull’account del servizio GetOblic più ampio sono descritte nell’informativa sulla privacy di GetOblic.",
      ],
    },
    {
      id: "limited-use",
      heading: "Uso limitato del Chrome Web Store",
      paragraphs: [
        "I dati ricevuti tramite l’assistente browser Athena sono usati per fornire intelligence di mercato nello spazio collegato, per mantenere sicura quella connessione e per rispettare la legge.",
        "L’accesso umano a quei dati è limitato a finalità necessarie e autorizzate, in modo coerente con i requisiti di uso limitato del Chrome Web Store. Questo uso rispetta la norma sui dati utente del Chrome Web Store, compresi i requisiti di uso limitato.",
      ],
    },
    {
      id: "disconnect",
      heading: "Disconnessione e disinstallazione",
      paragraphs: [
        "Disconnetta l’assistente, oppure disconnetta da Athena. Questo rimuove la credenziale locale e rilascia la connessione allo spazio.",
        "Rimuova l’estensione in Chrome per cancellare l’archiviazione locale dell’estensione. L’intelligence di mercato già accettata nello spazio resta lì finché lo spazio non la rimuove.",
      ],
    },
    {
      id: "contact",
      heading: "Contatto per la privacy",
      paragraphs: ["Le domande su questo assistente possono essere inviate a support@getoblic.com."],
    },
  ],
  operatorHeading: "Operatore",
  operatorParagraphs: [
    "Athena è pubblicato da GetOblic. I dati dell’operatore pubblicati nell’informativa sulla privacy di GetOblic sono: GetOblic Inc., società costituita nel Delaware, con sede principale in 4790 N Powerline Rd, Pompano Beach, Florida 33073, USA.",
    "Email: support@getoblic.com.",
  ],
  relatedLabel: "Informativa sulla privacy di GetOblic",
};

const de: PrivacyPolicyCopy = {
  ...en,
  language: "de",
  eyebrow: "Athena Browser-Assistent",
  title: "Datenschutzerklärung",
  summary:
    "Diese Erklärung beschreibt Athena Browser Assistant 0.4.0, die kommerzielle Chrome-Erweiterung, die Marktintelligenz für einen verbundenen Athena-Arbeitsbereich erfasst. Sie ersetzt nicht die Datenschutzerklärung von GetOblic, die den weiteren GetOblic-Dienst beschreibt.",
  updatedLabel: "Veröffentlicht am 9. Dezember 2026",
  languagesLabel: "Sprache",
  sections: [
    {
      id: "purpose",
      heading: "Einziger Zweck",
      paragraphs: [
        "Der Athena Browser-Assistent hat einen einzigen Zweck: Marktintelligenz für den Athena-Arbeitsbereich zu erfassen, mit dem er verbunden ist, und den zugewiesenen Händler-Tab während dieser Erfassung geöffnet zu halten.",
        "Die kommerzielle Erweiterung tut dies auf Kategorie- und Produktseiten von Bonobo Planet, Bréal und Cache Cache. Sie ist kein allgemeines Browser-Werkzeug. Die kommerzielle Fassung verbindet sich nur mit https://athena-v2.getoblic.com.",
      ],
    },
    {
      id: "accessed",
      heading: "Abgerufene und erfasste Daten",
      paragraphs: [
        "Auf einer zugewiesenen Händlerseite liest der Assistent die dort veröffentlichten Produkt- und Kategorieangaben: Produktname, Produkt-URL, Kategorie-URL, Kategorie, Preis, Währung, Bild-URL, Marke, Farbe, Muster und Größenangaben.",
        "Er liest die Oberflächensprache des Browsers nur, um seinen eigenen Text zu wählen. Er liest nicht die Verlaufsliste von Chrome, gespeicherte Passwörter, Zahlungskarten, den genauen Standort, E-Mail-Inhalte oder persönliche Nachrichten. Er nutzt nicht die Chrome-APIs für Verlauf, Cookies oder Standort.",
      ],
    },
    {
      id: "authentication",
      heading: "Authentifizierung und Arbeitsbereich",
      paragraphs: [
        "Beim Verbinden speichert der Assistent eine von Athena ausgestellte Arbeitsbereichs-Anmeldeinformation. Er sendet sie als Bearer-Token an Athena, zusammen mit dem Athena-Sitzungscookie, den der Browser bereits für athena-v2.getoblic.com besitzt.",
        "Die Anmeldeinformation wird nicht an Händler-Websites gesendet. Die Händlerseite erhält das Token nicht. Die Erweiterung liest den Inhalt des Sitzungscookies nicht. Athena akzeptiert die Anmeldeinformation nur für die Organisation, für die sie ausgestellt wurde.",
        "Athena speichert diese Verbindung mit der Kontokennung des authentifizierten Nutzers und der Arbeitsbereichskennung der Organisation. Der Assistent speichert die Verbindungskennung lokal, nachdem Athena die Verbindung angenommen hat. Der Assistent erfasst nicht den Namen, die E-Mail-Adresse, die Postanschrift, die Telefonnummer oder das Alter der Person.",
      ],
    },
    {
      id: "local",
      heading: "Lokaler Chrome-Speicher",
      paragraphs: [
        "Der Assistent verwendet chrome.storage.local in diesem Browser. Dort liegen die Arbeitsbereichs-Anmeldeinformation, die zugehörige Athena-Origin, die Kennung nach der Annahme durch Athena, die gewählte Oberflächensprache, der Erfassungsfortschritt und die Produktbeobachtungen vor dem Senden.",
        "Er verwendet nicht den synchronisierten Chrome-Speicher. Die Anmeldeinformation wird nicht in die Händlerseite geschrieben.",
      ],
    },
    {
      id: "retailer",
      heading: "Produkt- und Kategorieinformationen",
      paragraphs: [
        "Produkt- und Kategorieinformationen werden nur von Bonobo Planet, Bréal und Cache Cache erfasst und nur für eine Erfassung, die aus dem verbundenen Athena-Arbeitsbereich gestartet wurde.",
        "Der Assistent zeichnet die Adresse jeder zugewiesenen Händlerseite auf, die er öffnet, den Zeitpunkt dieser Beobachtung und die beobachteten Produkt- oder Kategoriefelder. Diese Aufzeichnung ist auf die Kategorie- und Produktseiten der Erfassung beschränkt. Er liest nicht die Browserverlaufsliste von Chrome und zeichnet keine anderen Websites auf, die die Person besucht.",
      ],
    },
    {
      id: "transmission",
      heading: "Übertragung und serverseitige Verarbeitung",
      paragraphs: [
        "Verbindungsprüfungen, Kategorieermittlung und Produktbeobachtungen werden nur an https://athena-v2.getoblic.com gesendet. Athena speichert angenommene Beobachtungen beim Monitor-Auftrag dieser Organisation.",
        "Die kommerzielle Erweiterung lehnt jeden anderen Athena-Host ab. Eine Händlerseite kann die Arbeitsbereichs-Anmeldeinformation nicht liefern.",
      ],
    },
    {
      id: "retention",
      heading: "Aufbewahrung und Löschung",
      paragraphs: [
        "Die Anwendung legt keine feste Anzahl von Tagen fest, nach denen Marktintelligenz-Einträge gelöscht werden. Angenommene Beobachtungen bleiben beim Monitor der Organisation.",
        "Das Entfernen des Plans Athena Full löscht gespeicherte Monitore, Aufträge oder Beobachtungen nicht. Das Trennen des Assistenten entfernt die lokale Anmeldeinformation und bittet Athena, die Verbindung freizugeben. Das Deinstallieren der Erweiterung entfernt den lokalen Speicher der Erweiterung. Die Deinstallation löscht nicht von selbst Marktintelligenz, die bereits im Arbeitsbereich gespeichert ist.",
      ],
    },
    {
      id: "isolation",
      heading: "Trennung nach Organisation",
      paragraphs: [
        "Eine Assistenten-Anmeldeinformation ist an eine Organisation gebunden. Athena lehnt einen Erfassungsauftrag ab, der zu einer anderen Organisation gehört.",
        "Die Erweiterung sendet keine Organisationskennung an die Händlerseite.",
      ],
    },
    {
      id: "sharing",
      heading: "Infrastruktur und Weitergabe",
      paragraphs: [
        "GetOblic verkauft die über den Assistenten empfangenen Daten nicht und verwendet sie nicht für Werbung. Der Assistent sendet Beobachtungen nur an den verbundenen Athena-Ursprung.",
        "Die Anwendung, die diese Anfragen empfängt, wird bei Cloudways unter athena-v2.getoblic.com gehostet. Die Athena-Anmeldung und gespeicherte Arbeitsbereichsdaten werden von Supabase verarbeitet. Kontodaten des weiteren GetOblic-Dienstes beschreibt die Datenschutzerklärung von GetOblic.",
      ],
    },
    {
      id: "limited-use",
      heading: "Eingeschränkte Nutzung im Chrome Web Store",
      paragraphs: [
        "Daten, die über den Athena Browser-Assistenten eingehen, werden verwendet, um Marktintelligenz im verbundenen Arbeitsbereich bereitzustellen, diese Verbindung zu sichern und gesetzliche Pflichten zu erfüllen.",
        "Der menschliche Zugriff auf diese Daten ist auf notwendige, autorisierte Zwecke beschränkt, die mit den Limited-Use-Anforderungen des Chrome Web Store vereinbar sind. Diese Verwendung entspricht der Nutzerdatenrichtlinie des Chrome Web Store, einschließlich der Limited-Use-Anforderungen.",
      ],
    },
    {
      id: "disconnect",
      heading: "Trennen und Deinstallieren",
      paragraphs: [
        "Trennen Sie den Assistenten, oder trennen Sie ihn in Athena. Das entfernt die lokale Anmeldeinformation und gibt die Verbindung zum Arbeitsbereich frei.",
        "Entfernen Sie die Erweiterung in Chrome, um ihren lokalen Speicher zu löschen. Bereits in den Arbeitsbereich übernommene Marktintelligenz bleibt dort, bis der Arbeitsbereich sie entfernt.",
      ],
    },
    {
      id: "contact",
      heading: "Datenschutzkontakt",
      paragraphs: ["Fragen zu diesem Assistenten können an support@getoblic.com gesendet werden."],
    },
  ],
  operatorHeading: "Betreiber",
  operatorParagraphs: [
    "Athena wird von GetOblic veröffentlicht. Die in der Datenschutzerklärung von GetOblic veröffentlichten Betreiberangaben sind: GetOblic Inc., eine in Delaware gegründete Gesellschaft, mit Hauptniederlassung in 4790 N Powerline Rd, Pompano Beach, Florida 33073, USA.",
    "E-Mail: support@getoblic.com.",
  ],
  relatedLabel: "Datenschutzerklärung von GetOblic",
};

const pt: PrivacyPolicyCopy = {
  ...en,
  language: "pt",
  eyebrow: "Assistente de navegador Athena",
  title: "Política de privacidade",
  summary:
    "Esta política descreve o Athena Browser Assistant 0.4.0, a extensão comercial do Chrome que recolhe inteligência de mercado para um espaço Athena ligado. Não substitui a política de privacidade da GetOblic, que abrange o serviço GetOblic mais amplo.",
  updatedLabel: "Publicada em 9 de dezembro de 2026",
  languagesLabel: "Idioma",
  sections: [
    {
      id: "purpose",
      heading: "Finalidade única",
      paragraphs: [
        "O assistente de navegador Athena tem uma única finalidade: recolher inteligência de mercado para o espaço Athena ao qual está ligado e manter aberto o separador do retalhista atribuído enquanto essa recolha decorre.",
        "A extensão comercial faz isto nas páginas de categoria e de produto da Bonobo Planet, da Bréal e da Cache Cache. Não é uma ferramenta geral de navegação. A versão comercial liga-se apenas a https://athena-v2.getoblic.com.",
      ],
    },
    {
      id: "accessed",
      heading: "Dados consultados e recolhidos",
      paragraphs: [
        "Numa página de retalhista atribuída, o assistente lê a informação de produto e de categoria publicada nessa página: nome do produto, URL do produto, URL da categoria, categoria, preço, moeda, URL da imagem, marca, cor, padrão e informação de tamanho.",
        "Lê o idioma da interface do navegador apenas para escolher o seu próprio texto. Não lê a lista do histórico do Chrome, as palavras-passe guardadas, os cartões de pagamento, a localização precisa, o conteúdo do correio eletrónico nem as mensagens pessoais. Não usa as APIs do Chrome de histórico, cookies ou geolocalização.",
      ],
    },
    {
      id: "authentication",
      heading: "Autenticação e ligação ao espaço",
      paragraphs: [
        "Ligar o assistente guarda uma credencial de espaço emitida pela Athena. O assistente envia-a à Athena como token de portador, juntamente com o cookie de sessão da Athena que o navegador já tem para athena-v2.getoblic.com.",
        "Essa credencial não é enviada aos sítios dos retalhistas. A página do retalhista não recebe o token. A extensão não lê o conteúdo do cookie de sessão. A Athena aceita a credencial apenas para a organização a que foi emitida.",
        "A Athena guarda essa ligação com o identificador de conta do utilizador autenticado e o identificador de espaço da organização. O assistente guarda localmente o identificador de ligação depois de a Athena aceitar a ligação. O assistente não recolhe o nome, o endereço de e-mail, a morada postal, o número de telefone nem a idade da pessoa.",
      ],
    },
    {
      id: "local",
      heading: "Armazenamento local do Chrome",
      paragraphs: [
        "O assistente usa chrome.storage.local neste navegador. Esse armazenamento guarda a credencial do espaço, a origem Athena a que pertence, o identificador da credencial depois de a Athena aceitar a ligação, o idioma da interface, o progresso da recolha e as observações de produtos antes de serem enviadas.",
        "Não usa o armazenamento sincronizado do Chrome. A credencial não é escrita na página do retalhista.",
      ],
    },
    {
      id: "retailer",
      heading: "Informação de produto e de categoria",
      paragraphs: [
        "A informação de produto e de categoria é recolhida apenas na Bonobo Planet, na Bréal e na Cache Cache, e apenas para uma recolha iniciada a partir do espaço Athena ligado.",
        "O assistente regista o endereço de cada página de retalhista atribuída que abre, a hora dessa observação e os campos de produto ou de categoria observados. Esse registo limita-se às páginas de categoria e de produto da recolha. Não lê a lista do histórico de navegação do Chrome e não regista outros sítios que a pessoa visite.",
      ],
    },
    {
      id: "transmission",
      heading: "Transmissão e tratamento no servidor",
      paragraphs: [
        "As verificações de ligação, a descoberta de categorias e as observações de produtos são enviadas apenas para https://athena-v2.getoblic.com. A Athena guarda as observações aceites com a tarefa de monitorização dessa organização.",
        "A extensão comercial recusa qualquer outro anfitrião Athena. Uma página de retalhista não pode fornecer a credencial do espaço.",
      ],
    },
    {
      id: "retention",
      heading: "Conservação e eliminação",
      paragraphs: [
        "A aplicação não define um número fixo de dias após o qual os registos de inteligência de mercado são eliminados. As observações aceites permanecem com o monitor da organização.",
        "Retirar o plano Athena Full não elimina monitores, tarefas ou observações guardadas. Desligar o assistente remove a credencial local e pede à Athena que liberte a ligação. Desinstalar a extensão remove o armazenamento local da extensão. A desinstalação não elimina, por si, a inteligência de mercado já guardada no espaço.",
      ],
    },
    {
      id: "isolation",
      heading: "Isolamento por organização",
      paragraphs: [
        "Uma credencial do assistente está ligada a uma única organização. A Athena recusa uma tarefa de recolha que pertença a outra organização.",
        "A extensão não envia um identificador de organização para a página do retalhista.",
      ],
    },
    {
      id: "sharing",
      heading: "Infraestrutura e partilha",
      paragraphs: [
        "A GetOblic não vende os dados recebidos através do assistente e não os usa para publicidade. O assistente envia as observações apenas para a origem Athena ligada.",
        "A aplicação que recebe estes pedidos está alojada na Cloudways em athena-v2.getoblic.com. O início de sessão na Athena e os dados de espaço guardados são tratados pelo Supabase. A informação de conta do serviço GetOblic mais amplo está descrita na política de privacidade da GetOblic.",
      ],
    },
    {
      id: "limited-use",
      heading: "Utilização limitada da Chrome Web Store",
      paragraphs: [
        "Os dados recebidos através do assistente de navegador Athena são usados para fornecer inteligência de mercado no espaço ligado, para manter essa ligação segura e para cumprir a lei.",
        "O acesso humano a esses dados limita-se a finalidades necessárias e autorizadas, de forma compatível com os requisitos de utilização limitada da Chrome Web Store. Esta utilização cumpre a política de dados do utilizador da Chrome Web Store, incluindo os requisitos de utilização limitada.",
      ],
    },
    {
      id: "disconnect",
      heading: "Desligar e desinstalar",
      paragraphs: [
        "Desligue o assistente, ou desligue-o na Athena. Isso remove a credencial local e liberta a ligação ao espaço.",
        "Remova a extensão no Chrome para apagar o armazenamento local da extensão. A inteligência de mercado já aceite no espaço permanece até o espaço a remover.",
      ],
    },
    {
      id: "contact",
      heading: "Contacto de privacidade",
      paragraphs: ["As perguntas sobre este assistente podem ser enviadas para support@getoblic.com."],
    },
  ],
  operatorHeading: "Operador",
  operatorParagraphs: [
    "A Athena é publicada pela GetOblic. Os dados do operador publicados na política de privacidade da GetOblic são: GetOblic Inc., sociedade constituída em Delaware, com estabelecimento principal em 4790 N Powerline Rd, Pompano Beach, Florida 33073, USA.",
    "Correio eletrónico: support@getoblic.com.",
  ],
  relatedLabel: "Política de privacidade da GetOblic",
};

const COPIES: Record<OrganizationLanguage, PrivacyPolicyCopy> = { en, fr, es, it, de, pt };

export function privacyPolicyLanguage(value: string | undefined): OrganizationLanguage {
  if (value && (ORGANIZATION_LANGUAGES as readonly string[]).includes(value)) {
    return value as OrganizationLanguage;
  }
  return DEFAULT_ORGANIZATION_LANGUAGE;
}

export function privacyPolicyCopy(value: string | undefined): PrivacyPolicyCopy {
  return COPIES[privacyPolicyLanguage(value)];
}
