import { analyticsConsentKey, analyticsOriginAllowed } from "./analytics";

export const metaPixelId = "1540772317959852";
const eventIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

declare global { interface Window { fbq?: (...args: unknown[]) => void } }

function measurementAllowed() {
  try {
    return analyticsOriginAllowed() && localStorage.getItem(analyticsConsentKey) !== "denied";
  } catch { return false; }
}

export function metaLeadContext() {
  if (!measurementAllowed()) return;
  const page = new URL(window.location.href);
  const fbclid = page.searchParams.get("fbclid");
  page.search = "";
  page.hash = "";
  const cookies = document.cookie;
  return {
    sourceUrl: page.href,
    fbclid,
    fbp: cookies.match(/(?:^|;\s*)_fbp=([^;]+)/)?.[1],
    fbc: cookies.match(/(?:^|;\s*)_fbc=([^;]+)/)?.[1],
  };
}

export function trackMetaLead(eventId: unknown) {
  if (typeof eventId !== "string" || !eventIdPattern.test(eventId) || !measurementAllowed()) return;
  try { window.fbq?.("trackSingle", metaPixelId, "Lead", {}, { eventID: eventId }); }
  catch { /* The saved form remains successful if the browser pixel is unavailable. */ }
}
