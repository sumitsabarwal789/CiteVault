import { Page } from "@/components/Page";
import { AdminClient } from "./AdminClient";

export const metadata = { title: "Admin · CiteVault" };

export default function AdminPage() {
  return (
    <Page title="Admin">
      <AdminClient />
    </Page>
  );
}
