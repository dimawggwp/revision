// Keep project-specific state separate when multiple sites use one GitHub Pages origin.
const projectPath = new URL(".", document.baseURI).pathname;
const apiBase = (() => {
  if (!window.REVISION_API) return "";
  try {
    const url = new URL(window.REVISION_API.trim());
    const loopback =
      ["127.0.0.1", "localhost"].includes(url.hostname) &&
      ["127.0.0.1", "localhost"].includes(location.hostname);
    if (
      url.pathname !== "/" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !(url.protocol === "https:" || (loopback && url.protocol === "http:"))
    )
      throw new Error();
    return url.origin;
  } catch {
    console.error("Invalid REVISION_API. Use an HTTPS origin without /api.");
    return "";
  }
})();
const sessionName = "revision:" + projectPath + ":" + apiBase;
let sessionToken = "";
try {
  if (apiBase) sessionToken = sessionStorage.getItem(sessionName) || "";
} catch {}
function rememberSession(value) {
  sessionToken = value;
  try {
    if (value) sessionStorage.setItem(sessionName, value);
    else sessionStorage.removeItem(sessionName);
  } catch {}
}
