const siteverifyUrl = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Translate Cloudflare's Siteverify API into a provider-neutral challenge result. */
export async function verifyCloudflareTurnstile({secret, token, fetchImpl = fetch}) {
  try {
    const response = await fetchImpl(siteverifyUrl, {
      method: 'POST',
      headers: {'content-type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({secret, response: token}),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return {available: false};
    const payload = await response.json();
    return {
      available: true,
      success: payload?.success === true,
      action: typeof payload?.action === 'string' ? payload.action : null,
      hostname: typeof payload?.hostname === 'string' ? payload.hostname : null,
    };
  } catch {
    return {available: false};
  }
}
