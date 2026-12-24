import { PetitionDetailView } from "../../../../components/clarion-petitions/PetitionDetailView";

export const metadata = { title: "Petition | Clarion" };

export default async function ClarionPetitionSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return (
    <div className="px-5 pb-10 pt-2">
      <PetitionDetailView slugOrId={slug} webShareBasePath="/clarion-web/petitions" />
    </div>
  );
}
