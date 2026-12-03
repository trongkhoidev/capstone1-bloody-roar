import { IssueDetailView } from "@/components/marketplace/issue-detail-view";

export default function IssuePage({ params, searchParams }: { params: { id: string }; searchParams: { discussion?: string | string[] } }) {
  return <IssueDetailView key={params.id} issueId={params.id} discussion={typeof searchParams.discussion === "string" ? searchParams.discussion : undefined} />;
}
