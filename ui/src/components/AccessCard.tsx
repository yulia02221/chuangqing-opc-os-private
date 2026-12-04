import type { ReactNode } from "react";
import { Brand } from "@/opc/Nav";
import { ThemeToggle } from "./ThemeToggle";

export function AccessCard({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-svh place-items-center px-4 py-8 sm:px-8">
      <section className="w-full max-w-md rounded-3xl border border-border/75 bg-card/85 p-6 text-card-foreground shadow-xl shadow-foreground/5 backdrop-blur-xl sm:p-9">
        <header className="mb-9 flex items-center justify-between gap-4">
          <Brand />
          <ThemeToggle />
        </header>
        {children}
      </section>
    </main>
  );
}
