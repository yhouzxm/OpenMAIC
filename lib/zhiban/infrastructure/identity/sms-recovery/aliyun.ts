import { createHash, createHmac, randomUUID } from 'node:crypto';
import type { SmsSender } from './service';

const host = 'dysmsapi.aliyuncs.com';
const algorithm = 'ACS3-HMAC-SHA256';
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const encode = (input: string) =>
  encodeURIComponent(input).replace(
    /[!'()*]/g,
    (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase(),
  );

export function smsProvider(
  environment: Readonly<Record<string, string | undefined>>,
  origin: string,
) {
  if (environment.OPENMAIC_RECOVERY_SMS_ENABLED !== '1' || new URL(origin).protocol !== 'https:')
    return null;
  const {
    OPENMAIC_RECOVERY_SMS_ACCESS_KEY_ID: accessKey,
    OPENMAIC_RECOVERY_SMS_ACCESS_KEY_SECRET: secret,
    OPENMAIC_RECOVERY_SMS_SIGN_NAME: signName,
    OPENMAIC_RECOVERY_SMS_TEMPLATE_CODE: template,
    OPENMAIC_RECOVERY_SMS_HMAC_KEY: storageKey,
  } = environment;
  if (
    !accessKey ||
    !/^[A-Za-z0-9]{10,64}$/.test(accessKey) ||
    !secret ||
    !/^[A-Za-z0-9]{10,128}$/.test(secret) ||
    !signName ||
    signName.length > 64 ||
    /[\x00-\x1f\x7f]/.test(signName) ||
    !template ||
    !/^SMS_[0-9]+$/.test(template) ||
    !storageKey ||
    !/^[0-9a-f]{64}$/.test(storageKey)
  )
    return null;
  const send: SmsSender = async (phone, code) => {
    const params = {
      PhoneNumbers: phone,
      SignName: signName,
      TemplateCode: template,
      TemplateParam: JSON.stringify({ code }),
    };
    const query = Object.entries(params)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, value]) => encode(key) + '=' + encode(value))
      .join('&');
    const payload = sha256('');
    const headers = {
      host,
      'x-acs-action': 'SendSms',
      'x-acs-content-sha256': payload,
      'x-acs-date': new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      'x-acs-signature-nonce': randomUUID(),
      'x-acs-version': '2017-05-25',
    };
    const names = Object.keys(headers) as (keyof typeof headers)[];
    const signed = names.join(';');
    const canonicalHeaders = names.map((key) => key + ':' + headers[key] + '\n').join('');
    const request = ['POST', '/', query, canonicalHeaders, signed, payload].join('\n');
    const signature = createHmac('sha256', secret)
      .update(algorithm + '\n' + sha256(request))
      .digest('hex');
    const authorization = `${algorithm} Credential=${accessKey},SignedHeaders=${signed},Signature=${signature}`;
    const result = await fetch('https://' + host + '/?' + query, {
      method: 'POST',
      headers: { ...headers, authorization },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!result.ok || (await result.json()).Code !== 'OK') throw Error('SMS_DELIVERY_FAILED');
  };
  return { storageKey: Buffer.from(storageKey, 'hex'), send };
}
