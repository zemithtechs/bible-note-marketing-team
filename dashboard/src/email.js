// One email to one person through Resend. Never called automatically.

export const OPT_OUT = 'If you would rather not hear from us again, just reply "no thanks" and we will not write again.';

export function emailReady(env) {
  return Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);
}

export const withOptOut = (body) => `${body.trimEnd()}\n\n${OPT_OUT}`;

// Returns {ok, id, error, uncertain}. "uncertain" means it may have gone out anyway.
export async function sendEmail(env, { to, subject, text, idempotencyKey }) {
  if (!emailReady(env)) return { ok: false, error: 'Email is not set up yet.', uncertain: false };
  let response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    return { ok: false, error: 'No answer from the email service.', uncertain: true };
  }
  const data = await response.json().catch(() => ({}));
  if (response.ok) return { ok: true, id: data.id || null };
  return {
    ok: false,
    error: String(data.message || `Email service error ${response.status}`).slice(0, 300),
    uncertain: response.status >= 500,
  };
}
