import { DeleteAccountPanel } from "./DeleteAccountPanel";

export function AccountPrivacySettings() {
  return (
    <>
      <DeleteAccountPanel />
      <nav className="flex flex-wrap justify-center gap-4 pb-2 text-xs text-ink-500" aria-label="Privacy and legal help">
        <a href="https://peebee.online/privacy" target="_blank" rel="noopener noreferrer" className="underline">Privacy policy</a>
        <a href="https://peebee.online/terms" target="_blank" rel="noopener noreferrer" className="underline">Terms</a>
        <a href="https://peebee.online/delete-account" target="_blank" rel="noopener noreferrer" className="underline">Delete account help</a>
      </nav>
      <p className="pb-2 text-center text-xs text-ink-500">
        Home weather adapted from{" "}
        <a className="underline" href="https://api.met.no/" target="_blank" rel="noopener noreferrer">MET Norway</a>
        {" "}under{" "}
        <a className="underline" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>.
      </p>
    </>
  );
}
