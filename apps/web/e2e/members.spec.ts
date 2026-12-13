import { expect, test } from '@playwright/test';
import {
  acceptInviteAsNewUser,
  createActiveWedding,
  inviteMember,
  joinAsGuest,
  registerAdmin,
  uniqueEmail,
} from './helpers';

test('a DJ assigned to the account reaches only the guest zone and loses access when removed', async ({
  browser,
}) => {
  const owner = await (await browser.newContext()).newPage();
  await registerAdmin(owner, 'Para z DJ-em');
  const wedding = await createActiveWedding(owner, 'Wesele z kontem DJ-a');
  const other = await createActiveWedding(owner, 'Inne wesele');

  const djEmail = uniqueEmail('dj');
  const inviteUrl = await inviteMember(owner, wedding.id, 'dj', djEmail);

  const dj = await (await browser.newContext()).newPage();
  await acceptInviteAsNewUser(dj, inviteUrl, { email: djEmail, name: 'DJ Marek' });

  // Listed as a DJ wedding, not as one of their own.
  await expect(dj.getByRole('heading', { name: 'Wesela, w których jesteś DJ-em' })).toBeVisible();
  await expect(dj.getByRole('heading', { name: 'Moje wesela' })).toBeVisible();
  await expect(dj.getByText('Nie masz jeszcze żadnego wesela.')).toBeVisible();

  // No PIN needed and the guest zone opens.
  await dj.goto(wedding.guestUrl);
  await expect(dj.getByRole('button', { name: 'Dodaj zdjęcia lub filmy' })).toBeVisible();

  // The dashboard is closed to the DJ, including every tab.
  for (const tab of ['', '/team', '/settings', '/media']) {
    const res = await dj.goto(`/dashboard/weddings/${wedding.id}${tab}`);
    expect(res?.status()).toBe(404);
  }
  const qr = await dj.request.get(`/api/admin/weddings/${wedding.id}/qr`);
  expect(qr.status()).toBe(404);
  const zip = await dj.request.get(`/api/admin/weddings/${wedding.id}/export`);
  expect(zip.status()).toBe(404);

  // A wedding the DJ was not assigned to still asks for the PIN.
  await dj.goto(other.guestUrl);
  await expect(dj.getByLabel('PIN')).toBeVisible();
  await expect(dj.getByRole('button', { name: 'Dodaj zdjęcia lub filmy' })).toHaveCount(0);

  // The owner removes the DJ: the access ends right away.
  await owner.goto(`/dashboard/weddings/${wedding.id}/team`);
  const row = owner.getByRole('listitem').filter({ hasText: djEmail });
  await expect(row.getByText('DJ', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Usuń' }).click();
  // The row (and its form with the confirmation message) disappears once the list refreshes.
  await expect(row).toHaveCount(0);

  await dj.goto(wedding.guestUrl);
  await expect(dj.getByLabel('PIN')).toBeVisible();
  await dj.goto('/dashboard');
  await expect(dj.getByRole('heading', { name: 'Wesela, w których jesteś DJ-em' })).toHaveCount(0);
});

test('a co-admin can moderate but not invite co-admins or reach owner-only settings', async ({
  browser,
}) => {
  const owner = await (await browser.newContext()).newPage();
  await registerAdmin(owner, 'Para ze świadkiem');
  const wedding = await createActiveWedding(owner, 'Wesele ze współadminem');

  const coEmail = uniqueEmail('coadmin');
  const inviteUrl = await inviteMember(owner, wedding.id, 'co_admin', coEmail);

  const coAdmin = await (await browser.newContext()).newPage();
  await acceptInviteAsNewUser(coAdmin, inviteUrl, { email: coEmail, name: 'Świadek' });
  await expect(coAdmin).toHaveURL(new RegExp(`/dashboard/weddings/${wedding.id}$`));

  await coAdmin.goto(`/dashboard/weddings/${wedding.id}/media`);
  await expect(coAdmin.getByRole('heading', { name: 'Wesele ze współadminem' })).toBeVisible();

  await coAdmin.goto(`/dashboard/weddings/${wedding.id}/team`);
  await expect(coAdmin.getByText('Zaproś współadministratora')).toHaveCount(0);
  await expect(coAdmin.getByText('Zaproś DJ-a')).toBeVisible();
  await expect(coAdmin.getByRole('button', { name: 'Usuń' })).toHaveCount(0);

  await coAdmin.goto(`/dashboard/weddings/${wedding.id}/settings`);
  await expect(coAdmin.getByText('Zmień PIN')).toHaveCount(0);

  // Co-admin may invite a DJ; the DJ then shows up in the shared list.
  const djEmail = uniqueEmail('dj');
  await inviteMember(coAdmin, wedding.id, 'dj', djEmail);
  await expect(coAdmin.getByText(djEmail).first()).toBeVisible();

  // The owner still sees everything, including the invite form for co-admins.
  await owner.goto(`/dashboard/weddings/${wedding.id}/team`);
  await expect(owner.getByText('Zaproś współadministratora')).toBeVisible();
  await expect(owner.getByText('Współadministrator', { exact: true })).toBeVisible();

  // Guests are unaffected by any of this.
  await joinAsGuest(browser, wedding, 'Gość');
});
