// Trusted code is part of the application build. An inactive plugin contributes
// only its manifest. Modules, service requests and CSS are loaded on activation.
import gateway from "./magpie/manifest.js";
import downloads from "./aria2/manifest.js";

export const bundled = [
  {
    manifest: gateway,
    load: () => import("./magpie/index.js"),
    preview: () => import("./magpie/preview.js"),
    style: new URL("./magpie/style.css", import.meta.url).href,
  },
  {
    manifest: downloads,
    load: () => import("./aria2/index.js"),
    preview: () => import("./aria2/preview.js"),
    style: new URL("./aria2/style.css", import.meta.url).href,
  },
];
