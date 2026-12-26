import { Page } from "@/components/Page";
import { DocumentsClient } from "./DocumentsClient";

export const metadata = { title: "Documents · CiteVault" };

export default function DocumentsPage() {
  return (
    <Page title="Documents" description="Add a file, then ask it questions.">
      <DocumentsClient />
    </Page>
  );
}
