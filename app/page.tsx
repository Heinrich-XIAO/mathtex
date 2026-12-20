"use client";
import dynamic from "next/dynamic";

// The workspace lives in the browser (localStorage, mic), so skip server rendering.
const App = dynamic(() => import("@/components/App"), { ssr: false });

export default function Page() {
  return <App />;
}
