import { PhoneClarion } from "../../components/clarion-web/PhoneClarion";
import { ClarionWeb } from "../../components/clarion-web/ClarionWeb";

export default function Page() {
  return <PhoneClarion desktop={<ClarionWeb section="home" />} />;
}
