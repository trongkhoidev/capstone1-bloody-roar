import { Suspense } from "react";
import { InboxView } from "@/components/chat/inbox-view";
import Loading from "../loading";
export default function MessagesPage() { return <Suspense fallback={<Loading />}><InboxView /></Suspense>; }
