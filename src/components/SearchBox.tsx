"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Icons } from "./icons";

export function SearchBox({ initialQuery = "" }: { initialQuery?: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initialQuery);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = value.trim();
    if (!q) return;
    router.push(`/search?q=${encodeURIComponent(q)}`);
  }

  return (
    <form className="search-form" role="search" onSubmit={submit} autoComplete="off">
      <Icons.Search />
      <input
        className="search-input"
        type="search"
        name="q"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="Songs, artists or anything on YouTube"
        aria-label="Search songs and videos"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
      />
      <button type="submit" className="btn-primary btn-small">
        Search
      </button>
    </form>
  );
}
