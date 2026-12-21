"use strict";
const examples = {
  campaign: ["Campaign", "Saturday lakeside cleanup", "Join a fictional volunteer team. The coordinator would confirm the meeting point before you travel.", "Offer to volunteer"],
  project: ["Project", "Thirty books for our school", "Fictional school near Entebbe. Offer clean, readable primary-school storybooks. A staffed Saturday drop-off is used in this example. Wait for confirmation before travelling.", "Offer books"],
  birthday: ["Birthday", "Amina’s birthday", "Try a fictional birthday invitation and guestbook. Admission is free and giving is not required.", "I’m coming"],
  wedding: ["Wedding", "Maya and Daniel’s wedding", "Try a fictional wedding invitation. RSVP separately from an optional simulated pledge.", "I’m coming"],
  group: ["Group", "Neighbourhood garden club", "See what an approval-based group join request feels like. Nothing is sent.", "Request to join"],
  petition: ["Petition", "Safer crossings near schools", "Review a fictional statement of support for marked school crossings. No money or name is collected.", "Review and sign"],
  circle: ["Circle", "Katabi Neighbours Circle", "Try an invitation-only savings group. A pending request does not reveal any private ledger or balances.", "Request approval"]
};
const path = Object.hasOwn(examples, location.hash.slice(1)) ? location.hash.slice(1) : "";
const root = document.querySelector("#content");
const el = (tag, value, cls) => { const node = document.createElement(tag); if (value) node.textContent = value; if (cls) node.className = cls; return node; };
function link(value, href, cls) { const node = el("a", value, cls); node.href = href; return node; }
function addButton(parent, title, action) { const node = el("button", title); node.type = "button"; node.addEventListener("click", action); parent.append(node); return node; }
if (!path) {
  const grid = el("section", "", "grid"); grid.setAttribute("aria-label", "Clarion demo examples");
  for (const [id, [type, name, copy]] of Object.entries(examples)) {
    const card = el("section", "", "card"); card.append(el("span", type, "tag"), el("h2", name), el("p", copy), link("Open " + type.toLowerCase() + " demo", "#" + id, "cta")); grid.append(card);
  }
  root.append(grid);
} else {
  const [type, name, copy, action] = examples[path];
  const card = el("article");
  card.append(el("span", type, "tag"), el("h1", name), el("p", copy));
  const storageKey = "peebee.clarion.demo.1." + path;
  let state = {};
  try { state = JSON.parse(sessionStorage.getItem(storageKey) || "{}") || {}; } catch { /* storage is optional */ }
  const status = el("p", "", "status"); status.setAttribute("role", "status");
  const actions = el("div", "", "actions");
  const save = (delta) => { Object.assign(state, delta); try { sessionStorage.setItem(storageKey, JSON.stringify(state)); } catch { /* do not block the demo */ } render(); };
  function render() {
    actions.replaceChildren();
    if (path === "project") {
      const received = state.received || 0, reserved = state.received === undefined ? (state.offered || 0) : 0;
      status.textContent = received + " received · " + reserved + " promised · " + (30 - received - reserved) + " still needed.";
      if (!state.offered) {
        const quantity = el("input"); quantity.type = "number"; quantity.min = "1"; quantity.max = "30"; quantity.required = true; quantity.id = "quantity"; quantity.value = "10";
        const label = el("label", "Number of books"); label.htmlFor = "quantity"; actions.append(label, quantity);
        addButton(actions, action, () => { if (quantity.reportValidity()) save({ offered: Number(quantity.value) }); });
      } else if (state.received === undefined) {
        status.textContent += state.confirmed ? " Demo confirmed: staffed Saturday drop-off, 10 a.m. to noon." : " Offer recorded. Wait for the coordinator before travelling.";
        if (!state.confirmed) addButton(actions, "Simulate coordinator confirmation", () => save({ confirmed: true }));
        if (state.confirmed) addButton(actions, "Simulate handover", () => save({ received: Math.max(0, reserved - 2) }));
        addButton(actions, "Cancel demo offer", () => save({ offered: 0, confirmed: false }));
      } else {
        status.textContent += " " + received + " of your " + state.offered + " books arrived.";
        if (state.review) status.textContent += " Correction request under review. Public count unchanged.";
        else addButton(actions, "Ask the coordinator to check the count", () => save({ review: true }));
      }
    } else if (path === "birthday" || path === "wedding") {
      status.textContent = state.rsvp ? "RSVP confirmed in this demo." : "You haven’t responded yet.";
      if (!state.rsvp) addButton(actions, action, () => save({ rsvp: true }));
      else addButton(actions, state.pass ? "Hide example pass" : "Show example pass", () => save({ pass: !state.pass }));
      if (state.pass) status.textContent += state.admitted ? " Demo pass already checked in." : " Example pass ready. Not valid for entry.";
      if (state.pass && !state.admitted) addButton(actions, "Simulate check-in", () => save({ admitted: true }));
      if (path === "birthday") {
        if (state.wish) status.textContent += " Example birthday wish added.";
        else addButton(actions, "Add an example birthday wish", () => save({ wish: true }));
      } else {
        if (!state.pledge) addButton(actions, "Simulate pledge of UGX 100,000", () => save({ pledge: true }));
        else if (!state.paid) addButton(actions, "Simulate UGX 40,000 installment", () => save({ paid: true }));
        if (state.pledge) status.textContent += state.paid ? " Simulated: UGX 40,000 received; UGX 60,000 outstanding." : " Simulated pledge: UGX 100,000 outstanding.";
      }
    } else {
      status.textContent = state.done ? { campaign:"Volunteer offer recorded for this demo.", group:"Join request awaiting approval in this demo.", petition:"Example signature counted. No real signature was sent.", circle:"Approval pending. The private ledger remains hidden." }[path] : state.reviewing ? "I support safer marked crossings near schools. Confirm to count an example signature." : "Try a fictional action below.";
      if (!state.done) addButton(actions, state.reviewing ? "Confirm example signature" : action, () => save(path === "petition" && !state.reviewing ? { reviewing: true } : { done: true }));
    }
  }
  const controls = el("p");
  addButton(controls, "Reset this example", () => { state = {}; save({}); });
  card.append(status, actions, controls, el("p", "Your demo progress stays in this tab. Sharing the address opens the example, not your progress.", "quiet"));
  root.replaceChildren(link("← All examples", "#"), card);
  render();
}
addEventListener("hashchange", () => location.reload());
