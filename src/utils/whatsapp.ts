import type { AppSettings } from '../db/database';

export function isValidPublicHttpsWebhookUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2000) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;

  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes('.')) return false;

  const isPrivateHost =
    host === 'localhost' ||
    host === '::1' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    /^0\./.test(host) ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host);

  return !isPrivateHost;
}

export async function sendWhatsAppAlert(
  settings: Pick<
    AppSettings,
    'whatsappProvider' | 'whatsappPhone' | 'whatsappApiKey' | 'whatsappWebhookUrl'
  >,
  message: string,
): Promise<void> {
  const provider = settings.whatsappProvider || 'callmebot';
  const safeMessage = message.slice(0, 500);

  if (provider === 'callmebot') {
    const phone = (settings.whatsappPhone ?? '').replace(/[^\d+]/g, '');
    const apiKey = (settings.whatsappApiKey ?? '').trim();
    if (!phone || !apiKey) {
      throw new Error('Enter your WhatsApp phone number and CallMeBot API key first.');
    }
    const url = new URL('https://api.callmebot.com/whatsapp.php');
    url.searchParams.set('phone', phone);
    url.searchParams.set('text', safeMessage);
    url.searchParams.set('apikey', apiKey);

    // CallMeBot omits CORS headers, so client uses no-cors.
    // Cloud Functions sends server-side without CORS limitations.
    await fetch(url.toString(), {
      method: 'GET',
      mode: 'no-cors',
      signal: AbortSignal.timeout(10_000),
    });
    return;
  }

  const webhookUrl = (settings.whatsappWebhookUrl ?? '').trim();
  if (!isValidPublicHttpsWebhookUrl(webhookUrl)) {
    throw new Error('WhatsApp webhook URL must use HTTPS on a public domain.');
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings.whatsappApiKey?.trim()) {
    headers['Authorization'] = `Bearer ${settings.whatsappApiKey.trim()}`;
  }

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({
      phone: (settings.whatsappPhone ?? '').slice(0, 24),
      message: safeMessage,
      source: 'trackflow',
      timestamp: new Date().toISOString(),
    }),
  });

  if (!res.ok) {
    throw new Error(`Webhook returned status ${res.status}`);
  }
}
