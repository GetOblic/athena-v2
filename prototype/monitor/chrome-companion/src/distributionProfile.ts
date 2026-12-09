/**
 * Unpacked development distribution.
 * The commercial build substitutes distributionProfile.commercial.ts.
 * Node tests can set COMPANION_DISTRIBUTION=commercial to exercise the same decisions.
 */

const COMMERCIAL = process.env.COMPANION_DISTRIBUTION === "commercial";

export function developmentOrigin(url: URL): string | null {
  if (COMMERCIAL) return null;
  if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return null;
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return url.origin;
}

export const DEVELOPMENT_ATHENA_MATCHES: readonly string[] = COMMERCIAL ? [] : ["http://localhost/*", "http://127.0.0.1/*"];

const DEVELOPMENT_UPDATE_HOW = {
  en: "Reload the unpacked companion in chrome://extensions, then connect to Athena again.",
  fr: "Rechargez le compagnon décompressé dans chrome://extensions, puis reconnectez-vous à Athena.",
  es: "Vuelva a cargar el acompañante sin empaquetar en chrome://extensions y conéctese de nuevo a Athena.",
  it: "Ricarichi il compagno non compresso in chrome://extensions, poi si riconnetta ad Athena.",
  de: "Laden Sie den entpackten Companion unter chrome://extensions neu und verbinden Sie sich erneut mit Athena.",
  pt: "Recarregue o companheiro descompactado em chrome://extensions e ligue-se novamente à Athena.",
};

const COMMERCIAL_UPDATE_HOW = {
  en: "Update Athena Browser Assistant in the Chrome Web Store, then connect to Athena again.",
  fr: "Mettez à jour l'assistant navigateur Athena dans le Chrome Web Store, puis reconnectez-vous à Athena.",
  es: "Actualice el asistente de navegador Athena en Chrome Web Store y vuelva a conectarse a Athena.",
  it: "Aggiorni l'assistente browser Athena nel Chrome Web Store, quindi si riconnetta ad Athena.",
  de: "Aktualisieren Sie den Athena Browser-Assistent im Chrome Web Store und verbinden Sie sich erneut mit Athena.",
  pt: "Atualize o assistente de navegador Athena na Chrome Web Store e ligue-se novamente à Athena.",
};

export const DISTRIBUTION_UPDATE_HOW = COMMERCIAL ? COMMERCIAL_UPDATE_HOW : DEVELOPMENT_UPDATE_HOW;
