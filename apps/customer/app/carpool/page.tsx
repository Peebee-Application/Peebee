import { RideshareFlow } from "../../components/rides-flow/RideshareFlow";

export const metadata = {
  title: "Rideshare | Peebee",
  description: "Shared seats on regular routes: Entebbe, Kampala, Jinja, Masaka, Mbarara, Gulu and more.",
};

export default function CarpoolPage() {
  return <RideshareFlow />;
}
