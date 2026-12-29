import postgres from 'postgres';

/** Ligação partilhada (tem `begin` e `end`). */
export type Pool = postgres.Sql;
/** O que as queries aceitam: a ligação ou uma transacção aberta com `pool.begin`. */
export type Sql = Pool | postgres.TransactionSql;

export function createSql(url: string, options: { max?: number } = {}): Pool {
  return postgres(url, {
    max: options.max ?? 10,
    transform: postgres.camel,
    onnotice: () => {},
    connection: { application_name: 'cinestream-alfa' },
  });
}

/** Postgres devolve o nome da restrição violada; usamos isto para erros legíveis. */
export function uniqueViolation(err: unknown): string | null {
  const e = err as { code?: string; constraint_name?: string; constraint?: string };
  if (e?.code !== '23505') return null;
  return e.constraint_name ?? e.constraint ?? 'unique';
}

export function foreignKeyViolation(err: unknown): boolean {
  return (err as { code?: string })?.code === '23503';
}
