/**
 * Heading level that markdown `#` maps to when markdown sits inside a page (chat replies,
 * the spec panel) rather than being the page. Starting at h2 keeps `###` at h4, the body
 * size in bold. Starting lower made `###` an h5 and `####` an h6, which this theme sets
 * smaller than body text, so section titles shrank below the paragraphs under them.
 */
export const EMBEDDED_HEADING_LEVEL_START = 1;
