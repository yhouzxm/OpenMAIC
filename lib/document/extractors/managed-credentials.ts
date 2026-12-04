import { resolveManagedAliDocMindCredentials } from '@/lib/server/provider-config';

export function resolveManagedDocumentAccessKeys(providerId: string) {
  return providerId === 'alidocmind' ? resolveManagedAliDocMindCredentials() : undefined;
}
