import { Wallet } from "lucide-react";

export default function PharmacyWalletPage() {
  return (
    <div className="space-y-4">
      <h1 className="flex items-center gap-2 text-2xl font-black text-ink"><Wallet className="h-7 w-7 text-gold" aria-hidden /> Wallet</h1>
      <section className="home-card !p-5 space-y-2">
        <h2 className="text-lg font-bold text-ink">Pharmacy cash-out is unavailable</h2>
        <p className="text-base text-ink-500">Live balances and payout history are not connected. This workspace cannot start a transfer and will not ask for a Mobile Money PIN.</p>
      </section>
    </div>
  );
}
