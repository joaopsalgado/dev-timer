import Link from 'next/link';

export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-6 py-20">
      <span className="mb-4 text-sm font-semibold uppercase tracking-[0.2em] text-emerald-500">
        Chrome e Edge
      </span>
      <h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-6xl">
        Controle seu tempo sem sair do fluxo de trabalho.
      </h1>
      <p className="mt-6 max-w-2xl text-lg text-fd-muted-foreground">
        O Dev Timer conecta tarefas do GitLab e GitHub Projects a um cronômetro persistente,
        com movimentação entre colunas e integração segura por OAuth.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/docs" className="rounded-lg bg-emerald-500 px-5 py-3 font-semibold text-neutral-950 transition hover:bg-emerald-400">
          Abrir documentação
        </Link>
        <Link href="/docs/getting-started/installation" className="rounded-lg border border-fd-border px-5 py-3 font-semibold transition hover:bg-fd-accent">
          Instalar a extensão
        </Link>
      </div>
    </main>
  );
}
