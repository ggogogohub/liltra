import type { Metadata } from "next";

import { LibraryView } from "@/components/LibraryViews";

export const metadata: Metadata = { title: "Recent" };

export default function RecentPage() {
  return (
    <div className="page">
      <LibraryView kind="recent" />
    </div>
  );
}
