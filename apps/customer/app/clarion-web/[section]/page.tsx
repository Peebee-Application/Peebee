import { PhoneClarion } from "../../../components/clarion-web/PhoneClarion";
import { notFound } from "next/navigation";
import { ClarionWeb } from "../../../components/clarion-web/ClarionWeb";
import { WebDetailFrame } from "../../../components/clarion-web/WebDetailFrame";
import { sections } from "../../../components/clarion-web/sections";
import { ClarionPetitionsHub } from "../../../components/clarion-petitions/ClarionPetitionsHub";

export function generateStaticParams() {
  return sections.map(section => ({ section: section.id }));
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<{ practice?: string }>;
}) {
  const [{ section }, { practice }] = await Promise.all([params, searchParams]);
  const item = sections.find(s => s.id === section);
  if (!item) notFound();
  if (item.id === "petitions" && practice !== "ui") {
    const env = practice === "server" ? "practice" : "live";
    return (
      <PhoneClarion
        desktop={
          <WebDetailFrame section="petitions">
            <ClarionPetitionsHub environment={env} webShareBasePath="/clarion-web/petitions" />
          </WebDetailFrame>
        }
      >
        {practice === "server" ? <div className="px-4 pb-10 pt-4"><h1 className="page-title mb-4">Petitions</h1><ClarionPetitionsHub environment="practice" webShareBasePath="/clarion-web/petitions" /></div> : undefined}
      </PhoneClarion>
    );
  }
  return <PhoneClarion desktop={<ClarionWeb key={item.id} section={item.id} />} />;
}
