"use client";
import { useEffect, useState } from "react";
import { deviceLink, getSyncStatus, onSyncStatus, type SyncStatus } from "@/lib/sync";

const LABEL: Record<SyncStatus, string> = {
  off: "Saved on this device only",
  connecting: "Connecting…",
  synced: "Synced",
  saving: "Saving…",
  error: "Offline — changes will sync later",
};

export function SyncFooter() {
  const [status, setStatus] = useState<SyncStatus>(getSyncStatus());
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setStatus(getSyncStatus());
    const off = onSyncStatus(setStatus);
    return () => void off();
  }, []);
  return (
    <div className="sync">
      <span className={`sync-dot ${status}`} /> {LABEL[status]}
      {status !== "off" && (
        <button
          className="sync-link"
          onClick={async () => {
            await navigator.clipboard.writeText(deviceLink());
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          title="Open this link on another device to see the same documents. Anyone with the link can see them."
        >
          {copied ? "Link copied" : "Copy link for another device"}
        </button>
      )}
    </div>
  );
}
