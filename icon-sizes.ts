// An icon's sizes and how much it may weigh: what the page draws and the server checks.

/** An icon's sizes, the order it is sent and kept in. */
export const ICON_SIZES = [16, 32, 48, 128, 256, 512] as const;

/** The most bytes of an icon's pictures together: a page's connection takes one message of 1 MiB. */
export const ICON_MAX = 900_000;
