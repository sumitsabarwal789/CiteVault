import { AdminClient } from "./AdminClient";

export const metadata = { title: "Admin · CiteVault" };

export default function AdminPage() {
  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">Admin</h1>
      <AdminClient />
    </section>
  );
}
