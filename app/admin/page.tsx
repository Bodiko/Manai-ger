import type { Metadata } from "next";
import AdminView from "./AdminView";

export const metadata: Metadata = { title: "Админ · Манай гэр" };

export default function AdminPage() {
  return <AdminView />;
}
