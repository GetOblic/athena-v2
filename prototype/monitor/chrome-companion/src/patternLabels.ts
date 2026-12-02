import * as cheerio from "cheerio";

import { uniqueStrings } from "../../text";

/** Pattern labels from a dedicated attribute. They do not change the parser color count. */
export function readSfraPatternLabels(html: string): string[] {
  const $ = cheerio.load(html);
  const labels: string[] = [];
  $(".attribute-container[data-attr]").each((_, element) => {
    const kind = ($(element).attr("data-attr") ?? "").toLowerCase();
    if (!/(pattern|motif|print|imprim)/.test(kind)) return;
    if (/(color|couleur|size|pointure|length|longueur|inseam)/.test(kind)) return;
    $(element)
      .find("button")
      .each((__, button) => {
        const node = $(button);
        labels.push(node.attr("title") ?? node.attr("aria-label") ?? node.text());
      });
  });
  return uniqueStrings(labels).filter((label) => !/^longueur[\s-]*\d+$/i.test(label));
}
