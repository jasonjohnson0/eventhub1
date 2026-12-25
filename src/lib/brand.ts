/** The platform's own name and address. Tenant calendars carry their own
 *  name on their own pages; everything else says this. */
export const BRAND = "EventHawk";
export const PLATFORM_DOMAIN = "eventhawk.com";
/** The public calendar marketing pages point to as a live example. */
export const EXAMPLE_CALENDAR_SLUG = "dothantoday";
export const EXAMPLE_CALENDAR_LABEL = "dothantoday.com";
/** How a new calendar's address is described in marketing copy. */
export const EXAMPLE_ADDRESS_COPY = `yourtown.${PLATFORM_DOMAIN} or your own domain`;
export const CONTACT_EMAIL = "jasonjohnson0@gmail.com";

export function pageTitle(page: string): string {
  return `${page} — ${BRAND}`;
}
