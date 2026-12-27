"use client";

import { useEffect, useRef } from "react";

/** Panel dari bawah layar. Tombol "kembali" HP menutupnya. */
export default function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!window.history.state?.sheet) window.history.pushState({ sheet: true }, "");
    const onPop = () => closeRef.current();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && window.history.back();
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, []);

  return (
    <div className="backdrop" onClick={(e) => e.target === e.currentTarget && window.history.back()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="btn small" onClick={() => window.history.back()}>
            Tutup
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
