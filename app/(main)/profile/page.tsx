import type { Metadata } from "next";
import ProfileView from "./ProfileView";

export const metadata: Metadata = { title: "Профайл · Манай гэр" };
export default function ProfilePage() {
  return <ProfileView />;
}
