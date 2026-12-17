type MetaMessageResponse = {
  messages?: { id?: string }[];
  error?: { message?: string; error_user_title?: string };
};

const apiVersion = () => process.env.META_WHATSAPP_API_VERSION || 'v27.0';

export function metaWhatsAppConfigured() {
  return !!(process.env.META_WHATSAPP_ACCESS_TOKEN && process.env.META_WHATSAPP_PHONE_NUMBER_ID);
}

async function sendMetaMessage(to: string, message: Record<string, unknown>) {
  const token = process.env.META_WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.META_WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneNumberId) throw new Error('Meta WhatsApp Cloud API is not configured.');
  const response = await fetch(`https://graph.facebook.com/${apiVersion()}/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: to.replace(/\D/g, ''), ...message }),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json() as MetaMessageResponse;
  const messageId = result.messages?.[0]?.id;
  if (!response.ok || !messageId) {
    throw new Error(result.error?.error_user_title || result.error?.message || `Meta WhatsApp returned ${response.status}`);
  }
  return messageId;
}

export function sendMetaWhatsAppText(to: string, body: string) {
  return sendMetaMessage(to, { type: 'text', text: { preview_url: true, body } });
}

export function sendMetaWhatsAppTemplate(to: string, templateName: string, parameters: string[]) {
  const language = process.env.META_WHATSAPP_TEMPLATE_LANGUAGE || 'en';
  return sendMetaMessage(to, {
    type: 'template',
    template: {
      name: templateName,
      language: { code: language },
      components: parameters.length ? [{
        type: 'body',
        parameters: parameters.map((text) => ({ type: 'text', text: String(text).slice(0, 1024) })),
      }] : undefined,
    },
  });
}
