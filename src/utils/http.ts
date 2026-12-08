export async function readJsonSafe<T = Record<string, unknown>>(
  res: Response
): Promise<{ ok: boolean; status: number; data: T | null; errorText: string | null }> {
  const raw = await res.text();
  if (!raw || !raw.trim()) {
    return {
      ok: res.ok,
      status: res.status,
      data: null,
      errorText: res.ok ? null : `Server returned empty response (HTTP ${res.status}).`,
    };
  }

  try {
    const parsed = JSON.parse(raw) as T;
    const maybeErr =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String((parsed as Record<string, unknown>).error || '')
        : '';
    return {
      ok: res.ok,
      status: res.status,
      data: parsed,
      errorText: res.ok ? null : maybeErr || `Request failed (HTTP ${res.status}).`,
    };
  } catch {
    const isHtml = /^\s*</i.test(raw);
    return {
      ok: false,
      status: res.status,
      data: null,
      errorText: isHtml
        ? `Server returned an HTML response instead of JSON (HTTP ${res.status}). If uploading a large PDF, ensure it is under 25 MB and retry.`
        : `Unexpected non-JSON response (HTTP ${res.status}).`,
    };
  }
}
