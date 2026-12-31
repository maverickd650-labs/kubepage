import { alertmanager } from "./alertmanager";
import { cloudflared } from "./cloudflared";
import { externalSecrets } from "./externalSecrets";
import { filebrowser } from "./filebrowser";
import { garage } from "./garage";
import { grafana } from "./grafana";
import { homeassistant } from "./homeassistant";
import { linkwarden } from "./linkwarden";
import { mealie } from "./mealie";
import { paperlessngx } from "./paperlessngx";
import { plex } from "./plex";
import { pocketid } from "./pocketid";
import { prometheus } from "./prometheus";
import { prometheusQuery } from "./prometheusQuery";
import { renovateOperator } from "./renovateOperator";
import { smtp2go } from "./smtp2go";
import { stash } from "./stash";
import { truenas } from "./truenas";
import { unifi } from "./unifi";

/** Every app that a Tile's widget can name, in the order the resource definition lists them. */
export const apps = {
  mealie,
  linkwarden,
  paperlessngx,
  plex,
  stash,
  filebrowser,
  pocketid,
  grafana,
  unifi,
  cloudflared,
  prometheus,
  homeassistant,
  truenas,
  prometheusQuery,
  externalSecrets,
  renovateOperator,
  alertmanager,
  garage,
  smtp2go,
};
