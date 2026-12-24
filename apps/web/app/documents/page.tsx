import { DocumentsClient } from "./DocumentsClient";

export const metadata = { title: "Documents · CiteVault" };

export default function DocumentsPage() {
  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">Documents</h1>
      <DocumentsClient />
    </section>
  );
}
