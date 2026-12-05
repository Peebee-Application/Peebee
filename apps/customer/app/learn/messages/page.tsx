"use client";
import { LearningMessages } from "@peebee/shared/learning-messages";
import { homeFont } from "../../../components/home/home-font";
import { api } from "../../../lib/api";

export default function Page() {
  return (
    <div className={`ln-page ${homeFont.className}`}>
      <LearningMessages api={api} />
    </div>
  );
}
