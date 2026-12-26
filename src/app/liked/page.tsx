import type { Metadata } from "next";

import { LibraryView } from "@/components/LibraryViews";

export const metadata: Metadata = { title: "Liked" };

export default function LikedPage() {
  return (
    <div className="page">
      <LibraryView kind="liked" />
    </div>
  );
}
