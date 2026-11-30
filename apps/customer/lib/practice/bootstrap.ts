// This runs before any application component. Browser persistence is replaced
// with disposable RAM ports; the browser's real stores are never opened/read.
// The app then renders its ordinary pages, with the ordinary HTML and CSS.
export const PRACTICE_BOOTSTRAP = String.raw`
(function () {
  var entryUrl = new URL(location.href);
  var requested = entryUrl.searchParams.get("practice");
  function restoreLegacySession() {
    try {
      var saved = window.localStorage.getItem("peebee_practice_server");
      var backup = saved ? JSON.parse(saved).backup : null;
      if (backup) Object.keys(backup).forEach(function (key) { if (backup[key] == null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, backup[key]); });
      window.localStorage.removeItem("peebee_practice_server");
      window.localStorage.removeItem("peebee_practice_mode");
    } catch (_) {}
  }
  // Migration/exit run outside the UI session. They restore a pre-existing live
  // identity without opening a server session or copying it into practice RAM.
  if (requested === "exit") { restoreLegacySession(); entryUrl.searchParams.delete("practice"); history.replaceState(history.state, "", entryUrl.href); return; }
  if (requested !== "ui") {
    try { if (window.localStorage.getItem("peebee_practice_mode") !== "1") return; } catch (_) { return; }
    restoreLegacySession();
    entryUrl.searchParams.set("practice", "ui"); history.replaceState(history.state, "", entryUrl.href);
  }
  if (window.__peebeePracticeSession) return;
  var session = { role: "customer", requests: [], waiting: [] };
  window.__peebeePracticeSession = session;
  document.documentElement.setAttribute("data-practice-ui", "customer");
  function memoryStore() {
    var values = new Map();
    return new Proxy({
      getItem: function (key) { return values.has(String(key)) ? values.get(String(key)) : null; },
      setItem: function (key, value) { values.set(String(key), String(value)); },
      removeItem: function (key) { values.delete(String(key)); },
      clear: function () { values.clear(); },
      key: function (index) { return Array.from(values.keys())[index] || null; },
      get length() { return values.size; }
    }, {
      get: function (target, key) { return key in target ? Reflect.get(target, key) : values.get(String(key)); },
      set: function (target, key, value) { values.set(String(key), String(value)); return true; },
      ownKeys: function () { return Array.from(values.keys()); },
      getOwnPropertyDescriptor: function () { return { enumerable: true, configurable: true }; }
    });
  }
  var local = memoryStore(), tab = memoryStore();
  Object.defineProperty(window, "localStorage", { configurable: true, value: local });
  Object.defineProperty(window, "sessionStorage", { configurable: true, value: tab });
  var persona = { id: "practice-customer", accountCode: "PRACTICE", name: "Amina", phone: null, email: "amina@example.test", role: "customer", status: "active", phoneVerifiedAt: null, emailVerifiedAt: "2026-01-01T00:00:00.000Z", defaultMatchingMode: "first_to_claim", passwordSet: true, adminRole: null, forcePasswordChange: false, hasProfilePhoto: false };
  local.setItem("peebee_customer_token", "practice-ui-token");
  local.setItem("peebee_customer_user", JSON.stringify(persona));
  local.setItem("peebee_practice_mode", "1");
  local.setItem("peebee_platform_environment", "live");
  local.setItem("peebee-theme", "light");
  local.setItem("peebee-location-label", JSON.stringify({ lat: 0.061, lng: 32.464, label: "Entebbe Central", at: Date.now() }));
  var cookies = "";
  Object.defineProperty(document, "cookie", { configurable: true, get: function () { return cookies; }, set: function (value) { cookies = String(value); } });
  Object.defineProperty(window, "indexedDB", { configurable: true, value: { open: function () { throw new Error("Practice never opens IndexedDB"); }, deleteDatabase: function () {} } });
  var memoryCaches = new Map();
  var cachesPort = { open: async function (name) {
    if (!memoryCaches.has(name)) memoryCaches.set(name, new Map());
    var entries = memoryCaches.get(name);
    var key = function (request) { return typeof request === "string" ? request : request.url; };
    return { match: async function (request) { var hit = entries.get(key(request)); return hit ? hit.clone() : undefined; }, put: async function (request, response) { entries.set(key(request), response.clone()); }, delete: async function (request) { return entries.delete(key(request)); }, keys: async function () { return Array.from(entries.keys()).map(function (url) { return new Request(url); }); } };
  }, keys: async function () { return Array.from(memoryCaches.keys()); }, delete: async function (name) { return memoryCaches.delete(name); }, match: async function () { return undefined; } };
  Object.defineProperty(window, "caches", { configurable: true, value: cachesPort });
  function marked(href) {
    var url = new URL(href, location.href);
    if (url.origin === location.origin) url.searchParams.set("practice", "ui");
    return url;
  }
  ["pushState", "replaceState"].forEach(function (name) {
    var original = history[name].bind(history);
    history[name] = function (state, title, url) { return original(state, title, url == null ? url : marked(url).href); };
  });
  document.addEventListener("click", function (event) {
    var link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!link) return;
    if (link.hasAttribute("download")) { event.preventDefault(); return; }
    var url = new URL(link.href, location.href);
    if (url.origin === location.origin) {
      if (link.dataset.practiceExit === "true") { event.preventDefault(); location.assign(url.pathname); return; }
      link.href = marked(url.href).href;
    } else { event.preventDefault(); }
  }, true);
  var networkFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var raw = input instanceof Request ? input.url : String(input);
    var url = new URL(raw, location.href);
    if (url.origin === location.origin && !url.pathname.startsWith("/v1/")) {
      var original = input instanceof Request ? new Request(input, init) : new Request(url.href, init);
      return networkFetch(new Request(marked(url.href).href, original));
    }
    if (session.respond) return session.respond(input, init);
    return new Promise(function (resolve, reject) { session.waiting.push({ input: input, init: init, resolve: resolve, reject: reject }); });
  };
  navigator.sendBeacon = function () { return true; };
  var watchId = 0;
  var position = { coords: { latitude: 0.061, longitude: 32.464, accuracy: 10, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() };
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: function (success) { setTimeout(function () { success(position); }, 0); }, watchPosition: function (success) { setTimeout(function () { success(position); }, 0); return ++watchId; }, clearWatch: function () {} } });
  var workerPort = { controller: null, addEventListener: function () {}, removeEventListener: function () {}, getRegistrations: async function () { return []; }, getRegistration: async function () { return undefined; }, register: async function () { return { unregister: async function () { return true; }, pushManager: { getSubscription: async function () { return null; }, subscribe: async function () { return { endpoint: "practice", toJSON: function () { return {}; } }; } } }; } };
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: workerPort });
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async function () {}, readText: async function () { return ""; } } });
  navigator.share = async function () {};
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async function (constraints) {
    var stream = new MediaStream();
    if (constraints.audio) { var audio = new AudioContext(); var destination = audio.createMediaStreamDestination(); var oscillator = audio.createOscillator(); oscillator.connect(destination); oscillator.start(); destination.stream.getTracks().forEach(function (track) { stream.addTrack(track); track.addEventListener("ended", function () { oscillator.stop(); audio.close(); }); }); }
    if (constraints.video) { var canvas = document.createElement("canvas"); canvas.width = 640; canvas.height = 480; var ctx = canvas.getContext("2d"); ctx.fillStyle = "#f8f6ee"; ctx.fillRect(0, 0, 640, 480); ctx.fillStyle = "#0a0a0a"; ctx.font = "24px sans-serif"; ctx.fillText("Practice camera preview", 165, 240); canvas.captureStream(1).getTracks().forEach(function (track) { stream.addTrack(track); }); }
    return stream;
  };
  function noConnection() { throw new Error("Practice cannot open a live connection"); }
  // Current upload controls have a simulated port. Any future unadapted XHR
  // must fail closed rather than silently contacting a same-origin service.
  window.XMLHttpRequest = noConnection;
  function idleConnection() { var connection = new EventTarget(); connection.readyState = 0; connection.send = function () {}; connection.close = function () { connection.readyState = 3; }; return connection; }
  var NativeWebSocket = window.WebSocket;
  window.WebSocket = function (url, protocols) {
    // Only Next's local development reload channel is an infrastructure port.
    // Production never opens a socket; app/provider sockets stay simulated.
    var target = new URL(url, location.href);
    if (__PEEBEE_DEVELOPMENT__ && target.hostname === location.hostname && target.pathname.indexOf("/_next/") === 0) return new NativeWebSocket(url, protocols);
    return idleConnection();
  };
  window.EventSource = idleConnection;
  window.RTCPeerConnection = noConnection;
  window.open = function () { return null; };
  window.print = function () {};
})();
`.replace("__PEEBEE_DEVELOPMENT__", process.env.NODE_ENV === "development" ? "true" : "false");
