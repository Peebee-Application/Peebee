/** The standalone website shares Customer infrastructure, with its own public hostname. */
export const CLARION_WEB_ORIGIN = "https://clarion.peebee.online";
export const clarionWebUrl = (path: string) => new URL(path, CLARION_WEB_ORIGIN).href;
