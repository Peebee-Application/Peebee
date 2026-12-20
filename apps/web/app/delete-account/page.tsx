import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Delete your account | Peebee",
  description: "How to delete your Peebee account and what happens to your data.",
};

export default function DeleteAccountPage() {
  return (
    <div className="plain wrap legal">
      <section>
        <p className="kicker">Legal</p>
        <h1 className="display">Delete your Peebee account</h1>

        <div className="legal-card">
          <section>
            <h2>In the app</h2>
            <p>
              Open the Peebee app, open Settings and choose Delete my account. Enter your password (if your account has one), type DELETE, and confirm. Your account is closed immediately and you are signed out on every device.
            </p>
          </section>

          <section>
            <h2>By email</h2>
            <p>
              If you cannot sign in, email <a href="mailto:support@peebee.online">support@peebee.online</a> with the subject &ldquo;Delete my account&rdquo;. If your Peebee account uses only a phone number, you can email from an address you can access and include the number you registered with. We will verify your identity separately before closing the account. Never email a password, PIN, or verification code.
            </p>
          </section>

          <section>
            <h2>What is deleted</h2>
            <p>
              Your name, phone number, email address, profile photo, saved places and the devices registered for notifications. Your sign-in is closed and cannot be recovered.
            </p>
          </section>

          <section>
            <h2>What we keep</h2>
            <p>
              We keep order, payment, wallet, safety and support records where required for accounting, disputes, fraud prevention or other legal duties. Some retained records may include details from the original transaction. Our support team can explain what applies to your account.
            </p>
          </section>

          <section>
            <h2>Before you delete</h2>
            <p>
              Finish or cancel any order in progress, and withdraw or spend your wallet balance. Rider, restaurant and staff accounts are closed by Peebee support at the same email address.
            </p>
          </section>
        </div>
      </section>
    </div>
  );
}
