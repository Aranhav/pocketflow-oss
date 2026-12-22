import { HOME_DESCRIPTION, REPO_URL } from "@/lib/home-content";
import { SITE_URL } from "@/lib/site-url";

/** The parent entity: every Kaiross site points at this one node. */
const PUBLISHER = {
  "@type": "Organization",
  "@id": "https://kaiross.in/#organization",
  name: "Kaiross",
  url: "https://kaiross.in",
};

/** Homepage markup: the site, and the open-source project it is built from. */
export function homeJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: "PocketFlow",
        url: `${SITE_URL}/`,
        publisher: PUBLISHER,
      },
      {
        "@type": "SoftwareSourceCode",
        "@id": `${SITE_URL}/#source`,
        name: "PocketFlow",
        description: HOME_DESCRIPTION,
        license: "https://opensource.org/licenses/MIT",
        codeRepository: REPO_URL,
        publisher: PUBLISHER,
      },
    ],
  };
}
