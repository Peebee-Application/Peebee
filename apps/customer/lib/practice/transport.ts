import { createPracticeFetch, haversineKm, practiceDeliveryRoute, type AuthUser } from "@peebee/shared";
import fixture from "./settings.fixture.json";
import { isCustomerUiPractice } from "./mode";
import { createChannelsSimulation } from "./channels";
import { createEducationSimulation } from "./education";
import { createExtraSimulation } from "./extras";
import { createClarionEngagementSimulation } from "./clarion-engagement";
import { createSpacesSimulation } from "./spaces";
import { createClarionGroupsSimulation } from "./clarion-groups";
import { createCareSimulation } from "./care";
import { createBuySimulation, decoratePracticeBuyResponse } from "./buy";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
let adapter: typeof fetch | undefined;

function buildTransport(): typeof fetch {
  const user = JSON.parse(window.localStorage.getItem("peebee_customer_user") ?? "null") as AuthUser;
  const isolated = createPracticeFetch("customer", async () => { throw new Error("Practice cannot use a network transport"); }, { settings: fixture, user });
  const channels = createChannelsSimulation();
  const education = createEducationSimulation();
  const extras = createExtraSimulation();
  const clarion = createClarionEngagementSimulation();
  const spaces = createSpacesSimulation();
  const clarionGroups = createClarionGroupsSimulation();
  const care = createCareSimulation();
  const buy = createBuySimulation();
  return async (input, init) => {
    const request = input instanceof Request ? input : null;
    const url = new URL(request?.url ?? String(input), window.location.origin);
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const bodyText = typeof init?.body === "string" ? init.body : request && method !== "GET" && method !== "HEAD" ? await request.clone().text() : "{}";
    let body: Record<string, unknown> = {};
    try { body = JSON.parse(bodyText); } catch { /* Media stays in memory too. */ }
    if (init?.body instanceof Blob) body.file = init.body;
    if (init?.body instanceof FormData) { const file = init.body.get("file"); if (file instanceof Blob) body.file = file; }
    const record = { path: url.pathname, method, status: 0 };
    window.__peebeePracticeSession!.requests.push(record);
    let response: Response;
    const careResponse = care(url, method, body);
    const groupsResponse = careResponse ?? clarionGroups(url, method, body);
    const spacesResponse = groupsResponse ?? spaces(url, method, body);
    const clarionResponse = spacesResponse ? null : clarion(url, method, body);
    const channelResponse = spacesResponse || clarionResponse ? null : channels(url, method, body);
    const educationResponse = spacesResponse ? null : education(url, method, body);
    const buyResponse = spacesResponse ? null : buy(url, method);
    const extraResponse = spacesResponse || buyResponse ? null : await extras(url, method, body);
    if (url.pathname.startsWith("/v1/auth/") && url.pathname !== "/v1/auth/me") {
      const current = JSON.parse(window.localStorage.getItem("peebee_customer_user") ?? JSON.stringify(user));
      if (method === "POST" && /\/(login|register|google)$/.test(url.pathname)) response = json({ token: "practice-ui-token", user: { ...current, name: body.name ?? current.name } });
      else response = json({ ok: true, user: current, verified: true, code: "2468" });
    } else if (url.pathname === "/v1/home/context") {
      response = json({ history: [] });
    } else if (url.pathname === "/v1/restaurants/chats/mine") {
      response = json({ threads: [] });
    } else if (url.pathname === "/v1/channels/media") {
      const file = init?.body instanceof FormData ? init.body.get("file") : null;
      const path = file instanceof Blob ? URL.createObjectURL(file) : "/home-screensaver/learn.webp";
      response = json({ path, url: path });
    } else if (spacesResponse) {
      response = spacesResponse;
    } else if (clarionResponse) {
      response = clarionResponse;
    } else if (buyResponse) {
      response = buyResponse;
    } else if (extraResponse) {
      response = extraResponse;
    } else if (educationResponse) {
      response = educationResponse;
    } else if (channelResponse) {
      response = channelResponse;
    } else if (url.hostname.includes("nominatim") || /\/(geocode|reverse)$/.test(url.pathname)) {
      const place = { place_id: 1, lat: "0.061", lon: "32.464", name: "Entebbe Central", display_name: "Entebbe Central, Uganda", address: { road: "Kitoro Road", suburb: "Entebbe Central", town: "Entebbe", country: "Uganda" } };
      response = json(url.pathname.includes("reverse") ? place : [place, { ...place, place_id: 2, lat: "0.055", lon: "32.469", display_name: "Kitoro Market, Entebbe, Uganda" }]);
    } else if (url.hostname.includes("project-osrm") || url.pathname.includes("/route/v1/")) {
      const points = url.pathname.split("/").pop()!.split(";").map((pair) => pair.split(",").map(Number));
      const from = { lat: points[0][1], lng: points[0][0] }, to = { lat: points[points.length - 1][1], lng: points[points.length - 1][0] };
      const coordinates = practiceDeliveryRoute(from, to);
      const distance = coordinates.slice(1).reduce((sum, [lng, lat], i) => sum + haversineKm(coordinates[i][1], coordinates[i][0], lat, lng) * 1000, 0);
      response = json({ code: "Ok", routes: [{ geometry: { type: "LineString", coordinates }, distance, duration: distance / (2500 / 480) }] });
    } else if (/\/attention\//.test(url.pathname)) {
      response = json({ enabled: true, available: true, attention: null, requests: [], config: { enabled: true } });
    } else if (url.origin !== window.location.origin && !url.pathname.startsWith("/v1/")) {
      response = json({ error: "practice_external_service", message: "External services are simulated in practice." }, 503);
    } else {
      response = await decoratePracticeBuyResponse(url, await isolated(url.href, { ...init, method, ...(method !== "GET" && method !== "HEAD" ? { body: JSON.stringify(body) } : {}) }));
    }
    record.status = response.status;
    return response;
  };
}

/** The same app's request calls end here, with no HTTP or persistence port. */
export function customerPracticeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (!isCustomerUiPractice()) throw new Error("Customer practice transport is only available inside a practice session");
  if (!adapter) {
    adapter = buildTransport();
    const session = window.__peebeePracticeSession!;
    session.respond = adapter;
    for (const waiting of session.waiting.splice(0)) void adapter(waiting.input, waiting.init).then(waiting.resolve, waiting.reject);
  }
  return adapter(input, init);
}
