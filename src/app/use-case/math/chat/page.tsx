"use client";

import { Suspense } from "react";
import { ChatPageContent } from "@/app/chat/ChatPageContent";
import { useCollectionByName } from "../../useCollectionByName";

function MathChatInner() {
  const { collectionId } = useCollectionByName("Math");

  return (
    <ChatPageContent
      withLayout={false}
      forcedCollectionId={collectionId}
      showConversationName={false}
      hideCollectionActions={true}
    />
  );
}

export default function MathChatPage() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <MathChatInner />
    </Suspense>
  );
}
