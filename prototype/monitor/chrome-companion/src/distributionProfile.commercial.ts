/**
 * Commercial Chrome Web Store distribution.
 * This module is substituted for distributionProfile.ts. It has no development hosts.
 */

export function developmentOrigin(_url: URL): string | null {
  return null;
}

export const DEVELOPMENT_ATHENA_MATCHES: readonly string[] = [];

export const DISTRIBUTION_UPDATE_HOW = {
  en: "Update Athena Browser Assistant in the Chrome Web Store, then connect to Athena again.",
  fr: "Mettez à jour l'assistant navigateur Athena dans le Chrome Web Store, puis reconnectez-vous à Athena.",
  es: "Actualice el asistente de navegador Athena en Chrome Web Store y vuelva a conectarse a Athena.",
  it: "Aggiorni l'assistente browser Athena nel Chrome Web Store, quindi si riconnetta ad Athena.",
  de: "Aktualisieren Sie den Athena Browser-Assistent im Chrome Web Store und verbinden Sie sich erneut mit Athena.",
  pt: "Atualize o assistente de navegador Athena na Chrome Web Store e ligue-se novamente à Athena.",
};
