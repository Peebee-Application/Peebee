import { PhoneClarion } from "../../../../components/clarion-web/PhoneClarion";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CausePageClient } from "../../../give/[slug]/CausePageClient";
import { WebDetailFrame } from "../../../../components/clarion-web/WebDetailFrame";
import { WebPracticeDetail } from "../../../../components/clarion-web/WebPracticeDetail";
import { getWebPracticeExample } from "../../../../components/clarion-web/practice-examples";
import { WebCelebrationExample } from "../../../../components/clarion-web/WebCelebrationExample";
import { WebCampaignEditor } from "../../../../components/clarion-web/WebCampaignEditor";
import { sections } from "../../../../components/clarion-web/sections";
import { clipText, fetchPublicCause } from "../../../../lib/public-channels";
import { clarionWebUrl } from "../../../../lib/clarion-web-origin";
import { absoluteImage } from "../../../../lib/public-share";
import { PetitionDetailView } from "../../../../components/clarion-petitions/PetitionDetailView";

type Props = { params: Promise<{ section: string; slug: string }>; searchParams: Promise<{ practice?: string }> };
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ section, slug }, { practice }] = await Promise.all([params, searchParams]);
  if (section === "petitions") {
    return {
      title: "Clarion Petition | Peebee",
      description: "Read the requested action, check eligibility, and add your voice on Clarion.",
      robots: practice === "ui" ? { index: false, follow: false } : undefined,
    };
  }
  if (practice === "ui" || slug === "new" || slug === "mine" || (section !== "campaigns" && section !== "projects")) return { title: "Clarion | Peebee", robots: { index:false, follow:false } };
  const result = await fetchPublicCause(slug);
  if (!result || !["live","ended","closed"].includes(result.cause.status)) return { title:"Clarion | Peebee", robots:{index:false} };
  const c = result.cause, path = "/clarion-web/" + section + "/" + encodeURIComponent(slug);
  return { title:c.title + " | Clarion", description:clipText(c.story, 180), alternates:{canonical:clarionWebUrl(path)}, openGraph:{ title:c.title, description:clipText(c.story,180), url:clarionWebUrl(path), images:[absoluteImage(c.coverUrl)] } };
}

export default async function Page({ params, searchParams }: Props) {
  const [{ section, slug }, { practice }] = await Promise.all([params, searchParams]);
  const entry = sections.find(item => item.id === section);
  if (!entry) notFound();
  if (section === "petitions" && practice !== "ui") {
    const resolvedSlug = slug === "streetlights" ? "streetlights-for-nakiwogo" : slug;
    return (
      <PhoneClarion
        desktop={
          <WebDetailFrame section="petitions">
            <PetitionDetailView slugOrId={resolvedSlug} webShareBasePath="/clarion-web/petitions" />
          </WebDetailFrame>
        }
      >
        <div className="px-4 pb-10 pt-4">
          <h1 className="page-title mb-4">Petitions</h1>
          <PetitionDetailView slugOrId={resolvedSlug} webShareBasePath="/clarion-web/petitions" />
        </div>
      </PhoneClarion>
    );
  }
  if (section === "campaigns" && (slug === "new" || slug === "mine")) return <WebDetailFrame section="campaigns"><WebCampaignEditor view={slug} /></WebDetailFrame>;
  const sample = practice === "ui" ? getWebPracticeExample(entry.id, slug) : null;
  if (sample) {
    const occasion = slug === "birthday" || slug === "wedding";
    const desktop = <WebDetailFrame section={entry.id}>{occasion ? <WebCelebrationExample key={slug} kind={slug} title={sample.title} image={sample.image} /> : <WebPracticeDetail key={sample.id} sample={sample} />}</WebDetailFrame>;
    // The school-books sandbox and public Circle introduction only exist on the website.
    return occasion || sample.listing ? <PhoneClarion desktop={desktop} initialOpen={slug} /> : desktop;
  }
  if ((practice === "ui" && !/^practice-cause-[0-9a-f-]{36}$/.test(slug)) || (entry.id !== "projects" && entry.id !== "campaigns")) notFound();
  const publicPath = "/clarion-web/" + entry.id + "/" + encodeURIComponent(slug);
  const kind = entry.id === "projects" ? "project" : "campaign";
  return <PhoneClarion desktop={<WebDetailFrame section={entry.id}><CausePageClient slug={slug} initialKind={kind} webPath={publicPath} /></WebDetailFrame>}>
    <CausePageClient slug={slug} initialKind={kind} webPath={publicPath} useAppPresentation />
  </PhoneClarion>;
}
