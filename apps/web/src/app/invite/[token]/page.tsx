import { createHash } from 'node:crypto';
import { ROLE_LABELS } from '@vgb/core';
import { findInviteByTokenHash, getWeddingById } from '@vgb/db';
import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { withNext } from '@/lib/next-path';
import { db } from '@/lib/server';
import { getUser } from '@/lib/session';
import { acceptInviteAction } from '../../dashboard/actions';

export const metadata = { title: 'Zaproszenie', robots: { index: false } };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await getUser();
  const invite = await findInviteByTokenHash(
    db(),
    createHash('sha256').update(token).digest('hex'),
  );
  const wedding = invite ? await getWeddingById(db(), invite.weddingId) : null;
  const next = `/invite/${token}`;
  const isDj = invite?.role === 'dj';

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6">
      <Card>
        <CardTitle>
          {isDj ? 'Zaproszenie dla DJ-a' : 'Zaproszenie do współprowadzenia galerii'}
        </CardTitle>
        {invite && wedding ? (
          <CardDescription>
            Wesele: {wedding.name}. Rola: {ROLE_LABELS[invite.role].toLowerCase()}.
            {isDj
              ? ' Po przyjęciu zobaczysz je na liście swoich wesel, bez PIN-u i bez dostępu do panelu pary.'
              : ''}
          </CardDescription>
        ) : null}
        {user ? (
          <>
            <CardDescription>Zalogowano jako {user.email}.</CardDescription>
            <ActionForm action={acceptInviteAction}>
              <input type="hidden" name="token" value={token} />
              <SubmitButton className="w-full">Przyjmij zaproszenie</SubmitButton>
            </ActionForm>
          </>
        ) : (
          <>
            <CardDescription>
              Zaloguj się lub załóż konto na adres, na który przyszło zaproszenie. Po zalogowaniu
              wrócisz do tego zaproszenia.
            </CardDescription>
            <div className="flex gap-2">
              <Link href={withNext('/login', next)} className={buttonVariants()}>
                Zaloguj się
              </Link>
              <Link
                href={withNext('/register', next)}
                className={buttonVariants({ variant: 'outline' })}
              >
                Załóż konto
              </Link>
            </div>
          </>
        )}
      </Card>
    </main>
  );
}
