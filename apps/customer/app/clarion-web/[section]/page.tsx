import { PhoneClarion } from "../../../components/clarion-web/PhoneClarion";
import { notFound } from "next/navigation";
import { ClarionWeb } from "../../../components/clarion-web/ClarionWeb";
import { sections } from "../../../components/clarion-web/sections";

export function generateStaticParams() {
  return sections.map(section => ({ section: section.id }));
}

export default async function Page({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const item = sections.find(item => item.id === section);
  if (!item) notFound();
  return <PhoneClarion desktop={<ClarionWeb key={item.id} section={item.id} />} />;
}
