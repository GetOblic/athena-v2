/**
 * Runs in the page's main world.
 * The bridge stays isolated so it can call the extension. An isolated script cannot
 * assign the page window, and an inline script it inserts does not run under Manifest V3.
 * This assignment does not change the document element.
 */

import { markBrowserAssistantPresence } from "../../../../lib/monitor/browserAssistantPresence";

markBrowserAssistantPresence(window);
