import { StandaloneRideBooking } from "../../../components/StandaloneBooking";

export const metadata = {
  title: "Ambulance | Peebee",
  description: "Request transport and check whether a crew has accepted.",
};

export default function AmbulancePage() {
  return <StandaloneRideBooking mode="car" service="ambulance" />;
}
