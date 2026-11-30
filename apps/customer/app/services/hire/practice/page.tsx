import { CustomerPractice } from "../../../../components/practice/CustomerPractice";

export const metadata = { title: "Peebee Hire Practice", manifest: null, robots: { index: false, follow: false } };

export default function JobsPracticePage() {
  return <CustomerPractice initialCategory="Work & services" />;
}
