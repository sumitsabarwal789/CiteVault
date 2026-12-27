import { notFound } from "next/navigation";
import { WaveBackdrop } from "@/components/WaveBackdrop";
import { ChatClient } from "./ChatClient";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const metadata = { title: "Chat · CiteVault" };

export default async function ChatPage({ params }: { params: Promise<{ docId: string }> }) {
  const { docId } = await params;
  if (!UUID_RE.test(docId)) notFound();
  return (
    <>
      <WaveBackdrop />
      <ChatClient docId={docId} />
    </>
  );
}
