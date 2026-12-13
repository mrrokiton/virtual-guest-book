import { canManageRole, ROLE_LABELS, type InvitableRole } from '@vgb/core';
import { listPendingInvites, weddingScope } from '@vgb/db';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { Badge, Card, CardDescription, CardTitle } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { requireWeddingAccess } from '@/lib/session';
import { db } from '@/lib/server';
import { formatDate } from '@/lib/utils';
import { inviteMemberAction, removeMemberAction, revokeInviteAction } from '../../../actions';

function InviteCard({
  weddingId,
  role,
  title,
  description,
  idPrefix,
}: {
  weddingId: string;
  role: InvitableRole;
  title: string;
  description: string;
  idPrefix: string;
}) {
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      <CardDescription>{description}</CardDescription>
      <ActionForm action={inviteMemberAction} resetOnSuccess className="space-y-3">
        <input type="hidden" name="weddingId" value={weddingId} />
        <input type="hidden" name="role" value={role} />
        <Field label="E-mail" htmlFor={`${idPrefix}-email`}>
          <Input id={`${idPrefix}-email`} name="email" type="email" required />
        </Field>
        <SubmitButton>Wyślij zaproszenie</SubmitButton>
      </ActionForm>
    </Card>
  );
}

export default async function WeddingTeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { wedding, role, user } = await requireWeddingAccess(id, 'wedding.view');
  const canInviteCoAdmin = canManageRole(role, 'co_admin');
  const canInviteDj = canManageRole(role, 'dj');
  const [members, allInvites] = await Promise.all([
    weddingScope(db(), wedding.id).members.list(),
    canInviteCoAdmin || canInviteDj ? listPendingInvites(db(), wedding.id) : Promise.resolve([]),
  ]);
  const invites = allInvites.filter((i) => canManageRole(role, i.role));

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardTitle>Osoby z dostępem do wesela</CardTitle>
        <ul className="mt-3 divide-y divide-border">
          {members.map((m) => (
            <li key={m.userId} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{m.name}</p>
                <p className="truncate text-sm text-muted-foreground">{m.email}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge>{ROLE_LABELS[m.role]}</Badge>
                {canManageRole(role, m.role) && m.userId !== user.id ? (
                  <ActionForm action={removeMemberAction}>
                    <input type="hidden" name="weddingId" value={wedding.id} />
                    <input type="hidden" name="userId" value={m.userId} />
                    <SubmitButton size="sm" variant="ghost">
                      Usuń
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <div className="space-y-6">
        {canInviteCoAdmin ? (
          <InviteCard
            weddingId={wedding.id}
            role="co_admin"
            idPrefix="co-admin"
            title="Zaproś współadministratora"
            description="Np. świadka lub wedding plannera. Może moderować zdjęcia i zmieniać ustawienia, ale nie usunie wesela."
          />
        ) : null}

        {canInviteDj ? (
          <InviteCard
            weddingId={wedding.id}
            role="dj"
            idPrefix="dj"
            title="Zaproś DJ-a"
            description="DJ musi mieć konto (może je założyć po otrzymaniu zaproszenia). Po zalogowaniu widzi to wesele na swojej liście, bez PIN-u: może zmieniać status propozycji muzycznych oraz przeglądać galerię i dodawać zdjęcia jak gość. Nie ma dostępu do panelu pary."
          />
        ) : null}

        {invites.length ? (
          <Card>
            <CardTitle>Oczekujące zaproszenia</CardTitle>
            <ul className="mt-3 space-y-2 text-sm">
              {invites.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    {i.email} <Badge>{ROLE_LABELS[i.role]}</Badge>{' '}
                    <span className="text-muted-foreground">· do {formatDate(i.expiresAt)}</span>
                  </span>
                  <ActionForm action={revokeInviteAction}>
                    <input type="hidden" name="weddingId" value={wedding.id} />
                    <input type="hidden" name="inviteId" value={i.id} />
                    <SubmitButton size="sm" variant="ghost">
                      Anuluj
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
