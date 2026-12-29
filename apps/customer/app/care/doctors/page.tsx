import type { Metadata } from "next";
import { Suspense } from "react";
import { CareDoctors } from "../../../components/care/CareDoctors";

export const metadata: Metadata = { title: "Doctors | Care" };

export default function CareDoctorsPage() {
  return <Suspense fallback={null}><CareDoctors /></Suspense>;
}
