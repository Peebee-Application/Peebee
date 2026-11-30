import { CustomerPractice } from "../../components/practice/CustomerPractice";

export const metadata = { title: "Peebee Customer Practice", manifest: null, robots: { index: false, follow: false } };

export default function PracticeEntryPage() {
  return <CustomerPractice />;
}
