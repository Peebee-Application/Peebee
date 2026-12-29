import { qrSvg } from "./qr.js";
import { isWebAuthnSupported, runPasskeyAssertion } from "./webauthn-browser.js";
export type SecurityCall = (path: string, data?: object) => Promise<any>;
let tail: Promise<unknown> = Promise.resolve();
function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const next = tail.then(work, work);
  tail = next.catch(() => undefined);
  return next;
}
type Field = {
  name: string;
  label: string;
  type?: string;
  value?: string;
  options?: string[];
};
async function form(
  title: string,
  copy: string,
  fields: Field[] = [],
  actions = ["Continue"],
  extra?: Node,
): Promise<{ action: string; values: Record<string, string> }> {
  if (typeof document === "undefined")
    throw Error("Open Peebee in a browser to complete security verification.");
  const previous = document.activeElement as HTMLElement | null,
    d = document.createElement("dialog"),
    f = document.createElement("form");
  d.setAttribute("aria-label", title);
  d.style.cssText =
    "max-width:min(440px,calc(100vw - 32px));width:100%;max-height:90vh;overflow:auto;border:1px solid var(--brand-gold,#c9a227);border-radius:20px;padding:24px;background:var(--page,#faf8ef);color:var(--charcoal,#1a1a1a);font:16px system-ui;box-sizing:border-box";
  f.style.cssText = "display:grid;gap:16px";
  const h = document.createElement("h2");
  h.textContent = title;
  h.style.margin = "0";
  const p = document.createElement("p");
  p.textContent = copy;
  p.style.margin = "0";
  f.append(h, p);
  if (extra) f.append(extra);
  const inputs = new Map<string, HTMLInputElement | HTMLSelectElement>();
  for (const spec of fields) {
    const label = document.createElement("label");
    label.textContent = spec.label;
    label.className = "field-box";
    label.style.cssText = "display:grid;gap:8px;background:var(--page,#faf8ef)";
    const input = spec.options
      ? document.createElement("select")
      : document.createElement("input");
    if (input instanceof HTMLInputElement) {
      input.type = spec.type || "text";
      input.autocomplete =
        spec.type === "password"
          ? "current-password"
          : spec.name === "code"
            ? "one-time-code"
            : "off";
      input.maxLength = spec.type === "password" ? 100 : 80;
    } else
      for (const value of spec.options || []) {
        const o = document.createElement("option");
        o.value = value;
        o.textContent =
          value === "totp"
            ? "Authenticator code"
            : value === "recovery"
              ? "Recovery code"
              : "Password";
        input.append(o);
      }
    input.value = spec.value || spec.options?.[0] || "";
    input.name = spec.name;
    input.style.cssText =
      "width:100%;box-sizing:border-box;padding:12px;border:1px solid currentColor;border-radius:10px;background:var(--page,#faf8ef);color:inherit;font:inherit";
    label.append(input);
    f.append(label);
    inputs.set(spec.name, input);
  }
  const row = document.createElement("div");
  row.style.cssText = "display:flex;flex-wrap:wrap;gap:10px";
  let selected = actions[0];
  for (const action of actions) {
    const button = document.createElement("button");
    button.type = "submit";
    button.textContent = action;
    button.style.cssText =
      "border:0;border-radius:12px;padding:12px 16px;background:var(--brand-gold,#c9a227);color:var(--charcoal,#1a1a1a);font:inherit;cursor:pointer";
    button.addEventListener("click", () => (selected = action));
    row.append(button);
  }
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Cancel";
  cancel.style.cssText =
    "padding:12px;font:inherit;background:transparent;color:inherit;border:1px solid currentColor;border-radius:12px";
  row.append(cancel);
  f.append(row);
  d.append(f);
  document.body.append(d);
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (result?: {
      action: string;
      values: Record<string, string>;
    }) => {
      if (done) return;
      done = true;
      for (const input of inputs.values()) input.value = "";
      d.close();
      d.remove();
      previous?.focus();
      if (result) resolve(result);
      else reject(Error("Security verification canceled."));
    };
    cancel.addEventListener("click", () => finish());
    d.addEventListener("cancel", (e) => {
      e.preventDefault();
      finish();
    });
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      finish({
        action: selected,
        values: Object.fromEntries(
          [...inputs].map(([key, value]) => [key, value.value]),
        ),
      });
    });
    d.showModal();
    inputs.values().next().value?.focus();
  });
}
async function codes(values: string[]) {
  const list = document.createElement("pre");
  list.textContent = values.join("\n");
  list.style.cssText = "white-space:pre-wrap;user-select:text";
  await form(
    "Save your recovery codes",
    "Authenticator verification is enabled. Store these one-use codes somewhere private. They are shown only once.",
    [],
    ["I saved these codes"],
    list,
  );
}
async function enroll(call: SecurityCall, replacing: boolean) {
  const fields: Field[] = [
    { name: "password", label: "Current Peebee password", type: "password" },
  ];
  if (replacing)
    fields.push(
      { name: "method", label: "Current proof", options: ["totp", "recovery"] },
      { name: "code", label: "Fresh authenticator or unused recovery code" },
    );
  const initial = await form(
    replacing ? "Replace authenticator" : "Set up authenticator",
    "Use an authenticator app on your own device. Google-only accounts must first set a Peebee password using account recovery.",
    fields,
  );
  const pending = await call("/mfa/enroll", initial.values),
    qr = qrSvg(pending.uri),
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${qr.size} ${qr.size}`);
  svg.setAttribute("width", "240");
  svg.setAttribute("height", "240");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Authenticator setup QR code");
  svg.style.cssText = "background:#faf8ef;max-width:100%;";
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", qr.path);
  path.setAttribute("fill", "#1a1a1a");
  svg.append(path);
  const box = document.createElement("div");
  box.append(svg);
  const manual = document.createElement("p");
  manual.textContent = "Manual setup key: " + pending.secret;
  manual.style.cssText = "overflow-wrap:anywhere;user-select:text";
  box.append(manual);
  const confirm = await form(
    "Verify your authenticator",
    "Scan the QR locally or enter the setup key, then enter a fresh six-digit code. Do not share the key or codes in chat.",
    [{ name: "code", label: "Authenticator code" }],
    ["Enable authenticator"],
    box,
  );
  const result = await call("/mfa/confirm", confirm.values);
  await codes(result.recoveryCodes);
}
async function manage(call: SecurityCall) {
  const status = await call("/status");
  if (!status.ready)
    throw Error("Peebee account security is temporarily unavailable.");
  if (!status.policyEnabled && !status.enabled)
    throw Error("Peebee has not enabled authenticator enrollment yet.");
  if (!status.enabled) {
    await enroll(call, false);
    return;
  }
  const choice = await form(
    "Account security",
    `Authenticator enabled. ${status.recoveryCodesRemaining} recovery codes remain. MFA removal signs out all devices.`,
    [],
    [
      "Replace authenticator",
      "New recovery codes",
      ...(!status.adminMfaRequired ? ["Remove authenticator"] : []),
      "Done",
    ],
  );
  if (choice.action === "Done") return;
  if (choice.action === "Replace authenticator") {
    await enroll(call, true);
    return;
  }
  const proof = await form(
    choice.action,
    "Enter your current password and a fresh authenticator or unused recovery code.",
    [
      { name: "password", label: "Current Peebee password", type: "password" },
      { name: "method", label: "Proof type", options: ["totp", "recovery"] },
      { name: "code", label: "Fresh code" },
    ],
  );
  if (choice.action === "New recovery codes") {
    await codes(
      (await call("/mfa/recovery-codes", proof.values)).recoveryCodes,
    );
    return;
  }
  await call("/mfa/disable", proof.values);
  await form(
    "Sign in again",
    "Authenticator verification was removed and all previous sessions were revoked.",
    [],
    ["Sign in"],
  );
  window.location.reload();
}
export const openAccountSecurity = (call: SecurityCall) =>
  exclusive(() => manage(call));
export const completeSecurityCheck = (payload: any, call: SecurityCall) =>
  exclusive(async () => {
    if (payload.error === "security_enrollment_required") {
      await manage(call);
      return {};
    }
    const ch = payload.challenge;
    if (!ch?.id || !Array.isArray(ch.methods))
      throw Error("Invalid security challenge.");

    const text =
      ch.purpose === "payment"
        ? `${ch.action?.description || "Confirm this request"}${ch.action?.amount ? " · UGX " + Number(ch.action.amount).toLocaleString("en-UG") : ""}${ch.action?.recipient ? " · Recipient: " + ch.action.recipient : ""}. Approval applies once to this request and expires quickly.`
        : "Confirm your identity to continue.";

    const hasPasskey =
      ch.methods.includes("passkey") &&
      Boolean(ch.passkeyOptions?.challenge) &&
      isWebAuthnSupported();
    const fallbackMethods = ch.methods.filter((m: string) => m !== "passkey");

    if (hasPasskey) {
      const choice = await form(
        ch.purpose === "payment"
          ? "Confirm with biometrics"
          : "Biometric verification",
        text,
        [],
        fallbackMethods.length
          ? ["Use fingerprint / Face ID", "Use code or password"]
          : ["Use fingerprint / Face ID"],
      );
      if (choice.action === "Use fingerprint / Face ID") {
        const assertion = await runPasskeyAssertion(ch.passkeyOptions);
        return call("/challenges/" + encodeURIComponent(ch.id) + "/verify", {
          method: "passkey",
          assertion,
        });
      }
    }

    const activeMethods = fallbackMethods.length ? fallbackMethods : ch.methods;
    const password = activeMethods[0] === "password";
    const fields: Field[] = password
      ? [{ name: "value", label: "Current Peebee password", type: "password" }]
      : [
          { name: "method", label: "Proof type", options: activeMethods },
          {
            name: "value",
            label: "Fresh authenticator or unused recovery code",
          },
        ];
    const result = await form(
      ch.purpose === "payment"
        ? "Confirm protected action"
        : "Two-step verification",
      text +
        (password
          ? " Google-only accounts can set a Peebee password through account recovery."
          : ""),
      fields,
      !password && ch.purpose === "session"
        ? ["Verify", "Replace device"]
        : ["Verify"],
    );
    if (result.action === "Replace device") {
      await manage(call);
      return {};
    }
    return call("/challenges/" + encodeURIComponent(ch.id) + "/verify", {
      method: password ? "password" : result.values.method,
      value: result.values.value,
    });
  });
