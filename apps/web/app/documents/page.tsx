import { Page } from "@/components/Page";
import { WaveBackdrop } from "@/components/WaveBackdrop";
import { DocumentsClient } from "./DocumentsClient";

export const metadata = { title: "Documents · CiteVault" };

export default function DocumentsPage() {
  return (
    <>
      <WaveBackdrop />
      <Page>
        <h1 className="mb-20 text-center text-3xl leading-[1.25] tracking-[-0.025em] text-balance sm:text-4xl">
          Add a document. <strong className="block font-bold">Ask it questions.</strong>
        </h1>
        <DocumentsClient />
      </Page>
    </>
  );
}
