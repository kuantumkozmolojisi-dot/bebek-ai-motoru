export async function api<T>(url: string, init?: { method: string; body?: unknown }): Promise<T> {
  const response = await fetch(url, {
    method: init?.method ?? "GET",
    cache: "no-store",
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new Error(data?.error ?? (response.status === 504 ? "İşlem zaman aşımına uğradı." : `İstek başarısız (HTTP ${response.status}).`));
  }
  return data as T;
}

export const message = (error: unknown) => (error instanceof Error ? error.message : "Bir hata oluştu.");
